import { Hono, type Context } from "hono";
import { LIMITS, clean, int, normPlate, showPlate } from "../shared/rules";
import { APP, type AppKey } from "../shared/texts";
import { TZ, dateOf, utcDay } from "../shared/time";
import type { Ctx } from "./api";
import { ApiError, adminIds, body, errText, hub, nowSec, type Env } from "./env";
import { SELECT_POST, closeWith, publish, toMine, type Row } from "./posts";
import { FREE, maxPct, type Usage } from "./usage";
import { ACCUSED, SELECT_USER, type UserRow } from "./users";

export const admin = new Hono<Ctx>();

// Tekshiruv serverda: ro'yxatda bo'lmagan ID hech narsa ko'rmaydi
admin.use("*", async (c, next) => {
  const { id, at } = c.get("tg");
  if (!adminIds(c.env).includes(id)) throw new ApiError("forbidden", 403);
  // Bu yerda begona raqamlar bor: sessiya qisqaroq. Ilova «sessiya eskirgan» ekranini ochadi, qayta kirish kifoya
  if (nowSec() - at > LIMITS.adminAge) throw new ApiError("auth", 401);
  await next();
});

/** Jurnal yozuvi, o'zgarishning o'zi bilan bitta tranzaksiyada. `user`: amal kim haqida; ismi ko'rsatishda olinadi, jurnalda saqlanmaydi */
const log = (env: Env, id: number, action: string, detail = "", user: number | null = null) =>
  env.DB.prepare("INSERT INTO admin_log (admin_id, action, detail, user_id, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, action, detail.slice(0, 300), user, nowSec());
/** Bekat yoki tumanning o'zgarishi, jurnali va versiyasi birga yoziladi, keyin ochiq ilovalar ro'yxatni qayta yuklaydi */
const changePlaces = async (c: Context<Ctx>, ...write: D1PreparedStatement[]) => {
  const res = await c.env.DB.batch([...write, c.env.DB.prepare("UPDATE settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'places_v'")]);
  c.executionCtx.waitUntil(hub(c.env).placesChanged().catch((e) => console.error("places", errText(e))));
  return res;
};
const usageRow = (env: Env) => env.DB.prepare("SELECT value FROM settings WHERE key = 'usage'");
const toUsage = (r: D1Result): Usage | null => { const x = r.results[0] as { value: string } | undefined; return x ? JSON.parse(x.value) : null; };
// Ilova maydon nomlarini camelCase kutadi
const DISTRICT = "id, name_lat AS lat, name_cyr AS cyr, sort, enabled";
const STOP = "id, district_id AS districtId, name_lat AS lat, name_cyr AS cyr, sort, hidden";
const num = (v: string) => { if (!/^[1-9]\d{0,14}$/.test(v)) throw new ApiError("bad"); return Number(v); };
const LOG = "INSERT INTO admin_log (admin_id, action, created_at, detail)";

// ---------- Orinlar ----------

admin.get("/places", async (c) => {
  const [d, s, open, us] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT ${DISTRICT} FROM districts ORDER BY sort, id`),
    c.env.DB.prepare(`SELECT ${STOP} FROM stops ORDER BY sort, id`),
    c.env.DB.prepare(`SELECT stop, count(*) AS n FROM (SELECT from_stop AS stop FROM posts WHERE status <> 'closed' AND expires_at > ?1
      UNION ALL SELECT to_stop FROM posts WHERE status <> 'closed' AND expires_at > ?1) GROUP BY stop`).bind(nowSec()),
    usageRow(c.env),
  ]);
  return c.json({ districts: d.results, stops: s.results, open: Object.fromEntries((open.results as { stop: number; n: number }[]).map((x) => [x.stop, x.n])), pct: maxPct(toUsage(us), nowSec()) });
});

const names = (b: Record<string, unknown>) => {
  const lat = clean(b.lat, 40), cyr = clean(b.cyr, 40);
  if (!lat || !cyr) throw new ApiError("bad");
  return { lat, cyr };
};
/** Tartib raqami: ro'yxatdagi id lar ketma-ketligi */
const order = (env: Env, table: "districts" | "stops", ids: unknown) => {
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some((x) => !Number.isSafeInteger(x))) throw new ApiError("bad");
  return env.DB.prepare(`UPDATE ${table} SET sort = j.key + 1 FROM json_each(?1) j WHERE ${table}.id = j.value AND ${table}.sort <> j.key + 1`).bind(JSON.stringify(ids));
};

admin.put("/districts/order", async (c) => {
  await changePlaces(c, order(c.env, "districts", (await body(c.req)).ids));
  return c.json({ ok: true });
});
admin.patch("/districts/:id", async (c) => {
  const id = num(c.req.param("id")), b = await body(c.req);
  const set: { lat?: string; cyr?: string; enabled?: number } = "lat" in b ? names(b) : {};
  if (typeof b.enabled === "boolean") set.enabled = b.enabled ? 1 : 0;
  if (!Object.keys(set).length) throw new ApiError("bad");
  await changePlaces(c,
    c.env.DB.prepare("UPDATE districts SET name_lat = coalesce(?, name_lat), name_cyr = coalesce(?, name_cyr), enabled = coalesce(?, enabled) WHERE id = ?")
      .bind(set.lat ?? null, set.cyr ?? null, set.enabled ?? null, id),
    c.env.DB.prepare(`${LOG} SELECT ?, ?, ?, name_lat FROM districts WHERE id = ?`)
      .bind(c.get("tg").id, set.enabled === undefined ? "district_edit" : set.enabled ? "district_on" : "district_off", nowSec(), id));
  return c.json({ ok: true });
});
admin.post("/stops", async (c) => {
  const b = await body(c.req), n = names(b), d = int(b.district) ?? 0;
  // Javob yo'qolib, tugma qayta bosilsa, ikkinchi nusxa chiqmaydi: bor bekatning o'zi qaytadi
  const NEW = "FROM districts d WHERE d.id = ?1 AND NOT EXISTS (SELECT 1 FROM stops WHERE district_id = ?1 AND name_lat = ?2)";
  const [, , s] = await changePlaces(c,
    c.env.DB.prepare(`${LOG} SELECT ?3, 'stop_new', ?4, d.name_lat || ', ' || ?2 ${NEW}`).bind(d, n.lat, c.get("tg").id, nowSec()),
    c.env.DB.prepare(`INSERT INTO stops (district_id, name_lat, name_cyr, sort) SELECT ?1, ?2, ?3, (SELECT coalesce(max(sort), 0) + 1 FROM stops WHERE district_id = ?1) ${NEW}`).bind(d, n.lat, n.cyr),
    c.env.DB.prepare(`SELECT ${STOP} FROM stops WHERE district_id = ? AND name_lat = ?`).bind(d, n.lat));
  if (!s.results.length) throw new ApiError("bad");
  return c.json(s.results[0]);
});
admin.put("/stops/order", async (c) => {
  await changePlaces(c, order(c.env, "stops", (await body(c.req)).ids));
  return c.json({ ok: true });
});
admin.patch("/stops/:id", async (c) => {
  const id = num(c.req.param("id")), b = await body(c.req);
  const set: { lat?: string; cyr?: string; hidden?: number } = "lat" in b ? names(b) : {};
  if (typeof b.hidden === "boolean") set.hidden = b.hidden ? 1 : 0;
  if (!Object.keys(set).length) throw new ApiError("bad");
  await changePlaces(c,
    c.env.DB.prepare("UPDATE stops SET name_lat = coalesce(?, name_lat), name_cyr = coalesce(?, name_cyr), hidden = coalesce(?, hidden) WHERE id = ?")
      .bind(set.lat ?? null, set.cyr ?? null, set.hidden ?? null, id),
    c.env.DB.prepare(`${LOG} SELECT ?, ?, ?, d.name_lat || ', ' || s.name_lat FROM stops s JOIN districts d ON d.id = s.district_id WHERE s.id = ?`)
      .bind(c.get("tg").id, set.hidden === undefined ? "stop_edit" : set.hidden ? "stop_off" : "stop_on", nowSec(), id));
  return c.json({ ok: true });
});

// ---------- Ko'rsatkichlar, e'lonlar, shikoyatlar ----------

admin.get("/stats", async (c) => {
  const now = nowSec(), start = Date.parse(`${dateOf(now)}T00:00:00Z`) / 1000 - TZ;
  const [r, us] = await c.env.DB.batch([c.env.DB.prepare(`SELECT count(*) AS today, coalesce(sum(kind <> 'pass' AND seats_free = 0), 0) AS filled,
    (SELECT count(DISTINCT owner_id) FROM posts WHERE status <> 'closed' AND kind <> 'pass' AND expires_at > ?2) AS drivers,
    (SELECT count(*) FROM users WHERE phone IS NOT NULL) AS users,
    (SELECT count(*) FROM reports WHERE done = 0) AS reports,
    coalesce((SELECT value FROM counters WHERE day = ?3 AND name = 'bot'), 0) AS bot
    FROM posts WHERE id > (SELECT coalesce(max(id), 0) - 3000 FROM posts) AND created_at >= ?1`).bind(start, now, utcDay(now)), usageRow(c.env)]);
  const usage = toUsage(us);
  return c.json({ ...(r.results[0] as object), usage: usage?.day === utcDay(now) ? usage : null, free: FREE, pct: maxPct(usage, now) });
});

admin.get("/posts", async (c) => {
  // `+`: tartib uchun id bo'yicha yurilsa, yopiq e'lonlar tarixi to'liq o'qiladi; ochiqlar indeksi bilan faqat keraklisi
  const r = await c.env.DB.prepare(`${SELECT_POST} WHERE p.status <> 'closed' AND p.expires_at > ? ORDER BY +p.id DESC LIMIT 200`).bind(nowSec()).all<Row>();
  return c.json(r.results.map((x) => ({ ...toMine(x), owner: x.owner_id })));
});

admin.get("/reports", async (c) => {
  // Har shikoyatchi bir marta sanaladi. Jadval bir marta o'qiladi: ayblangan odamning butun tarixi emas
  const r = await c.env.DB.prepare(`WITH n AS MATERIALIZED (SELECT y.owner_id AS id, count(DISTINCT x.reporter_id) AS total FROM reports x JOIN posts y ON y.id = x.post_id GROUP BY y.owner_id)
    SELECT r.post_id AS post, r.reason, r.created_at AS at, r.reporter_id AS reporter, p.owner_id AS owner, u.name, u.phone, v.plate,
      EXISTS (SELECT 1 FROM blocks WHERE value = 'tg:' || u.id) AS blocked, n.total
    FROM reports r JOIN posts p ON p.id = r.post_id JOIN users u ON u.id = p.owner_id JOIN n ON n.id = u.id LEFT JOIN vehicles v ON v.user_id = u.id
    WHERE r.done = 0 ORDER BY r.created_at DESC LIMIT 100`).all();
  return c.json(r.results);
});
admin.post("/reports/done", async (c) => {
  const b = await body(c.req), post = int(b.post), reporter = int(b.reporter);
  if (!post || !reporter) throw new ApiError("bad");
  const [r] = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE reports SET done = 1 WHERE post_id = ? AND reporter_id = ? AND done = 0
      RETURNING reason, (SELECT owner_id FROM posts WHERE id = post_id) AS owner`).bind(post, reporter),
    // O'chirilgan hisobning raqami faqat shikoyat ko'rilguncha kerak
    c.env.DB.prepare(`UPDATE users SET phone_kept = NULL WHERE id = (SELECT owner_id FROM posts WHERE id = ?) AND phone_kept IS NOT NULL AND NOT ${ACCUSED}`).bind(post),
  ]);
  const x = r.results[0] as { reason: string; owner: number } | undefined;
  if (x) await log(c.env, c.get("tg").id, "report", APP[`r_${x.reason}` as AppKey], x.owner).run();
  return c.json({ ok: true });
});

