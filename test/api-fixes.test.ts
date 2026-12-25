// Cheklovlar, poygalar, admin bo'limi va migratsiya: foydalanuvchi xato qilsa ham, ataylab qilsa ham xizmat ishlayveradi
import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS, clean } from "../shared/rules";
import { tr } from "../shared/texts";
import { verifyInitData } from "../worker/auth";
import { cleanup } from "../worker/cron";
import { adminIds, errText, isLimitError, nowSec } from "../worker/env";
import { applyOp, createPost, opsDay, parseNewPost } from "../worker/posts";
import { ADMIN, admin, api, boot, clock, contact, drain, driver, initData, live, need, op, passenger, phoneOf, press, request, resetCalm, stops, taxi, telegram } from "./helpers";

beforeEach(async () => { await admin(); await stops(); });
const DAY = 86400;
const sql = (q: string, ...b: unknown[]) => env.DB.prepare(q).bind(...b);
const one = <T = number>(q: string, ...b: unknown[]) => sql(q, ...b).first<Record<string, T>>().then((r) => r && Object.values(r)[0]);
const raw = async (id: number, method: string, path: string, body?: BodyInit, opt: { at?: number; over?: Record<string, unknown> } = {}) => {
  const res = await request(new Request(`https://x/api${path}`, { method, headers: { authorization: `tma ${await initData(id, { at: opt.at })}` }, body }), opt.over);
  return { status: res.status, data: await res.json() as any };
};
/** Bazaga yoziladigan birinchi `batch` dan oldin boshqa so'rov tugaydi. `skip`: o'tkazib yuboriladigan batch lar */
const meanwhile = (f: () => Promise<unknown>) => {
  let done = false;
  return { DB: { prepare: (q: string) => env.DB.prepare(q), batch: async (l: D1PreparedStatement[]) => { if (!done) { done = true; await f(); } return env.DB.batch(l); } } };
};

describe("amallar cheklovi", () => {
  it("uzun tarixli e'londa rad etilgan ham, o'tgan amal ham bir necha qator o'qiydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    await sql("WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 1200) INSERT INTO post_events SELECT ?, 'old-' || i, 1, 'take', 1 FROM c", post.id).run();
    let read = 0, written = 0;
    const DB = { prepare: (q: string) => env.DB.prepare(q), batch: async (l: D1PreparedStatement[]) => { const r = await env.DB.batch(l); for (const x of r) { read += x.meta.rows_read; written += x.meta.rows_written; } return r; } } as unknown as D1Database;
    expect((await applyOp({ ...env, DB }, 1, post.id, "take", "key-first")).result).toBe("ok");
    console.log("amal: o'qidi", read, "yozdi", written); expect(read).toBeLessThan(40); expect(written).toBeLessThanOrEqual(7);
    await sql("UPDATE posts SET ops_n = 20 WHERE id = ?", post.id).run(); read = written = 0;
    expect((await applyOp({ ...env, DB }, 1, post.id, "take", "key-second")).result).toBe("rate");
    console.log("rad: o'qidi", read); expect(read).toBeLessThan(40); expect(written).toBe(0);
  });
  it("daqiqa o'tsa yana ishlaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data, now = nowSec();
    await sql("UPDATE posts SET ops_n = 20, ops_at = ? WHERE id = ?", now, post.id).run();
    expect((await applyOp(env, 1, post.id, "take", "minute-1", now + 59)).result).toBe("rate");
    expect((await applyOp(env, 1, post.id, "take", "minute-2", now + 60)).result).toBe("ok");
    expect(await one("SELECT ops_n FROM posts WHERE id = ?", post.id)).toBe(1);
  });
  it("kunlik chegara: hamma e'loni va profil bo'yicha birga, ertasiga noldan", async () => {
    await driver(1); const { post } = (await taxi(1)).data, now = nowSec();
    const before = (await one("SELECT ops_n FROM users WHERE id = 1"))!, key = crypto.randomUUID();
    await op(1, post.id, "take", key); await op(1, post.id, "take", key); // takroriy kalit sanalmaydi
    expect(await one("SELECT ops_n FROM users WHERE id = 1")).toBe(before + 1);
    await sql("UPDATE users SET ops_n = ? WHERE id = 1", LIMITS.changesPerDay - 1).run();
    expect((await op(1, post.id, "take")).data.result).toBe("ok");
    expect(await op(1, post.id, "take")).toMatchObject({ status: 429, data: { e: "rate_day" } });
    expect(await api(1, "PATCH", "/me", { name: "X" })).toMatchObject({ status: 429, data: { e: "rate_day" } });
    await sql("UPDATE posts SET expires_at = expires_at + 172800").run();
    expect((await applyOp(env, 1, post.id, "take", "tomorrow", now + DAY)).result).toBe("ok");
    expect(await one("SELECT ops_day FROM users WHERE id = 1")).toBe(opsDay(now + DAY));
  });
  it("ikkala chegarada ham e'lonni yopish, yangisini berish va hisobni o'chirish mumkin", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    const full = () => env.DB.batch([sql("UPDATE posts SET ops_n = 20, ops_at = ?", nowSec()), sql("UPDATE users SET ops_n = 9999, ops_day = ? WHERE id = 1", opsDay(nowSec()))]);
    await full(); expect((await op(1, post.id, "depart")).data).toMatchObject({ result: "ok", post: { status: "closed" } });
    const b = (await taxi(1)).data.post; await full(); expect((await op(1, b.id, "close")).data.result).toBe("ok");
    expect((await api(1, "DELETE", "/me")).status).toBe(200);
  });
  it("bot tugmasi ham sababini aytadi, so'rov tugmalari joyida qoladi", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    await sql("UPDATE posts SET ops_n = 20, ops_at = ?", nowSec()).run();
    await press(1, `take:${post.id}:1`); expect(telegram.of("answerCallbackQuery").at(-1)!.body.text).toContain("Júdá kóp");
    await press(1, `extend:${post.id}:${post.exp}`); expect(telegram.of("editMessageReplyMarkup")).toHaveLength(0);
  });
  it("bekatlar daqiqasiga 10 martadan ko'p yuklanmaydi, profil esa keladi", async () => {
    await passenger(2); resetCalm();
    for (let i = 0; i < 10; i++) expect((await boot(2)).places).not.toBeNull();
    expect(await boot(2)).toMatchObject({ places: null, me: { phone: phoneOf(2) } });
    expect((await boot(3)).places).not.toBeNull();
  });
});

