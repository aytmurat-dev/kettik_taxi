// Boshqa testlar yurgizmaydigan yo'llar: tekshiruv manzili, cron kirishi, noto'g'ri so'rovlar, admin sozlamalari, so'rov xabari
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { tick } from "../worker/cron";
import { nowSec, sender } from "../worker/env";
import worker from "../worker/index";
import type { Sender } from "../worker/sender";
import { ADMIN, admin, api, boot, clock, drain, driver, initData, need, op, passenger, press, request, stops, taxi, telegram } from "./helpers";

beforeEach(async () => { await admin(); await stops(); });
const value = (key: string) => env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<string>("value");
const bot = (at: number, err: string | null = null) => env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('bot', ?)").bind(JSON.stringify({ at, err })).run();

describe("ishlayotganini tekshirish", () => {
  const health = async (q = "", over: Record<string, unknown> = {}) => {
    const r = await request(new Request(`https://x/api/health${q}`), over);
    return [r.status, await r.json()];
  };
  const OK = [200, { ok: true }], BAD = [503, { ok: false }];
  it("kirishsiz ishlaydi; kalit yoki baza yo'q bo'lsa sababini aytmay 503", async () => {
    expect(await health()).toEqual(OK);
    expect(await health("", { BOT_TOKEN: undefined })).toEqual(BAD);
    expect(await health("", { WEBHOOK_SECRET: "" })).toEqual(BAD);
    expect(await health("", { DB: { prepare() { throw new Error("D1_ERROR: exceeded the daily row read limit"); } } })).toEqual(BAD);
    await env.DB.prepare("DELETE FROM settings WHERE key = 'duration'").run();
    expect(await health()).toEqual(BAD); // baza bo'sh: migratsiya yurgizilmagan
  });
  it("to'liq tekshiruv: cron to'xtasa, bot ishlamasa yoki admin bo'lmasa 503", async () => {
    expect(await health("?full")).toEqual(BAD); // hali biror marta tekshirilmagan
    await bot(nowSec() - 3700); expect(await health("?full")).toEqual(OK);
    expect(await health("?full", { ADMIN_IDS: undefined })).toEqual(BAD); expect(await health("", { ADMIN_IDS: undefined })).toEqual(OK);
    await bot(nowSec(), "Telegram 502 Bad Gateway"); expect(await health("?full")).toEqual(OK);
    await bot(nowSec(), "Telegram 401 Unauthorized"); expect(await health("?full")).toEqual(BAD);
    await bot(nowSec() - 3 * 3600); expect(await health("?full")).toEqual(BAD); expect(await health()).toEqual(OK);
  });
  it("bazadan bir necha qator o'qiydi", async () => {
    let read = 0;
    const DB = { prepare: (q: string) => ({ all: async () => { const r = await env.DB.prepare(q).all(); read += r.meta.rows_read; return r; } }) };
    await bot(nowSec()); expect(await health("?full", { DB })).toEqual(OK); expect(read).toBeLessThanOrEqual(4);
  });
});

describe("cron kirishi", () => {
  const run = (at: number, over: Record<string, unknown> = {}) => worker.scheduled!({ scheduledTime: at * 1000, cron: "* * * * *", noRetry() {} } as never, { ...env, ...over } as never);
  it("Cloudflare chaqirgan vaqt bo'yicha ishlaydi: e'lon o'z vaqtida yopiladi", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    await run(post.exp - 1); expect((await boot(1)).mine).toHaveLength(1);
    await run(post.exp + 1); expect(await env.DB.prepare("SELECT status FROM posts WHERE id = ?").bind(post.id).first("status")).toBe("closed");
  });
  it("yiqilsa admin xabar oladi", async () => {
    await run(nowSec(), { DB: { prepare: (q: string) => env.DB.prepare(q), batch: async () => { throw new Error("cron buzildi"); } } }); await drain();
    expect(telegram.of("sendMessage", ADMIN).map((c) => c.body.text)).toEqual([expect.stringMatching(/: cron\ncron buzildi/)]);
  });
});

