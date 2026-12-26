// Bot, xabar navbati, jonli ro'yxat va cron: uzilish va chekka holatlar
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../shared/rules";
import { DAY, dateOf, timeOf } from "../shared/time";
import { freshMine, type MyPost } from "../shared/types";
import { scheduled, tick } from "../worker/cron";
import { hub, nowSec, sender } from "../worker/env";
import { Hub } from "../worker/hub";
import { applyOp, loadRows } from "../worker/posts";
import type { Sender } from "../worker/sender";
import { checkBot, checkUsage, report, saveUsage } from "../worker/usage";
import { ADMIN, admin, api, boot, clock, connect, contact, drain, driver, hook, live, need, op, passenger, request, stops, taxi, telegram } from "./helpers";

beforeEach(async () => { await admin(); await stops(); });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const one = <T = any>(q: string) => env.DB.prepare(q).first<T>();
const from = (id: number) => ({ id, is_bot: false, first_name: "x" });
const start = (id: number) => hook({ message: { message_id: 1, date: 1, chat: { id, type: "private", first_name: "x" }, from: from(id), text: "/start", entities: [{ type: "bot_command", offset: 0, length: 6 }] } });
const member = (id: number, status: string) => hook({ my_chat_member: { chat: { id, type: "private", first_name: "x" }, from: from(id), date: 1, old_chat_member: { status: "member", user: from(9) }, new_chat_member: { status, user: from(9) } } });
/** Tugma aniq bir xabarda bosiladi */
const tap = (id: number, data: string, message_id: number, text = "🚕") => hook({ callback_query: { id: "1", from: from(id), chat_instance: "1", data, message: { message_id, date: 1, chat: { id, type: "private", first_name: "x" }, text } } });
const answer = () => telegram.of("answerCallbackQuery").at(-1)!.body.text as string;
const inSender = <T>(f: (o: any, s: DurableObjectState) => Promise<T>) => runInDurableObject(sender(env), (o: Sender, s) => f(o, s));
const inHub = <T>(f: (o: any, s: DurableObjectState) => Promise<T>) => runInDurableObject(hub(env), (o: Hub, s) => f(o, s));
/** Bazaning shu so'rovi birinchi `times` marta yiqiladi */
const flaky = (bad: string, times = 1, text = "D1_ERROR: Network connection lost.") => {
  const hit = (q: string) => { if (times > 0 && q.includes(bad)) { times--; throw new Error(text); } };
  const wrap = (st: D1PreparedStatement, q: string): object => ({ st, q, bind: (...x: unknown[]) => wrap(st.bind(...x), q),
    all: async () => { hit(q); return st.all(); }, run: async () => { hit(q); return st.run(); }, first: async (c: string) => { hit(q); return c ? st.first(c) : st.first(); } });
  return { prepare: (q: string) => wrap(env.DB.prepare(q), q), batch: async (l: { st: D1PreparedStatement; q: string }[]) => { l.forEach((x) => hit(x.q)); return env.DB.batch(l.map((x) => x.st)); } } as unknown as D1Database;
};
const breakSender = (...x: Parameters<typeof flaky>) => inSender(async (o) => { o.env = { ...env, DB: flaky(...x) }; });
/** Xatodan keyingi bir daqiqalik kutishni o'tkazib yuboradi */
const wake = async () => { await inSender(async (_, s) => { await s.storage.delete("paused"); await s.storage.setAlarm(Date.now()); }); await drain(); };
const asks = (id = 1) => telegram.of("sendMessage", id).filter((c) => c.body.text.startsWith("⏳"));
const posts = (id = 1) => telegram.of("sendMessage", id).filter((c) => /^(🚕|🙋)/.test(c.body.text));
/** E'lon bor, navbat tinch, so'rov vaqti kelgan */
const asked = async (id = 1) => { await driver(id); const { post } = (await taxi(id)).data; await drain(); telegram.calls = []; clock(post.exp - 60); await tick(env); return post; };

