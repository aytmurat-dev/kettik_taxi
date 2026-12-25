import { LIMITS, clean, int } from "../shared/rules";
import { DAY, dateOf, toTs } from "../shared/time";
import type { MyPost, Op, Post, PostKind, PostStatus } from "../shared/types";
import { ApiError, hub, isLimitError, nowSec, sender, type Env } from "./env";

/** Bazadagi e'lon, egasi va mashinasi bilan */
export interface Row {
  id: number; owner_id: number; kind: PostKind;
  from_district: number; from_stop: number; to_district: number; to_stop: number;
  price: number | null; depart_at: number | null;
  seats_total: number; seats_free: number; people: number; note: string; hide_phone: number; door: number;
  status: PostStatus; expires_at: number; updated_at: number; rev: number; last_key: string | null;
  name: string; alphabet: "lat" | "cyr" | null; bot_ok: number;
  type: string | null; brand: string; color: string; plate: string;
}
export const SELECT_POST = `SELECT p.id, p.owner_id, p.kind, p.from_district, p.from_stop, p.to_district, p.to_stop,
  p.price, p.depart_at, p.seats_total, p.seats_free, p.people, p.note, p.hide_phone, p.door,
  CASE WHEN p.status = 'active' AND p.kind <> 'pass' AND p.seats_free = 0 THEN 'full' ELSE p.status END AS status, p.expires_at,
  p.updated_at, p.rev, p.last_key, u.name, u.alphabet, u.bot_ok, v.type, v.brand, v.color, v.plate
  FROM posts p JOIN users u ON u.id = p.owner_id LEFT JOIN vehicles v ON v.user_id = p.owner_id`;

/** Ro'yxatda ko'rinadigan e'lon: ochiq va joyi bor. `<> 'closed'` ortiqcha emas: usiz qisman indeks ishlamaydi va jadval to'liq o'qiladi */
export const LISTED = "p.status <> 'closed' AND p.status = 'active' AND (p.kind = 'pass' OR p.seats_free > 0)";

export const toPost = (r: Row): Post => ({
  id: r.id, kind: r.kind, name: r.name,
  fd: r.from_district, fs: r.from_stop, td: r.to_district, ts: r.to_stop,
  price: r.price, at: r.depart_at, free: r.seats_free, total: r.seats_total, people: r.people,
  note: r.note, hide: r.hide_phone === 1, door: r.door === 1, exp: r.expires_at, upd: r.updated_at, rev: r.rev,
  car: r.kind !== "pass" && r.type ? { type: r.type, brand: r.brand, color: r.color, plate: r.plate } : null,
});
export const toMine = (r: Row): MyPost => ({ ...toPost(r), status: r.status, key: r.last_key });

const DURATION = "(SELECT CAST(value AS INTEGER) * 60 FROM settings WHERE key = 'duration')";

/** O'zgargan e'lonlarni jonli ro'yxatga va Telegramdagi nusxalariga tarqatadi */
export async function publish(env: Env, rows: Row[]) {
  if (!rows.length) return;
  const [live] = await Promise.allSettled([
    hub(env).apply(rows).catch(() => hub(env).apply(rows)), // bir marta qayta urinish; qolganini cron tenglaydi
    sender(env).kick(),
  ]);
  if (live.status === "rejected" && !isLimitError(live.reason)) console.error("hub.apply", live.reason);
}

