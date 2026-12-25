import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { CAR_TYPES, LIMITS, REASONS, clean, int, normPlate, showPlate } from "../shared/rules";
import { bt } from "../shared/texts";
import { isMember, isRegistered, type Boot, type Places } from "../shared/types";
import { admin } from "./admin";
import { verifyInitData, type TgUser } from "./auth";
import { botOn } from "./bot";
import { ApiError, adminIds, body, hub, nowSec, type Env } from "./env";
import { COUNT_DAY, LISTED, OPEN_OF, SELECT_POST, applyOp, closeWith, createPost, isOp, loadRows, opsDay, parseNewPost, publish, toMine, toPost, type Row } from "./posts";
import { report } from "./usage";
import { ACCUSED, SELECT_USER, alertAdmins, getUser, toMe, type UserRow } from "./users";

export type Ctx = { Bindings: Env; Variables: { tg: TgUser; user: UserRow } };
export const api = new Hono<Ctx>();

const b64url = (s: string) => {
  try { return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))); } catch { return ""; }
};

// Har so'rovda imzo tekshiriladi. Odam faqat tekshirilgan Telegram ID bo'yicha taniladi.
api.use("*", async (c, next) => {
  const ws = c.req.header("sec-websocket-protocol")?.split(",").map((s) => s.trim()) ?? [];
  const raw = ws[0] === "kettik" ? b64url(ws[1] ?? "") : (c.req.header("authorization") ?? "").replace(/^tma /, "");
  const tg = await verifyInitData(raw, c.env.BOT_TOKEN, nowSec());
  if (!tg) throw new ApiError("auth", 401);
  c.set("tg", tg);
  c.header("cache-control", "no-store");
  await next();
});

api.use("*", bodyLimit({ maxSize: LIMITS.bodyBytes, onError: () => { throw new ApiError("bad", 413); } }));

const meOf = (env: Env, id: number) => env.DB.prepare(`${SELECT_USER} WHERE u.id = ?`).bind(id);
/** Profilni yozadi va yangi holatini qaytaradi: bitta so'rovda */
const saved = async (env: Env, id: number, ...write: D1PreparedStatement[]) =>
  (await env.DB.batch<UserRow>([...write, meOf(env, id)])).at(-1)!.results[0];

/** Ilova ochilganda bitta so'rov: profil, sozlamalar, e'lonlarim va (o'zgargan bo'lsa) bekatlar */
api.get("/boot", async (c) => {
  const tg = c.get("tg"), db = c.env.DB, now = nowSec(), lv = Number(c.req.query("lv")) || 0;
  // Bekatlar jadvali to'liq o'qiladi: ketma-ket so'ralsa, daqiqasiga 10 martadan keyin berilmaydi, ilova o'zidagisini ishlataveradi
  const full = (await c.env.CALM.limit({ key: `boot:${tg.id}` })).success ? 1 : 0;
  // EXISTS: versiya mos bo'lsa, jadvallar umuman o'qilmaydi
  const CHANGED = "EXISTS (SELECT 1 FROM settings WHERE ?2 AND key = 'places_v' AND CAST(value AS INTEGER) <> ?1)";
  const [u, mine, last, set, d, s, bl] = await db.batch([
    db.prepare(`${SELECT_USER} WHERE u.id = ?`).bind(tg.id),
    db.prepare(`${SELECT_POST} WHERE ${OPEN_OF} AND expires_at > ?`).bind(tg.id, now),
    db.prepare(`${SELECT_POST} WHERE p.id = (SELECT id FROM posts WHERE owner_id = ? AND status = 'closed' ORDER BY created_at DESC LIMIT 1)`).bind(tg.id),
    db.prepare("SELECT key, CAST(value AS INTEGER) AS v FROM settings WHERE key IN ('duration', 'warn', 'places_v')"),
    db.prepare(`SELECT id, name_lat AS lat, name_cyr AS cyr, CASE enabled WHEN 0 THEN 1 END AS off FROM districts WHERE ${CHANGED} ORDER BY sort, id`).bind(lv, full),
    db.prepare(`SELECT id, name_lat AS lat, name_cyr AS cyr, district_id AS d, CASE hidden WHEN 1 THEN 1 END AS off FROM stops WHERE ${CHANGED} ORDER BY sort, id`).bind(lv, full),
    db.prepare("SELECT 1 FROM blocks WHERE value = ?").bind(`tg:${tg.id}`),
  ]);
  let user = u.results[0] as unknown as UserRow | undefined;
  if (user?.blocked || bl.results.length) throw new ApiError("blocked", 403);
  if (!user) {
    const name = clean(tg.first_name, LIMITS.nameLen);
    user = await saved(c.env, tg.id, db.prepare("INSERT OR IGNORE INTO users (id, name, bot_ok, created_at) VALUES (?, ?, ?, ?)").bind(tg.id, name, tg.allows_write_to_pm ? 1 : 0, now));
  } else if (!user.name && !user.deleted_at) user.name = clean(tg.first_name, LIMITS.nameLen);
  const sv = Object.fromEntries((set.results as { key: string; v: number }[]).map((x) => [x.key, x.v]));
  const strip = <T extends { off?: unknown }>(l: T[]) => l.map(({ off, ...r }) => (off ? { ...r, off: 1 } : r));
  return c.json({
    me: toMe(user), mine: (mine.results as unknown as Row[]).map(toMine), last: last.results[0] ? toMine(last.results[0] as unknown as Row) : null,
    places: full && sv.places_v !== lv ? ({ v: sv.places_v, districts: strip(d.results as { off?: unknown }[]), stops: strip(s.results as { off?: unknown }[]) } as Places) : null,
    admin: adminIds(c.env).includes(tg.id), bot: c.env.BOT_USERNAME, now, duration: sv.duration, warn: sv.warn,
  } satisfies Boot);
});