describe("Telegram javobi", () => {
  it("HTML 502: xabar qabul qilinmagan, keyin qayta yuboriladi", async () => {
    const post = await asked(); telegram.reply = () => new Response("<html>502</html>", { status: 502 }); await drain();
    expect(await one("SELECT status, attempts FROM outbox WHERE kind = 'ask'")).toEqual({ status: "pending", attempts: 1 });
    telegram.reply = null; telegram.calls = []; await env.DB.prepare("UPDATE outbox SET not_before = 0").run(); await wake();
    expect(asks()).toHaveLength(1); expect(asks()[0].body.text).toContain(timeOf(post.exp));
  });
  it("HTML 502: yangi boshqaruv xabari ham keyin yuboriladi", async () => {
    await driver(1); await drain(); telegram.reply = () => new Response("<html>502</html>", { status: 502 }); await taxi(1); await drain();
    expect(await one("SELECT message_id FROM bot_messages")).toEqual({ message_id: null });
    telegram.reply = null; telegram.calls = []; await env.DB.prepare("UPDATE bot_messages SET next_at = 0").run(); await wake(); expect(posts()).toHaveLength(1);
  });
  it("200 bo'lib javobi buzilsa, xabar ketgan bo'lishi mumkin: qayta yuborilmaydi", async () => {
    await asked(); telegram.reply = () => new Response("<html>", { status: 200 }); await drain();
    expect((await one("SELECT status FROM outbox WHERE kind = 'ask'")).status).toBe("failed"); expect(asks()).toHaveLength(1);
  });
  it("Telegram so'rovni yoki boshqaruv xabarini rad etsa, admin xabar oladi", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); const told = () => telegram.of("sendMessage", ADMIN).map((c) => c.body.text).join("\n");
    const post = await asked(); telegram.reply = (c) => (c.body.chat_id === 1 ? { ok: false, error_code: 400, description: "Bad Request: xato" } : null);
    await drain(); expect(told()).toMatch(/: sender\.send\nask: 400 Bad Request: xato/);
    await op(1, post.id, "take"); await drain(); expect(told()).toMatch(/: sender\.mirror\n400 Bad Request: xato/);
  });
  it("bir vaqtda ko'pi bilan 5 ta ulanish", async () => {
    for (let i = 1; i <= 12; i++) await env.DB.prepare("INSERT INTO outbox (user_id, kind, prio, payload, dedupe, not_before, expires_at, created_at) VALUES (?1, 'text', 0, '{\"text\":\"x\"}', ?1, 0, 9999999999, 0)").bind(i).run();
    let now = 0, max = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((async (u: string, i: RequestInit) => { max = Math.max(max, ++now); await sleep(5); now--; return telegram.fetch(u, i); }) as typeof fetch);
    await wake(); expect(telegram.of("sendMessage")).toHaveLength(12); expect(max).toBe(5);
  });
  it("429: shu partiyaning qolgani yuborilmaydi va yo'qolmaydi, uzun pauza qoladi", async () => {
    for (let i = 1; i <= 12; i++) await env.DB.prepare("INSERT INTO outbox (user_id, kind, prio, payload, dedupe, not_before, expires_at, created_at) VALUES (?1, 'text', 0, '{\"text\":\"x\"}', ?1, 0, 9999999999, 0)").bind(i).run();
    let n = 0; telegram.reply = () => ({ ok: false, error_code: 429, description: "Too Many", parameters: { retry_after: n++ ? 3 : 600 } });
    await inSender(async (o) => o.jobs(nowSec(), 20, 2));
    expect(telegram.of("sendMessage")).toHaveLength(5);
    expect(await one("SELECT count(*) AS n FROM outbox WHERE status = 'pending'")).toEqual({ n: 12 });
    expect(await inSender((_, s) => s.storage.get<number>("paused") as Promise<number>)).toBeGreaterThan(nowSec() + 500);
  });
  it("boshqaruv xabarlarida 429 bo'lsa, qolgani yuborilmaydi va kechiktiriladi", async () => {
    for (let i = 1; i <= 8; i++) { await driver(i); await taxi(i); } await drain(); telegram.calls = [];
    await env.DB.prepare("UPDATE bot_messages SET want_rev = shown_rev + 1").run();
    telegram.reply = () => ({ ok: false, error_code: 429, description: "x", parameters: { retry_after: 600 } }); await inSender(async (o) => o.mirrors(nowSec()));
    expect(telegram.calls).toHaveLength(5); expect(await one(`SELECT count(*) AS n FROM bot_messages WHERE next_at > ${nowSec() + 500} AND message_id > 0`)).toEqual({ n: 8 });
  });
  it("boshqaruv xabarlarida 429 bo'lsa, navbatdagi ish ham kutadi", async () => {
    await driver(1); await drain(); telegram.calls = [];
    telegram.reply = (c) => (c.body.text?.startsWith("🚕") ? { ok: false, error_code: 429, description: "x", parameters: { retry_after: 600 } } : null);
    await env.DB.prepare("INSERT INTO outbox (user_id, kind, prio, payload, dedupe, not_before, expires_at, created_at) VALUES (5, 'text', 0, '{\"text\":\"x\"}', 'x', 0, 9999999999, 0)").run();
    await taxi(1); await drain(); expect(telegram.of("sendMessage", 5)).toHaveLength(0);
    expect(await inSender((_, s) => s.storage.getAlarm() as Promise<number>)).toBeGreaterThan(Date.now() + 500_000);
  });
});

