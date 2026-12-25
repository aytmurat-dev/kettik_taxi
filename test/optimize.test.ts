// So'rovlarni tejaydigan yo'llar: natija o'zgarmasligi va o'qiladigan qatorlar tarix bilan o'smasligi
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { LIMITS } from "../shared/rules";
import { DAY, dateOf } from "../shared/time";
import { covers } from "../shared/types";
import { tick } from "../worker/cron";
import { hub, nowSec, sender } from "../worker/env";
import { closeAllOf, loadRows } from "../worker/posts";
import { alertAdmins } from "../worker/users";
import { ADMIN, admin, api, boot, clock, connect, drain, driver, initData, live, need, op, passenger, phoneOf, press, request, stops, taxi, telegram } from "./helpers";

beforeEach(async () => { await admin(); await stops(); });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const count = (table: string) => env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<number>("n");

describe("uxlagan Hub", () => {
  const cold = () => evictDurableObject(hub(env));
  it("ro'yxatni o'qimasdan tarqatadi, keyin ulangan odam to'liq ro'yxatni oladi", async () => {
    await driver(1); await driver(2); await passenger(3); await taxi(1);
    const { post } = (await taxi(2)).data, a = await live(3);
    await cold(); await op(2, post.id, "take"); await a.wait("up", (m) => m.p.free === 3);
    expect((await (await live(1)).wait("snap")).posts).toHaveLength(2);
    await cold(); await op(2, post.id, "close"); await a.wait("del", (m) => m.id === post.id);
    expect((await (await live(1)).wait("snap")).posts).toHaveLength(1);
  });
  it("tarqatilgandan keyin bazada yopilgan e'lon ro'yxatda qolmaydi", async () => {
    await driver(1); await passenger(3); const { post } = (await taxi(1)).data; await live(3);
    await cold(); await op(1, post.id, "take");
    await env.DB.prepare("UPDATE posts SET status = 'closed', rev = rev + 1 WHERE id = ?").bind(post.id).run();
    expect((await (await live(1)).wait("snap")).posts).toHaveLength(0);
  });
  it("kechikkan eski holat yangisini bosmaydi", async () => {
    await driver(1); await passenger(3); const { post } = (await taxi(1)).data, a = await live(3), old = await loadRows(env, [post.id]);
    await cold(); await op(1, post.id, "take"); await a.wait("up", (m) => m.p.free === 3);
    const n = a.msgs.length; await hub(env).apply(old); await sleep(50); expect(a.msgs).toHaveLength(n);
  });
  it("tenglashtirish ochiq ekranlarga to'liq ro'yxat yuboradi", async () => {
    await driver(1); await passenger(3); const { post } = (await taxi(1)).data, a = await live(3);
    await env.DB.prepare("UPDATE posts SET status = 'closed', rev = rev + 1, updated_at = updated_at - 100 WHERE id = ?").bind(post.id).run();
    await cold(); clock(nowSec() + 120); await hub(env).resync();
    await a.wait("snap", (m) => m.posts.length === 0);
  });
});

describe("obuna", () => {
  const ids = (m: { posts: { id: number }[] }) => m.posts.map((p) => p.id);
  it("yo'nalish manzilda kelsa, ro'yxat so'ramasdan keladi va yangilanib turadi", async () => {
    await driver(1); await passenger(2); await passenger(3); const { post } = (await taxi(1)).data, other = (await need(2)).data.post;
    const a = await live(3, { fd: 1, td: 2, pass: false }, true);
    expect(ids(await a.wait("snap"))).toEqual([post.id]);
    await op(1, post.id, "take"); await a.wait("up", (m) => m.p.free === 3);
    await op(2, other.id, "join"); await sleep(50); expect(a.msgs.some((m) => m.t === "up" && m.p.id === other.id)).toBe(false);
    expect(ids(await (await live(3, { fd: 2, td: null, pass: false }, true)).wait("snap"))).toEqual([]);
    expect(ids(await (await live(1, { fd: null, td: null, pass: true }, true)).wait("snap"))).toEqual([other.id]);
    expect(ids(await (await live(3)).wait("snap")).sort()).toEqual([post.id, other.id]); // turni bilmaydigan eski ilova
  });
  it("buzuq yo'nalish ulanishni buzmaydi: keyingi obuna ishlaydi", async () => {
    await driver(1); await passenger(3); await taxi(1);
    for (const r of ["{", "5", "null", '"x"', "[1"]) {
      const res = await connect(3, r);
      expect(res.status).toBe(101); expect(res.headers.get("sec-websocket-protocol")).toBe("kettik"); const ws = res.webSocket!, got = new Promise<string>((ok) => ws.addEventListener("message", (e) => ok(String(e.data)), { once: true }));
      ws.accept(); ws.send(JSON.stringify({ t: "sub", r: { fd: 1, td: 2 } })); expect(JSON.parse(await got).posts).toHaveLength(1);
    }
  });
  it("tor yo'nalish keng obuna ichida: qayta so'rash shart emas", () => {
    const all = { fd: null, td: null, pass: false }, a = { fd: 1, td: 2, pass: false };
    expect([covers(all, a), covers(a, a), covers(a, all), covers(a, { ...a, td: 3 }), covers(all, { ...a, pass: true }), covers({ fd: null, td: null }, a)]).toEqual([true, true, false, false, false, true]);
  });
});

