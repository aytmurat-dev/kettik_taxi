import { Hono, type MiddlewareHandler } from "hono";
import { CAR_TYPES, LIMITS, REASONS, clean, int, normPlate } from "../shared/rules";
import { isMember, isRegistered, type Boot, type Places } from "../shared/types";
import { admin } from "./admin";
import { verifyInitData, type TgUser } from "./auth";
import { botOn } from "./bot";
import { ApiError, adminIds, body, hub, nowSec, type Env } from "./env";
import { LISTED, OPEN_OF, SELECT_POST, applyOp, closeAllOf, createPost, isOp, loadRows, parseNewPost, publish, toMine, toPost, type Row } from "./posts";
import { SELECT_USER, getUser, toMe, type UserRow } from "./users";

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

/** Profilni yozadi va yangi holatini qaytaradi: bitta so'rovda */
const saved = async (env: Env, id: number, write: D1PreparedStatement) =>
  (await env.DB.batch<UserRow>([write, env.DB.prepare(`${SELECT_USER} WHERE u.id = ?`).bind(id)]))[1].results[0];

/** Ilova ochilganda bitta so'rov: profil, sozlamalar, e'lonlarim va (o'zgargan bo'lsa) bekatlar */
api.get("/boot", async (c) => {
  const tg = c.get("tg"), db = c.env.DB, now = nowSec(), lv = Number(c.req.query("lv")) || 0;
  // EXISTS: versiya mos bo'lsa, jadvallar umuman o'qilmaydi
  const CHANGED = "EXISTS (SELECT 1 FROM settings WHERE key = 'places_v' AND CAST(value AS INTEGER) <> ?)";
  const [u, mine, last, set, d, s, bl] = await db.batch([
    db.prepare(`${SELECT_USER} WHERE u.id = ?`).bind(tg.id),
    db.prepare(`${SELECT_POST} WHERE ${OPEN_OF} AND expires_at > ?`).bind(tg.id, now),
    db.prepare(`${SELECT_POST} WHERE p.id = (SELECT id FROM posts WHERE owner_id = ? AND status = 'closed' ORDER BY created_at DESC LIMIT 1)`).bind(tg.id),
    db.prepare("SELECT key, CAST(value AS INTEGER) AS v FROM settings WHERE key IN ('duration', 'warn', 'places_v')"),
    db.prepare(`SELECT id, name_lat AS lat, name_cyr AS cyr, CASE enabled WHEN 0 THEN 1 END AS off FROM districts WHERE ${CHANGED} ORDER BY sort, id`).bind(lv),
    db.prepare(`SELECT id, name_lat AS lat, name_cyr AS cyr, district_id AS d, CASE hidden WHEN 1 THEN 1 END AS off FROM stops WHERE ${CHANGED} ORDER BY sort, id`).bind(lv),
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
    places: sv.places_v !== lv ? ({ v: sv.places_v, districts: strip(d.results as { off?: unknown }[]), stops: strip(s.results as { off?: unknown }[]) } as Places) : null,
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

api.get("/me", (c) => c.json(toMe(c.get("user"))));

api.patch("/me", calm, async (c) => {
  const u = c.get("user"), b = await body(c.req);
  const name = "name" in b ? clean(b.name, LIMITS.nameLen) : u.name || clean(c.get("tg").first_name, LIMITS.nameLen);
  const role = "role" in b ? b.role : u.role, alphabet = "alphabet" in b ? b.alphabet : u.alphabet;
  if (!name || !["passenger", "driver", null].includes(role as string | null) || !["lat", "cyr", null].includes(alphabet as string | null)) throw new ApiError("bad");
  const botOk = b.botOk === true ? 1 : u.bot_ok;
  if (botOk > u.bot_ok) await botOn(c.env, u.id);
  // Rol almashsa, eski roldagi ochiq e'lonlar yopiladi
  if (u.role && role !== u.role) await publish(c.env, await closeAllOf(c.env, u.id, "role"));
  const me = await saved(c.env, u.id, c.env.DB.prepare("UPDATE users SET name = ?, role = ?, alphabet = ?, bot_ok = ?, deleted_at = NULL WHERE id = ?")
    .bind(name, role, alphabet, botOk, u.id));
  if (name !== u.name || alphabet !== u.alphabet) c.executionCtx.waitUntil(touchPosts(c.env, u.id));
  return c.json(toMe(me));
});

/** Ism yoki mashina o'zgarsa, ochiq e'lonlar hamma joyda yangilanadi */
async function touchPosts(env: Env, uid: number) {
  const [, , r] = await env.DB.batch<Row>([
    env.DB.prepare(`UPDATE posts SET rev = rev + 1 WHERE ${OPEN_OF}`).bind(uid),
    env.DB.prepare(`UPDATE bot_messages SET want_rev = want_rev + 1 WHERE post_id IN (SELECT id FROM posts WHERE ${OPEN_OF})`).bind(uid),
    env.DB.prepare(`${SELECT_POST} WHERE ${OPEN_OF}`).bind(uid),
  ]);
  await publish(env, r.results);
}

api.put("/vehicle", calm, async (c) => {
  const u = c.get("user"), b = await body(c.req);
  const type = String(b.type), color = clean(b.color, 24), brand = clean(b.brand, 30), seats = int(b.seats) ?? 0;
  const plate = normPlate(String(b.plate ?? ""));
  if (!plate) throw new ApiError("plate");
  if (!(CAR_TYPES as readonly string[]).includes(type) || !color || !brand || seats < 1 || seats > LIMITS.maxSeats) throw new ApiError("bad");
  const me = await saved(c.env, u.id, c.env.DB.prepare(`INSERT INTO vehicles (user_id, type, brand, color, plate, seats) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET type = excluded.type, brand = excluded.brand, color = excluded.color, plate = excluded.plate, seats = excluded.seats`)
    .bind(u.id, type, brand, color, plate, seats));
  c.executionCtx.waitUntil(touchPosts(c.env, u.id));
  return c.json(toMe(me));
});

api.delete("/me", calm, async (c) => {
  const u = c.get("user"), now = nowSec();
  const rows = await closeAllOf(c.env, u.id, "deleted", now);
  // phone_views qoladi (bir kundan keyin o'zi tozalanadi): aks holda hisobni o'chirib, soatlik cheklovni noldan boshlash mumkin
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM vehicles WHERE user_id = ?").bind(u.id),
    c.env.DB.prepare("UPDATE posts SET note = '' WHERE owner_id = ? AND note <> ''").bind(u.id),
    c.env.DB.prepare("UPDATE users SET name = '', phone = NULL, role = NULL, alphabet = NULL, last_from = NULL, last_to = NULL, deleted_at = ? WHERE id = ?").bind(now, u.id),
  ]);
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

const postId = (v: string) => { const n = Number(v); if (!Number.isSafeInteger(n) || n < 1) throw new ApiError("bad"); return n; };

api.post("/posts", async (c) => {
  const u = c.get("user"), p = parseNewPost(await body(c.req), nowSec());
  if ((p.kind === "pass") !== (u.role === "passenger")) throw new ApiError("forbidden", 403);
  const { row, existing } = await createPost(c.env, u.id, p);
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
  if (!isOp(b.op) || typeof b.key !== "string" || !/^[\w-]{8,64}$/.test(b.key)) throw new ApiError("bad");
  const { result, row } = await applyOp(c.env, c.get("user").id, postId(c.req.param("id")), b.op, b.key);
  if (!row) throw new ApiError("gone", 404);
  if (result === "ok") c.executionCtx.waitUntil(publish(c.env, [row]));
  return c.json({ result, post: toMine(row) });
});

/** Telefon raqami faqat shu yerda, ruxsat va soatlik cheklov tekshirilgach beriladi */
api.post("/posts/:id/phone", async (c) => {
  const u = c.get("user"), id = postId(c.req.param("id")), now = nowSec(), db = c.env.DB;
  const FROM = `FROM posts p JOIN users u ON u.id = p.owner_id WHERE p.id = ?2 AND ${LISTED} AND p.expires_at > ?3 AND u.phone IS NOT NULL`;
  // Yo'lovchi raqamini boshqa yo'lovchi ko'rmaydi, haydovchi esa har doim ko'radi
  const MAY = "(p.kind <> 'pass' OR p.owner_id = ?1 OR ?4 = 'driver')";
  const [post, seen] = await db.batch([
    db.prepare(`SELECT u.phone, ${MAY} AS ok ${FROM}`).bind(u.id, id, now, u.role),
    db.prepare(`INSERT INTO phone_views (user_id, post_id, created_at) SELECT ?1, p.id, ?3 ${FROM} AND ${MAY}
      AND (SELECT count(*) FROM phone_views WHERE user_id = ?1 AND created_at > ?3 - 3600 AND post_id <> ?2) < ${LIMITS.phonesPerHour}
      ON CONFLICT (user_id, post_id) DO UPDATE SET created_at = excluded.created_at`).bind(u.id, id, now, u.role),
  ]);
  const p = post.results[0] as { phone: string; ok: number } | undefined;
  if (!p) throw new ApiError("gone", 404);
  if (!p.ok) throw new ApiError("forbidden", 403);
  if (!seen.meta.changes) throw new ApiError("rate_phone", 429);
  return c.json({ phone: p.phone });
});

api.post("/posts/:id/report", async (c) => {
  const u = c.get("user"), id = postId(c.req.param("id")), b = await body(c.req);
  if (!(REASONS as readonly string[]).includes(String(b.reason))) throw new ApiError("bad");
  const r = await c.env.DB.prepare("INSERT OR IGNORE INTO reports (post_id, reporter_id, reason, created_at) SELECT id, ?, ?, ? FROM posts WHERE id = ? AND owner_id <> ?")
    .bind(u.id, b.reason, nowSec(), id, u.id).run();
  if (!r.meta.changes) throw new ApiError("reported", 409);
  return c.json({ ok: true });
});