describe("baza yuborish paytida yiqilsa", () => {
  it("e'lonni o'qish yiqilsa, hali ketmagan xabar navbatda qoladi", async () => {
    await asked(); await breakSender("FROM posts p JOIN users"); await drain(); expect(asks()).toHaveLength(0);
    await wake(); expect(asks()).toHaveLength(1);
  });
  it("\"yuborildi\" belgisi yiqilsa ham", async () => {
    await asked(); await breakSender("SET status = 'sent'"); await drain(); expect(asks()).toHaveLength(0);
    await wake(); expect(asks()).toHaveLength(1);
  });
  it("yuborilgandan keyingi yozuv yiqilsa: ketgani takrorlanmaydi, 5xx olgani qaytadi", async () => {
    await asked(1); telegram.reply = () => new Response("", { status: 503 }); await breakSender("INSERT INTO counters"); await drain();
    expect((await one("SELECT status FROM outbox WHERE kind = 'ask'")).status).toBe("sent"); expect(asks()).toHaveLength(1);
    telegram.reply = null; await wake(); expect((await one("SELECT status FROM outbox WHERE kind = 'ask'")).status).toBe("pending");
    await env.DB.prepare("UPDATE outbox SET not_before = 0").run(); await wake(); await wake(); expect(asks()).toHaveLength(2);
  });
  it("boshqaruv xabarining raqami yo'qolmaydi: keyin tahrirlanadi, ikkinchisi ketmaydi", async () => {
    await driver(1); await drain(); telegram.calls = []; await breakSender("SET message_id = j.m"); const { post } = (await taxi(1)).data; await drain();
    await op(1, post.id, "take"); await wake();
    expect(posts()).toHaveLength(1); expect(telegram.of("editMessageText", 1).at(-1)!.body.text).toContain("3 orın qaldı");
  });
  it("kutib turgan yozuv baza hali tuzalmagan bo'lsa ham o'chib ketmaydi", async () => {
    await driver(1); await drain(); telegram.calls = []; await breakSender("SET message_id = j.m", 2); await taxi(1); await drain(); await wake();
    expect(await one("SELECT message_id FROM bot_messages")).toEqual({ message_id: -1 }); await wake(); expect((await one("SELECT message_id AS n FROM bot_messages")).n).toBeGreaterThan(0); expect(posts()).toHaveLength(1);
  });
  it("tuzalmaydigan yozuv navbatni to'xtatib qo'ymaydi", async () => {
    await asked(); await inSender((_, s) => s.storage.put("unsaved", [["UPDATE yoq SET x = 1"]])); await wake();
    expect(asks()).toHaveLength(1);
  });
});

describe("boshqaruv xabari", () => {
  it("javobi yo'qolgan xabar tugma bosilganda tiklanadi, ikkinchisi yuborilmaydi", async () => {
    await driver(1); await drain(); telegram.calls = []; telegram.reply = (c) => { if (c.method === "sendMessage") throw new Error("timeout"); return null; };
    const { post } = (await taxi(1)).data; await drain(); telegram.reply = null;
    expect(await one("SELECT message_id FROM bot_messages")).toEqual({ message_id: -1 });
    await op(1, post.id, "take"); await drain(); expect(telegram.of("editMessageText")).toHaveLength(0);
    await tap(1, `take:${post.id}:1`, 77); await drain();
    expect(answer()).toBe("Bos orın: 2");
    expect(telegram.of("editMessageText", 1).at(-1)!.body).toMatchObject({ message_id: 77, text: expect.stringContaining("2 orın qaldı") });
    expect(posts()).toHaveLength(1);
  });
  it("javob kutilayotganda tugma bosilib raqami topilsa, u o'chib ketmaydi", async () => {
    await driver(1); await drain();
    vi.spyOn(globalThis, "fetch").mockImplementation((async (u: string, i: RequestInit) => {
      if (!String(u).endsWith("/sendMessage")) return telegram.fetch(u, i);
      await env.DB.prepare("UPDATE bot_messages SET message_id = 77, shown_rev = 0").run(); throw new Error("timeout");
    }) as typeof fetch);
    await taxi(1); await drain(); expect(await one("SELECT message_id FROM bot_messages")).toEqual({ message_id: 77 }); expect(telegram.of("editMessageText", 1).at(-1)!.body.message_id).toBe(77);
  });
  it("so'rov xabarining raqami boshqaruv xabariniki deb olinmaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await drain(); await env.DB.prepare("UPDATE bot_messages SET message_id = -1").run();
    await tap(1, `fill:${post.id}:x${post.exp}`, 88, "⏳ Ele orın bar ma?"); await drain(); expect(await one("SELECT message_id FROM bot_messages")).toEqual({ message_id: -1 });
  });
  it("takror bosishda haqiqiy son aytiladi", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await drain(); await tap(1, `take:${post.id}:1`, 101); await op(1, post.id, "take");
    await tap(1, `take:${post.id}:1`, 101); expect(answer()).toBe("Bos orın: 2"); expect((await boot(1)).mine[0].free).toBe(2);
  });
  it("vaqt sana bilan yoziladi: ertasiga ham to'g'ri", async () => {
    await driver(1); const at = nowSec() + DAY, [, m, d] = dateOf(at).split("-");
    await taxi(1, { kind: "sched", date: dateOf(at), time: "07:30" }); await drain(); expect(posts()[0].body.text).toContain(`🕐 ${d}.${m} 07:30`);
  });
  it("so'rov qaysi e'lon haqida ekanini aytadi", async () => {
    await asked(); await drain(); expect(asks()[0].body.text).toMatch(/^⏳ .*\n.*\n\n🚕 <b>Nókis → Kegeyli<\/b>\n📍 Bazar → Oray\n🕐 Házir, tolsa ketemen$/);
  });
});