// ---------- Foydalanuvchilar ----------

const findUsers = async (c: Context<Ctx>, text: unknown) => {
  const q = clean(text, 30), digits = q.replace(/\D/g, ""), plate = normPlate(q);
  if (!plate && digits.length < 4) throw new ApiError("bad");
  const r = await c.env.DB.prepare(`${SELECT_USER} WHERE ${plate ? "v.plate = ?1" : "u.phone LIKE '%' || ?1 OR u.id = CAST(?1 AS INTEGER)"} LIMIT 20`).bind(plate ?? digits).all<UserRow>();
  const ids = r.results.map((u) => u.id);
  const n = await c.env.DB.prepare(`SELECT owner_id AS id, sum(status <> 'closed') AS open, (SELECT count(DISTINCT r.reporter_id) FROM reports r JOIN posts y ON y.id = r.post_id WHERE y.owner_id = p.owner_id) AS reports
    FROM posts p WHERE owner_id IN (SELECT value FROM json_each(?)) GROUP BY owner_id`).bind(JSON.stringify(ids)).all<{ id: number; open: number; reports: number }>();
  // Kimning raqami ko'rilgani jurnalda qoladi
  if (ids.length) await log(c.env, c.get("tg").id, "search", ids.map((id) => `ID ${id}`).join(", ")).run();
  const by = new Map(n.results.map((x) => [x.id, x]));
  return c.json(r.results.map((u) => ({ id: u.id, name: u.name, phone: u.phone, role: u.role, plate: u.plate, brand: u.brand, blocked: !!u.blocked, open: by.get(u.id)?.open ?? 0, reports: by.get(u.id)?.reports ?? 0 })));
};
// Raqam manzilda ketsa, server jurnallarida qoladi. GET faqat ochiq turgan eski ilova uchun
admin.post("/users/find", async (c) => findUsers(c, (await body(c.req)).q));
admin.get("/users", (c) => findUsers(c, c.req.query("q")));

