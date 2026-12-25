import { DurableObject } from "cloudflare:workers";
import { LIMITS } from "../shared/rules";
import { utcDay } from "../shared/time";
import { nowSec, type Env } from "./env";
import { loadRows } from "./posts";
import { askMessage, controlPost, expiredMessage, loadPlaces, type PlaceMap } from "./render";
import { message, tg, type TgResult } from "./telegram";

const BATCH = 20; // bir ishga 50 ta tashqi so'rov chegarasidan ancha past
const OPEN_JOB = "status = 'pending' AND not_before <= ?1 AND expires_at > ?1";

interface Job { id: number; user_id: number; kind: "ask" | "expired" | "text"; payload: string; attempts: number }
interface Mirror { post_id: number; chat_id: number; message_id: number | null }

const gone = (r: TgResult) => !r.ok && (r.code === 403 || /chat not found|user is deactivated|PEER_ID_INVALID/i.test(r.description));

/**
 * Barcha chiquvchi bot xabarlari shu yagona obyektdan o'tadi: sekundiga ko'pi bilan 20 ta,
 * tartib saqlanadi, bir xabar ikki marta ketmaydi.
 */
export class Sender extends DurableObject<Env> {
  private places: { at: number; map: PlaceMap } | null = null;

  /** Ish paydo bo'ldi: darhol boshlash */
  async kick() {
    const t = await this.ctx.storage.getAlarm();
    if (t === null || t > Date.now() + 50) await this.ctx.storage.setAlarm(Date.now());
  }

  async alarm() {
    const now = nowSec();
    const paused = (await this.ctx.storage.get<number>("paused")) ?? 0;
    if (paused > now) return this.ctx.storage.setAlarm(paused * 1000);
    try {
      const m = await this.mirrors(now);
      const { maxPrio, left } = await this.budget(now);
      const n = await this.jobs(now, Math.min(BATCH - m, left), maxPrio);
      const next = await this.nextDue(now, maxPrio);
      if (next !== null) await this.ctx.storage.setAlarm(Math.max(Date.now() + (m + n ? 1000 : 5000), next * 1000));
    } catch (e) {
      console.error("sender", e);
      await this.ctx.storage.setAlarm(Date.now() + 60_000);
    }
  }

  private async placeMap(now: number) {
    if (!this.places || now - this.places.at > 60) this.places = { at: now, map: await loadPlaces(this.env) };
    return this.places.map;
  }
  private async rows(ids: number[]) { return new Map((await loadRows(this.env, ids)).map((x) => [x.id, x])); }
  private async pause(sec: number) { await this.ctx.storage.put("paused", nowSec() + Math.min(Math.max(sec, 1), 3600)); }
  private count(n: number, now: number) {
    return this.env.DB.prepare(`INSERT INTO counters (day, name, value) VALUES (?, 'bot', ?) ON CONFLICT (day, name) DO UPDATE SET value = value + excluded.value`).bind(utcDay(now), n);
  }

  /** Kunlik xabar byudjeti: qaysi muhimlikdagi xabarlar hali yuborilishi mumkin */
  private async budget(now: number): Promise<{ maxPrio: number; left: number }> {
    const r = await this.env.DB.prepare(`SELECT coalesce((SELECT value FROM counters WHERE day = ?1 AND name = 'bot'), 0) AS n`).bind(utcDay(now)).first<{ n: number }>();
    const left = LIMITS.botPerDay - r!.n;
    return left <= 0 ? { maxPrio: 0, left: BATCH } : { maxPrio: 2, left }; // byudjet tugasa faqat admin ogohlantirishlari
  }

  private async nextDue(now: number, maxPrio: number): Promise<number | null> {
    const r = await this.env.DB.prepare(`SELECT min(t) AS t FROM (
      SELECT min(not_before) AS t FROM outbox WHERE status = 'pending' AND expires_at > ? AND prio <= ?
      UNION ALL SELECT min(next_at) FROM bot_messages WHERE want_rev > shown_rev)`).bind(now, maxPrio).first<{ t: number | null }>();
    return r?.t ?? null;
  }

  // ---------- E'lonning Telegramdagi nusxalari ----------