describe("bot tugmasi", () => {
  const applied = async (f: () => Promise<unknown>) => { const spy = vi.spyOn(Hub.prototype, "apply"); await f(); const n = spy.mock.calls.length; spy.mockRestore(); return n; };
  it("hech narsa o'zgarmasa tarqatilmaydi; uzaytirish javobi o'rinlar haqida emas", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await drain();
    expect(await applied(() => tap(1, `free:${post.id}:1`, 101))).toBe(0); expect(answer()).toBe("Orın sanı ózgermedi");
    expect(await applied(() => tap(1, `extend:${post.id}:${post.exp}`, 102, "⏳"))).toBe(0);
    expect(answer()).toBe(`${timeOf(post.exp)} ǵa shekem uzaytıldı`); expect(telegram.of("editMessageReplyMarkup", 1)).toHaveLength(1);
    expect(await applied(() => tap(1, `take:${post.id}:1`, 101))).toBe(1);
    await op(1, post.id, "close"); expect(await applied(() => tap(1, `take:${post.id}:2`, 101))).toBe(0); expect(answer()).toBe("Daǵaza jabılǵan");
    expect(telegram.of("editMessageReplyMarkup", 1)).toHaveLength(1);
  });
  it("bazaga yozilib, tarqatilmay qolgan bosish qaytarilsa, tarqatiladi", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await drain(); await applyOp(env, 1, post.id, "take", "b:take:1");
    expect(await applied(() => tap(1, `take:${post.id}:1`, 101))).toBe(1); expect(answer()).toBe("Bos orın: 3");
  });
  it("allaqachon to'lgan e'londa «Toldı»: haqiqiy holat aytiladi va tugmalar olinadi", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await op(1, post.id, "fill"); await tap(1, `fill:${post.id}:x${post.exp}`, 102, "⏳");
    expect(answer()).toBe("Toldı"); expect(telegram.of("editMessageReplyMarkup", 1)).toHaveLength(1);
  });
  it("chegarada sababi aytiladi va tarqatilmaydi; tugmalar qoladi, yopish esa ishlaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await drain(); const busy = "Júdá kóp ózgerttińiz. Keyinirek qayta urınıń.";
    for (const full of [`UPDATE posts SET ops_n = ${LIMITS.opsPerMinute}, ops_at = ${nowSec()}`, `UPDATE users SET ops_n = ${LIMITS.changesPerDay}, ops_day = ${Math.floor(nowSec() / DAY)}`]) {
      await env.DB.batch([env.DB.prepare("UPDATE posts SET ops_n = 0"), env.DB.prepare(full)]);
      for (const o of [`take:${post.id}:1`, `fill:${post.id}:x${post.exp}`]) { expect(await applied(() => tap(1, o, 102, "⏳"))).toBe(0); expect(answer()).toBe(busy); }
    }
    expect(telegram.of("editMessageReplyMarkup")).toHaveLength(0); expect((await boot(1)).mine[0].free).toBe(4);
    await tap(1, `close:${post.id}:1`, 101); expect(answer()).toBe("Daǵaza jabıldı");
  });
  it("baza yiqilsa odam xabardor bo'ladi, update qayta yuborilmaydi, qayta bosish bir marta hisoblanadi", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    const send = (DB?: D1Database) => request(new Request("https://x/bot/webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": "hook-secret" }, body: JSON.stringify({ update_id: 1, callback_query: { id: "1", from: from(1), chat_instance: "1", data: `take:${post.id}:1`, message: { message_id: 5, date: 1, chat: { id: 1, type: "private" }, text: "🚕" } } }) }), DB && { DB });
    expect((await send(flaky("SELECT 1 FROM post_events"))).status).toBe(200); expect(answer()).toBe("Qátelik shıqtı. Qayta urınıń.");
    await send(); await send(); expect((await boot(1)).mine[0].free).toBe(3);
  });
});

describe("webhook", () => {
  const raw = (body: object, DB?: D1Database) => request(new Request("https://x/bot/webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": "hook-secret" }, body: JSON.stringify({ update_id: 1, ...body }) }), DB && { DB });
  const msg = (id: number, x: object) => ({ message: { message_id: 1, date: 1, chat: { id, type: "private", first_name: "x" }, from: from(id), ...x } });
  const hi = msg(1, { text: "/start", entities: [{ type: "bot_command", offset: 0, length: 6 }] });
  it("javob yetmasa ham 200, bloklagan odam belgilanadi", async () => {
    await passenger(1); telegram.reply = () => ({ ok: false, error_code: 403, description: "Forbidden" });
    expect((await raw(hi)).status).toBe(200); expect((await boot(1)).me.botOk).toBe(false);
    telegram.reply = () => { throw new Error("timeout"); }; expect((await raw(hi)).status).toBe(200); expect((await raw(msg(1, { text: "a" }))).status).toBe(200);
    expect((await contact(1, "+998901112233")).status).toBe(200); expect((await boot(1)).me.phone).toBe("+998901112233");
  });
  it("baza uzilsa 500: Telegram qayta yuboradi; koddagi xato esa qayta yuborilmaydi", async () => {
    expect((await raw(hi, flaky("SELECT alphabet", 9))).status).toBe(500);
    expect((await raw(hi, flaky("SELECT alphabet", 9, "D1_ERROR: no such column: x: SQLITE_ERROR"))).status).toBe(200); await drain();
    expect(telegram.of("sendMessage", ADMIN).some((c) => c.body.text.includes("no such column"))).toBe(true);
  });
  it("xizmat xabarlariga javob berilmaydi, yozish ruxsati belgilanadi", async () => {
    await passenger(1); await env.DB.prepare("UPDATE users SET bot_ok = 0 WHERE id = 1").run(); telegram.calls = [];
    await raw(msg(1, { write_access_allowed: { from_request: true } })); await raw(msg(1, { pinned_message: { message_id: 1, date: 1, chat: { id: 1, type: "private" } } }));
    expect(telegram.calls).toEqual([]); expect((await boot(1)).me.botOk).toBe(true);
    for (const x of [{ text: "a" }, { photo: [] }, { sticker: {} }, { voice: {} }]) await raw(msg(1, x)); expect(telegram.of("sendMessage", 1)).toHaveLength(4);
  });
});