describe("noto'g'ri so'rovlar", () => {
  it("boshqa turdagi maydon va g'alati ID: 400, adminga xabar ketmaydi", async () => {
    await driver(1); const odd = JSON.stringify({ toString: 1 });
    for (const [m, p, b] of [["POST", "/posts/1/report", `{"reason":${odd}}`], ["POST", "/posts/0xabc/report", '{"reason":"fake"}'], ["GET", "/posts/1e1", undefined], ["POST", "/posts/%201/phone", undefined],
      ["PUT", "/vehicle", `{"type":${odd},"brand":"a","color":"b","plate":"95A001BC","seats":4}`], ["PUT", "/vehicle", `{"type":"sedan","brand":"a","color":"b","plate":${odd},"seats":4}`]] as const)
      expect([p, (await raw(1, m, p, b)).status]).toEqual([p, 400]);
    expect((await raw(ADMIN, "PATCH", "/admin/stops/0x1", '{"hidden":true}')).status).toBe(400);
    await drain(); expect(telegram.of("sendMessage", ADMIN)).toHaveLength(0);
  });
  it("bir xil xato turli ID bilan kelsa, adminga bitta xabar", async () => {
    await driver(1);
    const DB = { prepare: (q: string) => env.DB.prepare(q), batch: async () => { throw new Error("yiqildi"); } };
    for (const id of [11, 12, 13]) expect((await raw(1, "POST", `/posts/${id}/phone`, undefined, { over: { DB } })).status).toBe(500);
    await drain(); const m = telegram.of("sendMessage", ADMIN); expect(m).toHaveLength(1); expect(m[0].body.text).toContain("POST /api/posts/:id/phone");
  });
  it("juda katta so'rov o'qilmaydi", async () => {
    await passenger(2);
    expect((await raw(2, "PATCH", "/me", JSON.stringify({ name: "a".repeat(LIMITS.bodyBytes) }))).status).toBe(413);
    const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(LIMITS.bodyBytes + 1)); c.close(); } });
    expect((await raw(2, "PATCH", "/me", stream)).status).toBe(413);
    expect((await raw(2, "PATCH", "/me", JSON.stringify({ name: "Ali", x: "a".repeat(5000) }))).status).toBe(200);
  });
  it("eskirgan yoki buzuq initData ga imzo hisoblanmaydi", async () => {
    const sign = vi.spyOn(crypto.subtle, "sign"), now = nowSec(), good = await initData(1), old = await initData(1, { at: now - 2 * DAY }), noUser = good.replace(/user=[^&]*/, "user=null");
    sign.mockClear();
    for (const x of [old, noUser]) expect(await verifyInitData(x, env.BOT_TOKEN, now)).toBeNull();
    expect(sign).not.toHaveBeenCalled();
    expect(await verifyInitData(good, env.BOT_TOKEN, now)).toMatchObject({ id: 1, at: expect.any(Number) });
  });
  it("emoji o'rtasidan kesilmaydi", () => {
    expect(clean(`${"a".repeat(39)}😀`, 40)).toBe("a".repeat(39));
    expect(clean(`${"a".repeat(38)}😀b`, 40)).toBe(`${"a".repeat(38)}😀`);
  });
});

