import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { hub, nowSec, sender } from "../worker/env";
import { cleanup, scheduled, tick } from "../worker/cron";
import { LISTED, applyOp, createPost, parseNewPost } from "../worker/posts";
import { checkUsage } from "../worker/usage";
import { ADMIN, admin, api, boot, clock, contact, drain, driver, hook, live, need, op, passenger, phoneOf, press, request, stops, taxi, telegram } from "./helpers";

beforeEach(async () => { await admin(); await stops(); });
const G = -100500;
const at = (ts: number) => { clock(ts); return tick(env, ts); };
const group = async () => {
  await hook({ my_chat_member: { chat: { id: G, type: "supergroup", title: "Taksi" }, from: { id: 5, is_bot: false, first_name: "x" }, date: 1, old_chat_member: { status: "left", user: { id: 123456, is_bot: true, first_name: "b" } }, new_chat_member: { status: "member", user: { id: 123456, is_bot: true, first_name: "b" } } } });
  await api(ADMIN, "PATCH", `/admin/groups/${G}`, { status: "active" });
  await api(ADMIN, "POST", `/admin/groups/${G}/routes`, { from: 1, to: 2, both: true });
};

describe("Faza 3: jonli ro'yxat", () => {
  it("o'zgarishlar darhol keladi, faqat tanlangan yo'nalishda, raqamsiz", async () => {
    await driver(1); await passenger(2); await passenger(3);
    const a = await live(2, { fd: 1, td: 2 }), b = await live(3, { fd: 2, td: 1 });
    const { post } = (await taxi(1)).data;
    expect((await a.wait("up")).p).toMatchObject({ id: post.id, free: 4, car: { plate: "95A001BC" } });
    await op(1, post.id, "take");
    await a.wait("up", (m) => m.p.free === 3);
    await op(1, post.id, "fill"); await a.wait("del");
    await op(1, post.id, "free"); await a.wait("up", (m) => m.p.free === 1);
    expect(b.msgs.filter((m) => m.t !== "snap")).toHaveLength(0);
    expect(JSON.stringify(a.msgs)).not.toMatch(/99890|"owner|phone/);
  });
  it("uyqudan keyin ro'yxat D1 dan tiklanadi, ulanish uzilmaydi", async () => {
    await driver(1); await passenger(2);
    const { post } = (await taxi(1)).data, a = await live(2);
    await evictDurableObject(hub(env));
    await op(1, post.id, "take");
    await a.wait("up", (m) => m.p.free === 3);
    const b = await live(1, undefined, { focus: post.id });
    expect((await b.wait("snap")).focus).toMatchObject({ id: post.id, free: 3 });
  });
  it("bekat o'zgarsa ochiq ilovalar xabar oladi", async () => {
    await passenger(2); const a = await live(2);
    await api(ADMIN, "PATCH", "/admin/stops/1", { hidden: true });
    await a.wait("places");
  });
  it("ro'yxatdan o'tmagan ulana olmaydi", async () => { await api(9, "GET", "/boot"); expect((await live(9)).status).toBe(403); });
  it("D1 dan chetda qolgan o'zgarish tenglashtiriladi", async () => {
    await driver(1); await passenger(2); const { post } = (await taxi(1)).data, a = await live(2);
    await env.DB.prepare("UPDATE posts SET status = 'closed', rev = rev + 1, updated_at = updated_at - 100 WHERE id = ?").bind(post.id).run();
    clock(nowSec() + 120);
    await hub(env).resync();
    await a.wait("del", (m) => m.id === post.id);
  });
});

describe("bot chati", () => {
  it("+1/−1 chatda va ilovada bir xil", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await drain();
    const sent = telegram.of("sendMessage", 1).at(-1)!;
    expect(sent.body.text).toContain("4 orın qaldı");
    const data = sent.body.reply_markup.inline_keyboard[0][0].callback_data as string;
    expect(data).toBe(`take:${post.id}:1`);
    await Promise.all([press(1, data), press(1, data)]); // ikki marta bosildi
    expect((await boot(1)).mine[0].free).toBe(3);
    await drain();
    expect(telegram.of("editMessageText", 1).at(-1)!.body.text).toContain("3 orın qaldı");
    await op(1, post.id, "take"); await drain();
    expect(telegram.of("editMessageText", 1).at(-1)!.body.text).toContain("2 orın qaldı");
    expect(telegram.of("sendMessage", 1).filter((c) => c.body.text.includes("🚕"))).toHaveLength(1);
  });
  it("birov tugmani bosa olmaydi", async () => {
    await driver(1); await driver(2); const { post } = (await taxi(1)).data;
    await press(2, `take:${post.id}:1`);
    expect((await boot(1)).mine[0].free).toBe(4);
  });
});