  private async mirrors(now: number): Promise<number> {
    const db = this.env.DB;
    const take = (await db.prepare("SELECT post_id, chat_id, message_id FROM bot_messages WHERE want_rev > shown_rev AND next_at <= ? ORDER BY next_at LIMIT ?").bind(now, BATCH / 2).all<Mirror>()).results;
    if (!take.length) return 0;

    const rows = await this.rows([...new Set(take.map((m) => m.post_id))]);
    const places = await this.placeMap(now);
    const key = (m: Mirror) => [m.post_id, m.chat_id] as const;
    const skip = (m: Mirror) => db.prepare("UPDATE bot_messages SET shown_rev = want_rev WHERE post_id = ? AND chat_id = ?").bind(...key(m));

    // Yangi xabar oldindan belgilanadi: ish o'rtada uzilsa ham ikkinchi nusxa ketmaydi
    const fresh = take.filter((m) => m.message_id === null);
    if (fresh.length) await db.batch(fresh.map((m) => db.prepare("UPDATE bot_messages SET message_id = -1 WHERE post_id = ? AND chat_id = ?").bind(...key(m))));

    let sent = 0, created = 0;
    const writes = await Promise.all(take.map(async (m): Promise<D1PreparedStatement[]> => {
      const r = rows.get(m.post_id);
      const open = r && r.status !== "closed" && r.expires_at > now;
      if (!r || m.message_id === -1 || !r.bot_ok || (m.message_id === null && !open)) return [skip(m)];
      const body = message(m.chat_id, controlPost(this.env, r, places, now));
      const isNew = m.message_id === null;
      const res = isNew ? await tg(this.env, "sendMessage", body)
        : await tg(this.env, "editMessageText", { ...body, message_id: m.message_id });
      sent++;
      const done = (id: number | null) => [db.prepare("UPDATE bot_messages SET message_id = ?, shown_rev = max(shown_rev, ?) WHERE post_id = ? AND chat_id = ?").bind(id, r.rev, ...key(m))];
      if (res.ok) { if (isNew) created++; return done(isNew ? res.result.message_id : m.message_id); }
      if (/message is not modified/i.test(res.description)) return done(m.message_id);
      const later = (sec: number) => [db.prepare("UPDATE bot_messages SET message_id = ?, next_at = ? WHERE post_id = ? AND chat_id = ?").bind(m.message_id, now + sec, ...key(m))];
      if (res.code === 429) { await this.pause(res.retryAfter ?? 5); return later(res.retryAfter ?? 5); }
      if (gone(res)) return [db.prepare("UPDATE users SET bot_ok = 0 WHERE id = ?").bind(m.chat_id), skip(m)];
      // 5xx: Telegram xabarni qabul qilmagan. Tarmoq uzilishida yangi xabar qayta yuborilmaydi, tahrir esa xavfsiz.
      if (res.code >= 500 || (res.code === 0 && !isNew)) return later(30);
      console.error("mirror", m.chat_id, res.code, res.description);
      return [skip(m)]; // xabar o'chirilgan yoki tahrirlab bo'lmaydi: tizim to'xtamaydi
    }));
    await db.batch([...writes.flat(), ...(created ? [this.count(created, now)] : [])]);
    return sent || 1;
  }

  // ---------- Navbatdagi xabarlar ----------

  private async jobs(now: number, limit: number, maxPrio: number): Promise<number> {
    const db = this.env.DB;
    // Yuborishdan OLDIN "sent" qilinadi: hech kimga bir xil xabar ikki marta bormaydi.
    const pick = `SELECT id FROM outbox WHERE ${OPEN_JOB} AND prio <= ?2 ORDER BY prio, id LIMIT ?3`;
    const jobs = (await db.prepare(`UPDATE outbox SET status = 'sent', attempts = attempts + 1 WHERE id IN (${pick}) RETURNING id, user_id, kind, payload, attempts`)
      .bind(now, maxPrio, limit).all<Job>()).results;
    if (!jobs.length) return 0;

    const data = jobs.map((j) => ({ j, p: JSON.parse(j.payload) as { post?: number; exp?: number; text?: string } }));
    const rows = await this.rows([...new Set(data.flatMap(({ p }) => p.post ?? []))]);
    const places = await this.placeMap(now);
    const dropped: number[] = [], failed: number[] = [], blocked: number[] = [];
    const retry: { id: number; at: number }[] = [];
    let sent = 0;
    await Promise.all(data.map(async ({ j, p }) => {
      let m: Parameters<typeof message>[1] | null = null;
      const r = p.post ? rows.get(p.post) : undefined;
      if (j.kind === "text") m = { text: p.text ?? "" };
      // Shu orada uzaytirilgan yoki yopilgan bo'lsa, so'rov kerak emas
      else if (j.kind === "ask") m = r?.bot_ok && r.status === "active" && r.expires_at === p.exp && r.expires_at > now ? askMessage(r) : null;
      else if (j.kind === "expired") m = r?.bot_ok ? expiredMessage(this.env, r, places) : null;
      if (!m) { dropped.push(j.id); return; }
      const res = await tg(this.env, "sendMessage", message(j.user_id, m));
      sent++;
      if (res.ok) return;
      if (res.code === 429) { await this.pause(res.retryAfter ?? 5); retry.push({ id: j.id, at: now + (res.retryAfter ?? 5) }); }
      else if (res.code >= 500 && j.attempts < 5) retry.push({ id: j.id, at: now + 15 * 2 ** j.attempts });
      else { failed.push(j.id); if (gone(res)) blocked.push(j.user_id); else console.error("send", j.kind, res.code, res.description); }
    }));

    const inList = (ids: number[]) => JSON.stringify(ids);
    const w: D1PreparedStatement[] = [];
    if (sent) w.push(this.count(sent, now));
    if (dropped.length) w.push(db.prepare("UPDATE outbox SET status = 'dropped' WHERE id IN (SELECT value FROM json_each(?))").bind(inList(dropped)));
    if (failed.length) w.push(db.prepare("UPDATE outbox SET status = 'failed' WHERE id IN (SELECT value FROM json_each(?))").bind(inList(failed)));
    if (blocked.length) w.push(db.prepare("UPDATE users SET bot_ok = 0 WHERE id IN (SELECT value FROM json_each(?))").bind(inList(blocked)));
    for (const x of retry) w.push(db.prepare("UPDATE OR IGNORE outbox SET status = 'pending', not_before = ? WHERE id = ?").bind(x.at, x.id));
    if (w.length) await db.batch(w);
    return jobs.length;
  }
}
