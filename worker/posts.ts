import { LIMITS, clean, int } from "../shared/rules";
import { DAY, dateOf, toTs } from "../shared/time";
import type { MyPost, Op, Post, PostKind, PostStatus } from "../shared/types";
import { ApiError, hub, isLimitError, nowSec, sender, type Env } from "./env";

/** Bazadagi e'lon, egasi va mashinasi bilan */
export interface Row {
  id: number; owner_id: number; kind: PostKind;
  from_district: number; from_stop: number; to_district: number; to_stop: number;
  price: number | null; depart_at: number | null;
  seats_total: number; seats_free: number; people: number; note: string; hide_phone: number;
  status: PostStatus; expires_at: number; updated_at: number; rev: number; last_key: string | null;
  name: string; alphabet: "lat" | "cyr" | null; bot_ok: number;
  type: string | null; brand: string; color: string; plate: string;
}
export const SELECT_POST = `SELECT p.id, p.owner_id, p.kind, p.from_district, p.from_stop, p.to_district, p.to_stop,
  p.price, p.depart_at, p.seats_total, p.seats_free, p.people, p.note, p.hide_phone,
  CASE WHEN p.status = 'active' AND p.kind <> 'pass' AND p.seats_free = 0 THEN 'full' ELSE p.status END AS status, p.expires_at,
  p.updated_at, p.rev, p.last_key, u.name, u.alphabet, u.bot_ok, v.type, v.brand, v.color, v.plate
  FROM posts p JOIN users u ON u.id = p.owner_id LEFT JOIN vehicles v ON v.user_id = p.owner_id`;

/** Ro'yxatda ko'rinadigan e'lon: ochiq va joyi bor */
export const LISTED = "p.status = 'active' AND (p.kind = 'pass' OR p.seats_free > 0)";

export const toPost = (r: Row): Post => ({
  id: r.id, kind: r.kind, name: r.name,
  fd: r.from_district, fs: r.from_stop, td: r.to_district, ts: r.to_stop,
  price: r.price, at: r.depart_at, free: r.seats_free, total: r.seats_total, people: r.people,
  note: r.note, hide: r.hide_phone === 1, exp: r.expires_at, upd: r.updated_at, rev: r.rev,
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
    price: kind === "pass" ? null : price, note: kind === "pass" ? clean(b.note, LIMITS.noteLen) : "", hide: kind === "pass" && b.hide === true,
  };
}