describe("ro'yxat yuklanayotganda ulanish", () => {
  /** Hub uxlagan, ro'yxatning keyingi o'qilishi esa sekin yoki xato */
  const slow = async (after: () => Promise<unknown>) => {
    await evictDurableObject(hub(env));
    await runInDurableObject(hub(env), (o) => { const h = o as any, q = h.query.bind(h); h.query = async () => { h.query = q; const x = await q(); await after(); return x; }; });
  };
  const sockets = () => runInDurableObject(hub(env), (_, s) => s.getWebSockets().length);
  const listen = (res: Response) => { const m: any[] = [], ws = res.webSocket!; ws.accept(); ws.addEventListener("message", (e) => { m.push(JSON.parse(String(e.data))); }); return m; };
  it("server manzildagi yo'nalishni bilsa `snap` deydi, aks holda ilova eskicha so'raydi", async () => {
    await passenger(3);
    expect((await connect(3, '{"fd":1,"td":null}')).headers.get("sec-websocket-protocol")).toBe("snap");
    expect((await connect(3)).headers.get("sec-websocket-protocol")).toBe("kettik");
  });
  it("shu paytda bloklangan odam ulanib qolmaydi", async () => {
    await passenger(3); await slow(() => sleep(250));
    const p = connect(3, "{}"); await sleep(100); await hub(env).kickOut(3);
    const m = listen(await p); await sleep(50); expect(m.map((x) => x.t)).toEqual(["blocked"]);
  });
  it("shu paytdagi tenglashtirish va o'zgarish yo'qolmaydi", async () => {
    await driver(1); await passenger(3); const { post } = (await taxi(1)).data; await slow(() => sleep(250));
    const p = connect(3, "{}"); await sleep(100); await Promise.all([hub(env).resync(), op(1, post.id, "take")]);
    const m = listen(await p); await sleep(50); expect(m.map((x) => x.p?.free ?? x.posts[0].free).at(-1)).toBe(3);
  });
  it("baza yiqilsa ulanish rad etiladi va yetim ulanish qolmaydi", async () => {
    await passenger(3); await slow(async () => { throw new Error("D1"); });
    expect((await connect(3, "{}")).status).toBe(500); await sleep(50); expect(await sockets()).toBe(0);
    expect((await connect(3, "{}")).status).toBe(101);
  });
});

