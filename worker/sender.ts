import { DurableObject } from "cloudflare:workers";
import { LIMITS } from "../shared/rules";
import { utcDay } from "../shared/time";
import { nowSec, type Env } from "./env";
import { askMessage, controlPost, expiredMessage, loadForBot } from "./render";
import { message, tg, type TgResult } from "./telegram";
import { isBroken, report, tight } from "./usage";

const BATCH = 20; // bir ishga 50 ta tashqi so'rov va 50 ta baza buyrug'i: yozuvlar guruhlanadi, soni partiya kattaligiga bog'liq emas
const PARALLEL = 5; // Workers bir vaqtda 6 ta ulanish ochadi: qolgani navbatda turib, ketmasdan vaqti tugaydi
const GAP = 1000;
const OPEN_JOB = "status = 'pending' AND not_before <= ?1 AND expires_at > ?1";

interface Job { id: number; user_id: number; kind: "ask" | "expired" | "text"; payload: string; attempts: number }
interface Mirror { post_id: number; chat_id: number; message_id: number | null }
type Write = [sql: string, ...args: (string | number | null)[]];

const gone = (r: TgResult) => !r.ok && (r.code === 403 || /chat not found|user is deactivated|PEER_ID_INVALID/i.test(r.description));
/** Odam xabarni o'zi o'chirgan yoki u eskirgan: kutilgan holat */
const lost = (d: string) => /not found|can't be edited/i.test(d);
const IDS = "id IN (SELECT value FROM json_each(?))";
const BOT_OFF = `UPDATE users SET bot_ok = 0 WHERE ${IDS}`;
const each = async <T>(list: T[], f: (x: T) => Promise<void>) => {
  const rest = [...list];
  await Promise.all(Array.from({ length: PARALLEL }, async () => { for (let x; (x = rest.shift()); ) await f(x); }));
};

/**
 * Barcha chiquvchi bot xabarlari shu yagona obyektdan o'tadi: sekundiga ko'pi bilan 20 ta,
 * tartib saqlanadi, bir xabar ikki marta ketmaydi.
 */
export class Sender extends DurableObject<Env> {
  private last = 0; // oxirgi partiya tugagan vaqt, ms
  private hold = 0; // Telegram shu vaqtgacha kutishni so'ragan, soniya

  /** Ish paydo bo'ldi: darhol boshlash, lekin partiyalar orasidagi tanaffus saqlanadi */
  async kick() {
    const t = await this.ctx.storage.getAlarm(), at = Math.max(Date.now(), this.last + GAP);
    if (t === null || t > at + 50) await this.ctx.storage.setAlarm(at);
  }

  async alarm() {
    const now = nowSec();
    this.hold = (await this.ctx.storage.get<number>("paused")) ?? 0;
    if (this.hold > now) return this.ctx.storage.setAlarm(this.hold * 1000);
    try {
      await this.flush();
      const m = await this.mirrors(now);
      let s = await this.state(now), n = 0;
      if (this.hold <= now && s.next !== null && s.next <= now) {
        n = await this.jobs(now, Math.min(BATCH - m, s.left), s.maxPrio);
        if (n) s = await this.state(now);
      }
      if (m + n) this.last = Date.now();
      // Ish davomida kelgan `kick` ham hisobga olinadi: vaqtlarning eng yaqini qoladi
      const next = s.next === null ? Infinity : Math.max(Date.now() + (m + n ? GAP : 5000), s.next * 1000);
      const at = Math.max(Math.min((await this.ctx.storage.getAlarm()) ?? Infinity, next), this.last + GAP, this.hold * 1000);
      if (at < Infinity) await this.ctx.storage.setAlarm(at);
    } catch (e) {
      await report(this.env, "sender", e);
      await this.ctx.storage.setAlarm(Date.now() + 60_000);
    }
  }