// Bundan keyingi hamma yo'l: hisob bor va bloklanmagan
api.use("*", async (c, next) => {
  const u = await getUser(c.env, c.get("tg").id);
  if (!u) throw new ApiError("auth", 401);
  if (u.blocked) throw new ApiError("blocked", 403);
  c.set("user", u);
  await next();
});

/** Profilni o'zgartirish bir so'rovda bir necha qator yozadi: bitta odam kunlik yozish limitini tugata olmasin */
const calm: MiddlewareHandler<Ctx> = async (c, next) => {
  if (!(await c.env.CALM.limit({ key: String(c.get("user").id) })).success) throw new ApiError("rate", 429);
  await next();
};
const daily: MiddlewareHandler<Ctx> = async (c, next) => {
  const u = c.get("user");
  if (u.ops_day === opsDay(nowSec()) && u.ops_n >= LIMITS.changesPerDay) throw new ApiError("rate_day", 429);
  await next();
};

api.get("/me", (c) => c.json(toMe(c.get("user"))));

api.patch("/me", calm, daily, async (c) => {
  const u = c.get("user"), b = await body(c.req), day = opsDay(nowSec());
  const name = "name" in b ? clean(b.name, LIMITS.nameLen) : u.name || clean(c.get("tg").first_name, LIMITS.nameLen);
  const role = "role" in b ? b.role : u.role, alphabet = "alphabet" in b ? b.alphabet : u.alphabet;
  if (!name || !["passenger", "driver", null].includes(role as string | null) || !["lat", "cyr", null].includes(alphabet as string | null)) throw new ApiError("bad");
  if (b.botOk === true && !u.bot_ok) await botOn(c.env, u.id); // `bot_ok` ni ham shu yozadi
  // Faqat kelgan maydonlar yoziladi: shu orada boshqa so'rov yoki bot o'zgartirgani saqlanadi
  const write = c.env.DB.prepare(`UPDATE users SET name = iif(? OR name = '', ?, name), role = iif(?, ?, role), alphabet = iif(?, ?, alphabet),
    deleted_at = NULL, ${COUNT_DAY} WHERE id = ?`)
    .bind(+("name" in b), name, +("role" in b), role, +("alphabet" in b), alphabet, day, day, u.id);
  let me: UserRow;
  if (u.role && role !== u.role) {
    // Rol almashsa, eski roldagi ochiq e'lonlar yopiladi
    const { rows, res } = await closeWith(c.env, u.id, "role", [write, meOf(c.env, u.id)]);
    me = res[1].results[0] as unknown as UserRow;
    await publish(c.env, rows);
  } else if (name !== u.name || alphabet !== u.alphabet) {
    const res = await c.env.DB.batch([write, ...touch(c.env, u.id), openOf(c.env, u.id), meOf(c.env, u.id)]);
    me = res[4].results[0] as unknown as UserRow;
    c.executionCtx.waitUntil(publish(c.env, res[3].results as unknown as Row[]));
  } else me = await saved(c.env, u.id, write);
  return c.json(toMe(me));
});