describe("birlashtirilgan so'rovlar", () => {
  it("raqam: ruxsat bo'lmasa ko'rish yozilmaydi", async () => {
    await passenger(2); await passenger(3); await driver(4); const { post } = (await need(2)).data;
    expect((await api(3, "POST", `/posts/${post.id}/phone`)).status).toBe(403);
    expect(await count("phone_views")).toBe(0);
    for (const id of [4, 2]) expect((await api(id, "POST", `/posts/${post.id}/phone`)).data).toEqual({ phone: phoneOf(2) });
    expect((await api(4, "POST", "/posts/999/phone")).status).toBe(404);
  });
  it("tartib: faqat joyi o'zgarganlar yoziladi", async () => {
    const order = async (ids: number[]) => {
      await api(ADMIN, "PUT", "/admin/stops/order", { ids });
      return (await api(ADMIN, "GET", "/admin/places")).data.stops.map((x: { id: number; sort: number }) => [x.id, x.sort]);
    };
    expect(await order([3, 1, 2])).toEqual([[3, 1], [1, 2], [2, 3]]);
    expect(await order([1, 3, 2])).toEqual([[1, 1], [3, 2], [2, 3]]);
  });
  it("bot kirillcha odamga kirillcha javob beradi", async () => {
    await driver(1); await api(1, "PATCH", "/me", { alphabet: "cyr" }); const { post } = (await taxi(1)).data; await drain();
    await press(1, `take:${post.id}:1`); await drain();
    expect(telegram.of("answerCallbackQuery").at(-1)!.body.text).toBe("Бос орын: 3");
    expect(telegram.of("editMessageText", 1).at(-1)!.body.text).toContain("Кегейли");
    await press(1, "take:999:1"); expect(telegram.of("answerCallbackQuery").at(-1)!.body.text).toMatch(/[а-я]/);
  });
});

describe("byudjet va statistika", () => {
  it("byudjet tugasa faqat adminga boradi, navbat bekorga uyg'onmaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data; await drain(); telegram.calls = [];
    await env.DB.prepare("UPDATE counters SET value = 5000").run();
    clock(post.exp - 60); await tick(env); await alertAdmins(env, "diqqat", "x"); await drain();
    expect(telegram.of("sendMessage").map((c) => [Number(c.body.chat_id), c.body.text])).toEqual([[ADMIN, "diqqat"]]);
    expect(await runInDurableObject(sender(env), (_, s) => s.storage.getAlarm())).toBeNull();
  });
  it("to'lgan taksilar soni", async () => {
    await driver(1); await driver(2); await passenger(3); await taxi(1); await need(3); await op(2, (await taxi(2)).data.post.id, "fill");
    expect((await api(ADMIN, "GET", "/admin/stats")).data).toMatchObject({ today: 3, filled: 1, drivers: 2 });
  });
});

describe("ochiq e'lonlar sharti", () => {
  it("yo'lovchiniki ham: ilovada ko'rinadi, ism o'zgarsa tarqaladi, rol almashsa yopiladi", async () => {
    await passenger(2); await driver(4); const { post } = (await need(2)).data, a = await live(4);
    expect((await boot(2)).mine).toMatchObject([{ id: post.id, kind: "pass" }]);
    await api(2, "PATCH", "/me", { name: "Yangi" });
    expect((await a.wait("up", (m) => m.p.name === "Yangi")).p.rev).toBe(post.rev + 1);
    await api(2, "PATCH", "/me", { role: "driver" }); await a.wait("del", (m) => m.id === post.id);
    expect((await boot(2)).mine).toEqual([]);
  });
  it("hammasini yopish bitta tranzaksiya, qaytgan qatorlar bazadagidek", async () => {
    await driver(1); const a = (await taxi(1)).data.post, b = (await taxi(1, { kind: "sched", date: dateOf(nowSec() + DAY), time: "12:00" })).data.post; await op(1, a.id, "fill");
    let done = false; const once = <T>(x: T) => { if (done) throw new Error("D1 yiqildi"); return x; }; // birinchi batch'dan keyin baza yiqiladi
    const DB = { prepare: (q: string) => once(env.DB.prepare(q)), batch: (l: D1PreparedStatement[]) => { once(0); done = true; return env.DB.batch(l); } } as unknown as D1Database;
    const rows = await closeAllOf({ ...env, DB }, 1, "role");
    expect(rows.map((r) => [r.id, r.status, r.rev])).toEqual([[a.id, "closed", 3], [b.id, "closed", 2]]);
    expect(rows).toEqual(await loadRows(env, [a.id, b.id]));
    expect(await closeAllOf(env, 1, "role")).toEqual([]);
  });
  it("to'lgan taksining raqami berilmaydi", async () => {
    await driver(1); await passenger(3); const { post } = (await taxi(1)).data; await op(1, post.id, "fill");
    expect(await api(3, "POST", `/posts/${post.id}/phone`)).toMatchObject({ status: 404, data: { e: "gone" } });
  });
  it("bitta obunaga LIMITS.list tagacha e'lon: ilova ro'yxat to'liqligini shundan biladi", async () => {
    const ids = "WITH RECURSIVE c(i) AS (SELECT 5000 UNION ALL SELECT i + 1 FROM c WHERE i < 5000 + ?1)";
    await env.DB.batch([env.DB.prepare(`${ids} INSERT INTO users (id, created_at) SELECT i, 1 FROM c`).bind(LIMITS.list),
      env.DB.prepare(`${ids} INSERT INTO posts (owner_id, kind, from_district, from_stop, to_district, to_stop, seats_total, seats_free, expires_at, created_at, updated_at) SELECT i, 'now', 1, 1, 2, 3, 4, 4, ?2, 1, i FROM c`).bind(LIMITS.list, nowSec() + 900)]);
    await passenger(3); const { posts } = await (await live(3)).wait("snap");
    expect([posts.length, posts[0].upd]).toEqual([LIMITS.list, 5000 + LIMITS.list]);
  });
});