describe("noto'g'ri so'rovlar rad etiladi va hech narsani o'zgartirmaydi", () => {
  const places = async () => JSON.stringify((await env.DB.batch([env.DB.prepare("SELECT * FROM districts"), env.DB.prepare("SELECT * FROM stops"), env.DB.prepare("SELECT * FROM settings"), env.DB.prepare("SELECT id FROM admin_log")])).map((r) => r.results));
  it.each<[string, string, unknown]>([
    ["PATCH", "/admin/districts/1", {}], ["PATCH", "/admin/districts/1", { lat: "A" }], ["PATCH", "/admin/districts/1", { lat: " ", cyr: "А" }], ["PATCH", "/admin/districts/0", { enabled: true }],
    ["PATCH", "/admin/stops/1", {}], ["PATCH", "/admin/stops/1", { hidden: 1 }], ["PATCH", "/admin/stops/x", { hidden: true }],
    ["POST", "/admin/stops", { district: 1, lat: "", cyr: "" }],
    ["PUT", "/admin/districts/order", { ids: [] }], ["PUT", "/admin/districts/order", { ids: ["1"] }], ["PUT", "/admin/stops/order", { ids: Array(501).fill(1) }], ["PUT", "/admin/stops/order", { ids: 1 }],
    ["POST", "/admin/reports/done", { post: 1 }], ["POST", "/admin/users/find", { q: "123" }], ["POST", "/admin/blocks/remove", { value: "tg:%" }],
    ["PUT", "/admin/settings", { duration: 90, warn: 90 }], ["PUT", "/admin/settings", { duration: 1, warn: 1 }], ["PUT", "/admin/settings", { duration: 721, warn: 15 }], ["PUT", "/admin/settings", { duration: 90, warn: 0 }], ["PUT", "/admin/settings", { duration: "90" }],
  ])("%s %s %j", async (method, path, body) => {
    const was = await places();
    expect(await api(ADMIN, method, path, body)).toMatchObject({ status: 400, data: { e: "bad" } });
    expect(await places()).toBe(was);
  });
  it("foydalanuvchi yo'llari", async () => {
    await driver(1); const { post } = (await taxi(1)).data, bad = { status: 400, data: { e: "bad" } };
    for (const b of [{ name: " " }, { role: "admin" }, { alphabet: "eng" }, [], null]) expect(await api(1, "PATCH", "/me", b)).toMatchObject(bad);
    for (const b of [{ op: "take" }, { op: "take", key: "qisqa" }, { op: "steal", key: "kalit-1234" }]) expect(await api(1, "POST", `/posts/${post.id}/op`, b)).toMatchObject(bad);
    for (const o of [{ kind: "bus" }, { fromStop: null }, { seats: 0 }, { seats: 21 }, { kind: "sched" }]) expect((await api(1, "POST", "/posts", { kind: "now", fromStop: 1, toStop: 3, seats: 4, price: null, ...o }))).toMatchObject(bad);
    expect(await api(1, "GET", "/live")).toMatchObject(bad); // ulanish emas, oddiy so'rov
    expect((await boot(1)).mine).toMatchObject([{ id: post.id, free: 4, rev: post.rev }]);
  });
  it("noma'lum yo'l va buzuq tugma", async () => {
    expect((await request(new Request("https://x/bot/yoq"))).status).toBe(404);
    await driver(1); const { post } = (await taxi(1)).data; await drain(); telegram.calls.length = 0;
    for (const d of ["steal:1:1", `take:x:${post.rev}`, "take"]) expect((await press(1, d)).status).toBe(200);
    expect(telegram.calls.map((c) => [c.method, c.body.text])).toEqual(Array(3).fill(["answerCallbackQuery", undefined])); // jim javob, e'lon haqida gap yo'q
    expect((await boot(1)).mine[0].free).toBe(4);
  });
  it("user maydoni buzuq initData", async () => {
    const good = new URLSearchParams(await initData(1)); good.set("user", "{");
    expect((await request(new Request("https://x/api/boot", { headers: { authorization: `tma ${good}` } }))).status).toBe(401);
  });
});

describe("admin bo'limi", () => {
  it("tumanlar tartibi saqlanadi, ilova yangi tartibni oladi", async () => {
    const { v, districts } = (await boot(1)).places!, ids = districts.map((d) => d.id).reverse();
    expect((await api(ADMIN, "PUT", "/admin/districts/order", { ids })).status).toBe(200);
    const now = (await boot(1, v)).places!; expect(now.v).toBeGreaterThan(v); expect(now.districts.map((d) => d.id)).toEqual(ids);
  });
  it("bekat yashiriladi, qaytariladi va nomi o'zgaradi; jurnalda har biri alohida", async () => {
    const off = async () => (await boot(1)).places!.stops.find((s) => s.id === 1)!;
    await api(ADMIN, "PATCH", "/admin/stops/1", { hidden: true }); expect((await off()).off).toBe(1);
    await api(ADMIN, "PATCH", "/admin/stops/1", { hidden: false }); await api(ADMIN, "PATCH", "/admin/stops/1", { lat: "Yańa", cyr: "Жаңа" });
    expect(await off()).toEqual({ id: 1, lat: "Yańa", cyr: "Жаңа", d: 1 });
    expect((await api<{ action: string }[]>(ADMIN, "GET", "/admin/log")).data.slice(0, 3).map((x) => x.action)).toEqual(["stop_edit", "stop_on", "stop_off"]);
    expect((await api(ADMIN, "POST", "/admin/stops", { district: 99, lat: "A", cyr: "А" })).status).toBe(400); expect((await boot(1)).places!.stops).toHaveLength(3);
  });
  it("sozlama saqlanadi va yangi e'longa ta'sir qiladi", async () => {
    expect((await api(ADMIN, "GET", "/admin/settings")).data).toEqual({ duration: 90, warn: 15 });
    expect((await api(ADMIN, "PUT", "/admin/settings", { duration: 3, warn: 1 })).status).toBe(200);
    expect((await api(ADMIN, "GET", "/admin/settings")).data).toEqual({ duration: 3, warn: 1 }); expect(await value("duration")).toBe("3");
    await driver(1); expect((await taxi(1)).data.post.exp).toBeLessThanOrEqual(nowSec() + 180);
  });
  it("joylar ekranida bekatdagi ochiq e'lonlar soni, hudud o'lchovi", async () => {
    await driver(1); await passenger(2); await taxi(1); const p = (await need(2)).data.post;
    expect((await api(ADMIN, "GET", "/admin/places")).data.open).toEqual({ 1: 2, 3: 2 });
    await op(2, p.id, "close"); expect((await api(ADMIN, "GET", "/admin/places")).data.open).toEqual({ 1: 1, 3: 1 });
    expect((await api(ADMIN, "GET", "/admin/latency")).data).toEqual({ colo: null, d1: expect.any(Number), hub: expect.any(Number), hint: "eeur" });
  });
});