describe("sozlama va log", () => {
  it("ADMIN_IDS kiritilmagan bo'lsa ilova ishlaydi, admin yo'q", async () => {
    expect(adminIds({ ...env, ADMIN_IDS: undefined })).toEqual([]);
    expect(await raw(ADMIN, "GET", "/boot", undefined, { over: { ADMIN_IDS: undefined } })).toMatchObject({ status: 200, data: { admin: false } });
  });
  it("vaqtinchalik xato kunlik limit deb olinmaydi", () => {
    for (const s of ["D1 DB exceeded its CPU time limit and was reset.", "D1 DB's isolate exceeded its memory limit and was reset.", "Durable Object's isolate exceeded its memory limit due to overflowing the storage cache"]) expect(isLimitError(new Error(s))).toBe(false);
    expect(isLimitError(new Error("D1_ERROR: exceeded the daily row write limit"))).toBe(true);
  });
  it("logga xato obyekti emas, matni yoziladi, tokensiz", () => {
    const e = Object.assign(new Error("Invalid URL: https://api.telegram.org/bot12345678:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/x"), { ctx: { secret: "s" } });
    expect(errText(e)).toContain("bot<token>/x"); expect(typeof errText(e)).toBe("string"); expect(errText("a")).toBe("a");
  });
  it("bot javobi yiqilsa, logda faqat matn bor", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    telegram.reply = () => ({ ok: false, error_code: 400, description: "Bad Request" });
    await contact(5, phoneOf(5));
    expect(log.mock.calls.flat().every((x) => typeof x === "string" || typeof x === "number")).toBe(true);
  });
  it("alohida sozlash kaliti: kiritilsa faqat u, aks holda webhook kaliti", async () => {
    telegram.reply = (c) => (c.method === "getMe" ? { ok: true, result: { username: "kettik_local_bot" } } : c.method === "getWebhookInfo" ? { ok: true, result: { url: "u" } } : null);
    const setup = async (k: string, over = {}) => (await request(new Request("https://x/bot/setup", { method: "POST", headers: { "x-setup-key": k } }), over)).status;
    expect([await setup("hook-secret"), await setup("alohida", { SETUP_KEY: "alohida" }), await setup("hook-secret", { SETUP_KEY: "alohida" }), await setup("", { SETUP_KEY: "" })]).toEqual([200, 200, 401, 401]);
  });
});

describe("shikoyat va raqam cheklovi", () => {
  it("kuniga 10 ta shikoyat, eski yopiq e'longa bo'lmaydi", async () => {
    await driver(1); await passenger(2); const { post } = (await taxi(1)).data, report = (id: number, reason = "fake") => api(2, "POST", `/posts/${id}/report`, { reason });
    await op(1, post.id, "close"); await sql("UPDATE posts SET updated_at = ? WHERE id = ?", nowSec() - 3 * DAY, post.id).run();
    expect((await report(post.id)).status).toBe(404); expect((await report(999)).status).toBe(404);
    await sql("UPDATE posts SET updated_at = ? WHERE id = ?", nowSec() - 3600, post.id).run();
    expect((await report(post.id)).status).toBe(200); expect((await report(post.id)).status).toBe(409);
    await sql(`WITH RECURSIVE c(i) AS (SELECT 500 UNION ALL SELECT i + 1 FROM c WHERE i < 509) INSERT INTO posts (id, owner_id, kind, from_district, from_stop, to_district, to_stop, status, expires_at, created_at, updated_at)
      SELECT i, 1, 'now', 1, 1, 2, 3, 'closed', 1, 1, ?1 FROM c`, nowSec()).run();
    for (let i = 500; i < 509; i++) expect((await report(i)).status).toBe(200);
    expect(await report(509)).toMatchObject({ status: 429, data: { e: "rate_report" } });
    // Bir odam ko'p shikoyat qilsa ham, admin bitta shikoyatchi ko'radi
    expect((await api(ADMIN, "GET", "/admin/reports")).data.map((r: any) => r.total)).toEqual(Array(10).fill(1));
    expect((await api(ADMIN, "POST", "/admin/users/find", { q: "0000001" })).data).toMatchObject([{ id: 1, reports: 1 }]);
  });
  it("raqam: 24 soatda 100 ta, allaqachon ochilgani yana ochiladi", async () => {
    await driver(1); await passenger(2); const { post } = (await taxi(1)).data, seen = (id: number, at: number) => sql("INSERT INTO phone_views VALUES (2, ?, ?)", id, at);
    await env.DB.batch(Array.from({ length: 99 }, (_, i) => seen(9000 + i, nowSec() - 7200)));
    expect((await api(2, "POST", `/posts/${post.id}/phone`)).status).toBe(200);
    await seen(9999, nowSec() - 7200).run();
    expect(await api(2, "POST", `/posts/${post.id}/phone`)).toMatchObject({ status: 429, data: { e: "rate_phone_day" } });
    await sql("UPDATE phone_views SET created_at = created_at - 86400 WHERE post_id = 9999").run();
    expect((await api(2, "POST", `/posts/${post.id}/phone`)).status).toBe(200);
  });
  it("yangi haydovchi: birinchi sutkada soatiga 10 ta yo'lovchi raqami, taksiniki cheklanmaydi", async () => {
    await driver(1); await driver(3); await passenger(2); const p = (await need(2)).data.post, t = (await taxi(3)).data.post;
    await env.DB.batch(Array.from({ length: 10 }, (_, i) => sql("INSERT INTO phone_views VALUES (1, ?, ?)", 9000 + i, nowSec())));
    expect(await api(1, "POST", `/posts/${p.id}/phone`)).toMatchObject({ status: 429, data: { e: "rate_phone_new" } });
    expect((await api(1, "POST", `/posts/${t.id}/phone`)).status).toBe(200);
    // Mashinani tahrirlash vaqtni yangilamaydi
    await sql("UPDATE vehicles SET created_at = created_at - 90000 WHERE user_id = 1").run();
    await api(1, "PUT", "/vehicle", { type: "sedan", brand: "Nexia", color: "white", plate: "95A001BC", seats: 4 });
    expect((await api(1, "POST", `/posts/${p.id}/phone`)).status).toBe(200);
  });
  it("bitta davlat raqami ikki hisobda: adminga bir marta xabar", async () => {
    await driver(1); await driver(2); const car = (plate: string) => api(2, "PUT", "/vehicle", { type: "sedan", brand: "Nexia", color: "white", plate, seats: 4 });
    await car("95A777BC"); await drain(); expect(telegram.of("sendMessage", ADMIN)).toHaveLength(0);
    await car("95A001BC"); await car("95A777BC"); await car("95A001BC"); await drain();
    const m = telegram.of("sendMessage", ADMIN); expect(m).toHaveLength(1); expect(m[0].body.text).toMatch(/95 A 001 BC.*ID 2 .*ID 1/);
  });
  it("raqam 90 kundan keyin yoki ikki kishi shikoyat qilsa qayta tasdiqlanadi", async () => {
    await driver(1); await passenger(2); await passenger(3); const { post } = (await taxi(1)).data;
    await api(2, "POST", `/posts/${post.id}/report`, { reason: "phone" }); await op(1, post.id, "close");
    const b = (await taxi(1)).data.post; expect(b.id).toBeGreaterThan(post.id); await op(1, b.id, "close"); // bitta shikoyat yetmaydi
    await api(3, "POST", `/posts/${post.id}/report`, { reason: "phone" });
    expect(await taxi(1)).toMatchObject({ status: 403, data: { e: "phone_old" } });
    await contact(1, phoneOf(1)); expect((await taxi(1)).status).toBe(200);
    await sql("UPDATE users SET phone_at = phone_at - ? WHERE id = 3", LIMITS.phoneAge + 5).run();
    expect((await need(3) as any).data.e).toBe("phone_old");
  });
  it("tasdiq vaqti yozilmagan raqam ham ikki shikoyatdan keyin qayta so'raladi", async () => {
    await driver(1); await passenger(2); await passenger(3); const { post } = (await taxi(1)).data; await sql("UPDATE users SET phone_at = NULL WHERE id = 1").run();
    for (const id of [2, 3]) await api(id, "POST", `/posts/${post.id}/report`, { reason: "phone" });
    await op(1, post.id, "close"); expect(await taxi(1)).toMatchObject({ status: 403, data: { e: "phone_old" } });
  });
  it("muddati o'tgan e'lonni yangi e'lon yopsa ham, undan ikki kun shikoyat qilish mumkin", async () => {
    await driver(1); await passenger(2); const { post } = (await taxi(1)).data; await sql("UPDATE posts SET updated_at = updated_at - 3 * 86400, expires_at = 1").run();
    expect((await taxi(1)).data.post.id).toBeGreaterThan(post.id);
    expect((await api(2, "POST", `/posts/${post.id}/report`, { reason: "fake" })).status).toBe(200);
  });
  it("raqam boshqa hisobga o'tsa, eski egasiga xabar boradi; qayta-qayta ulashish bazaga yozmaydi", async () => {
    await driver(1); await drain(); await contact(2, phoneOf(1)); await drain();
    expect(telegram.of("sendMessage", 1).at(-1)!.body.text).toContain("basqa Telegram akkauntına");
    const at = await one("SELECT phone_at FROM users WHERE id = 2"); clock(nowSec() + 60);
    await contact(2, phoneOf(1)); expect(await one("SELECT phone_at FROM users WHERE id = 2")).toBe(at);
    expect(telegram.calls.at(-1)!.body.text).toContain("qabıl etildi");
  });
});

