import { Hono } from "hono";
import { clean, int, normPlate, showPlate } from "../shared/rules";
import { APP, type AppKey } from "../shared/texts";
import { TZ, dateOf, utcDay } from "../shared/time";
import type { Ctx } from "./api";
import { ApiError, adminIds, body, hub, nowSec, type Env } from "./env";
import { SELECT_POST, closeAllOf, publish, toMine, type Row } from "./posts";
import { FREE, maxPct, type Usage } from "./usage";
import { SELECT_USER, type UserRow } from "./users";

export const admin = new Hono<Ctx>();

// Tekshiruv serverda: ro'yxatda bo'lmagan ID hech narsa ko'rmaydi
admin.use("*", async (c, next) => {
  if (!adminIds(c.env).includes(c.get("tg").id)) throw new ApiError("forbidden", 403);
  await next();
});

/** Jurnal odam o'qiydigan bo'lsin: amal nomi ilovada tarjima qilinadi, `detail` da ID emas, nomlar turadi */
const log = (env: Env, id: number, action: string, detail = "") =>
  env.DB.prepare("INSERT INTO admin_log (admin_id, action, detail, created_at) VALUES (?, ?, ?, ?)").bind(id, action, detail.slice(0, 300), nowSec()).run();
/** Bekatlar o'zgarsa, versiya oshadi va ochiq ilovalar ro'yxatni qayta yuklaydi */
const placesChanged = async (env: Env) => {
  await env.DB.prepare("UPDATE settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'places_v'").run();
  await hub(env).placesChanged();
};
const readUsage = async (env: Env) => {
  const v = await env.DB.prepare("SELECT value FROM settings WHERE key = 'usage'").first<string>("value");
  return v ? (JSON.parse(v) as Usage) : null;
};
// Ilova maydon nomlarini camelCase kutadi
const DISTRICT = "id, name_lat AS lat, name_cyr AS cyr, sort, enabled";
const STOP = "id, district_id AS districtId, name_lat AS lat, name_cyr AS cyr, sort, hidden";
const num = (v: string) => { const n = Number(v); if (!Number.isSafeInteger(n)) throw new ApiError("bad"); return n; };

// ---------- Orinlar ----------

admin.get("/places", async (c) => {
  const [d, s, open] = await Promise.all([
    c.env.DB.prepare(`SELECT ${DISTRICT} FROM districts ORDER BY sort, id`).all().then((r) => r.results),
    c.env.DB.prepare(`SELECT ${STOP} FROM stops ORDER BY sort, id`).all().then((r) => r.results),
    c.env.DB.prepare(`SELECT stop, count(*) AS n FROM (SELECT from_stop AS stop FROM posts WHERE status <> 'closed' AND expires_at > ?1
      UNION ALL SELECT to_stop FROM posts WHERE status <> 'closed' AND expires_at > ?1) GROUP BY stop`).bind(nowSec()).all<{ stop: number; n: number }>(),
  ]);
  return c.json({ districts: d, stops: s, open: Object.fromEntries(open.results.map((x) => [x.stop, x.n])), pct: maxPct(await readUsage(c.env), nowSec()) });
});

