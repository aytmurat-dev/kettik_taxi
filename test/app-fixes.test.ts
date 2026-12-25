// Ilovaning sof mantig'i (app/src/logic.ts) va u tayanadigan server javoblari
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { EMPTY, caret, cleanFilter, endsOf, limitOver, mergeMine, prefill, sameWay, validCache } from "../app/src/logic";
import { fitPlate, showSum } from "../shared/rules";
import { ADMIN as ADMIN_TEXT, APP, BOT, tr } from "../shared/texts";
import { toTs } from "../shared/time";
import { toCyr } from "../shared/translit";
import type { MyPost, Places } from "../shared/types";
import { ADMIN, admin, api, boot, driver, initData, op, passenger, request, stops, taxi } from "./helpers";

const mine = (id: number, rev: number, over: Partial<MyPost> = {}) => ({ id, rev, status: "active", kind: "now", free: 3, fd: 1, fs: 1, td: 2, ts: 3, door: false, price: 20000, people: 0, note: "", at: null, ...over }) as MyPost;
const places = {
  v: 1,
  districts: [{ id: 1, lat: "A", cyr: "A" }, { id: 2, lat: "B", cyr: "B" }, { id: 3, lat: "C", cyr: "C", off: 1 }],
  stops: [{ id: 1, d: 1, lat: "a1", cyr: "" }, { id: 2, d: 1, lat: "a2", cyr: "", off: 1 }, { id: 3, d: 2, lat: "b1", cyr: "" }, { id: 4, d: 2, lat: "b2", cyr: "" }, { id: 5, d: 3, lat: "c1", cyr: "" }],
} as Places;

describe("mening e'lonim", () => {
  it("kechikkan xabar yopilgan e'lonni qayta ochmaydi", () => {
    const s = { mine: [], last: mine(1, 5, { status: "closed" }) };
    expect(mergeMine(s, mine(1, 4))).toBeNull();
    expect(mergeMine(s, mine(2, 1))).toEqual({ mine: [mine(2, 1)], last: s.last });
  });
  it("yopilgani oxirgi e'longa o'tadi, eskirgan son tashlanadi", () => {
    const s = { mine: [mine(1, 4), mine(2, 1)], last: null }, shut = mine(1, 5, { status: "closed" });
    expect(mergeMine(s, shut)).toEqual({ mine: [mine(2, 1)], last: shut });
    expect(mergeMine(s, mine(1, 3))).toBeNull();
    expect(mergeMine(s, mine(1, 5, { free: 1 }))!.mine.map((p) => p.free)).toEqual([1, 3]);
    // Eski e'lon haqidagi xabar yangiroq oxirgi e'lonni almashtirmaydi
    expect(mergeMine({ mine: [], last: mine(9, 2, { status: "closed" }) }, shut)!.last!.id).toBe(9);
  });
});

describe("qayta berish", () => {
  const at = toTs("2026-12-24", "06:45")!;
  it("turi va soati ham qoladi", () => {
    expect(prefill(mine(1, 1, { kind: "sched", at }), "repeat")).toMatchObject({ kind: "sched", time: "06:45", fs: 1, ts: 3, price: 20000 });
    expect(prefill(mine(1, 1), "repeat")).toMatchObject({ kind: "now" });
    expect(prefill(mine(1, 1, { kind: "sched", at: at + 120 }), "repeat").time).toBe("06:45"); // forma 5 daqiqalik qadamda
  });
  it("qaytishda yo'nalish almashadi, vaqt esa qayta so'raladi", () => {
    const r = prefill(mine(1, 1, { kind: "sched", at }), "return");
    expect(r).toMatchObject({ fs: 3, ts: 1 }); expect(r).not.toHaveProperty("kind"); expect(r).not.toHaveProperty("time");
  });
  it("yo'lovchi e'loni haydovchi formasida «kelishiladi» bo'lib qolmaydi", () => {
    expect(prefill(mine(1, 1, { kind: "pass", price: null, people: 2 }), "repeat")).toMatchObject({ price: undefined, people: 2 });
    expect(prefill(mine(1, 1, { price: null }), "repeat").price).toBeNull();
  });
});