export async function createPost(env: Env, uid: number, p: NewPost & { at: number | null }, now = nowSec()): Promise<{ row: Row; existing: boolean }> {
  const key = crypto.randomUUID();
  const db = env.DB;
  const open = db.prepare(`${SELECT_POST} WHERE p.owner_id = ? AND p.kind = ? AND p.status <> 'closed'`).bind(uid, p.kind);
  const res = await db.batch([
    // Muddati o'tgan, lekin cron hali yopmagan e'lon yangisiga to'sqinlik qilmasin
    db.prepare(`UPDATE posts SET status = 'closed', close_reason = 'expired', rev = rev + 1 WHERE owner_id = ? AND status <> 'closed' AND expires_at <= ? RETURNING id`).bind(uid, now),
    db.prepare(`INSERT INTO posts (owner_id, kind, from_district, from_stop, to_district, to_stop, price, depart_at,
        seats_total, seats_free, people, note, hide_phone, status, expires_at, created_at, updated_at, last_key)
      SELECT ?1, ?2, f.district_id, f.id, t.district_id, t.id, ?3, ?4, ?5, ?5, ?6, ?7, ?8, 'active', max(?9, coalesce(?4, 0)) + ${DURATION}, ?9, ?9, ?10
      FROM stops f, stops t, districts fd, districts td
      WHERE f.id = ?11 AND t.id = ?12 AND f.hidden = 0 AND t.hidden = 0
        AND fd.id = f.district_id AND td.id = t.district_id AND fd.enabled = 1 AND td.enabled = 1
        AND (?2 = 'pass' OR ?5 <= (SELECT seats FROM vehicles WHERE user_id = ?1))
        AND (SELECT count(*) FROM posts WHERE owner_id = ?1 AND created_at > ?9 - 3600) < ${LIMITS.postsPerHour}
      ON CONFLICT DO NOTHING`)
      .bind(uid, p.kind, p.price, p.at, p.seats, p.people, p.note, p.hide ? 1 : 0, now, key, p.fromStop, p.toStop),
    open,
    db.prepare(`SELECT count(*) AS n FROM posts WHERE owner_id = ? AND created_at > ? - 3600`).bind(uid, now),
    db.prepare(`SELECT count(*) AS n FROM stops s JOIN districts d ON d.id = s.district_id WHERE s.id IN (?, ?) AND s.hidden = 0 AND d.enabled = 1`).bind(p.fromStop, p.toStop),
  ]);
  const expired = (res[0].results as { id: number }[]).map((r) => r.id);
  if (expired.length) {
    await db.prepare(`UPDATE group_messages SET want_rev = want_rev + 1 WHERE post_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(expired)).run();
    await publish(env, await loadRows(env, expired));
  }
  const row = res[2].results[0] as unknown as Row | undefined;
  if (!row) {
    if ((res[4].results[0] as { n: number }).n < 2) throw new ApiError("stop");
    if ((res[3].results[0] as { n: number }).n >= LIMITS.postsPerHour) throw new ApiError("rate_post", 429);
    throw new ApiError("bad");
  }
  if (row.last_key !== key) return { row, existing: true };

  const after = [
    // Bot chatidagi boshqaruv xabari
    db.prepare(`INSERT OR IGNORE INTO group_messages (post_id, chat_id, is_group, want_rev) SELECT ?, id, 0, 1 FROM users WHERE id = ? AND bot_ok = 1`).bind(row.id, uid),
    db.prepare(`UPDATE users SET last_from = ?, last_to = ? WHERE id = ?`).bind(row.from_district, row.to_district, uid),
    matchStatement(db, row, now),
  ];
  if (row.kind !== "pass") {
    after.push(db.prepare(`INSERT OR IGNORE INTO group_messages (post_id, chat_id, is_group, want_rev)
      SELECT ?, r.chat_id, 1, 1 FROM group_routes r JOIN groups g ON g.chat_id = r.chat_id
      WHERE g.status = 'active' AND r.from_district = ? AND r.to_district = ?`).bind(row.id, row.from_district, row.to_district));
  }
  await db.batch(after);
  return { row, existing: false };
}

/** Yangi e'longa mos odamlarga xabar. Kutib turgan xabar bo'lsa, unga qo'shiladi. */
function matchStatement(db: D1Database, r: Row, now: number) {
  const taxi = r.kind !== "pass";
  return db.prepare(`INSERT INTO outbox (user_id, kind, prio, payload, dedupe, not_before, expires_at, created_at)
    SELECT p.owner_id, 'match', 3, json_object('posts', json_array(?1)), 'm:' || p.owner_id || ':' || ?1,
      max(?2, u.last_match_at + ${LIMITS.matchGap}), ?2 + 3600, ?2
    FROM posts p JOIN users u ON u.id = p.owner_id
    WHERE p.status = 'active' AND p.from_district = ?3 AND p.to_district = ?4 AND p.expires_at > ?2 AND p.owner_id <> ?5
      AND ${taxi ? "p.kind = 'pass' AND p.people <= ?6" : "p.kind <> 'pass' AND p.seats_free >= ?6"}
      AND u.notify = 1 AND u.bot_ok = 1
      AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'match_paused' AND value = date(?2, 'unixepoch'))
    GROUP BY p.owner_id
    ON CONFLICT (user_id) WHERE kind = 'match' AND status = 'pending'
      DO UPDATE SET payload = json_insert(payload, '$.posts[#]', ?1)`)
    .bind(r.id, now, r.from_district, r.to_district, r.owner_id, taxi ? r.seats_free : r.people);
}

// ---------- E'lon ustidagi amallar ----------

const NEW_EXP = `max(?1, coalesce(depart_at, 0)) + ${DURATION}`;
const OPS: Record<Op, { set: string; where: string }> = {
  take: { set: "seats_free = seats_free - 1", where: "kind <> 'pass' AND seats_free > 0 AND expires_at > ?1" },
  free: { set: "seats_free = seats_free + 1", where: "kind <> 'pass' AND seats_free < seats_total AND expires_at > ?1" },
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
