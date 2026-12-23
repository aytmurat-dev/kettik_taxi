import { DurableObject } from "cloudflare:workers";
import { LIMITS } from "../shared/rules";
import { utcDay } from "../shared/time";
import { hub, nowSec, type Env } from "./env";
import { SELECT_POST, type Row } from "./posts";
import { askMessage, controlPost, expiredMessage, groupPost, loadPlaces, matchMessage, type PlaceMap } from "./render";
import { message, tg, type TgResult } from "./telegram";

const BATCH = 20; // bir ishga 50 ta tashqi so'rov chegarasidan ancha past
const GROUP_PER_MIN = 18; // Telegram chegarasi 20
const GROUP_GAP = 5; // tez o'zgarishlar birlashadi, soniya
const OPEN_JOB = "status = 'pending' AND not_before <= ?1 AND expires_at > ?1";

interface Job { id: number; user_id: number; kind: "ask" | "expired" | "match" | "text"; payload: string; attempts: number }
interface Mirror { post_id: number; chat_id: number; is_group: number; message_id: number | null; want_rev: number; alphabet: "lat" | "cyr" | null; gstatus: string | null }

const gone = (r: TgResult) => !r.ok && (r.code === 403 || /chat not found|user is deactivated|bot was kicked|PEER_ID_INVALID/i.test(r.description));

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
  private async rows(ids: number[]) {
    if (!ids.length) return new Map<number, Row>();
    const r = await this.env.DB.prepare(`${SELECT_POST} WHERE p.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).all<Row>();
    return new Map(r.results.map((x) => [x.id, x]));
  }
  private async pause(sec: number) { await this.ctx.storage.put("paused", nowSec() + Math.min(Math.max(sec, 1), 3600)); }
  private count(n: number, now: number) {
    return this.env.DB.prepare(`INSERT INTO counters (day, name, value) VALUES (?, 'bot', ?) ON CONFLICT (day, name) DO UPDATE SET value = value + excluded.value`).bind(utcDay(now), n);
  }

  /** Kunlik xabar byudjeti: qaysi muhimlikdagi xabarlar hali yuborilishi mumkin */
  private async budget(now: number): Promise<{ maxPrio: number; left: number }> {
    const r = await this.env.DB.prepare(`SELECT coalesce((SELECT value FROM counters WHERE day = ?1 AND name = 'bot'), 0) AS n,
      EXISTS (SELECT 1 FROM settings WHERE key = 'match_paused' AND value = ?1) AS paused`).bind(utcDay(now)).first<{ n: number; paused: number }>();
    const left = LIMITS.botPerDay - r!.n;
    if (left <= 0) return { maxPrio: 0, left: BATCH }; // faqat admin ogohlantirishlari
    return { maxPrio: r!.n >= LIMITS.matchPerDay || r!.paused ? 2 : 3, left };
  }

  private async nextDue(now: number, maxPrio: number): Promise<number | null> {
    const r = await this.env.DB.prepare(`SELECT min(t) AS t FROM (
      SELECT min(not_before) AS t FROM outbox WHERE status = 'pending' AND expires_at > ? AND prio <= ?
      UNION ALL SELECT min(next_at) FROM group_messages WHERE want_rev > shown_rev)`).bind(now, maxPrio).first<{ t: number | null }>();
    return r?.t ?? null;
  }

  // ---------- E'lonning Telegramdagi nusxalari ----------

  private async mirrors(now: number): Promise<number> {
    const db = this.env.DB;
    const due = (await db.prepare(`SELECT m.post_id, m.chat_id, m.is_group, m.message_id, m.want_rev, g.alphabet, g.status AS gstatus
      FROM group_messages m LEFT JOIN groups g ON g.chat_id = m.chat_id
      WHERE m.want_rev > m.shown_rev AND m.next_at <= ? ORDER BY m.is_group, m.next_at LIMIT 60`).bind(now).all<Mirror>()).results;
    if (!due.length) return 0;

    // Guruhga daqiqasiga ko'pi bilan 18 ta
    const recent = Object.fromEntries(Object.entries((await this.ctx.storage.get<Record<string, number[]>>("groups")) ?? {})
      .map(([k, v]) => [k, v.filter((t) => t > now - 60)]).filter(([, v]) => v.length)) as Record<string, number[]>;
    const take: Mirror[] = [];
    for (const m of due) {
      if (take.length >= BATCH / 2) break;
      if (m.is_group) {
        const w = (recent[m.chat_id] ??= []);
        if (w.length >= GROUP_PER_MIN) continue;
        w.push(now);
      }
      take.push(m);
    }
    if (!take.length) return 0;
    if (take.some((m) => m.is_group)) await this.ctx.storage.put("groups", recent);

    const rows = await this.rows([...new Set(take.map((m) => m.post_id))]);
    const places = await this.placeMap(now);
    const key = (m: Mirror) => [m.post_id, m.chat_id] as const;
    const skip = (m: Mirror) => db.prepare("UPDATE group_messages SET shown_rev = want_rev WHERE post_id = ? AND chat_id = ?").bind(...key(m));

    // Yangi xabar oldindan belgilanadi: ish o'rtada uzilsa ham ikkinchi nusxa ketmaydi
    const fresh = take.filter((m) => m.message_id === null);
    if (fresh.length) await db.batch(fresh.map((m) => db.prepare("UPDATE group_messages SET message_id = -1 WHERE post_id = ? AND chat_id = ?").bind(...key(m))));

    let sent = 0, created = 0;
    const writes = await Promise.all(take.map(async (m): Promise<D1PreparedStatement[]> => {
      const r = rows.get(m.post_id);
      const open = r && r.status !== "closed" && r.expires_at > now;
      if (!r || m.message_id === -1 || (m.is_group && m.gstatus !== "active") || (!m.is_group && !r.bot_ok) || (m.message_id === null && !open)) return [skip(m)];
      const body = message(m.chat_id, m.is_group ? groupPost(this.env, r, m.alphabet ?? "lat", places, now) : controlPost(this.env, r, places, now));
      const isNew = m.message_id === null;
      const res = isNew ? await tg(this.env, "sendMessage", { ...body, disable_notification: !!m.is_group })
        : await tg(this.env, "editMessageText", { ...body, message_id: m.message_id });
      sent++;
      const done = (id: number | null) => [db.prepare("UPDATE group_messages SET message_id = ?, shown_rev = max(shown_rev, ?), next_at = ? WHERE post_id = ? AND chat_id = ?")
        .bind(id, r.rev, now + (m.is_group ? GROUP_GAP : 0), ...key(m))];
      if (res.ok) { if (isNew) created++; return done(isNew ? res.result.message_id : m.message_id); }
      if (/message is not modified/i.test(res.description)) return done(m.message_id);
      const later = (sec: number) => [db.prepare("UPDATE group_messages SET message_id = ?, next_at = ? WHERE post_id = ? AND chat_id = ?").bind(m.message_id, now + sec, ...key(m))];
      if (res.code === 429) { if (!m.is_group) await this.pause(res.retryAfter ?? 5); return later(res.retryAfter ?? 5); }
      if (res.migrateTo) return [
        db.prepare("UPDATE OR REPLACE groups SET chat_id = ? WHERE chat_id = ?").bind(res.migrateTo, m.chat_id),
        db.prepare("UPDATE OR IGNORE group_messages SET chat_id = ?, message_id = NULL WHERE chat_id = ? AND want_rev > shown_rev").bind(res.migrateTo, m.chat_id),
      ];
      if (gone(res)) return [
        m.is_group ? db.prepare("UPDATE groups SET status = 'removed' WHERE chat_id = ?").bind(m.chat_id) : db.prepare("UPDATE users SET bot_ok = 0 WHERE id = ?").bind(m.chat_id),
        skip(m),
      ];
      // 5xx: Telegram xabarni qabul qilmagan. Tarmoq uzilishida yangi xabar qayta yuborilmaydi, tahrir esa xavfsiz.
      if (res.code >= 500 || (res.code === 0 && !isNew)) return later(30);
      console.error("mirror", m.chat_id, res.code, res.description);
      return [skip(m)]; // post o'chirilgan yoki tahrirlab bo'lmaydi: tizim to'xtamaydi
    }));
    await db.batch([...writes.flat(), ...(created ? [this.count(created, now)] : [])]);
    return sent || 1;
  }

  // ---------- Navbatdagi xabarlar ----------

  private async jobs(now: number, limit: number, maxPrio: number): Promise<number> {
    const db = this.env.DB;
    // Yuborishdan OLDIN "sent" qilinadi: hech kimga bir xil xabar ikki marta bormaydi.
    const pick = `SELECT id FROM outbox WHERE ${OPEN_JOB} AND prio <= ?2 ORDER BY prio, id LIMIT ?3`;
    const [, claimed] = await db.batch([
      db.prepare(`UPDATE users SET last_match_at = ?1 WHERE id IN (SELECT user_id FROM outbox WHERE kind = 'match' AND id IN (${pick}))`).bind(now, maxPrio, limit),
      db.prepare(`UPDATE outbox SET status = 'sent', attempts = attempts + 1 WHERE id IN (${pick}) RETURNING id, user_id, kind, payload, attempts`).bind(now, maxPrio, limit),
    ]);
    const jobs = claimed.results as unknown as Job[];
    if (!jobs.length) return 0;

    const data = jobs.map((j) => ({ j, p: JSON.parse(j.payload) as { post?: number; exp?: number; posts?: number[]; text?: string } }));
    const rows = await this.rows([...new Set(data.flatMap(({ p }) => [...(p.posts ?? []), ...(p.post ? [p.post] : [])]))]);
    const places = await this.placeMap(now);
    const matchUsers = jobs.filter((j) => j.kind === "match").map((j) => j.user_id);
    const [online, users, demand]: [number[], Map<number, { id: number; alphabet: "lat" | "cyr" | null; free: number; people: number }>, Map<string, number>] = matchUsers.length ? await Promise.all([
      hub(this.env).online(matchUsers).catch(() => [] as number[]),
      db.prepare(`SELECT u.id, u.alphabet, u.role, coalesce(max(CASE WHEN p.kind <> 'pass' THEN p.seats_free END), 0) AS free, coalesce(max(CASE WHEN p.kind = 'pass' THEN p.people END), 0) AS people
        FROM users u JOIN posts p ON p.owner_id = u.id AND p.status = 'active' AND p.expires_at > ?2
        WHERE u.id IN (SELECT value FROM json_each(?1)) AND u.notify = 1 AND u.bot_ok = 1 GROUP BY u.id`)
        .bind(JSON.stringify(matchUsers), now).all<{ id: number; alphabet: "lat" | "cyr" | null; free: number; people: number }>().then((r) => new Map(r.results.map((u) => [u.id, u]))),
      db.prepare(`SELECT from_district || '-' || to_district AS k, sum(people) AS n FROM posts WHERE status = 'active' AND kind = 'pass' AND expires_at > ? GROUP BY 1`)
        .bind(now).all<{ k: string; n: number }>().then((r) => new Map(r.results.map((x) => [x.k, x.n]))),
    ]) : [[], new Map(), new Map()];

    const dropped: number[] = [], failed: number[] = [], resetMatch: number[] = [], blocked: number[] = [];
    const retry: { id: number; at: number }[] = [];
    let sent = 0;
    await Promise.all(data.map(async ({ j, p }) => {
      let m: Parameters<typeof message>[1] | null = null;
      const r = p.post ? rows.get(p.post) : undefined;
      if (j.kind === "text") m = { text: p.text ?? "" };
      // Shu orada uzaytirilgan yoki yopilgan bo'lsa, so'rov kerak emas
      else if (j.kind === "ask") m = r?.bot_ok && r.status === "active" && r.expires_at === p.exp && r.expires_at > now ? askMessage(r) : null;
      else if (j.kind === "expired") m = r?.bot_ok ? expiredMessage(this.env, r, places) : null;
      else {
        const u = users.get(j.user_id);
        // Ilovasi ochiq odam o'zgarishni ekranda ko'rib turibdi
        const list = u && !online.includes(j.user_id) ? [...new Set(p.posts)].map((id) => rows.get(id!)).filter((x): x is Row =>
          !!x && x.status === "active" && x.expires_at > now && (x.kind === "pass" ? x.people <= u.free : x.seats_free >= u.people)) : [];
        if (list.length) m = matchMessage(this.env, u!.alphabet, list, places, now, demand.get(`${list[0].from_district}-${list[0].to_district}`) ?? 0);
        else resetMatch.push(j.user_id);
      }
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
    if (resetMatch.length) w.push(db.prepare("UPDATE users SET last_match_at = 0 WHERE id IN (SELECT value FROM json_each(?))").bind(inList(resetMatch)));
    if (blocked.length) w.push(db.prepare("UPDATE users SET bot_ok = 0 WHERE id IN (SELECT value FROM json_each(?))").bind(inList(blocked)));
    for (const x of retry) w.push(db.prepare("UPDATE OR IGNORE outbox SET status = 'pending', not_before = ? WHERE id = ?").bind(x.at, x.id));
    if (w.length) await db.batch(w);
    return jobs.length;
  }
}