describe("yo'nalish", () => {
  it("filtrdan faqat tuman kelsa, birinchi ochiq bekati turadi", () => {
    expect(endsOf(places, { fd: 1, td: 2 })).toEqual({ fd: 1, fs: 1, td: 2, ts: 3, door: false });
    expect(endsOf(places, { fd: 2, fs: 4, door: true })).toEqual({ fd: 2, fs: 4, td: null, ts: null, door: true });
  });
  it("avvalgi e'londan faqat bekat kelsa, tumani topiladi", () => expect(endsOf(places, { fs: 1, ts: 4 })).toEqual({ fd: 1, fs: 1, td: 2, ts: 4, door: false }));
  it("yashirilgan bekat va tuman formaga tushmaydi", () => {
    expect(endsOf(places, { fs: 2, ts: 5 })).toEqual({ fd: null, fs: null, td: null, ts: null, door: false });
    expect(endsOf(places, { fd: 3, td: 1, ts: 2 })).toEqual({ fd: null, fs: null, td: 1, ts: 1, door: false });
    const first = { ...places, stops: places.stops.map((x) => (x.id === 3 ? { ...x, off: 1 } : x)) } as Places;
    expect(endsOf(first, { td: 2 })).toMatchObject({ td: 2, ts: 4 });
  });
  it("yashirilgan joy filtrdan tushadi, qolgani tegilmaydi", () => {
    const f = { ...EMPTY, fd: 1, fs: 1, td: 2, ts: 4, n: 3 };
    expect(cleanFilter(f, places)).toEqual(f);
    expect(cleanFilter({ ...f, fs: 2 }, places)).toEqual({ ...f, fs: null });
    expect(cleanFilter({ ...f, td: 3, ts: 5 }, places)).toEqual({ ...f, td: null, ts: null });
    expect(cleanFilter({ ...EMPTY, fd: 3, door: true }, places)).toEqual(EMPTY);
    expect(cleanFilter(f, null)).toBe(f);
  });
  it("narx ikki tomonga bir xil", () => {
    expect(sameWay({ fd: 1, td: 2 }, { fd: 2, td: 1 })).toBe(true);
    expect(sameWay({ fd: null, td: null }, { fd: 1, td: 2 })).toBe(false);
  });
});

describe("kesh, limit, maydonlar", () => {
  it("shakli mos kelmagan nusxa olinmaydi", () => {
    const ok = { posts: [], mine: [], ways: [], places };
    expect(validCache(ok)).toBe(true); expect(validCache({ ...ok, places: null })).toBe(true);
    for (const x of [null, {}, { ...ok, mine: undefined }, { ...ok, places: { v: 1, stops: [] } }]) expect(validCache(x)).toBe(false);
  });
  it("limit 05:00 da yoki yarim soatda qayta tekshiriladi", () => {
    const t = toTs("2026-12-24", "04:50")!;
    expect([limitOver(t, t + 540), limitOver(t, t + 600), limitOver(t + 660, t + 660 + 1799), limitOver(t + 660, t + 660 + 1800)]).toEqual([false, true, false, true]);
  });
  it("kursor o'z belgisi yonida qoladi", () => {
    // "20 000" o'rtasidagi nol o'chirildi: "2| 000" → "2 000"
    expect(caret("2", showSum(2000))).toBe(1);
    expect(caret("12 3", showSum(12345))).toBe(4);
    expect(caret("A 12", fitPlate("A 12 BC", false))).toBe(4);
    expect(caret("а", "A 123")).toBe(1); // kirill harf lotinga o'girilgan
    expect([caret("", "20"), caret("999", "2")]).toEqual([0, 1]);
  });
});