describe("Faza 4: muddat va xabarlar", () => {
  it("3 daqiqalik muddat: so'rov bir marta, uzaytirish, yopilish", async () => {
    await api(ADMIN, "PUT", "/admin/settings", { duration: 3, warn: 1 });
    await driver(1); const { post } = (await taxi(1)).data; await drain(); telegram.calls = [];
    expect(post.exp - nowSec()).toBeLessThanOrEqual(180);
    const asks = () => telegram.of("sendMessage", 1).filter((c) => c.body.text.startsWith("⏳"));
    await at(post.exp - 100); await drain(); expect(asks()).toHaveLength(0);
    await at(post.exp - 50); await at(post.exp - 50); await at(post.exp - 20);
    await drain(); expect(asks()).toHaveLength(1);
    expect(asks()[0].body.reply_markup.inline_keyboard.flat().map((b: any) => b.callback_data.split(":")[0])).toEqual(["extend", "fill", "close"]);
    // Uzaytirildi: yangi muddat uchun yana bitta so'rov
    await env.DB.prepare("UPDATE posts SET expires_at = expires_at + 180, rev = rev + 1 WHERE id = ?").bind(post.id).run();
    expect(await at(post.exp + 1)).toEqual([]);
    await at(post.exp + 150); await drain(); expect(asks()).toHaveLength(2);
    expect(await at(post.exp + 181)).toEqual([post.id]);
    expect(await at(post.exp + 182)).toEqual([]);
    await drain();
    const last = telegram.of("sendMessage", 1).at(-1)!;
    expect(last.body.text).toContain("jabıldı");
    expect(last.body.reply_markup.inline_keyboard[0][0].web_app.url).toContain(`go=repeat-${post.id}`);
    expect((await boot(1)).mine).toHaveLength(0);
  });
  it("javob berilgan so'rov yuborilmaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await drain(); telegram.calls = [];
    await at(post.exp - 60); await op(1, post.id, "fill"); await drain();
    expect(telegram.of("sendMessage", 1)).toHaveLength(0);
  });
  it("muddati o'tgan e'lon cron kechiksa ham ko'rinmaydi", async () => {
    await driver(1); await passenger(2); clock((await taxi(1)).data.post.exp + 5);
    expect((await (await live(2)).wait("snap")).posts).toHaveLength(0);
    expect((await boot(1)).mine).toHaveLength(0);
    expect((await taxi(1)).data.existing).toBe(false); // yangisiga to'sqinlik qilmaydi
  });
  it("mos e'lon chiqsa bot yozmaydi: u ilovada jonli ko'rinadi", async () => {
    await driver(1); await passenger(5); await need(5); await drain(); telegram.calls = [];
    const p = await live(5), { post } = (await taxi(1)).data; await drain();
    expect((await p.wait("up", (m) => m.p.id === post.id)).p.id).toBe(post.id);
    expect(telegram.of("sendMessage", 5)).toHaveLength(0);
  });
  it("429 da kutib qayta uriniladi, bloklagan odamga to'xtaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await drain(); telegram.calls = [];
    await at(post.exp - 60);
    telegram.reply = (c) => (c.method === "sendMessage" ? { ok: false, error_code: 429, description: "Too Many", parameters: { retry_after: 7 } } : null);
    await drain();
    const r = await env.DB.prepare("SELECT status, not_before FROM outbox WHERE kind = 'ask'").first<any>();
    expect(r.status).toBe("pending"); expect(r.not_before).toBeGreaterThan(nowSec() + 4);
    await env.DB.prepare("UPDATE outbox SET not_before = 0").run();
    telegram.reply = () => ({ ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" });
await runInDurableObject(sender(env), async (_, st) => { await st.storage.delete("paused"); await st.storage.setAlarm(Date.now()); });
    await drain();
    expect((await boot(1)).me.botOk).toBe(false);
    expect(await env.DB.prepare("SELECT status FROM outbox WHERE kind = 'ask'").first("status")).toBe("failed");
  });
  it("kunlik byudjet: 5000 dan keyin yuborilmaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await drain(); telegram.calls = [];
    await env.DB.prepare("UPDATE counters SET value = 5000").run();
    await at(post.exp - 60); await drain();
    expect(telegram.of("sendMessage")).toHaveLength(0);
  });
});