  /** Baza ishlamayotganda adminga navbatsiz xabar. `stamp` (soat yoki kun) almashmaguncha takrorlanmaydi */
  async alert(ids: number[], key: string, stamp: string, text: string) {
    if (!ids.length || (await this.ctx.storage.get(`alert:${key}`)) === stamp) return;
    await this.ctx.storage.put(`alert:${key}`, stamp);
    let down = 0;
    await each(ids, async (id) => { const r = await tg(this.env, "sendMessage", message(id, { text })); if (!r.ok) { console.error("alert", r.code, r.description); if (r.code === 0 || r.code >= 500) down++; } });
    if (down === ids.length) await this.ctx.storage.delete(`alert:${key}`); // Telegram javob bermadi: keyingi xatoda yana urinadi
  }

  // Parallel javoblarda qisqa pauza uzunini bosmaydi
  private async pause(sec: number) {
    this.hold = Math.max(this.hold, nowSec() + Math.min(Math.max(sec, 1), 3600));
    await this.ctx.storage.put("paused", this.hold);
  }
  private count = (n: number, now: number): Write => ["INSERT INTO counters (day, name, value) VALUES (?, 'bot', ?) ON CONFLICT (day, name) DO UPDATE SET value = value + excluded.value", utcDay(now), n];

  private run = (w: Write[]) => this.env.DB.batch(w.map(([q, ...x]) => this.env.DB.prepare(q).bind(...x)));
  /** Baza shu payt yiqilsa, yozuv shu obyekt xotirasida kutadi: nima ketgani ham, nima ketmagani ham unutilmaydi */
  private async save(w: Write[], fallback = w) {
    if (!w.length) return;
    try { await this.run(w); } catch (e) { await this.ctx.storage.put("unsaved", fallback); throw e; }
  }
  /** Kutib qolgan yozuvlar har qanday yangi ishdan oldin bazaga tushadi */
  private async flush() {
    const w = await this.ctx.storage.get<Write[]>("unsaved");
    if (!w) return;
    try { await this.run(w); } catch (e) { if (!isBroken(e)) throw e; await report(this.env, "sender.flush", e); }
    await this.ctx.storage.delete("unsaved");
  }

  /** Kunlik byudjet qoldig'i va eng yaqin ish vaqti, bitta so'rovda. Byudjet yoki limitning 90% i tugasa faqat admin ogohlantirishlari (prio 0) */
  private async state(now: number): Promise<{ maxPrio: number; left: number; next: number | null }> {
    const r = (await this.env.DB.prepare(`WITH b AS (SELECT iif(${tight("?2")}, 0, ?1 - coalesce((SELECT value FROM counters WHERE day = ?2 AND name = 'bot'), 0)) AS n)
      SELECT n, (SELECT min(t) FROM (
        SELECT min(not_before) AS t FROM outbox WHERE status = 'pending' AND expires_at > ?3 AND prio <= iif((SELECT n FROM b) > 0, 2, 0)
        UNION ALL SELECT min(next_at) FROM bot_messages WHERE want_rev > shown_rev)) AS next FROM b`)
      .bind(LIMITS.botPerDay, utcDay(now), now).first<{ n: number; next: number | null }>())!;
    return r.n > 0 ? { maxPrio: 2, left: r.n, next: r.next } : { maxPrio: 0, left: BATCH, next: r.next };
  }

  // ---------- E'lonning Telegramdagi nusxalari ----------