describe("o'qilgan qatorlar", () => {
  /** So'rov javobi va u D1 da o'qigan qatorlar soni */
  const reads = async (id: number, method: string, path: string, body?: object) => {
    let n = 0;
    const add = <T extends D1Result>(r: T) => { n += r.meta.rows_read; return r; };
    const wrap = (st: D1PreparedStatement) => ({ st, bind: (...x: unknown[]) => wrap(st.bind(...x)), all: async () => add(await st.all()), run: async () => add(await st.run()),
      first: async (c?: string) => { const x = add(await st.all<Record<string, unknown>>()).results[0]; return x ? (c ? x[c] : x) : null; } });
    const DB = { prepare: (q: string) => wrap(env.DB.prepare(q)), batch: async (l: { st: D1PreparedStatement }[]) => (await env.DB.batch(l.map((x) => x.st))).map(add) };
    const res = await request(new Request(`https://x/api${path}`, { method, headers: { authorization: `tma ${await initData(id)}` }, body: body && JSON.stringify(body) }), { DB });
    expect(res.status).toBe(200);
    return { n, data: await res.json() as any };
  };
  const history = (owner: number, n: number) => env.DB.prepare(`WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < ?2)
    INSERT INTO posts (owner_id, kind, from_district, from_stop, to_district, to_stop, seats_total, seats_free, status, expires_at, created_at, updated_at)
    SELECT ?1, 'now', 1, 1, 2, 3, 4, 0, 'closed', 1, i, i FROM c`).bind(owner, n).run();
  it("haydovchining tarixi uzun bo'lsa ham ilova ochish, e'lon berish va ismni o'zgartirish arzon", async () => {
    await driver(1); await history(1, 500);
    expect((await reads(1, "POST", "/posts", { kind: "now", fromStop: 1, toStop: 3, seats: 4, price: 20000 })).n).toBeLessThan(100);
    expect((await reads(1, "GET", "/boot")).n).toBeLessThan(100);
    expect((await reads(1, "PATCH", "/me", { name: "Yangi" })).n).toBeLessThan(100);
    expect((await reads(1, "PATCH", "/me", { role: "passenger" })).n).toBeLessThan(100);
    expect((await boot(1)).mine).toEqual([]);
  });
  it("bekatlar versiyasi mos bo'lsa, jadval o'qilmaydi", async () => {
    await env.DB.prepare(`WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 200) INSERT INTO stops (district_id, name_lat, name_cyr, sort) SELECT 1, i, i, i FROM c`).run();
    const { v } = (await boot(1)).places!;
    expect((await reads(1, "GET", `/boot?lv=${v}`)).n).toBeLessThan(30);
    expect((await boot(1, v)).places).toBeNull();
    expect((await boot(1, v - 1)).places!.stops).toHaveLength(203);
  });
  it("admin e'lonlar ro'yxati yopiqlarni o'qimaydi, yangisi yuqorida", async () => {
    await driver(1); await driver(2); const a = (await taxi(1)).data.post; await history(1, 500); const b = (await taxi(2)).data.post;
    const { n, data } = await reads(ADMIN, "GET", "/admin/posts");
    expect(data.map((x: { id: number }) => x.id)).toEqual([b.id, a.id]); expect(n).toBeLessThan(60);
  });
});