/**
 * Ism yoki mashina o'zgarsa, ochiq e'lonlar ham o'sha tranzaksiyada yangilanadi: biri yozilib, ikkinchisi eskicha qolmaydi.
 * `seats`: mashinaning yangi o'rinlari, shuning uchun mashina yozilishidan oldin turadi. Band o'rinlar saqlanadi
 */
const touch = (env: Env, uid: number, seats: number | null = null) => {
  const NEW = "kind <> 'pass' AND ?1 <> (SELECT seats FROM vehicles WHERE user_id = ?2)";
  return [
    env.DB.prepare(`UPDATE posts SET rev = rev + 1, seats_free = iif(${NEW}, max(0, ?1 - seats_total + seats_free), seats_free),
      seats_total = iif(${NEW}, ?1, seats_total) WHERE ${OPEN_OF.replace("?", "?2")}`).bind(seats, uid),
    env.DB.prepare(`UPDATE bot_messages SET want_rev = want_rev + 1 WHERE post_id IN (SELECT id FROM posts WHERE ${OPEN_OF})`).bind(uid),
  ];
};
const openOf = (env: Env, uid: number) => env.DB.prepare(`${SELECT_POST} WHERE ${OPEN_OF}`).bind(uid);

api.put("/vehicle", calm, daily, async (c) => {
  const u = c.get("user"), b = await body(c.req);
  const { type } = b, color = clean(b.color, 24), brand = clean(b.brand, 30), seats = int(b.seats) ?? 0, now = nowSec(), day = opsDay(now);
  const plate = typeof b.plate === "string" ? normPlate(b.plate) : null;
  if (!plate) throw new ApiError("plate");
  if (!(CAR_TYPES as readonly unknown[]).includes(type) || !color || !brand || seats < 1 || seats > LIMITS.maxSeats) throw new ApiError("bad");
  const res = await c.env.DB.batch([...touch(c.env, u.id, seats), c.env.DB.prepare(`INSERT INTO vehicles (user_id, type, brand, color, plate, seats, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET type = excluded.type, brand = excluded.brand, color = excluded.color, plate = excluded.plate, seats = excluded.seats`)
    .bind(u.id, type, brand, color, plate, seats, now), c.env.DB.prepare(`UPDATE users SET ${COUNT_DAY} WHERE id = ?`).bind(day, day, u.id), openOf(c.env, u.id), meOf(c.env, u.id)]);
  c.executionCtx.waitUntil(publish(c.env, res[4].results as unknown as Row[]));
  if (plate !== u.plate) c.executionCtx.waitUntil(samePlate(c.env, u.id, plate, day).catch((e) => report(c.env, "plate", e)));
  return c.json(toMe(res[5].results[0] as unknown as UserRow));
});

/** Mashina tasdiqlanmaydi: bitta davlat raqami ikki hisobda bo'lsa, admin biladi. Bir odam haqida kuniga bir marta */
async function samePlate(env: Env, uid: number, plate: string, day: number) {
  const o = await env.DB.prepare("SELECT user_id FROM vehicles WHERE plate = ? AND user_id <> ? LIMIT 1").bind(plate, uid).first<{ user_id: number }>();
  if (o) await alertAdmins(env, bt("lat", "plate_same", { p: showPlate(plate), a: uid, b: o.user_id }), `plate:${uid}:${day}`);
}