describe("Faza 5: guruhlar va himoya", () => {
  it("guruh posti: raqamsiz, son yangilanadi, TOLDI, Jabıldı", async () => {
    await group(); await driver(1); const { post } = (await taxi(1)).data; await drain();
    const s = telegram.of("sendMessage", G);
    expect(s).toHaveLength(1);
    expect(s[0].body.text).not.toMatch(/99890/);
    expect(s[0].body.reply_markup.inline_keyboard[0][0].url).toBe(`https://t.me/kettik_local_bot?startapp=p${post.id}`);
    const next = async () => { await env.DB.prepare("UPDATE group_messages SET next_at = 0").run(); await sender(env).kick(); await drain(); return telegram.of("editMessageText", G).at(-1)?.body; };
    await op(1, post.id, "take"); await op(1, post.id, "take");
    expect((await next()).text).toContain("2 orın qaldı");
    await op(1, post.id, "fill"); expect((await next()).text).toContain("TOLDI");
    await op(1, post.id, "depart"); const last = await next();
    expect(last.text).toContain("Jabıldı"); expect(last.reply_markup.inline_keyboard).toEqual([]);
  });
  it("tasdiqlanmagan guruhga yuborilmaydi; daqiqasiga 18 tadan oshmaydi", async () => {
    await group();
    for (let i = 1; i <= 22; i++) { await driver(i); }
    for (let i = 1; i <= 22; i++) await taxi(i);
    await drain();
    expect(telegram.of("sendMessage", G).length).toBe(18);
    await api(ADMIN, "PATCH", `/admin/groups/${G}`, { status: "off" });
    await driver(30); await taxi(30); await drain();
    expect(telegram.of("sendMessage", G).length).toBe(18);
  });
  it("post o'chirilgan yoki bot chiqarilgan bo'lsa tizim to'xtamaydi", async () => {
    await group(); await driver(1); const { post } = (await taxi(1)).data; await drain();
    telegram.reply = (c) => (Number(c.body.chat_id) === G ? { ok: false, error_code: 400, description: "Bad Request: message to edit not found" } : null);
    await env.DB.prepare("UPDATE group_messages SET next_at = 0").run();
    await op(1, post.id, "take"); await drain();
    expect(telegram.of("editMessageText", 1).at(-1)!.body.text).toContain("3 orın");
    telegram.reply = (c) => (Number(c.body.chat_id) === G ? { ok: false, error_code: 403, description: "Forbidden: bot was kicked from the supergroup chat" } : null);
    await driver(2); await taxi(2); await drain();
    expect((await api(ADMIN, "GET", "/admin/groups")).data[0].status).toBe("removed");
  });
  it("guruh superguruhga aylansa ochiq e'lon yangi ID ga o'tadi", async () => {
    const N = -100900;
    await group(); await driver(1); const { post } = (await taxi(1)).data; await drain();
    await hook({ message: { message_id: 9, date: 1, chat: { id: G, type: "group", title: "Taksi" }, from: { id: 5, is_bot: false, first_name: "x" }, migrate_to_chat_id: N } });
    await env.DB.prepare("UPDATE group_messages SET next_at = 0").run(); await op(1, post.id, "take"); await drain();
    expect(telegram.of("sendMessage", N).at(-1)!.body.text).toContain("3 orın qaldı");
    expect((await api(ADMIN, "GET", "/admin/groups")).data).toMatchObject([{ chatId: N, routes: [{ from: 1, to: 2 }, { from: 2, to: 1 }] }]);
  });
  it("blok: ID va raqamga birga, ochiq e'lon yopiladi, ulanish uziladi", async () => {
    await driver(1); await passenger(2); const { post } = (await taxi(1)).data;
    const a = await live(1), b = await live(2);
    await api(ADMIN, "POST", "/admin/users/1/block", { on: true });
    await a.wait("blocked"); await b.wait("del", (m) => m.id === post.id);
    expect(await api(1, "GET", "/boot")).toMatchObject({ status: 403, data: { e: "blocked" } });
    await api(77, "GET", "/boot"); await contact(77, phoneOf(1)); // boshqa akkaunt, o'sha raqam
    expect((await boot(77)).me.phone).toBeNull();
    await api(ADMIN, "POST", "/admin/users/1/block", { on: false });
    expect((await api(1, "GET", "/boot")).status).toBe(200);
  });
  it("hisobni o'chirib blokdan qutulib bo'lmaydi", async () => {
    await driver(1); await api(ADMIN, "POST", "/admin/users/1/block", { on: true });
    expect((await api(1, "DELETE", "/me")).status).toBe(403);
  });
  it("shikoyat bir marta; admin qidiradi", async () => {
    await driver(1); await passenger(2); const { post } = (await taxi(1)).data;
    expect((await api(2, "POST", `/posts/${post.id}/report`, { reason: "fake" })).status).toBe(200);
    expect((await api(2, "POST", `/posts/${post.id}/report`, { reason: "rude" })).status).toBe(409);
    expect((await api(ADMIN, "GET", "/admin/reports")).data).toMatchObject([{ owner: 1, reason: "fake", plate: "95A001BC" }]);
    for (const q of ["95 a 001 bc", "90 000 00 01"]) expect((await api(ADMIN, "GET", `/admin/users?q=${encodeURIComponent(q)}`)).data).toMatchObject([{ id: 1, open: 1, reports: 1 }]);
    expect((await api(ADMIN, "GET", "/admin/stats")).data).toMatchObject({ today: 1, drivers: 1, reports: 1 });
    await api(ADMIN, "POST", "/admin/reports/done", { post: post.id, reporter: 2 });
    expect((await api(ADMIN, "GET", "/admin/reports")).data).toEqual([]);
  });
  it("limit 70% va 90%: adminga ogohlantirish, e'lonlar ishlayveradi", async () => {
    let write = 72_000;
    telegram.other = (_, i) => ({ data: { viewer: { accounts: [{ rows: [{ sum: String(i.body).includes("d1Analytics") ? { rowsRead: 10, rowsWritten: write } : { requests: 5 } }] }] } } });
    await checkUsage(env); await checkUsage(env); await drain();
    expect(telegram.of("sendMessage", ADMIN).filter((c) => c.body.text.includes("72%"))).toHaveLength(1);
    write = 91_000; await checkUsage(env); await drain();
    expect(telegram.of("sendMessage", ADMIN).at(-1)!.body.text).toContain("91%");
    await driver(1); await taxi(1);
    expect((await op(1, (await boot(1)).mine[0].id, "take")).data.result).toBe("ok");
  });
  it("tozalash 90 kundan eski e'lonlarni o'chiradi", async () => {
    await driver(1); const a = (await taxi(1)).data.post; await op(1, a.id, "close"); const b = (await taxi(1)).data.post;
    await env.DB.prepare("UPDATE posts SET created_at = 1 WHERE id = ?").bind(a.id).run();
    await cleanup(env);
    expect((await env.DB.prepare("SELECT id FROM posts").all()).results).toEqual([{ id: b.id }]);
  });
  it("cron to'liq ishlaydi", async () => {
    await driver(1); await taxi(1);
    for (const m of [0, 5, 35]) await scheduled(env, Math.floor(nowSec() / 3600) * 3600 + m * 60);
    expect((await boot(1)).mine).toHaveLength(1);
  });
  it("bot sozlash: kalit va bot nomi tekshiriladi", async () => {
    const setup = (k: string) => request(new Request("https://x/bot/setup", { method: "POST", headers: { "x-setup-key": k } }));
    expect((await setup("no")).status).toBe(401);
    telegram.reply = (c) => (c.method === "getMe" ? { ok: true, result: { username: "boshqa_bot" } } : null);
    expect((await setup("hook-secret")).status).toBe(500);
    telegram.reply = (c) => (c.method === "getMe" ? { ok: true, result: { username: "kettik_local_bot" } } : c.method === "getWebhookInfo" ? { ok: true, result: { url: "u" } } : null);
    expect((await setup("hook-secret")).status).toBe(200);
    expect(telegram.of("setWebhook")[0].body.secret_token).toBe("hook-secret");
  });
});

