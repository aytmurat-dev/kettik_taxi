import { LIMITS, clean, int } from "../shared/rules";
import { DAY, dateOf, toTs } from "../shared/time";
import type { MyPost, Op, Post, PostKind, PostStatus } from "../shared/types";
import { ApiError, errText, hub, isLimitError, nowSec, sender, type Env } from "./env";

/** Bazadagi e'lon, egasi va mashinasi bilan */
export interface Row {
  id: number; owner_id: number; kind: PostKind;
  from_district: number; from_stop: number; to_district: number; to_stop: number;
  price: number | null; depart_at: number | null;
  seats_total: number; seats_free: number; people: number; note: string; door: number;
  status: PostStatus; expires_at: number; updated_at: number; rev: number; last_key: string | null;
  name: string; alphabet: "lat" | "cyr" | null; bot_ok: number;
  type: string | null; brand: string; color: string; plate: string;
}
export const SELECT_POST = `SELECT p.id, p.owner_id, p.kind, p.from_district, p.from_stop, p.to_district, p.to_stop,
  p.price, p.depart_at, p.seats_total, p.seats_free, p.people, p.note, p.door,
  CASE WHEN p.status = 'active' AND p.kind <> 'pass' AND p.seats_free = 0 THEN 'full' ELSE p.status END AS status, p.expires_at,
  p.updated_at, p.rev, p.last_key, u.name, u.alphabet, u.bot_ok, v.type, v.brand, v.color, v.plate
  FROM posts p JOIN users u ON u.id = p.owner_id LEFT JOIN vehicles v ON v.user_id = p.owner_id`;

/** Ro'yxatda ko'rinadigan e'lon: ochiq va joyi bor. `<> 'closed'` ortiqcha emas: usiz qisman indeks ishlamaydi va jadval to'liq o'qiladi */
export const LISTED = "p.status <> 'closed' AND p.status = 'active' AND (p.kind = 'pass' OR p.seats_free > 0)";

/** Bir odamning ochiq e'lonlari. `kind` ro'yxati ortiqcha emas: usiz `posts_open` o'rniga uning butun tarixi o'qiladi */
export const OPEN_OF = "owner_id = ? AND kind IN ('now', 'sched', 'pass') AND status <> 'closed'";