describe("bot yana yoza olsa", () => {
  it("bloklangan paytda berilgan e'lonning boshqaruv xabari keladi, takror /start da ikkinchisi yo'q", async () => {
    for (const [id, on] of [[1, () => start(1)], [2, () => member(2, "member")], [3, () => api(3, "PATCH", "/me", { botOk: true })]] as const) {
      await driver(id); await member(id, "kicked"); await taxi(id); await drain(); expect(posts(id)).toHaveLength(0);
      await on(); await drain(); expect(posts(id)).toHaveLength(1); await start(id); await member(id, "member"); await drain(); expect(posts(id)).toHaveLength(1);
    }
  });
  it("ruqsat va rol bitta so'rovda kelsa, yopilgan e'lonning xabari yuborilmaydi", async () => {
    await driver(1); await member(1, "kicked"); await taxi(1); await drain();
    expect((await api(1, "PATCH", "/me", { botOk: true, role: "passenger", name: "Ali" })).data).toMatchObject({ botOk: true, role: "passenger", name: "Ali" });
    await drain(); expect((await boot(1)).mine).toEqual([]); expect(posts().filter((c) => c.body.reply_markup.inline_keyboard.flat().some((b: any) => b.callback_data?.startsWith("take")))).toHaveLength(0);
  });
  it("yuborishda blok aniqlansa ham; eskirib qolgan xabar yangilanadi", async () => {
    await driver(1); await drain(); telegram.reply = () => ({ ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }); const { post } = (await taxi(1)).data; await drain();
    telegram.reply = null; telegram.calls = []; await start(1); await drain(); expect(posts()).toHaveLength(1);
    await member(1, "kicked"); await op(1, post.id, "take"); await drain(); expect(telegram.of("editMessageText")).toHaveLength(0);
    await start(1); await drain(); expect(telegram.of("editMessageText", 1).at(-1)!.body.text).toContain("3 orın qaldı"); expect(posts()).toHaveLength(1);
  });
});

describe("Sender uyg'onishi", () => {
  const alarm = () => inSender((_, s) => s.storage.getAlarm() as Promise<number>);
  it("partiyadan keyingi tanaffusni yangi ish qisqartirmaydi", async () => {
    await inSender(async (o, s) => { o.last = Date.now() + 5000; await s.storage.setAlarm(Date.now() + 6000); }); const t = Date.now();
    await sender(env).kick(); expect(await alarm()).toBeGreaterThan(t + 5500);
  });
  it("ish tugayotganda kelgan yangi ish keyingi vaqtga surilmaydi", async () => {
    await asked(); await drain(); await env.DB.prepare("INSERT INTO outbox (user_id, kind, prio, payload, dedupe, not_before, expires_at, created_at) VALUES (5, 'text', 0, '{}', 'x', ?, 9999999999, 0)").bind(nowSec() + 900).run();
    await inSender(async (o, s) => { const real = o.state.bind(o); o.state = async (n: number) => { const r = await real(n); await s.storage.setAlarm(Date.now() + 2000); return r; }; await o.alarm(); });
    expect(await alarm()).toBeLessThan(Date.now() + 5000);
  });
});