  private async mirrors(now: number): Promise<number> {
    const take = (await this.env.DB.prepare("SELECT post_id, chat_id, message_id FROM bot_messages WHERE want_rev > shown_rev AND next_at <= ? ORDER BY next_at LIMIT ?").bind(now, BATCH / 2).all<Mirror>()).results;
    if (!take.length) return 0;

    const { rows, places } = await loadForBot(this.env, take.map((m) => m.post_id));
    const send: Mirror[] = [], off: number[] = [], out: [post: number, chat: number, message: number | null, rev: number | null, next: number | null][] = [];
    // `rev`: ko'rsatilgan holat, null: boshqa ko'rsatilmaydi. `next`: keyingi urinish vaqti
    const put = (m: Mirror, id: number | null, rev: number | null, next: number | null = null) => { out.push([m.post_id, m.chat_id, id, rev, next]); };
    for (const m of take) {
      const r = rows.get(m.post_id);
      // -1: yuborilgan, lekin javobi yo'qolgan. Qayta yuborilmaydi, tugmasi bosilganda tiklanadi (bot.ts)
      if (m.message_id === -1 || !r?.bot_ok || (m.message_id === null && (r.status === "closed" || r.expires_at <= now))) put(m, m.message_id, null);
      else send.push(m);
    }
    // Yangi xabar oldindan belgilanadi: ish o'rtada uzilsa ham ikkinchi nusxa ketmaydi
    const fresh = send.filter((m) => m.message_id === null);
    const mark = (id: number | null): Write[] => (fresh.length ? [["UPDATE bot_messages SET message_id = ? WHERE (post_id, chat_id) IN (SELECT value ->> 0, value ->> 1 FROM json_each(?))", id, JSON.stringify(fresh.map((m) => [m.post_id, m.chat_id]))]] : []);
    await this.save(mark(-1), mark(null));

    let sent = 0, created = 0;
    const bad: string[] = [];
    await each(send, async (m) => {
      const r = rows.get(m.post_id)!, isNew = m.message_id === null;
      const done = (id: number | null) => put(m, id, r.rev);
      const later = (at: number) => put(m, m.message_id, 0, at);
      if (this.hold > now) return later(this.hold); // Telegram kutishni so'radi: qolgani hali ketmagan
      const body = message(m.chat_id, controlPost(this.env, r, places, now));
      const res = isNew ? await tg(this.env, "sendMessage", body)
        : await tg(this.env, "editMessageText", { ...body, message_id: m.message_id });
      sent++;
      if (res.ok) { if (isNew) created++; return done(isNew ? res.result.message_id : m.message_id); }
      if (/message is not modified/i.test(res.description)) return done(m.message_id);
      if (res.code === 429) { const sec = res.retryAfter ?? 5; later(now + sec); return this.pause(sec); }
      // 5xx: Telegram xabarni qabul qilmagan. Tarmoq uzilishida yangi xabar qayta yuborilmaydi, tahrir esa xavfsiz.
      if (res.code >= 500 || (res.code === 0 && !isNew)) return later(now + 30);
      if (res.code === 0) return put(m, -1, null);
      if (gone(res)) off.push(m.chat_id);
      else if (!lost(res.description)) bad.push(`${res.code} ${res.description}`);
      // Rad etilgani aniq: yangi xabar "yuborilmagan" holatiga qaytadi. Tizim to'xtamaydi
      put(m, m.message_id, null);
    });
    // -1 yozilguncha tugma bosilib, haqiqiy raqami topilgan bo'lsa (bot.ts), ustiga yozilmaydi
    const w: Write[] = [[`UPDATE bot_messages SET message_id = j.m, shown_rev = coalesce(max(shown_rev, j.rev), want_rev), next_at = coalesce(j.next, next_at)
      FROM (SELECT value ->> 0 AS p, value ->> 1 AS c, value ->> 2 AS m, value ->> 3 AS rev, value ->> 4 AS next FROM json_each(?)) j
      WHERE post_id = j.p AND chat_id = j.c AND (j.m IS NOT -1 OR message_id = -1)`, JSON.stringify(out)]];
    if (off.length) w.push([BOT_OFF, JSON.stringify(off)]);
    if (created) w.push(this.count(created, now));
    await this.save(w);
    if (bad.length) await report(this.env, "sender.mirror", bad[0]);
    return sent || 1;
  }

  // ---------- Navbatdagi xabarlar ----------