admin.post("/users/:id/block", async (c) => {
  const id = num(c.req.param("id")), on = (await body(c.req)).on === true, me = c.get("tg").id;
  // `other`: hisobini o'chirgan odamning raqami shu orada boshqa akkauntga ulangan bo'lsa
  const u = await c.env.DB.prepare("SELECT u.phone, u.phone_kept AS kept, o.id AS other FROM users u LEFT JOIN users o ON o.phone = u.phone_kept AND o.id <> u.id WHERE u.id = ?")
    .bind(id).first<{ phone: string | null; kept: string | null; other: number | null }>();
  if (on && adminIds(c.env).some((x) => x === id || x === u?.other)) throw new ApiError("forbidden", 403);
  // Blok Telegram ID va telefon raqamiga birga qo'yiladi
  const values = JSON.stringify([`tg:${id}`, ...[u?.phone, u?.kept].flatMap((p) => (p ? [`ph:${p}`] : []))]);
  if (on) {
    // Blok va e'lonlarning yopilishi bitta tranzaksiyada: oraliqda yangi e'lon chiqib qolmaydi
    const { rows } = await closeWith(c.env, id, "blocked", [
      c.env.DB.prepare("INSERT OR IGNORE INTO blocks (value, admin_id, created_at) SELECT value, ?, ? FROM json_each(?)").bind(me, nowSec(), values),
      log(c.env, me, "block", "", id),
    ]);
    if (u?.other) rows.push(...(await closeWith(c.env, u.other, "blocked", [])).rows);
    await publish(c.env, rows);
    for (const x of [id, u?.other]) if (x) await hub(c.env).kickOut(x);
  } else await c.env.DB.batch([c.env.DB.prepare("DELETE FROM blocks WHERE value IN (SELECT value FROM json_each(?))").bind(values), log(c.env, me, "unblock", "", id)]);
  return c.json({ ok: true });
});