describe("vaqt almashsa", () => {
  it("soatiga 5 ta e'lon: chegara aynan bir soatdan keyin ochiladi", async () => {
    await driver(1); for (let i = 0; i < LIMITS.postsPerHour; i++) await op(1, (await taxi(1)).data.post.id, "close");
    const back = (s: number) => sql("UPDATE posts SET created_at = ?", nowSec() - s).run();
    await back(3500); expect(await taxi(1)).toMatchObject({ status: 429, data: { e: "rate_post" } }); await back(3700); expect((await taxi(1)).status).toBe(200);
  });
  it("kechagi hisob bugungi amal va profil o'zgarishini to'smaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data, full = () => sql("UPDATE users SET ops_n = ?, ops_day = ? WHERE id = 1", LIMITS.changesPerDay, opsDay(nowSec()) - 1).run();
    await full(); for (let i = 0; i < 2; i++) expect((await op(1, post.id, "take")).status).toBe(200);
    await full(); for (const name of ["Ali", "Vali"]) expect((await api(1, "PATCH", "/me", { name })).status).toBe(200);
    expect(await one("SELECT ops_n FROM users WHERE id = 1")).toBe(2);
  });
});

describe("bir vaqtdagi so'rovlar", () => {
  const ad = { kind: "now", fromStop: 1, toStop: 3, seats: 4, price: 20000 };
  const race = (f: () => Promise<unknown>) => raw(1, "POST", "/posts", JSON.stringify(ad), { over: meanwhile(f) });
  const open = () => one("SELECT count(*) FROM posts WHERE status <> 'closed'");
  it("tekshiruvdan keyin blok, raqam yoki rol o'zgarsa, e'lon chiqmaydi", async () => {
    await driver(1);
    expect(await race(() => api(ADMIN, "POST", "/admin/users/1/block", { on: true }))).toMatchObject({ status: 403, data: { e: "blocked" } });
    await api(ADMIN, "POST", "/admin/users/1/block", { on: false });
    expect(await race(() => api(1, "PATCH", "/me", { role: "passenger" }))).toMatchObject({ status: 403, data: { e: "forbidden" } });
    await api(1, "PATCH", "/me", { role: "driver" });
    expect(await race(() => contact(2, phoneOf(1)))).toMatchObject({ status: 403, data: { e: "forbidden" } });
    expect(await open()).toBe(0);
  });
  it("PATCH faqat kelgan maydonni yozadi", async () => {
    await driver(1);
    await raw(1, "PATCH", "/me", '{"name":"Ali"}', { over: meanwhile(() => env.DB.batch([sql("UPDATE users SET alphabet = 'cyr', bot_ok = 0 WHERE id = 1")])) });
    expect((await boot(1)).me).toMatchObject({ name: "Ali", alphabet: "cyr", role: "driver", botOk: false });
    expect((await api(1, "PATCH", "/me", { botOk: true })).data).toMatchObject({ name: "Ali", botOk: true });
  });
  it("rolni yozish yiqilsa, e'lonlar ham yopilmaydi", async () => {
    await driver(1); await taxi(1);
    const DB = { prepare: (q: string) => env.DB.prepare(q.replace("role = iif", "yoq = iif")), batch: (l: D1PreparedStatement[]) => env.DB.batch(l) };
    expect((await raw(1, "PATCH", "/me", '{"role":"passenger"}', { over: { DB } })).status).toBe(500);
    expect(await open()).toBe(1);
  });
  it("eski e'lonni tarqatish yiqilsa ham yangi e'lon javobi keladi", async () => {
    await driver(1); const { post } = (await taxi(1)).data; vi.spyOn(console, "error").mockImplementation(() => {}); clock(post.exp + 5);
    const DB = { prepare: (q: string) => { if (q.includes("json_each")) throw new Error("D1"); return env.DB.prepare(q); }, batch: (l: D1PreparedStatement[]) => env.DB.batch(l) };
    const r = await createPost({ ...env, DB: DB as never }, 1, parseNewPost(ad, nowSec()));
    expect(r.existing).toBe(false); expect(r.row.id).toBeGreaterThan(post.id);
  });
  it("javobi yo'qolgan e'lon o'sha kalit bilan qaytarilsa, yangi deb qaytadi va ikkilanmaydi", async () => {
    await driver(1); const key = crypto.randomUUID(), a = await taxi(1, { key }), b = await taxi(1, { key }), c = await taxi(1);
    expect([a, b, c].map((x) => [x.data.post.id, x.data.existing])).toEqual([[1, false], [1, false], [1, true]]);
    expect((await taxi(1, { key: "x" })).status).toBe(400); expect(await one("SELECT count(*) FROM posts")).toBe(1);
  });
});