export const loadRows = async (env: Env, ids: number[]) =>
  ids.length
    ? (await env.DB.prepare(`${SELECT_POST} WHERE p.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).all<Row>()).results
    : [];

/** Guruh superguruhga aylansa, ID si o'zgaradi. Eski xabarlarni tahrirlab bo'lmaydi: ochiq e'lonlar yangi ID ga qayta yuboriladi */
export const moveGroup = (env: Env, from: number, to: number) => [
  env.DB.prepare("UPDATE OR REPLACE groups SET chat_id = ? WHERE chat_id = ?").bind(to, from),
  env.DB.prepare("UPDATE OR IGNORE group_messages SET chat_id = ?, message_id = NULL WHERE chat_id = ? AND post_id IN (SELECT id FROM posts WHERE status <> 'closed')").bind(to, from),
];

/** Ochiq e'lonlarni yopadi (rol almashganda, blok yoki hisob o'chirilganda) */
export async function closeAllOf(env: Env, ownerId: number, reason: string, now = nowSec()): Promise<Row[]> {
  const [, , rows] = await env.DB.batch<Row>([
    env.DB.prepare(`UPDATE group_messages SET want_rev = want_rev + 1 WHERE post_id IN (SELECT id FROM posts WHERE owner_id = ? AND status <> 'closed')`).bind(ownerId),
    env.DB.prepare(`UPDATE posts SET status = 'closed', close_reason = ?, rev = rev + 1, updated_at = ?, last_key = ?
      WHERE owner_id = ? AND status <> 'closed'`).bind(reason, now, `all:${reason}:${now}`, ownerId),
    env.DB.prepare(`${SELECT_POST} WHERE p.owner_id = ? AND p.last_key = ?`).bind(ownerId, `all:${reason}:${now}`),
  ]);
  return rows.results;
}

// ---------- E'lon berish ----------

export interface NewPost {
  kind: PostKind; fromStop: number; toStop: number;
  date: string | null; time: string | null;
  seats: number; price: number | null; people: number; note: string; hide: boolean;
  /** Manzildan manzilga. Bekatlar bu holda faqat tumanni bildiradi va hech qayerda ko'rsatilmaydi */
  door: boolean;
}
export function parseNewPost(b: Record<string, unknown>, now: number): NewPost & { at: number | null } {
  const kind = b.kind as PostKind;
  const fromStop = int(b.fromStop), toStop = int(b.toStop);
  if (!["now", "sched", "pass"].includes(kind) || !fromStop || !toStop) throw new ApiError("bad");
  if (fromStop === toStop) throw new ApiError("same");
  let at: number | null = null;
  const date = typeof b.date === "string" ? b.date : null, time = typeof b.time === "string" ? b.time : null;
  if (kind === "sched" || (kind === "pass" && date)) {
    at = toTs(date ?? "", time ?? "");
    if (at === null || (date !== dateOf(now) && date !== dateOf(now + DAY))) throw new ApiError(at !== null && at < now ? "past" : "bad");
    if (at <= now) throw new ApiError("past");
  }
  const price = b.price == null ? null : int(b.price);
  if (b.price != null && (price === null || price < LIMITS.priceMin || price > LIMITS.priceMax)) throw new ApiError("price");
  const seats = int(b.seats) ?? 0, people = int(b.people) ?? 0;
  const n = kind === "pass" ? people : seats;
  if (n < 1 || n > LIMITS.maxSeats) throw new ApiError("bad");
  return {
    kind, fromStop, toStop, date, time, at, seats: kind === "pass" ? 0 : seats, people: kind === "pass" ? people : 0,
    price: kind === "pass" ? null : price, note: kind === "pass" ? clean(b.note, LIMITS.noteLen) : "", hide: kind === "pass" && b.hide === true, door: b.door === true,
  };
}

export async function createPost(env: Env, uid: number, p: NewPost & { at: number | null }, now = nowSec()): Promise<{ row: Row; existing: boolean }> {
  const key = crypto.randomUUID();
  const db = env.DB;
  const open = db.prepare(`${SELECT_POST} WHERE p.owner_id = ? AND p.kind = ? AND p.status <> 'closed'`).bind(uid, p.kind);
  // Yangi e'lon shu kalit bo'yicha topiladi; e'lon yozilmagan bo'lsa, navbatga ham hech narsa tushmaydi
  const mine = "p.owner_id = ?1 AND p.last_key = ?2";
  // Hammasi bitta tranzaksiyada: e'lon chiqib, bot va guruh xabari qolib ketmaydi
  const res = await db.batch([
    db.prepare(`UPDATE group_messages SET want_rev = want_rev + 1 WHERE post_id IN (SELECT id FROM posts WHERE owner_id = ? AND status <> 'closed' AND expires_at <= ?)`).bind(uid, now),
    // Muddati o'tgan, lekin cron hali yopmagan e'lon yangisiga to'sqinlik qilmasin
    db.prepare(`UPDATE posts SET status = 'closed', close_reason = 'expired', rev = rev + 1 WHERE owner_id = ? AND status <> 'closed' AND expires_at <= ? RETURNING id`).bind(uid, now),
    db.prepare(`INSERT INTO posts (owner_id, kind, from_district, from_stop, to_district, to_stop, price, depart_at,
        seats_total, seats_free, people, note, hide_phone, door, status, expires_at, created_at, updated_at, last_key)
      SELECT ?1, ?2, f.district_id, f.id, t.district_id, t.id, ?3, ?4, ?5, ?5, ?6, ?7, ?8, ?13, 'active', max(?9, coalesce(?4, 0)) + ${DURATION}, ?9, ?9, ?10
      FROM stops f, stops t, districts fd, districts td
      WHERE f.id = ?11 AND t.id = ?12 AND f.hidden = 0 AND t.hidden = 0
        AND fd.id = f.district_id AND td.id = t.district_id AND fd.enabled = 1 AND td.enabled = 1
        AND (?13 = 0 OR f.district_id <> t.district_id)
        AND (?2 = 'pass' OR ?5 <= (SELECT seats FROM vehicles WHERE user_id = ?1))
        AND (SELECT count(*) FROM posts WHERE owner_id = ?1 AND created_at > ?9 - 3600) < ${LIMITS.postsPerHour}
      ON CONFLICT DO NOTHING`)
      .bind(uid, p.kind, p.price, p.at, p.seats, p.people, p.note, p.hide ? 1 : 0, now, key, p.fromStop, p.toStop, p.door ? 1 : 0),
    open,
    db.prepare(`SELECT count(*) AS n FROM posts WHERE owner_id = ? AND created_at > ? - 3600`).bind(uid, now),
    db.prepare(`SELECT count(*) AS n FROM stops s JOIN districts d ON d.id = s.district_id WHERE s.id IN (?, ?) AND s.hidden = 0 AND d.enabled = 1`).bind(p.fromStop, p.toStop),
    // Bot chatidagi boshqaruv xabari
    db.prepare(`INSERT OR IGNORE INTO group_messages (post_id, chat_id, is_group, want_rev)
      SELECT p.id, u.id, 0, 1 FROM posts p JOIN users u ON u.id = p.owner_id WHERE ${mine} AND u.bot_ok = 1`).bind(uid, key),
    db.prepare(`INSERT OR IGNORE INTO group_messages (post_id, chat_id, is_group, want_rev)
      SELECT p.id, r.chat_id, 1, 1 FROM posts p JOIN group_routes r ON r.from_district = p.from_district AND r.to_district = p.to_district
      JOIN groups g ON g.chat_id = r.chat_id WHERE ${mine} AND p.kind <> 'pass' AND g.status = 'active'`).bind(uid, key),
    db.prepare(`UPDATE users SET last_from = p.from_district, last_to = p.to_district FROM posts p WHERE users.id = ?1 AND ${mine}`).bind(uid, key),
  ]);
  const expired = (res[1].results as { id: number }[]).map((r) => r.id);
  if (expired.length) await publish(env, await loadRows(env, expired));
  const row = res[3].results[0] as unknown as Row | undefined;
  if (!row) {
    if ((res[5].results[0] as { n: number }).n < 2) throw new ApiError("stop");
    if ((res[4].results[0] as { n: number }).n >= LIMITS.postsPerHour) throw new ApiError("rate_post", 429);
    throw new ApiError("bad");
  }
  return { row, existing: row.last_key !== key };
}

// ---------- E'lon ustidagi amallar ----------

const NEW_EXP = `max(?1, coalesce(depart_at, 0)) + ${DURATION}`;
// Son o'zgarsa, e'lon tirik: muddat qaytadan boshlanadi
const KEEP = `expires_at = max(expires_at, ${NEW_EXP})`;
const OPS: Record<Op, { set: string; where: string }> = {
  take: { set: `seats_free = seats_free - 1, ${KEEP}`, where: "kind <> 'pass' AND seats_free > 0 AND expires_at > ?1" },
  free: { set: `seats_free = seats_free + 1, ${KEEP}`, where: "kind <> 'pass' AND seats_free < seats_total AND expires_at > ?1" },
  join: { set: `people = people + 1, ${KEEP}`, where: `kind = 'pass' AND people < ${LIMITS.maxSeats} AND expires_at > ?1` },
  part: { set: `people = people - 1, ${KEEP}`, where: "kind = 'pass' AND people > 1 AND expires_at > ?1" },
  fill: { set: "seats_free = 0", where: "kind <> 'pass' AND seats_free > 0 AND expires_at > ?1" },
  extend: { set: `expires_at = ${NEW_EXP}`, where: `expires_at > ?1 AND ${NEW_EXP} >= expires_at + 60` },
  depart: { set: "status = 'closed', close_reason = 'departed'", where: "kind <> 'pass'" },
  found: { set: "status = 'closed', close_reason = 'found'", where: "kind = 'pass'" },
  close: { set: "status = 'closed', close_reason = 'owner'", where: "1" },
};
export const isOp = (s: unknown): s is Op => typeof s === "string" && Object.hasOwn(OPS, s);

export type OpResult = { result: "ok" | "dup" | "no" | "gone"; row: Row | null };

/**
 * Bitta amal: bazaning o'zida, bitta tranzaksiyada. O'rin 0 dan past yoki jami o'rindan yuqori bo'lmaydi.
 * `key` amal kaliti: bir xil kalit ikkinchi marta kelsa, hisobga olinmaydi.
 */
export async function applyOp(env: Env, uid: number, postId: number, op: Op, key: string, now = nowSec()): Promise<OpResult> {
  const db = env.DB, o = OPS[op];
  const res = await db.batch([
    db.prepare(`SELECT 1 FROM post_events WHERE post_id = ? AND key = ?`).bind(postId, key),
    db.prepare(`UPDATE posts SET ${o.set}, rev = rev + 1, updated_at = ?1, last_key = ?2
      WHERE id = ?3 AND owner_id = ?4 AND status <> 'closed' AND ${o.where}
        AND NOT EXISTS (SELECT 1 FROM post_events WHERE post_id = ?3 AND key = ?2)
        AND (SELECT count(*) FROM post_events WHERE post_id = ?3 AND created_at > ?1 - 60) < ${LIMITS.opsPerMinute} RETURNING id`).bind(now, key, postId, uid),
    db.prepare(`INSERT OR IGNORE INTO post_events (post_id, key, actor_id, action, created_at)
      SELECT id, ?1, owner_id, ?2, ?3 FROM posts WHERE id = ?4 AND owner_id = ?5 AND last_key = ?1`).bind(key, op, now, postId, uid),
    db.prepare(`UPDATE group_messages SET want_rev = (SELECT rev FROM posts WHERE id = ?1)
      WHERE post_id = ?1 AND want_rev < (SELECT rev FROM posts WHERE id = ?1)`).bind(postId),
    db.prepare(`${SELECT_POST} WHERE p.id = ? AND p.owner_id = ?`).bind(postId, uid),
  ]);
  const row = (res[4].results[0] as unknown as Row | undefined) ?? null;
  if (!row) return { result: "gone", row: null };
  if (res[1].results.length) return { result: "ok", row };
  if (res[0].results.length) return { result: "dup", row };
  return { result: row.status === "closed" || row.expires_at <= now ? "gone" : "no", row };
}