api.delete("/me", calm, async (c) => {
  const u = c.get("user"), now = nowSec();
  if (u.deleted_at) return c.json({ ok: true }); // allaqachon o'chirilgan
  // phone_views qoladi (bir kundan keyin o'zi tozalanadi): aks holda hisobni o'chirib, soatlik cheklovni noldan boshlash mumkin
  const { rows } = await closeWith(c.env, u.id, "deleted", [
    c.env.DB.prepare("DELETE FROM vehicles WHERE user_id = ?").bind(u.id),
    c.env.DB.prepare("UPDATE posts SET note = '' WHERE owner_id = ? AND note <> ''").bind(u.id),
    // Ko'rilmagan shikoyat bo'lsa, raqam blok uchun vaqtincha saqlanadi: admin ko'rgach yoki 30 kundan keyin o'chadi (admin.ts, cron.ts)
    c.env.DB.prepare(`UPDATE users SET name = '', phone_kept = iif(${ACCUSED}, coalesce(phone, phone_kept), NULL), phone = NULL, role = NULL, alphabet = NULL,
      last_from = NULL, last_to = NULL, deleted_at = ? WHERE id = ?`).bind(now, u.id),
  ], now);
  await publish(c.env, rows);
  await hub(c.env).kickOut(u.id, "gone").catch(() => {}); // boshqa qurilmalari; o'tmasa ham hisob o'chgan
  return c.json({ ok: true });
});

api.get("/live", (c) => {
  if (c.req.header("upgrade") !== "websocket") throw new ApiError("bad");
  const u = c.get("user");
  if (!isMember(toMe(u))) throw new ApiError("forbidden", 403);
  return hub(c.env).fetch(new Request(`https://hub/?r=${encodeURIComponent(c.req.query("r") ?? "")}`, { headers: { upgrade: "websocket", "x-user": String(u.id) } }));
});

// Bundan keyingi hamma yo'l: ro'yxatdan to'liq o'tgan. Admin bo'limining o'z tekshiruvi bor.
api.route("/admin", admin);
api.use("*", async (c, next) => {
  if (!isRegistered(toMe(c.get("user")))) throw new ApiError("forbidden", 403);
  await next();
});

const isKey = (v: unknown): v is string => typeof v === "string" && /^[\w-]{8,64}$/.test(v);
const postId = (v: string) => { if (!/^[1-9]\d{0,14}$/.test(v)) throw new ApiError("bad"); return Number(v); };

api.post("/posts", async (c) => {
  const u = c.get("user"), b = await body(c.req), now = nowSec(), p = parseNewPost(b, now);
  if ((p.kind === "pass") !== (u.role === "passenger")) throw new ApiError("forbidden", 403);
  // Raqam eskirgan yoki undan shikoyat tushgan (setPhone va /report): qayta ulashilsa, e'lon beriladi
  if (u.phone_at !== null && u.phone_at < now - LIMITS.phoneAge) throw new ApiError("phone_old", 403);
  if (b.key !== undefined && !isKey(b.key)) throw new ApiError("bad");
  const { row, existing } = await createPost(c.env, u.id, p, now, b.key);
  if (!existing) c.executionCtx.waitUntil(publish(c.env, [row]));
  return c.json({ post: toMine(row), existing });
});

/** O'z e'lonini qayta berish uchun ko'chirish */
api.get("/posts/:id", async (c) => {
  const [r] = await loadRows(c.env, [postId(c.req.param("id"))]);
  if (!r || r.owner_id !== c.get("user").id) throw new ApiError("gone", 404);
  return c.json(toPost(r));
});

api.post("/posts/:id/op", async (c) => {
  const b = await body(c.req);
  if (!isOp(b.op) || !isKey(b.key)) throw new ApiError("bad");
  const { result, row } = await applyOp(c.env, c.get("user").id, postId(c.req.param("id")), b.op, b.key);
  if (!row) throw new ApiError("gone", 404);
  if (result === "rate" || result === "rate_day") throw new ApiError(result, 429);
  if (result === "ok") c.executionCtx.waitUntil(publish(c.env, [row]));
  return c.json({ result, post: toMine(row) });
});