describe("mashina almashsa", () => {
  it("ochiq e'londagi o'rinlar yangilanadi, band o'rinlar saqlanadi, son sig'magunicha buzilmaydi", async () => {
    await driver(1, 14); await passenger(2); const { post } = (await taxi(1, { seats: 14 })).data, a = await live(2);
    const car = (seats: number, brand = "Cobalt") => api(1, "PUT", "/vehicle", { type: "sedan", brand, color: "white", plate: "95A001BC", seats });
    for (let i = 0; i < 3; i++) await op(1, post.id, "take");
    await car(6); await a.wait("up", (m) => m.p.total === 6 && m.p.free === 3);
    await car(2); expect((await boot(1)).mine[0]).toMatchObject({ total: 2, free: 0, status: "full" });
    await sql("UPDATE posts SET seats_total = 1 WHERE id = ?", post.id).run(); await car(2, "Nexia"); // o'rin o'zgarmadi
    expect((await boot(1)).mine[0]).toMatchObject({ total: 1, car: { brand: "Nexia" } });
  });
  it("ism yoki mashina o'zgarsa, botdagi boshqaruv xabari ham yangilanadi", async () => {
    await driver(1); await taxi(1); await drain(); telegram.calls = [];
    await api(1, "PUT", "/vehicle", { type: "sedan", brand: "Cobalt", color: "white", plate: "95A001BC", seats: 3 }); await drain();
    expect(telegram.of("editMessageText", 1).at(-1)?.body.text).toContain("3 orın");
    await api(1, "PATCH", "/me", { alphabet: "cyr" }); await drain(); expect(telegram.of("editMessageText", 1).at(-1)!.body.text).toContain("3 орын");
  });
  it("e'lon yangilanmasa, mashina ham saqlanmaydi: qayta saqlansa, ikkalasi birga o'zgaradi", async () => {
    await driver(1); await taxi(1); vi.spyOn(console, "error").mockImplementation(() => {});
    const car = () => api(1, "PUT", "/vehicle", { type: "sedan", brand: "Nexia", color: "white", plate: "95A001BC", seats: 2 });
    await sql("CREATE TRIGGER uzilish BEFORE UPDATE ON posts BEGIN SELECT RAISE(ABORT, 'uzildi'); END").run();
    expect((await car()).status).toBe(500); expect((await boot(1)).me.vehicle).toMatchObject({ seats: 4, brand: "Cobalt" });
    await sql("DROP TRIGGER uzilish").run(); expect((await car()).data.vehicle).toMatchObject({ seats: 2, brand: "Nexia" });
    expect((await boot(1)).mine[0]).toMatchObject({ total: 2, free: 2, car: { brand: "Nexia" } });
  });
});