describe("limit va kuzatuv", () => {
  it("90% da eslatmalar to'xtaydi, boshqaruv xabari va muddat ishlaydi", async () => {
    const post = await asked(); await drain(); expect(asks()).toHaveLength(1);
    await driver(2); await saveUsage(env, { at: nowSec(), day: new Date(Date.now()).toISOString().slice(0, 10), write: 91_000 }, nowSec());
    const b = (await taxi(2)).data.post; await drain(); expect(posts(2)).toHaveLength(1);
    clock(b.exp - 60); await saveUsage(env, { at: nowSec(), day: new Date(Date.now()).toISOString().slice(0, 10), write: 91_000 }, nowSec());
    await tick(env); await drain(); expect(asks(2)).toHaveLength(0); expect(await one("SELECT count(*) AS n FROM outbox WHERE user_id = 2")).toEqual({ n: 0 });
    clock(b.exp + 5); expect(await tick(env)).toContain(b.id); expect(post.id).not.toBe(b.id);
  });
  it("Durable Object davomiyligi ham sanaladi, u olinmasa qolgani yoziladi", async () => {
    const sums = (dur: boolean) => (_: string, i: RequestInit) => (String(i.body).includes("durableObjectsPeriodic") ? (dur ? { data: { viewer: { accounts: [{ rows: [{ sum: { duration: 9_500.4 } }] }] } } } : { errors: [{ message: "unknown field" }] }) : { data: { viewer: { accounts: [{ rows: [{ sum: { requests: 5, rowsRead: 1, rowsWritten: 1 } }] }] } } });
    const usage = async () => JSON.parse((await one("SELECT value FROM settings WHERE key = 'usage'")).value);
    telegram.other = sums(true); await checkUsage(env); expect(await usage()).toMatchObject({ dur: 9500, pct: 73 }); await drain(); expect(telegram.of("sendMessage", ADMIN).at(-1)!.body.text).toContain("73%");
    telegram.calls = []; telegram.other = sums(false); await checkUsage(env); expect(await usage()).toMatchObject({ req: 5, pct: 0 }); expect((await usage()).dur).toBeUndefined(); await drain(); expect(telegram.of("sendMessage")).toHaveLength(0);
  });
  it("webhook boshqa manzilda yoki xato bersa, adminga kuniga bir marta", async () => {
    const info = (x: object) => { telegram.reply = (c) => (c.method === "getWebhookInfo" ? { ok: true, result: x } : null); }, state = async () => JSON.parse((await one("SELECT value FROM settings WHERE key = 'bot'")).value);
    const alerts = () => telegram.of("sendMessage", ADMIN).filter((c) => c.body.text.includes("botqa"));
    info({ url: `${env.APP_URL}/bot/webhook`, last_error_date: nowSec() - 9000, last_error_message: "eski" }); await scheduled(env, Math.ceil(nowSec() / 3600) * 3600 + 300); await drain();
    expect(alerts()).toHaveLength(0); expect((await state()).err).toBeNull();
    const last = { url: `${env.APP_URL}/bot/webhook`, last_error_date: nowSec() - 60, last_error_message: "500" };
    info({ ...last, pending_update_count: 0 }); await checkBot(env); await drain(); expect(alerts()).toHaveLength(0); expect((await state()).err).toBeNull(); // xato bo'lgan, keyin yetib kelgan
    info({ ...last, pending_update_count: 2 }); await checkBot(env); expect((await state()).err).toContain("500"); await drain(); telegram.calls = []; await env.DB.prepare("DELETE FROM outbox").run();
    info({ url: "https://boshqa/x" }); await checkBot(env); await checkBot(env); await drain();
    expect(alerts()).toHaveLength(1); expect((await state()).err).toBeTruthy();
    telegram.reply = (c) => (c.method === "getWebhookInfo" ? { ok: false, error_code: 401, description: "Unauthorized" } : null); await checkBot(env); expect((await state()).err).toContain("401");
  });
  it("baza yiqilsa ham admin xabar oladi, soatiga bitta", async () => {
    const e = { ...env, DB: flaky("INSERT", 9) }; for (const w of ["a", "b"]) await report(e, w, new Error("D1_ERROR: <x>"));
    expect(telegram.of("sendMessage", ADMIN).map((c) => c.body.text)).toEqual(["⚠️ Kettik (local): a\nD1_ERROR:  x "]);
  });
  it("navbatsiz xabar Telegram uzilishida yo'qolmaydi: keyingi xatoda yana urinadi", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); const limit = () => report(env, "a", new Error("D1_ERROR: exceeded its daily limit"));
    telegram.reply = () => new Response("x", { status: 502 }); await limit(); telegram.reply = null; telegram.calls = [];
    await limit(); await limit(); expect(telegram.of("sendMessage", ADMIN)).toHaveLength(1);
  });
  it("tugmadan keyingi fon ishi yiqilsa, admin biladi", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); await driver(1); const { post } = (await taxi(1)).data; await drain(); const id = (await one("SELECT message_id AS n FROM bot_messages")).n;
    await env.DB.prepare("UPDATE bot_messages SET message_id = -1").run();
    await env.DB.prepare("CREATE TRIGGER uzilish BEFORE UPDATE OF message_id ON bot_messages BEGIN SELECT RAISE(ABORT, 'uzildi'); END").run();
    await tap(1, `take:${post.id}:1`, id); await env.DB.prepare("DROP TRIGGER uzilish").run(); await drain();
    expect(telegram.of("sendMessage", ADMIN).at(-1)?.body.text).toContain("uzildi");
  });
  it("bot tokeni logga ham, adminga ham, bazaga ham tushmaydi", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {}), token = `12345678:${"A".repeat(35)}`, e = new Error(`Invalid URL: https://api.telegram.org/bot${token}/x`);
    await report(env, "navbat orqali", e); await report({ ...env, DB: flaky("INSERT", 9) }, "navbatsiz", e); await drain();
    vi.spyOn(globalThis, "fetch").mockRejectedValue(e); await checkBot(env);
    const sent = telegram.of("sendMessage", ADMIN).map((c) => c.body.text); expect(sent).toHaveLength(2); for (const x of sent) expect(x).toContain("bot token /x");
    const db = await one("SELECT (SELECT group_concat(payload || dedupe) FROM outbox) AS o, (SELECT value FROM settings WHERE key = 'bot') AS b"); expect(db.b).toContain("<token>");
    expect(JSON.stringify([sent, db, log.mock.calls])).not.toContain("AAAA");
  });
  it("navbat va jonli ro'yxat xatosi adminga boradi, logda odamning ID si yo'q", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await driver(712345); await drain(); telegram.reply = (c) => (c.body.chat_id === 712345 ? { ok: false, error_code: 400, description: "Bad Request: can't parse entities" } : null);
    await taxi(712345); await drain(); expect(telegram.of("sendMessage", ADMIN).at(-1)!.body.text).toContain("can't parse entities");
    expect(JSON.stringify(log.mock.calls)).not.toContain("712345");
    telegram.reply = null; vi.spyOn(Hub.prototype, "apply").mockRejectedValue(new Error("hub yiqildi"));
    await op(712345, (await boot(712345)).mine[0].id, "take"); await drain(); expect(telegram.of("sendMessage", ADMIN).at(-1)!.body.text).toContain("hub.apply");
  });
});