/** Telefon raqami faqat shu yerda, ruxsat, soatlik va kunlik cheklov tekshirilgach beriladi */
api.post("/posts/:id/phone", async (c) => {
  const u = c.get("user"), id = postId(c.req.param("id")), now = nowSec(), db = c.env.DB;
  const FROM = `FROM posts p JOIN users u ON u.id = p.owner_id WHERE p.id = ?2 AND ${LISTED} AND p.expires_at > ?3 AND u.phone IS NOT NULL`;
  // Yo'lovchi raqamini boshqa yo'lovchi ko'rmaydi, haydovchi esa har doim ko'radi
  const MAY = "(p.kind <> 'pass' OR p.owner_id = ?1 OR ?4 = 'driver')";
  // Haydovchini hech kim tasdiqlamaydi: mashina kiritilgan birinchi sutkada yo'lovchi raqamlari sekinroq ochiladi
  const NEW = "(p.kind = 'pass' AND EXISTS (SELECT 1 FROM vehicles WHERE user_id = ?1 AND created_at > ?3 - 86400))";
  const [post, count, seen] = await db.batch([
    db.prepare(`SELECT u.phone, ${MAY} AS ok, ${NEW} AS fresh ${FROM}`).bind(u.id, id, now, u.role),
    db.prepare("SELECT count(*) AS day FROM phone_views WHERE user_id = ? AND created_at > ? - 86400 AND post_id <> ?").bind(u.id, now, id),
    db.prepare(`INSERT INTO phone_views (user_id, post_id, created_at) SELECT ?1, p.id, ?3 ${FROM} AND ${MAY}
      AND (SELECT count(*) < ${LIMITS.phonesPerDay} AND count(iif(created_at > ?3 - 3600, 1, NULL)) < iif(${NEW}, ${LIMITS.phonesNewDriver}, ${LIMITS.phonesPerHour})
        FROM phone_views WHERE user_id = ?1 AND created_at > ?3 - 86400 AND post_id <> ?2)
      ON CONFLICT (user_id, post_id) DO UPDATE SET created_at = excluded.created_at`).bind(u.id, id, now, u.role),
  ]);
  const p = post.results[0] as { phone: string; ok: number; fresh: number } | undefined;
  if (!p) throw new ApiError("gone", 404);
  if (!p.ok) throw new ApiError("forbidden", 403);
  if (!seen.meta.changes) throw new ApiError((count.results[0] as { day: number }).day >= LIMITS.phonesPerDay ? "rate_phone_day" : p.fresh ? "rate_phone_new" : "rate_phone", 429);
  return c.json({ phone: p.phone });
});

api.post("/posts/:id/report", async (c) => {
  const u = c.get("user"), id = postId(c.req.param("id")), b = await body(c.req), now = nowSec(), db = c.env.DB;
  if (!(REASONS as readonly unknown[]).includes(b.reason)) throw new ApiError("bad");
  const SENT = "(SELECT count(*) FROM reports WHERE reporter_id = ?1 AND created_at > ?3 - 86400)";
  const [was, r] = await db.batch([
    db.prepare(`SELECT owner_id = ?1 OR EXISTS (SELECT 1 FROM reports WHERE post_id = ?2 AND reporter_id = ?1) AS done, ${SENT} AS n FROM posts WHERE id = ?2`).bind(u.id, id, now),
    // Faqat ochiq yoki yaqinda yopilgan e'longa: ID lar ketma-ket, eski e'lonlarni terib chiqib bo'lmasin
    db.prepare(`INSERT OR IGNORE INTO reports (post_id, reporter_id, reason, created_at) SELECT id, ?1, ?4, ?3 FROM posts
      WHERE id = ?2 AND owner_id <> ?1 AND (status <> 'closed' OR updated_at > ?3 - 2 * 86400) AND ${SENT} < ${LIMITS.reportsPerDay}`).bind(u.id, id, now, b.reason),
    // Raqamdan ikki kishi shikoyat qilsa, egasi keyingi e'londan oldin uni qayta tasdiqlaydi
    db.prepare(`UPDATE users SET phone_at = 0 WHERE ?2 = 'phone' AND phone_at IS NOT 0 AND id = (SELECT owner_id FROM posts WHERE id = ?1)
      AND EXISTS (SELECT 1 FROM reports WHERE post_id = ?1 AND reporter_id = ?3 AND created_at = ?4) AND (SELECT count(*) FROM reports WHERE post_id = ?1 AND reason = 'phone') = 2`).bind(id, b.reason, u.id, now),
  ]);
  if (!r.meta.changes) {
    const w = was.results[0] as { done: number; n: number } | undefined;
    if (!w) throw new ApiError("gone", 404);
    if (w.done) throw new ApiError("reported", 409);
    throw w.n >= LIMITS.reportsPerDay ? new ApiError("rate_report", 429) : new ApiError("gone", 404);
  }
  return c.json({ ok: true });
});