describe("hisobni o'chirish va blok", () => {
  const reported = async () => { await driver(1); await passenger(2); const { post } = (await taxi(1)).data; await api(2, "POST", `/posts/${post.id}/report`, { reason: "fake" }); return post; };
  const block = (id: number, on = true) => api(ADMIN, "POST", `/admin/users/${id}/block`, { on });
  it("shikoyatdan keyin o'chirilsa ham, blok raqamga tushadi va shikoyat yo'qolmaydi", async () => {
    await reported(); await api(1, "DELETE", "/me"); clock(nowSec() + 2 * DAY); await cleanup(env);
    expect((await api(ADMIN, "GET", "/admin/reports")).data).toMatchObject([{ owner: 1, phone: null }]);
    await block(1); expect((await one("SELECT group_concat(value) FROM blocks"))).toBe(`ph:${phoneOf(1)},tg:1`);
    await api(77, "GET", "/boot"); await contact(77, phoneOf(1)); expect((await boot(77)).me.phone).toBeNull();
  });
  it("shu orada raqam boshqa akkauntga ulangan bo'lsa, u ham bloklanadi", async () => {
    await reported(); await api(1, "DELETE", "/me"); await contact(77, phoneOf(1)); await api(77, "PATCH", "/me", { alphabet: "lat", role: "passenger" }); await need(77);
    await block(1); expect((await api(77, "GET", "/me")).status).toBe(403);
    expect(await one("SELECT count(*) FROM posts WHERE status <> 'closed'")).toBe(0);
  });
  it("raqam shikoyat ko'rilguncha yoki 30 kungacha turadi, shikoyatsiz hisobda darhol o'chadi", async () => {
    const post = await reported(), kept = () => one<string>("SELECT phone_kept FROM users WHERE id = 1");
    await api(1, "DELETE", "/me"); await api(1, "DELETE", "/me"); expect(await kept()).toBe(phoneOf(1));
    await api(ADMIN, "POST", "/admin/reports/done", { post: post.id, reporter: 2 }); expect(await kept()).toBeNull();
    await api(2, "DELETE", "/me"); expect(await one("SELECT phone_kept FROM users WHERE id = 2")).toBeNull();
    await sql("UPDATE reports SET done = 0").run(); await cleanup(env, nowSec() + 2 * DAY); expect(await one("SELECT group_concat(id) FROM users WHERE id IN (1, 2)")).toBe("1");
    await cleanup(env, nowSec() + 29 * DAY); expect(await one("SELECT count(*) FROM users WHERE id = 1")).toBe(1);
    await cleanup(env, nowSec() + 31 * DAY); expect(await one("SELECT count(*) FROM users WHERE id = 1")).toBe(0);
  });
  it("raqamsiz qayta ochilgan hisob yana o'chirilsa, saqlangan raqam yo'qolmaydi", async () => {
    await reported(); await api(1, "DELETE", "/me"); await api(1, "PATCH", "/me", { role: "driver" }); await api(1, "DELETE", "/me");
    expect(await one<string>("SELECT phone_kept FROM users WHERE id = 1")).toBe(phoneOf(1));
  });
  it("saqlangan raqam adminning o'ziga o'tgan bo'lsa, u bloklanmaydi", async () => {
    await reported(); await api(1, "DELETE", "/me"); await contact(ADMIN, phoneOf(1));
    expect((await block(1)).status).toBe(403); expect(await one("SELECT count(*) FROM blocks")).toBe(0);
  });
  it("hisob qayta ochilsa ham, saqlangan raqam 30 kundan oshmaydi", async () => {
    await reported(); await api(1, "DELETE", "/me"); await contact(1, "+998901112233");
    const night = (d: number) => cleanup(env, Math.floor(nowSec() / DAY) * DAY + d * DAY + 23 * 3600), kept = () => one<string>("SELECT phone_kept FROM users WHERE id = 1");
    await night(28); expect(await kept()).toBe(phoneOf(1)); await night(31); expect(await kept()).toBeNull();
    expect((await boot(1)).me.phone).toBe("+998901112233");
  });
  it("bloklar ro'yxati: raqam alohida yechiladi, o'chgan hisobniki ham", async () => {
    await driver(1); await block(1);
    expect((await api(ADMIN, "GET", "/admin/blocks")).data).toMatchObject([{ value: "tg:1", name: "U1" }, { value: `ph:${phoneOf(1)}`, name: "U1" }]);
    expect((await api(ADMIN, "POST", "/admin/blocks/remove", { value: "x" })).status).toBe(400);
    await api(ADMIN, "POST", "/admin/blocks/remove", { value: `ph:${phoneOf(1)}` });
    await contact(9, phoneOf(1)); expect((await boot(9)).me.phone).toBe(phoneOf(1)); // SIM yangi egasida
    expect((await api(1, "GET", "/boot")).status).toBe(403);
    await sql("DELETE FROM users WHERE id = 1").run(); await api(ADMIN, "POST", "/admin/blocks/remove", { value: "tg:1" });
    expect((await api(1, "GET", "/boot")).status).toBe(200);
    expect((await api(2, "GET", "/admin/blocks")).status).toBe(401);
  });
});