describe("bot sozlash", () => {
  const setup = async (over: object) => { telegram.calls = []; const r = await request(new Request("https://x/bot/setup", { method: "POST", headers: { "x-setup-key": "hook-secret" } }), over as Record<string, unknown>); return [r.status, ((await r.json()) as { error?: string }).error, telegram.calls.map((c) => c.method)]; };
  it("xato sozlamada webhook'ga tegilmaydi va sababi aytiladi", async () => {
    telegram.reply = (c) => (c.method === "getMe" ? { ok: true, result: { username: "kettik_local_bot" } } : null);
    for (const x of ["", undefined]) expect(await setup({ ADMIN_IDS: x })).toEqual([500, expect.stringContaining("secret put ADMIN_IDS"), []]);
    expect(await setup({ BOT_USERNAME: "PRODUCTION_BOT_USERNAME" })).toEqual([500, expect.stringContaining("BOT_USERNAME"), []]);
    expect(await setup({ BOT_USERNAME: "boshqa_bot" })).toEqual([500, expect.stringContaining("kettik_local_bot"), ["getMe"]]);
    // Alohida kalit bilan kirilsa ham webhook kaliti kerak: usiz Telegram xabarlari 401 bilan rad etilardi
    expect(await setup({ SETUP_KEY: "hook-secret", WEBHOOK_SECRET: undefined })).toEqual([500, expect.stringContaining("WEBHOOK_SECRET"), []]);
    expect((await setup({}))[2]).toEqual(["getMe", "setWebhook", "setChatMenuButton", "setMyCommands", "getWebhookInfo"]);
  });
});

describe("jonli ulanish chegaralari", () => {
  const sockets = () => inHub(async (_, s) => s.getWebSockets().filter((w) => w.readyState === 1).length);
  /** Yopilish kodi kelguncha */
  const done = async (...l: { code: number }[]) => { for (let i = 0; i < 200 && l.some((x) => !x.code); i++) await sleep(10); };
  const got = async (l: unknown[], n: number) => { for (let i = 0; i < 200 && l.length < n; i++) await sleep(10); };
  const closed = (ws: WebSocket) => { const x = { code: 0 }; ws.addEventListener("close", (e) => { x.code = e.code; }); return x; };
  it("tirik qurilmalar uzilmaydi: ortiqchasi rad etiladi, uzilgani o'rniga yangisi ulanadi", async () => {
    await passenger(3); const l = []; for (let i = 0; i < 5; i++) l.push(await live(3, undefined, true)); const c = l.map((x) => closed(x.ws!));
    expect((await connect(3, "{}")).status).toBe(429); await sleep(30); expect(c.map((x) => x.code)).toEqual([0, 0, 0, 0, 0]); expect(await sockets()).toBe(5);
    clock(nowSec() + 60); for (const x of l.slice(1)) x.ws!.send("ping"); await sleep(50); // birinchisi jim: telefon tarmoqdan chiqib ketgan
    expect((await connect(3, "{}")).status).toBe(101); await done(c[0]); expect(c.map((x) => x.code)).toEqual([1001, 0, 0, 0, 0]); expect(await sockets()).toBe(5);
    await passenger(4); expect((await connect(4, "{}")).status).toBe(101);
  });
  it("tez-tez so'ralsa yoki uzun xabar kelsa ulanish yopiladi, odatdagi filtr almashtirish esa yo'q", async () => {
    await passenger(3); const a = await live(3), x = closed(a.ws!);
    for (let i = 0; i < 9; i++) a.ws!.send(JSON.stringify({ t: "sub", r: { fd: i, td: null } })); await got(a.msgs, 10); expect(x.code).toBe(0); expect(a.msgs).toHaveLength(10);
    clock(nowSec() + 11); a.ws!.send(JSON.stringify({ t: "sub", r: { fd: 1, td: null } })); await got(a.msgs, 11); expect(a.msgs).toHaveLength(11);
    for (let i = 0; i < 15; i++) a.ws!.send("x"); await sleep(50); await done(x); expect(x.code).toBe(1008);
    const b = await live(3), y = closed(b.ws!); b.ws!.send(JSON.stringify({ t: "sub", r: { fd: 1, td: null }, x: "a".repeat(600) })); await done(y); expect(y.code).toBe(1009); expect(b.msgs).toHaveLength(1);
  });
  it("hisob o'chsa yoki raqam boshqaga o'tsa ulanish uziladi, qayta ulanib bo'lmaydi", async () => {
    await passenger(3); await passenger(4); const a = await live(3), b = await live(4), x = closed(a.ws!), y = closed(b.ws!);
    const ad = (await need(4)).data.post; await api(3, "DELETE", "/me"); await contact(5, "+998900000004"); await done(x, y);
    // Uzilishdan oldin e'loni yopilganini ham ko'radi, sababi botda aytiladi
    expect(b.msgs.some((m) => m.t === "mine" && m.p.id === ad.id && m.p.status === "closed")).toBe(true);
    await drain(); expect(telegram.of("sendMessage", 4).at(-1)!.body.text).toContain("basqa Telegram akkauntına");
    expect([x.code, y.code]).toEqual([1008, 1008]); expect([...a.msgs, ...b.msgs].some((m) => m.t === "blocked")).toBe(false);
    expect((await connect(3, "{}")).status).toBe(403); expect((await connect(4, "{}")).status).toBe(403);
  });
  it("bir kundan eski ulanish yangi imzo so'raydi", async () => {
    await passenger(3); await passenger(4); const a = await live(3), x = closed(a.ws!); clock(nowSec() + DAY + 60); const b = await live(4), y = closed(b.ws!);
    await hub(env).resync(); await done(x); expect([x.code, y.code]).toEqual([1008, 0]);
  });
});

