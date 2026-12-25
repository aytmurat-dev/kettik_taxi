// Himoya shartlari: olib tashlansa boshqa testlar sezmaydigan joylar. Kodni qayta yozishdan oldin qo'shilgan.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { scheduled } from "../worker/cron";
import { isLimitError, nowSec } from "../worker/env";
import { ADMIN, admin, api, boot, clock, drain, driver, hook, initData, live, passenger, press, request, stops, taxi, telegram } from "./helpers";

beforeEach(async () => { await admin(); await stops(); });

describe("kirish", () => {
  const get = async (h: string) => (await request(new Request("https://x/api/boot", { headers: { authorization: `tma ${h}` } }))).status;
  it("imzosi to'g'ri bo'lsa ham kelajakdagi sana rad etiladi, kichik soat farqi kechiriladi", async () => {
    expect(await get(await initData(1, { at: nowSec() + 600 }))).toBe(401);
    expect(await get(await initData(1, { at: nowSec() + 60 }))).toBe(200);
  });
  it("imzosi to'g'ri bo'lsa ham juda uzun initData rad etiladi", async () => {
    expect(await get(await initData(1, { name: "a".repeat(9000) }))).toBe(401);
    expect(await get(await initData(1, { name: "a".repeat(1000) }))).toBe(200);
  });
});

describe("e'lon va admin", () => {
  it("qayta berish uchun faqat o'z e'loni o'qiladi", async () => {
    await driver(1); await driver(2); const { post } = (await taxi(1)).data;
    expect((await api(1, "GET", `/posts/${post.id}`)).data).toMatchObject({ id: post.id, price: 20000 });
    expect(await api(2, "GET", `/posts/${post.id}`)).toMatchObject({ status: 404, data: { e: "gone" } });
  });
  it("o'z e'loniga shikoyat qilib bo'lmaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    expect((await api(1, "POST", `/posts/${post.id}/report`, { reason: "fake" })).status).toBe(409);
    expect((await api(ADMIN, "GET", "/admin/reports")).data).toEqual([]);
  });
  it("adminni bloklab bo'lmaydi", async () => {
    expect((await api(ADMIN, "POST", `/admin/users/${ADMIN}/block`, { on: true })).status).toBe(403);
    expect((await api(ADMIN, "GET", "/boot")).status).toBe(200);
  });
});

describe("cron jadvali", () => {
  // Vaqt orqaga qaytmasin: soatning kerakli daqiqasi hozirdan keyin olinadi
  const next = (minute: number) => Math.ceil(nowSec() / 3600) * 3600 + minute * 60;
  it("har daqiqa: muddati o'tgan e'lon yopiladi", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    await scheduled(env, post.exp + 1);
    expect(await env.DB.prepare("SELECT close_reason FROM posts WHERE id = ?").bind(post.id).first("close_reason")).toBe("expired");
  });
  it("har 10 daqiqa: jonli ro'yxat baza bilan tenglashadi", async () => {
    await driver(1); await passenger(2); const { post } = (await taxi(1)).data, a = await live(2);
    await env.DB.prepare("UPDATE posts SET status = 'closed', rev = rev + 1, updated_at = updated_at - 100 WHERE id = ?").bind(post.id).run();
    const ts = next(20); clock(nowSec() + 120);
    await scheduled(env, ts);
    await a.wait("del", (m) => m.id === post.id);
  });
  it("5-daqiqada sarf yoziladi, 35-daqiqada eski e'lon o'chadi", async () => {
    telegram.other = () => ({ data: { viewer: { accounts: [{ rows: [{ sum: { requests: 5, rowsRead: 10, rowsWritten: 20 } }] }] } } });
    await driver(1); const { post } = (await taxi(1)).data;
    await env.DB.prepare("UPDATE posts SET status = 'closed', created_at = 1 WHERE id = ?").bind(post.id).run();
    const usage = () => env.DB.prepare("SELECT value FROM settings WHERE key = 'usage'").first<string>("value"), count = () => env.DB.prepare("SELECT count(*) AS n FROM posts").first("n");
    await scheduled(env, next(4)); expect(await usage()).toBeNull();
    await scheduled(env, next(5)); expect(JSON.parse((await usage())!)).toMatchObject({ req: 5, read: 10, write: 20, do: 5 });
    expect(await count()).toBe(1);
    await scheduled(env, next(35)); expect(await count()).toBe(0);
  });
});