describe("admin bo'limi", () => {
  it("sessiya 2 soat: keyin ilova qayta kirishni so'raydi, oddiy bo'lim ishlayveradi", async () => {
    await passenger(ADMIN); const at = (s: number, p: string) => raw(ADMIN, "GET", p, undefined, { at: nowSec() - s });
    expect((await at(LIMITS.adminAge - 60, "/admin/stats")).status).toBe(200);
    expect(await at(LIMITS.adminAge + 60, "/admin/stats")).toMatchObject({ status: 401, data: { e: "auth" } });
    expect((await at(LIMITS.adminAge + 60, "/me")).status).toBe(200);
  });
  it("qidiruv manzilsiz ishlaydi va jurnalda faqat ID qoladi", async () => {
    await driver(1); expect((await api(ADMIN, "POST", "/admin/users/find", { q: "0000001" })).data).toMatchObject([{ id: 1 }]);
    await api(ADMIN, "POST", "/admin/users/find", { q: "55555" }); expect((await api(ADMIN, "POST", "/admin/users/find", {})).status).toBe(400);
    expect((await api(ADMIN, "GET", "/admin/log")).data.filter((x: any) => x.action === "search").map((x: any) => x.detail)).toEqual(["ID 1"]);
  });
  it("jurnalda ism saqlanmaydi: hisob o'chsa, ID ko'rinadi", async () => {
    await driver(5); await api(ADMIN, "POST", "/admin/users/5/block", { on: true }); await api(ADMIN, "POST", "/admin/users/5/block", { on: false });
    const last = async () => (await api(ADMIN, "GET", "/admin/log")).data[0].detail;
    expect(await last()).toBe("U5, 95 A 005 BC"); expect(await one("SELECT group_concat(detail, '') FROM admin_log WHERE user_id = 5")).toBe("");
    await api(5, "DELETE", "/me"); expect(await last()).toBe("ID 5");
  });
  it("bekat qayta qo'shilsa takrorlanmaydi, xatoda hech narsa yarim yozilmaydi", async () => {
    const add = (over = {}) => raw(ADMIN, "POST", "/admin/stops", '{"district":1,"lat":"Aeroport","cyr":"Аэропорт"}', { over }), n = (t: string) => one(`SELECT count(*) FROM ${t}`), v = () => one("SELECT value FROM settings WHERE key = 'places_v'");
    const was = [await n("stops"), await n("admin_log"), await v()];
    const DB = { prepare: (q: string) => env.DB.prepare(q.replace("key = 'places_v'", "yoq = 1")), batch: (l: D1PreparedStatement[]) => env.DB.batch(l) };
    expect((await add({ DB })).status).toBe(500); expect([await n("stops"), await n("admin_log"), await v()]).toEqual(was);
    // Jonli ro'yxat yiqilsa ham o'zgarish saqlangan: javob xato bo'lmaydi
    vi.spyOn(console, "error").mockImplementation(() => {});
    const HUB = { idFromName: () => 1, get: () => ({ placesChanged: async () => { throw new Error("hub"); } }) };
    const a = await add({ HUB }), b = await add(); expect([a.status, b.data.id]).toEqual([200, a.data.id]); expect(a.data).toMatchObject({ districtId: 1, lat: "Aeroport", hidden: 0 });
    expect([await n("stops"), await n("admin_log")]).toEqual([Number(was[0]) + 1, Number(was[1]) + 1]);
    expect((await api(ADMIN, "GET", "/admin/log")).data[0]).toMatchObject({ action: "stop_new", detail: "Nókis, Aeroport" });
    expect((await api(ADMIN, "POST", "/admin/stops", { district: 99, lat: "x", cyr: "x" })).status).toBe(400);
  });
});

describe("kirill matn", () => {
  it("takror so'ralganda ham o'zgaruvchilar har safar yangidan qo'yiladi", () => {
    expect([1, 2].map((n) => tr("Bos orın: {n}", "cyr", { n }))).toEqual(["Бос орын: 1", "Бос орын: 2"]);
    expect(tr("Bos orın: {n}", "lat", { n: 3 })).toBe("Bos orın: 3");
  });
});