describe("bot xabarlari", () => {
  it("yo'lovchidan taksi kerakligi so'raladi, tugmasi e'lonni yopadi", async () => {
    await passenger(2); await env.DB.prepare("UPDATE users SET bot_ok = 1").run(); const { post } = (await need(2)).data; await drain();
    clock(post.exp - 600); await tick(env, post.exp - 600); await drain();
    const m = telegram.of("sendMessage", 2).at(-1)!.body, data = m.reply_markup.inline_keyboard.flat().map((b: { callback_data: string }) => b.callback_data);
    expect(m.text).toMatch(/^⏳ Taksi ele kerek pe\?/); expect(data).toEqual([`extend:${post.id}:${post.exp}`, `found:${post.id}:${post.rev}`, `close:${post.id}:${post.rev}`]);
    await press(2, data[1]); expect((await boot(2)).mine).toEqual([]);
  });
  it("navbat obyekti yiqilsa admin xabar oladi va bir daqiqadan keyin qayta uriniladi", async () => {
    await runInDurableObject(sender(env), async (o: Sender, s) => {
      (o as unknown as { mirrors: () => Promise<number> }).mirrors = async () => { throw new Error("navbat buzildi"); };
      await o.alarm(); expect((await s.storage.getAlarm())! - Date.now()).toBeGreaterThan(50_000);
      delete (o as unknown as { mirrors?: unknown }).mirrors; await s.storage.setAlarm(Date.now());
    });
    await drain(); expect(telegram.of("sendMessage", ADMIN).map((c) => c.body.text)).toEqual([expect.stringMatching(/: sender\nnavbat buzildi/)]);
  });
  it("Telegram \"o'zgarmagan\" desa, xabar yangilangan hisoblanadi va qayta urinilmaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await drain();
    telegram.reply = (c) => (c.method === "editMessageText" ? { ok: false, error_code: 400, description: "Bad Request: message is not modified" } : null);
    await op(1, post.id, "take"); await drain();
    expect(telegram.of("editMessageText", 1)).toHaveLength(1); expect(telegram.of("sendMessage", ADMIN)).toEqual([]);
    expect(await env.DB.prepare("SELECT want_rev = shown_rev AS same, message_id > 0 AS id FROM bot_messages").first()).toEqual({ same: 1, id: 1 });
  });
});

describe("migratsiyalar", () => {
  // Migratsiya koddan oldin yuradi va `wrangler rollback` uni qaytarmaydi: eski kod ishlatayotgan jadval yoki ustun o'chsa,
  // xizmat to'xtaydi. Avval kod uni ishlatmay qo'yadi va joylanadi, keyingi versiyada fayl shu ro'yxatga qo'shib o'chiriladi.
  const ALLOWED = ["0002_remove_match.sql", "0005_no_groups.sql", "0006_limits_checks.sql"];
  it("ustun yoki jadval bir bosqichda o'chirilmaydi va qayta nomlanmaydi", () => {
    const all = (env as unknown as { MIGRATIONS: { name: string; queries: string[] }[] }).MIGRATIONS;
    const bad = all.filter((m) => m.queries.some((q) => /\bDROP\s+(TABLE|COLUMN)\b|\bRENAME\b/i.test(q.replace(/--.*$/gm, "")))).map((m) => m.name);
    expect(bad.filter((n) => !ALLOWED.includes(n))).toEqual([]); expect(bad).toHaveLength(ALLOWED.length);
  });
});