describe("bot", () => {
  const dm = (id: number, x: object) => hook({ message: { message_id: 1, date: 1, chat: { id, type: "private", first_name: "x" }, from: { id, is_bot: false, first_name: "x" }, ...x } });
  const start = (id: number) => dm(id, { text: "/start", entities: [{ type: "bot_command", offset: 0, length: 6 }] });
  it("/start va boshqa xabarga ilova tugmasi bilan javob beradi, alifbo saqlanadi", async () => {
    await start(1); await dm(1, { text: "salem" });
    await passenger(2); await api(2, "PATCH", "/me", { alphabet: "cyr" }); await start(2);
    const [a, b] = telegram.of("sendMessage", 1).map((c) => c.body), c = telegram.of("sendMessage", 2).at(-1)!.body;
    expect(a.text).toContain("<b>Kettik</b>"); expect(b.text).toBe("Qosımshanı ashıw"); expect(c.text).toContain("<b>Кеттик</b>");
    for (const m of [a, b, c]) expect(m.reply_markup.inline_keyboard[0][0].web_app.url).toBe(env.APP_URL);
  });
  it("bot bloklansa belgilanadi, /start yana ochadi", async () => {
    await passenger(1); const user = { id: 123456, is_bot: true, first_name: "b" };
    await hook({ my_chat_member: { chat: { id: 1, type: "private", first_name: "x" }, from: { id: 1, is_bot: false, first_name: "x" }, date: 1, old_chat_member: { status: "member", user }, new_chat_member: { status: "kicked", user } } });
    expect((await boot(1)).me.botOk).toBe(false);
    await start(1); expect((await boot(1)).me.botOk).toBe(true);
  });
  it("javob berilgan so'rovning tugmalari olib tashlanadi, boshqaruv xabariniki qoladi", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    await press(1, `take:${post.id}:1`); expect(telegram.of("editMessageReplyMarkup")).toHaveLength(0);
    clock(post.exp - 600);
    await press(1, `extend:${post.id}:${post.exp}`); expect(telegram.of("editMessageReplyMarkup", 1)).toHaveLength(1);
  });
});

describe("xato yo'li", () => {
  // Faqat `batch` yiqiladi: adminga xabar `prepare` orqali yoziladi
  const broken = (text: string) => ({ DB: { prepare: (q: string) => env.DB.prepare(q), batch: async () => { throw new Error(text); } } });
  const open = async (text: string) => {
    const r = await request(new Request("https://x/api/boot", { headers: { authorization: `tma ${await initData(1)}` } }), broken(text));
    return [r.status, ((await r.json()) as { e: string }).e];
  };
  it("kutilmagan xato: 500, adminga soatiga bitta xabar", async () => {
    expect(await open("D1_ERROR: <x>")).toEqual([500, "server"]); await open("D1_ERROR: <x>"); await drain();
    const m = telegram.of("sendMessage", ADMIN); expect(m).toHaveLength(1);
    expect(m[0].body.text).toMatch(/GET \/api\/boot\nD1_ERROR: {2}x /);
  });
  it("kunlik limit tugasa: 503, adminga kuniga bitta xabar bazasiz boradi", async () => {
    expect(await open("D1_ERROR: exceeded the daily row read limit")).toEqual([503, "limit"]); await open("D1_ERROR: exceeded the daily row read limit"); await drain();
    // Baza yopiq bo'lsa ham admin xizmat to'xtaganini biladi: navbat o'rniga Sender'ning o'zi yuboradi
    expect(telegram.of("sendMessage", ADMIN).map((c) => c.body.text)).toEqual([expect.stringContaining("limit tawsıldı")]);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM outbox").first("n")).toBe(0);
    expect(isLimitError(new Error("Network connection lost."))).toBe(false);
  });
});