describe("tozalash", () => {
  it("to'liq o'qiydigan tozalash kuniga bir marta; raqam bloki 180 kun, bo'sh hisob 90 kun", async () => {
    const night = Math.floor(nowSec() / DAY) * DAY + 23 * 3600 + 35 * 60, old = night - 200 * DAY, n = (t: string) => one(`SELECT count(*) FROM ${t}`);
    await passenger(2);
    await env.DB.batch([sql("INSERT INTO phone_views VALUES (2, 1, ?)", old), sql("INSERT INTO admin_log (admin_id, action, created_at) VALUES (1, 'x', 1)"),
      ...["tg:5", "ph:+998901"].map((v) => sql("INSERT INTO blocks VALUES (?, 1, ?)", v, old)), sql("INSERT INTO users (id, created_at) VALUES (50, ?1), (51, ?1), (52, ?2)", old, night),
      sql("INSERT INTO posts (owner_id, kind, from_district, from_stop, to_district, to_stop, expires_at, created_at, updated_at) VALUES (51, 'pass', 1, 1, 2, 3, 1, ?1, 1)", night), sql("UPDATE users SET created_at = ? WHERE id = 2", old)]);
    await cleanup(env, night - 3600); expect([await n("phone_views"), await n("blocks")]).toEqual([1, 2]);
    await cleanup(env, night);
    expect([await n("phone_views"), await one("SELECT group_concat(value) FROM blocks"), await one("SELECT count(*) FROM admin_log WHERE created_at = 1")]).toEqual([0, "tg:5", 0]);
    expect((await env.DB.prepare("SELECT id FROM users WHERE id < 100 ORDER BY id").all()).results.map((x) => x.id)).toEqual([2, 51, 52]);
  });
});

describe("migratsiya 0006", () => {
  const M = (env as unknown as { MIGRATIONS: Parameters<typeof applyD1Migrations>[1] }).MIGRATIONS, at = M.findIndex((m) => m.name.startsWith("0006"));
  const TABLES = ["users", "vehicles", "posts", "post_events", "bot_messages", "reports", "phone_views", "blocks", "admin_log", "stops", "districts", "settings"];
  const counts = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await one(`SELECT count(*) FROM ${t}`)])));
  const old = async () => {
    await reset(); await applyD1Migrations(env.DB, M.slice(0, at));
    await env.DB.batch([
      sql("INSERT INTO stops (district_id, name_lat, name_cyr) VALUES (1, 'a', 'a'), (2, 'b', 'b')"),
      sql("INSERT INTO users (id, name, phone, role, alphabet, created_at) VALUES (1, 'A', '+998901', 'driver', 'lat', 5), (2, 'B', '+998902', 'passenger', 'cyr', 5), (3, '', NULL, NULL, NULL, 5)"),
      sql("INSERT INTO vehicles VALUES (1, 'sedan', 'Cobalt', 'white', '95A001BC', 4)"),
      sql("INSERT INTO posts (owner_id, kind, from_district, from_stop, to_district, to_stop, seats_total, seats_free, people, status, expires_at, created_at, updated_at) VALUES (1, 'now', 1, 1, 2, 2, 4, 3, 0, 'active', 9, 1, 1), (1, 'sched', 1, 1, 2, 2, 4, 4, 0, 'closed', 9, 1, 1), (2, 'pass', 1, 1, 2, 2, 0, 0, 2, 'active', 9, 1, 1)"),
      sql("INSERT INTO post_events VALUES (1, 'k', 1, 'take', 1)"), sql("INSERT INTO bot_messages (post_id, chat_id, want_rev) VALUES (1, 1, 1)"),
      sql("INSERT INTO reports (post_id, reporter_id, reason, created_at) VALUES (1, 2, 'fake', 1)"), sql("INSERT INTO phone_views VALUES (2, 1, 1)"),
      sql("INSERT INTO blocks VALUES ('tg:9', 1, 1)"), sql("INSERT INTO admin_log (admin_id, action, detail, created_at) VALUES (1, 'block', 'eski yozuv', 1)"),
    ]);
  };
  it("ma'lumotli bazada hech bir qator yo'qolmaydi", async () => {
    await old(); const before = await counts(); expect(Object.values(before).every((n) => Number(n) > 0)).toBe(true);
    await applyD1Migrations(env.DB, M);
    expect(await counts()).toEqual(before); expect((await env.DB.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
    expect((await env.DB.prepare("SELECT id, phone_at > 0 AS at FROM users ORDER BY id").all()).results).toEqual([{ id: 1, at: 1 }, { id: 2, at: 1 }, { id: 3, at: null }]);
    expect((await api(ADMIN, "GET", "/boot")).status).toBe(200); expect((await api(ADMIN, "GET", "/admin/log")).data[0].detail).toBe("eski yozuv");
  });
  it("noto'g'ri qiymat bazaga tushmaydi, eski koddagi yozuvlar esa ishlaydi", async () => {
    await old(); await applyD1Migrations(env.DB, M);
    for (const q of ["UPDATE posts SET kind = 'xxx'", "UPDATE posts SET status = 'full' WHERE id = 1", "UPDATE posts SET people = -5", "UPDATE users SET role = 'boss'", "UPDATE users SET alphabet = 'x' WHERE id = 3",
      "INSERT INTO users (id, role, created_at) VALUES (8, 'boss', 1)"]) await expect(sql(q).run(), q).rejects.toThrow(/CHECK/);
    await sql("INSERT INTO vehicles (user_id, type, brand, color, plate, seats) VALUES (2, 'sedan', 'a', 'b', 'c', 4)").run();
    await sql("INSERT INTO admin_log (admin_id, action, detail, created_at) VALUES (1, 'x', 'y', 1)").run();
    await sql("UPDATE users SET name = '', phone = NULL, role = NULL, alphabet = NULL WHERE id = 1").run();
  });
});