describe("yozish byudjeti", () => {
  it("yangi e'lon 15 qatordan, +1/−1 7 qatordan oshmaydi (bot chati va guruh posti bilan)", async () => {
    await group(); await driver(1);
    let rows = 0;
    const add = (r: D1Result) => { rows += r.meta.rows_written; return r; };
    const DB = { prepare: (q: string) => env.DB.prepare(q), batch: async (l: D1PreparedStatement[]) => (await env.DB.batch(l)).map(add) } as unknown as D1Database;
    const now = nowSec(), e = { ...env, DB };
    const { row } = await createPost(e, 1, parseNewPost({ kind: "now", fromStop: 1, toStop: 3, seats: 4 }, now), now);
    console.log("yangi e'lon:", rows); expect(rows).toBeGreaterThan(3); expect(rows).toBeLessThanOrEqual(15);
    // Bot va guruh xabari e'lon bilan bitta tranzaksiyada yoziladi: birinchi batch o'tsa, hammasi bor
    expect((await env.DB.prepare("SELECT chat_id FROM group_messages WHERE post_id = ? ORDER BY chat_id").bind(row.id).all()).results).toEqual([{ chat_id: G }, { chat_id: 1 }]);
    rows = 0; await applyOp(e, 1, row.id, "take", "budget-key");
    console.log("+1:", rows); expect(rows).toBeLessThanOrEqual(7);
  });
  it("har daqiqalik tekshiruv va jonli ro'yxat yopilgan e'lonlarni o'qimaydi", async () => {
    await driver(1);
    await env.DB.prepare(`INSERT INTO posts (owner_id, kind, from_district, from_stop, to_district, to_stop, seats_total, seats_free, status, expires_at, created_at, updated_at)
      WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 500) SELECT 1, 'now', 1, 1, 2, 3, 4, 4, 'closed', i, i, i FROM c`).run();
    let read = 0;
    const DB = { prepare: (q: string) => env.DB.prepare(q), batch: async (l: D1PreparedStatement[]) => { const r = await env.DB.batch(l); for (const x of r) read += x.meta.rows_read; return r; } } as unknown as D1Database;
    await tick({ ...env, DB });
    console.log("cron o'qidi:", read); expect(read).toBeGreaterThan(0); expect(read).toBeLessThan(50);
    expect((await env.DB.prepare(`SELECT id FROM posts p WHERE ${LISTED} AND p.expires_at > ?`).bind(nowSec()).all()).meta.rows_read).toBeLessThan(50);
  });
});