const names = (b: Record<string, unknown>) => {
  const lat = clean(b.lat, 40), cyr = clean(b.cyr, 40);
  if (!lat || !cyr) throw new ApiError("bad");
  return { lat, cyr };
};
/** Tartib raqami: ro'yxatdagi id lar ketma-ketligi */
const order = async (env: Env, table: "districts" | "stops", ids: unknown) => {
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some((x) => !Number.isSafeInteger(x))) throw new ApiError("bad");
  await env.DB.prepare(`UPDATE ${table} SET sort = (SELECT key + 1 FROM json_each(?1) WHERE value = ${table}.id) WHERE id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(ids)).run();
};

admin.put("/districts/order", async (c) => {
  await order(c.env, "districts", (await body(c.req)).ids);
  await placesChanged(c.env);
  return c.json({ ok: true });
});
admin.patch("/districts/:id", async (c) => {
  const id = num(c.req.param("id")), b = await body(c.req);
  const set: { lat?: string; cyr?: string; enabled?: number } = "lat" in b ? names(b) : {};
  if (typeof b.enabled === "boolean") set.enabled = b.enabled ? 1 : 0;
  if (!Object.keys(set).length) throw new ApiError("bad");
  const d = await c.env.DB.prepare("UPDATE districts SET name_lat = coalesce(?, name_lat), name_cyr = coalesce(?, name_cyr), enabled = coalesce(?, enabled) WHERE id = ? RETURNING name_lat AS lat")
    .bind(set.lat ?? null, set.cyr ?? null, set.enabled ?? null, id).first<{ lat: string }>();
  if (d) await log(c.env, c.get("tg").id, set.enabled === undefined ? "district_edit" : set.enabled ? "district_on" : "district_off", d.lat);
  await placesChanged(c.env);
  return c.json({ ok: true });
});
const districtName = async (env: Env, id: number) => (await env.DB.prepare("SELECT name_lat AS n FROM districts WHERE id = ?").bind(id).first<string>("n")) ?? "?";
admin.post("/stops", async (c) => {
  const b = await body(c.req), n = names(b), d = int(b.district);
  const s = d && await c.env.DB.prepare(`INSERT INTO stops (district_id, name_lat, name_cyr, sort)
    SELECT ?1, ?2, ?3, (SELECT coalesce(max(sort), 0) + 1 FROM stops WHERE district_id = ?1) WHERE EXISTS (SELECT 1 FROM districts WHERE id = ?1)
    RETURNING ${STOP}`).bind(d, n.lat, n.cyr).first<{ id: number }>();
  if (!s) throw new ApiError("bad");
  await log(c.env, c.get("tg").id, "stop_new", `${await districtName(c.env, d!)}, ${n.lat}`);
  await placesChanged(c.env);
  return c.json(s);
});
admin.put("/stops/order", async (c) => {
  await order(c.env, "stops", (await body(c.req)).ids);
  await placesChanged(c.env);
  return c.json({ ok: true });
});
admin.patch("/stops/:id", async (c) => {
  const id = num(c.req.param("id")), b = await body(c.req);
  const set: { lat?: string; cyr?: string; hidden?: number } = "lat" in b ? names(b) : {};
  if (typeof b.hidden === "boolean") set.hidden = b.hidden ? 1 : 0;
  if (!Object.keys(set).length) throw new ApiError("bad");
  const s = await c.env.DB.prepare("UPDATE stops SET name_lat = coalesce(?, name_lat), name_cyr = coalesce(?, name_cyr), hidden = coalesce(?, hidden) WHERE id = ? RETURNING name_lat AS lat, district_id AS d")
    .bind(set.lat ?? null, set.cyr ?? null, set.hidden ?? null, id).first<{ lat: string; d: number }>();
  if (s) await log(c.env, c.get("tg").id, set.hidden === undefined ? "stop_edit" : set.hidden ? "stop_off" : "stop_on", `${await districtName(c.env, s.d)}, ${s.lat}`);
  await placesChanged(c.env);
  return c.json({ ok: true });
});

// ---------- Ko'rsatkichlar, e'lonlar, shikoyatlar ----------

admin.get("/stats", async (c) => {
  const now = nowSec(), start = Date.parse(`${dateOf(now)}T00:00:00Z`) / 1000 - TZ;
  const r = await c.env.DB.prepare(`SELECT
    (SELECT count(*) FROM posts WHERE id > (SELECT coalesce(max(id), 0) - 3000 FROM posts) AND created_at >= ?1) AS today,
    (SELECT count(*) FROM posts WHERE id > (SELECT coalesce(max(id), 0) - 3000 FROM posts) AND created_at >= ?1 AND kind <> 'pass' AND seats_free = 0) AS filled,
    (SELECT count(DISTINCT owner_id) FROM posts WHERE status <> 'closed' AND kind <> 'pass' AND expires_at > ?2) AS drivers,
    (SELECT count(*) FROM users WHERE phone IS NOT NULL) AS users,
    (SELECT count(*) FROM reports WHERE done = 0) AS reports,
    (SELECT count(*) FROM groups WHERE status = 'pending') AS pending,
    coalesce((SELECT value FROM counters WHERE day = ?3 AND name = 'bot'), 0) AS bot`).bind(start, now, utcDay(now)).first();
  const usage = await readUsage(c.env);
  return c.json({ ...r, usage: usage?.day === utcDay(now) ? usage : null, free: FREE, pct: maxPct(usage, now) });
});

admin.get("/posts", async (c) => {
  const r = await c.env.DB.prepare(`${SELECT_POST} WHERE p.status <> 'closed' AND p.expires_at > ? ORDER BY p.id DESC LIMIT 200`).bind(nowSec()).all<Row>();
  return c.json(r.results.map((x) => ({ ...toMine(x), owner: x.owner_id })));
});

admin.get("/reports", async (c) => {
  const r = await c.env.DB.prepare(`SELECT r.post_id AS post, r.reason, r.created_at AS at, r.reporter_id AS reporter, p.owner_id AS owner, u.name, u.phone, v.plate,
      EXISTS (SELECT 1 FROM blocks WHERE value = 'tg:' || u.id) AS blocked, (SELECT count(*) FROM reports x JOIN posts y ON y.id = x.post_id WHERE y.owner_id = p.owner_id) AS total
    FROM reports r JOIN posts p ON p.id = r.post_id JOIN users u ON u.id = p.owner_id LEFT JOIN vehicles v ON v.user_id = u.id
    WHERE r.done = 0 ORDER BY r.created_at DESC LIMIT 100`).all();
  return c.json(r.results);
});
admin.post("/reports/done", async (c) => {
  const b = await body(c.req), post = int(b.post), reporter = int(b.reporter);
  if (!post || !reporter) throw new ApiError("bad");
  const r = await c.env.DB.prepare(`UPDATE reports SET done = 1 WHERE post_id = ? AND reporter_id = ? AND done = 0
    RETURNING reason, (SELECT u.name FROM posts p JOIN users u ON u.id = p.owner_id WHERE p.id = post_id) AS name`).bind(post, reporter).first<{ reason: string; name: string | null }>();
  if (r) await log(c.env, c.get("tg").id, "report", `${APP[`r_${r.reason}` as AppKey]}, ${r.name ?? "?"}`);
  return c.json({ ok: true });
});

// ---------- Foydalanuvchilar ----------

admin.get("/users", async (c) => {
  const q = clean(c.req.query("q"), 30), digits = q.replace(/\D/g, ""), plate = normPlate(q);
  if (!plate && digits.length < 4) throw new ApiError("bad");
  const r = await c.env.DB.prepare(`${SELECT_USER} WHERE ${plate ? "v.plate = ?1" : "u.phone LIKE '%' || ?1 OR u.id = CAST(?1 AS INTEGER)"} LIMIT 20`).bind(plate ?? digits).all<UserRow>();
  const ids = r.results.map((u) => u.id);
  const n = await c.env.DB.prepare(`SELECT owner_id AS id, sum(status <> 'closed') AS open, (SELECT count(*) FROM reports r JOIN posts y ON y.id = r.post_id WHERE y.owner_id = p.owner_id) AS reports
    FROM posts p WHERE owner_id IN (SELECT value FROM json_each(?)) GROUP BY owner_id`).bind(JSON.stringify(ids)).all<{ id: number; open: number; reports: number }>();
  const by = new Map(n.results.map((x) => [x.id, x]));
  return c.json(r.results.map((u) => ({ id: u.id, name: u.name, phone: u.phone, role: u.role, plate: u.plate, brand: u.brand, blocked: !!u.blocked, open: by.get(u.id)?.open ?? 0, reports: by.get(u.id)?.reports ?? 0 })));
});

admin.post("/users/:id/block", async (c) => {
  const id = num(c.req.param("id")), on = (await body(c.req)).on === true, me = c.get("tg").id;
  if (on && adminIds(c.env).includes(id)) throw new ApiError("forbidden", 403);
  const u = await c.env.DB.prepare("SELECT u.phone, u.name, v.plate FROM users u LEFT JOIN vehicles v ON v.user_id = u.id WHERE u.id = ?").bind(id).first<{ phone: string | null; name: string; plate: string | null }>();
  // Blok Telegram ID va telefon raqamiga birga qo'yiladi
  const values = JSON.stringify([`tg:${id}`, ...(u?.phone ? [`ph:${u.phone}`] : [])]);
  if (on) {
    await c.env.DB.prepare("INSERT OR IGNORE INTO blocks (value, admin_id, created_at) SELECT value, ?, ? FROM json_each(?)").bind(me, nowSec(), values).run();
    await publish(c.env, await closeAllOf(c.env, id, "blocked"));
    await hub(c.env).kickOut(id);
  } else await c.env.DB.prepare("DELETE FROM blocks WHERE value IN (SELECT value FROM json_each(?))").bind(values).run();
  await log(c.env, me, on ? "block" : "unblock", [u?.name || `ID ${id}`, u?.plate && showPlate(u.plate)].filter(Boolean).join(", "));
  return c.json({ ok: true });
});

// ---------- Guruhlar ----------

admin.get("/groups", async (c) => {
  const [g, r] = await c.env.DB.batch<{ chatId: number; fromDistrict: number; toDistrict: number }>([
    c.env.DB.prepare("SELECT chat_id AS chatId, title, status, alphabet, created_at AS createdAt FROM groups ORDER BY created_at DESC"),
    c.env.DB.prepare("SELECT chat_id AS chatId, from_district AS fromDistrict, to_district AS toDistrict FROM group_routes"),
  ]).then((x) => x.map((y) => y.results));
  // Guruh ID si katta manfiy son, lekin JS butun son chegarasidan oshmaydi
  return c.json(g.map((x) => ({ ...x, routes: r.filter((y) => y.chatId === x.chatId).map((y) => ({ from: y.fromDistrict, to: y.toDistrict })) })));
});
admin.patch("/groups/:id", async (c) => {
  const id = num(c.req.param("id")), b = await body(c.req);
  const set: { status?: string; alphabet?: string } = {};
  if (b.status === "active" || b.status === "off") set.status = b.status;
  if (b.alphabet === "lat" || b.alphabet === "cyr") set.alphabet = b.alphabet;
  if (!Object.keys(set).length) throw new ApiError("bad");
  const g = await c.env.DB.prepare("UPDATE groups SET status = coalesce(?, status), alphabet = coalesce(?, alphabet) WHERE chat_id = ? AND status <> 'removed' RETURNING title")
    .bind(set.status ?? null, set.alphabet ?? null, id).first<{ title: string }>();
  if (g) await log(c.env, c.get("tg").id, `group_${set.status ?? "edit"}`, g.title);
  return c.json({ ok: true });
});
admin.post("/groups/:id/routes", async (c) => {
  const id = num(c.req.param("id")), b = await body(c.req), from = int(b.from), to = int(b.to);
  if (!from || !to) throw new ApiError("bad");
  if (b.on === false) await c.env.DB.prepare("DELETE FROM group_routes WHERE chat_id = ? AND from_district = ? AND to_district = ?").bind(id, from, to).run();
  else {
    const add = c.env.DB.prepare("INSERT OR IGNORE INTO group_routes (chat_id, from_district, to_district) VALUES (?, ?, ?)");
    await c.env.DB.batch([add.bind(id, from, to), ...(b.both === true && from !== to ? [add.bind(id, to, from)] : [])]);
  }
  await log(c.env, c.get("tg").id, b.on === false ? "route_off" : "route_on", `${await districtName(c.env, from)} → ${await districtName(c.env, to)}`);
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
  await c.env.DB.batch([c.env.DB.prepare(up).bind(String(d), "duration"), c.env.DB.prepare(up).bind(String(w), "warn")]);
  await log(c.env, c.get("tg").id, "settings", `${d} / ${w} min`);
  return c.json({ ok: true });
});
admin.get("/log", async (c) => c.json((await c.env.DB.prepare("SELECT id, admin_id AS adminId, action, detail, created_at AS createdAt FROM admin_log ORDER BY id DESC LIMIT 100").all()).results));

/** Nukusdan ochib, baza va Durable Object hududini solishtirish uchun (ms) */
admin.get("/latency", async (c) => {
  const time = async (f: () => Promise<unknown>) => {
    const out: number[] = [];
    for (let i = 0; i < 5; i++) { const t = Date.now(); await f(); out.push(Date.now() - t); }
    return out.sort((a, b) => a - b)[2];
  };
  return c.json({ colo: (c.req.raw.cf as { colo?: string } | undefined)?.colo ?? null, d1: await time(() => c.env.DB.prepare("SELECT 1").first()), hub: await time(async () => hub(c.env).online([])), hint: c.env.DO_HINT });
});