describe("matnlar", () => {
  it("raqam namunasi kirillda ham lotin harflarida", () => expect(tr(APP.e_plate, "cyr", { s: "95 A 123 BC" })).toBe("Номер үлгиси: 95 A 123 BC"));
  it("serverning har bir xato kodi uchun ilovada matn bor", async () => {
    const files = await Promise.all(["admin", "api", "auth", "bot", "env", "index", "posts", "users"].map((f) => import(/* @vite-ignore */ `../worker/${f}.ts?raw`).then((m) => m.default as string)));
    const codes = new Set(files.flatMap((x) => [...x.matchAll(/ApiError\("(\w+)"|[^\w]"(rate\w*)"|\{ e: "(\w+)" \}/g)].map((m) => m[1] ?? m[2] ?? m[3])));
    expect([...codes]).toEqual(expect.arrayContaining(["rate", "rate_day", "rate_post", "rate_phone", "rate_phone_day", "rate_phone_new", "rate_report", "phone_old", "limit", "server"]));
    expect([...codes].filter((k) => !(`e_${k}` in APP))).toEqual([]);
  });
  it("kirillga o'girilganda yot nom buzilmaydi", () => {
    // Qoraqalpoq so'zlarida yolg'iz «c» yo'q: chiqsa, demak nom yoki namuna matn ichida qolib ketgan
    for (const [k, v] of Object.entries({ ...APP, ...BOT, ...ADMIN_TEXT })) expect(toCyr(v), k).not.toMatch(/ц/i);
  });
});

describe("server", () => {
  it("brauzerda ochilgan ilova botga yo'naltiriladi", async () => {
    const r = await request(new Request("https://x/bot/open", { redirect: "manual" }));
    expect([r.status, r.headers.get("location")]).toEqual([302, `https://t.me/${env.BOT_USERNAME}`]);
  });
  it("bloklangan odam admin havolasini oladi, boshqalar olmaydi", async () => {
    await admin(); await passenger(5); await api(ADMIN, "POST", "/admin/users/5/block", { on: true });
    const SUPPORT = "https://t.me/kettik_admin";
    const ask = async (id: number, over = {}) => (await request(new Request("https://x/api/boot", { headers: { authorization: `tma ${await initData(id)}` } }), over)).json();
    expect(await ask(5, { SUPPORT })).toEqual({ e: "blocked", support: SUPPORT });
    expect(await ask(5)).toEqual({ e: "blocked" });
    expect(await ask(6, { SUPPORT })).not.toHaveProperty("support");
  });
  it("ilova ogohlantirish vaqtini oladi va e'lonni o'zi uzaytiradi", async () => {
    await admin(); await stops(); await driver(1); const { post } = (await taxi(1)).data;
    expect((await boot(1)).warn).toBe(15);
    await env.DB.prepare("UPDATE posts SET expires_at = expires_at - 4800 WHERE id = ?").bind(post.id).run();
    const r = (await op(1, post.id, "extend")).data;
    expect(r.result).toBe("ok"); expect(r.post.exp).toBeGreaterThanOrEqual(post.exp);
    // Bot ham shu orada uzaytirgan bo'lsa, ilova buni xato demaydi: javobda yangi muddat bor
    expect((await op(1, post.id, "extend")).data).toMatchObject({ result: "no", post: { exp: r.post.exp } });
  });
  it("xavfsizlik sarlavhasi har muhitning jonli ulanishiga ruxsat beradi", async () => {
    const raw = (f: string) => import(/* @vite-ignore */ `../${f}?raw`).then((m) => m.default as string);
    const [headers, config] = await Promise.all([raw("app/public/_headers"), raw("wrangler.jsonc")]);
    const connect = /connect-src ([^;]+)/.exec(headers)![1].split(" "), urls = [...config.matchAll(/"APP_URL": "https:\/\/([^"/]+)/g)].map((m) => m[1]);
    expect(urls).toHaveLength(2);
    expect(connect).toEqual(["'self'", ...urls.map((h) => `wss://${h}`)]);
  });
});