  private async jobs(now: number, limit: number, maxPrio: number): Promise<number> {
    const jobs = (await this.env.DB.prepare(`SELECT id, user_id, kind, payload, attempts FROM outbox WHERE ${OPEN_JOB} AND prio <= ?2 ORDER BY prio, id LIMIT ?3`)
      .bind(now, maxPrio, limit).all<Job>()).results;
    if (!jobs.length) return 0;

    const data = jobs.map((j) => ({ j, p: JSON.parse(j.payload) as { post?: number; exp?: number; text?: string } }));
    const { rows, places } = await loadForBot(this.env, data.flatMap(({ p }) => p.post ?? []));
    const text = ({ j, p }: (typeof data)[number]): Parameters<typeof message>[1] | null => {
      const r = p.post ? rows.get(p.post) : undefined;
      if (j.kind === "text") return { text: p.text ?? "" };
      // Shu orada uzaytirilgan yoki yopilgan bo'lsa, so'rov kerak emas
      if (j.kind === "ask") return r?.bot_ok && r.status === "active" && r.expires_at === p.exp && r.expires_at > now ? askMessage(r, places) : null;
      return r?.bot_ok ? expiredMessage(this.env, r, places) : null;
    };
    const plan = data.map((d) => ({ j: d.j, m: text(d) })), send = plan.filter((x) => x.m);
    const list = (l: Job[]) => JSON.stringify(l.map((j) => j.id));
    const set = (status: string, l: Job[]): Write[] => (l.length ? [[`UPDATE outbox SET status = '${status}' WHERE ${IDS}`, list(l)]] : []);
    // Navbatga faqat yuborilmagani aniq bo'lgan ish qaytadi, har biri o'z vaqtida
    const back = (l: [id: number, at: number][]): Write[] => (l.length ? [[`UPDATE outbox SET status = 'pending', not_before = j.at
      FROM (SELECT value ->> 0 AS id, value ->> 1 AS at FROM json_each(?)) j WHERE outbox.id = j.id AND status = 'sent'`, JSON.stringify(l)]] : []);
    // Yuborishdan OLDIN "sent" qilinadi: hech kimga bir xil xabar ikki marta bormaydi.
    const ids = send.map((x) => x.j);
    await this.save([[`UPDATE outbox SET status = 'sent', attempts = attempts + 1 WHERE ${IDS}`, list(ids)], ...set("dropped", plan.filter((x) => !x.m).map((x) => x.j))], back(ids.map((x) => [x.id, now])));

    const failed: Job[] = [], blocked: number[] = [], held: Job[] = [], bad: string[] = [], again: [number, number][] = [];
    let sent = 0;
    await each(send, async ({ j, m }) => {
      if (this.hold > now) return void held.push(j);
      const res = await tg(this.env, "sendMessage", message(j.user_id, m!));
      sent++;
      if (res.ok) return;
      if (res.code === 429) { again.push([j.id, now + (res.retryAfter ?? 5)]); return this.pause(res.retryAfter ?? 5); }
      if (res.code >= 500 && j.attempts < 4) return void again.push([j.id, now + 30 * 2 ** j.attempts]);
      failed.push(j);
      if (gone(res)) blocked.push(j.user_id);
      else if (j.kind !== "text") bad.push(`${j.kind}: ${res.code} ${res.description}`);
      else console.error("send", j.kind, res.code, res.description); // ko'pi adminga boradigan xabarning o'zi: yana xabar qilinmaydi
    });

    const w = [...set("failed", failed), ...back([...again, ...held.map((j): [number, number] => [j.id, this.hold])])];
    if (sent) w.push(this.count(sent, now));
    if (blocked.length) w.push([BOT_OFF, JSON.stringify(blocked)]);
    await this.save(w);
    if (bad.length) await report(this.env, "sender.send", bad[0]);
    return jobs.length;
  }
}