describe("jonli ro'yxat holati", () => {
  it("yopilgan e'lonni kechikkan eski yangilanish qaytarmaydi, tenglashtirishdan keyin ham", async () => {
    await driver(1); await passenger(3); const { post } = (await taxi(1)).data, a = await live(3), old = await loadRows(env, [post.id]);
    await op(1, post.id, "close"); await a.wait("del"); await hub(env).resync(); await hub(env).apply(old); await sleep(30);
    expect(a.msgs.filter((m) => m.t === "up")).toHaveLength(0); expect((await (await live(1)).wait("snap")).posts).toHaveLength(0);
    clock(nowSec() + 400); await hub(env).resync(); expect(await inHub(async (o) => o.revs.size)).toBe(0);
  });
  it("chegara taksi va yo'lovchilarga alohida", async () => {
    const ids = "WITH RECURSIVE c(i) AS (SELECT 5000 UNION ALL SELECT i + 1 FROM c WHERE i < 5000 + ?1)";
    await env.DB.batch([env.DB.prepare(`${ids} INSERT INTO users (id, created_at) SELECT i, 1 FROM c`).bind(LIMITS.list),
      env.DB.prepare(`${ids} INSERT INTO posts (owner_id, kind, from_district, from_stop, to_district, to_stop, seats_total, seats_free, expires_at, created_at, updated_at) SELECT i, 'now', 1, 1, 2, 3, 4, 4, ?2, 1, ?2 + i FROM c`).bind(LIMITS.list, nowSec() + 900)]);
    await passenger(2); const { post } = (await need(2)).data; await driver(4);
    const { posts } = await (await live(4)).wait("snap"); expect(posts).toHaveLength(LIMITS.list + 1); expect(posts.some((p) => p.id === post.id)).toBe(true);
  });
  it("uyg'ongan obyekt tenglashtirishda ro'yxatni bir marta, tarqatishda umuman o'qimaydi", async () => {
    await driver(1); await passenger(3); const { post } = (await taxi(1)).data; await live(3); await evictDurableObject(hub(env));
    const reads = await inHub(async (o) => { let n = 0; const q = o.query.bind(o); o.query = () => { n++; return q(); }; await o.apply(await loadRows(env, [post.id])); const a = n; await o.resync(); return [a, n]; });
    expect(reads).toEqual([0, 1]);
  });
  it("baza eski nusxadan tiklansa, ro'yxat va ilova eski katta `rev` da qolib ketmaydi", async () => {
    await driver(1); await passenger(3); const { post } = (await taxi(1)).data, a = await live(3);
    const had = (await op(1, post.id, "take")).data.post; await op(1, post.id, "take"); const cache = (await boot(1)).mine; await a.wait("up", (m) => m.p.free === 2);
    await env.DB.prepare("UPDATE posts SET seats_free = 4, rev = 1 WHERE id = ?").bind(post.id).run(); await hub(env).resync();
    expect((await a.wait("snap", (m) => m.posts[0]?.free === 4)).posts).toHaveLength(1); await a.wait("places");
    await op(1, post.id, "take"); await a.wait("up", (m) => m.p.rev === 2 && m.p.free === 3);
    // Ilova: so'rovdan oldin turgan nusxa serverdagini bosmaydi, yo'lda kelgani esa bosadi (store.ts, boot)
    const server = (await boot(1)).mine, pick = (l: MyPost[], before: MyPost[]) => freshMine(server, l.filter((p) => !before.includes(p))).open[0].rev;
    expect(pick(cache, cache)).toBe(2); expect(pick([{ ...had, rev: 9 }], cache)).toBe(9);
  });
});