/** Raqam boshqa odamga o'tgan yoki hisob o'chirilgan bo'lsa, qidiruv topmaydi: har yozuv shu yerdan alohida yechiladi */
admin.get("/blocks", async (c) => c.json((await c.env.DB.prepare(`SELECT b.value, b.created_at AS at, coalesce(u.name, h.name, '') AS name FROM blocks b
  LEFT JOIN users u ON u.id = iif(b.value LIKE 'tg:%', CAST(substr(b.value, 4) AS INTEGER), NULL)
  LEFT JOIN users h ON h.phone = iif(b.value LIKE 'ph:%', substr(b.value, 4), NULL) ORDER BY b.created_at DESC, b.value DESC LIMIT 200`).all()).results));
admin.post("/blocks/remove", async (c) => {
  const { value } = await body(c.req);
  if (typeof value !== "string" || !/^(tg:|ph:\+)\d{1,15}$/.test(value)) throw new ApiError("bad");
  const tg = value.startsWith("tg:");
  await c.env.DB.batch([c.env.DB.prepare("DELETE FROM blocks WHERE value = ?").bind(value), log(c.env, c.get("tg").id, "unblock", tg ? "" : `…${value.slice(-4)}`, tg ? Number(value.slice(3)) : null)]);
  return c.json({ ok: true });
});