export const toPost = (r: Row): Post => ({
  id: r.id, kind: r.kind, name: r.name,
  fd: r.from_district, fs: r.from_stop, td: r.to_district, ts: r.to_stop,
  price: r.price, at: r.depart_at, free: r.seats_free, total: r.seats_total, people: r.people,
  note: r.note, door: r.door === 1, exp: r.expires_at, upd: r.updated_at, rev: r.rev,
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
  if (live.status === "rejected" && !isLimitError(live.reason)) console.error("hub.apply", errText(live.reason));
}

export const loadRows = async (env: Env, ids: number[]) =>
  ids.length
    ? (await env.DB.prepare(`${SELECT_POST} WHERE p.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).all<Row>()).results
    : [];

/**
 * Ochiq e'lonlarni yopadi (rol almashganda, blok yoki hisob o'chirilganda). `also`: sababning o'zi (yangi rol, blok) ham
 * shu tranzaksiyada yoziladi: e'lon yopilib, sababi yozilmay qolmaydi. Qaytadi: tarqatiladigan qatorlar va `also` natijalari
 */
export async function closeWith(env: Env, ownerId: number, reason: string, also: D1PreparedStatement[], now = nowSec()): Promise<{ rows: Row[]; res: D1Result[] }> {
  const key = `all:${reason}:${now}`;
  const [open, , , ...res] = await env.DB.batch([
    env.DB.prepare(`${SELECT_POST} WHERE ${OPEN_OF}`).bind(ownerId),
    env.DB.prepare(`UPDATE bot_messages SET want_rev = want_rev + 1 WHERE post_id IN (SELECT id FROM posts WHERE ${OPEN_OF})`).bind(ownerId),
    env.DB.prepare(`UPDATE posts SET status = 'closed', close_reason = ?, rev = rev + 1, updated_at = ?, last_key = ? WHERE ${OPEN_OF}`).bind(reason, now, key, ownerId),
    ...also,
  ]);
  return { rows: (open.results as unknown as Row[]).map((r) => ({ ...r, status: "closed", rev: r.rev + 1, updated_at: now, last_key: key })), res };
}
export const closeAllOf = async (env: Env, ownerId: number, reason: string) => (await closeWith(env, ownerId, reason, [])).rows;

// ---------- E'lon berish ----------

export interface NewPost {
  kind: PostKind; fromStop: number; toStop: number;
  seats: number; price: number | null; people: number; note: string;
  /** Manzildan manzilga. Bekatlar bu holda faqat tumanni bildiradi va hech qayerda ko'rsatilmaydi */
  door: boolean;
  /** Jo'nash vaqti (unix soniya) */
  at: number | null;
}
export function parseNewPost(b: Record<string, unknown>, now: number): NewPost {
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
    kind, fromStop, toStop, at, seats: kind === "pass" ? 0 : seats, people: kind === "pass" ? people : 0,
    price: kind === "pass" ? null : price, note: kind === "pass" ? clean(b.note, LIMITS.noteLen) : "", door: b.door === true,
  };
}

/** `key` ilovadan keladi: javob yo'qolib, so'rov qaytarilsa, birinchi urinishdagi e'lon yangi deb qaytadi */
export async function createPost(env: Env, uid: number, p: NewPost, now = nowSec(), key: string = crypto.randomUUID()): Promise<{ row: Row; existing: boolean }> {
  const db = env.DB;
  const open = db.prepare(`${SELECT_POST} WHERE p.owner_id = ? AND p.kind = ? AND p.status <> 'closed'`).bind(uid, p.kind);
  // Yangi e'lon shu kalit bo'yicha topiladi; e'lon yozilmagan bo'lsa, navbatga ham hech narsa tushmaydi
  const mine = "p.owner_id = ?1 AND p.kind = ?3 AND p.status <> 'closed' AND p.last_key = ?2";
  // Ruxsat so'rov boshida tekshirilgan, lekin shu orada blok qo'yilishi, rol yoki raqam o'zgarishi mumkin
  const BLOCKED = "EXISTS (SELECT 1 FROM blocks WHERE value = 'tg:' || u.id OR value = 'ph:' || u.phone)";
  const MAY = (kind: string) => `u.phone IS NOT NULL AND (u.role = 'passenger') = (${kind} = 'pass')`;
  // Hammasi bitta tranzaksiyada: e'lon chiqib, bot xabari qolib ketmaydi
  const res = await db.batch([
    db.prepare(`UPDATE bot_messages SET want_rev = want_rev + 1 WHERE post_id IN (SELECT id FROM posts WHERE ${OPEN_OF} AND expires_at <= ?)`).bind(uid, now),
    // Muddati o'tgan, lekin cron hali yopmagan e'lon yangisiga to'sqinlik qilmasin
    db.prepare(`UPDATE posts SET status = 'closed', close_reason = 'expired', rev = rev + 1 WHERE ${OPEN_OF} AND expires_at <= ? RETURNING id`).bind(uid, now),
    db.prepare(`INSERT INTO posts (owner_id, kind, from_district, from_stop, to_district, to_stop, price, depart_at,
        seats_total, seats_free, people, note, door, status, expires_at, created_at, updated_at, last_key)
      SELECT ?1, ?2, f.district_id, f.id, t.district_id, t.id, ?3, ?4, ?5, ?5, ?6, ?7, ?8, 'active', max(?9, coalesce(?4, 0)) + ${DURATION}, ?9, ?9, ?10
      FROM stops f, stops t, districts fd, districts td
      WHERE f.id = ?11 AND t.id = ?12 AND f.hidden = 0 AND t.hidden = 0
        AND fd.id = f.district_id AND td.id = t.district_id AND fd.enabled = 1 AND td.enabled = 1
        AND (?8 = 0 OR f.district_id <> t.district_id)
        AND (?2 = 'pass' OR ?5 <= (SELECT seats FROM vehicles WHERE user_id = ?1))
        AND EXISTS (SELECT 1 FROM users u WHERE u.id = ?1 AND ${MAY("?2")} AND NOT ${BLOCKED})
        AND (SELECT count(*) FROM posts WHERE owner_id = ?1 AND created_at > ?9 - 3600) < ${LIMITS.postsPerHour}
      ON CONFLICT DO NOTHING`)
      .bind(uid, p.kind, p.price, p.at, p.seats, p.people, p.note, p.door ? 1 : 0, now, key, p.fromStop, p.toStop),
    open,
    db.prepare(`SELECT (SELECT count(*) FROM posts WHERE owner_id = ?1 AND created_at > ?2 - 3600) AS n, ${BLOCKED} AS blocked, ${MAY("?3")} AS may FROM users u WHERE u.id = ?1`).bind(uid, now, p.kind),
    db.prepare(`SELECT count(*) AS n FROM stops s JOIN districts d ON d.id = s.district_id WHERE s.id IN (?, ?) AND s.hidden = 0 AND d.enabled = 1`).bind(p.fromStop, p.toStop),
    // Bot chatidagi boshqaruv xabari
    db.prepare(`INSERT OR IGNORE INTO bot_messages (post_id, chat_id, want_rev)
      SELECT p.id, u.id, 1 FROM posts p JOIN users u ON u.id = p.owner_id WHERE ${mine} AND u.bot_ok = 1`).bind(uid, key, p.kind),
    db.prepare(`UPDATE users SET last_from = p.from_district, last_to = p.to_district FROM posts p WHERE users.id = ?1 AND ${mine}`).bind(uid, key, p.kind),
  ]);
  const expired = (res[1].results as { id: number }[]).map((r) => r.id);
  // Yangi e'lon bazada: eskisini tarqatishdagi xato uning javobini buzmasin, qolganini cron tenglaydi
  if (expired.length) await loadRows(env, expired).then((rows) => publish(env, rows)).catch((e) => console.error("expired", errText(e)));
  const row = res[3].results[0] as unknown as Row | undefined;
  if (!row) {
    const u = res[4].results[0] as { n: number; blocked: number; may: number } | undefined;
    if (u?.blocked) throw new ApiError("blocked", 403);
    if (!u?.may) throw new ApiError("forbidden", 403);
    if ((res[5].results[0] as { n: number }).n < 2) throw new ApiError("stop");
    if (u.n >= LIMITS.postsPerHour) throw new ApiError("rate_post", 429);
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

export type OpResult = { result: "ok" | "dup" | "no" | "gone" | "rate" | "rate_day"; row: Row | null };

/** Kunlik o'zgarishlar hisobi `users` da: ustunlar va bitta oshirish. `?` lar: kun, kun */
export const COUNT_DAY = "ops_n = iif(ops_day = ?, ops_n + 1, 1), ops_day = ?";
export const opsDay = (now: number) => Math.floor(now / DAY);
// Yopish chegarasiz: e'lon bir marta yopiladi, haydovchi esa har doim yopa olishi kerak
const CLOSING: readonly Op[] = ["depart", "found", "close"];

/**
 * Bitta amal: bazaning o'zida, bitta tranzaksiyada. O'rin 0 dan past yoki jami o'rindan yuqori bo'lmaydi.
 * `key` amal kaliti: bir xil kalit ikkinchi marta kelsa, hisobga olinmaydi.
 */
export async function applyOp(env: Env, uid: number, postId: number, op: Op, key: string, now = nowSec()): Promise<OpResult> {
  const db = env.DB, o = OPS[op], day = opsDay(now), closing = CLOSING.includes(op);
  // Sanoq e'lon va foydalanuvchi qatorida turadi: rad etilgan so'rov ham bir necha qatordan ortiq o'qimaydi
  const BUSY = `ops_at > ?1 - 60 AND ops_n >= ${LIMITS.opsPerMinute}`;
  const DAY_OVER = `EXISTS (SELECT 1 FROM users WHERE id = ?4 AND ops_day = ?5 AND ops_n >= ${LIMITS.changesPerDay})`;
  const res = await db.batch([
    db.prepare(`SELECT EXISTS (SELECT 1 FROM post_events WHERE post_id = ?3 AND key = ?2) AS dup, ${BUSY} AS busy, ${DAY_OVER} AS over
      FROM posts WHERE id = ?3 AND owner_id = ?4`).bind(now, key, postId, uid, day),
    db.prepare(`UPDATE posts SET ${o.set}, rev = rev + 1, updated_at = ?1, last_key = ?2,
        ops_n = iif(ops_at > ?1 - 60, ops_n + 1, 1), ops_at = iif(ops_at > ?1 - 60, ops_at, ?1)
      WHERE id = ?3 AND owner_id = ?4 AND status <> 'closed' AND ${o.where}
        AND NOT EXISTS (SELECT 1 FROM post_events WHERE post_id = ?3 AND key = ?2)
        AND (${closing ? 1 : 0} OR NOT (${BUSY} OR ${DAY_OVER})) RETURNING id`).bind(now, key, postId, uid, day),
    // Amal hozir o'tdimi: kalit e'londa bor, post_events da esa hali yo'q
    db.prepare(`UPDATE users SET ${COUNT_DAY} WHERE id = ? AND EXISTS (SELECT 1 FROM posts p WHERE p.id = ? AND p.owner_id = users.id AND p.last_key = ?
      AND NOT EXISTS (SELECT 1 FROM post_events WHERE post_id = p.id AND key = p.last_key))`).bind(day, day, uid, postId, key),
    db.prepare(`INSERT OR IGNORE INTO post_events (post_id, key, actor_id, action, created_at)
      SELECT id, ?1, owner_id, ?2, ?3 FROM posts WHERE id = ?4 AND owner_id = ?5 AND last_key = ?1`).bind(key, op, now, postId, uid),
    db.prepare(`UPDATE bot_messages SET want_rev = (SELECT rev FROM posts WHERE id = ?1)
      WHERE post_id = ?1 AND want_rev < (SELECT rev FROM posts WHERE id = ?1)`).bind(postId),
    db.prepare(`${SELECT_POST} WHERE p.id = ? AND p.owner_id = ?`).bind(postId, uid),
  ]);
  const row = (res[5].results[0] as unknown as Row | undefined) ?? null, was = res[0].results[0] as { dup: number; busy: number; over: number } | undefined;
  if (!row || !was) return { result: "gone", row: null };
  if (res[1].results.length) return { result: "ok", row };
  if (was.dup) return { result: "dup", row };
  if (row.status === "closed" || row.expires_at <= now) return { result: "gone", row };
  return { result: closing ? "no" : was.over ? "rate_day" : was.busy ? "rate" : "no", row };
}