// ---------- Sozlamalar, jurnal ----------

admin.get("/settings", async (c) => {
  const r = await c.env.DB.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
  const v = Object.fromEntries(r.results.map((x) => [x.key, x.value]));
  return c.json({ duration: Number(v.duration), warn: Number(v.warn) });
});
admin.put("/settings", async (c) => {
  const b = await body(c.req), d = int(b.duration), w = int(b.warn);
  if (!d || !w || d < 2 || d > 720 || w < 1 || w >= d) throw new ApiError("bad");
  const up = "UPDATE settings SET value = ? WHERE key = ?";
  await c.env.DB.batch([c.env.DB.prepare(up).bind(String(d), "duration"), c.env.DB.prepare(up).bind(String(w), "warn"), log(c.env, c.get("tg").id, "settings", `${d} / ${w} min`)]);
  return c.json({ ok: true });
});
admin.get("/log", async (c) => {
  const r = await c.env.DB.prepare(`SELECT l.id, l.admin_id AS adminId, l.action, l.detail, l.created_at AS createdAt, l.user_id AS user, u.name, v.plate FROM admin_log l
    LEFT JOIN users u ON u.id = l.user_id LEFT JOIN vehicles v ON v.user_id = l.user_id ORDER BY l.id DESC LIMIT 100`)
    .all<{ id: number; adminId: number; action: string; detail: string; createdAt: number; user: number | null; name: string | null; plate: string | null }>();
  return c.json(r.results.map(({ user, name, plate, ...x }) => ({ ...x, detail: [x.detail, user && (name || `ID ${user}`), plate && showPlate(plate)].filter(Boolean).join(", ") })));
});

/** Nukusdan ochib, baza va Durable Object hududini solishtirish uchun (ms) */
admin.get("/latency", async (c) => {
  const time = async (f: () => Promise<unknown>) => {
    const out: number[] = [];
    for (let i = 0; i < 5; i++) { const t = Date.now(); await f(); out.push(Date.now() - t); }
    return out.sort((a, b) => a - b)[2];
  };
  return c.json({ colo: (c.req.raw.cf as { colo?: string } | undefined)?.colo ?? null, d1: await time(() => c.env.DB.prepare("SELECT 1").first()), hub: await time(async () => hub(c.env).online([])), hint: c.env.DO_HINT });
});
