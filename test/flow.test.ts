import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { verifyInitData } from "../worker/auth";
import { applyOp } from "../worker/posts";
import { nowSec } from "../worker/env";
import { DAY, dateOf } from "../shared/time";
import { ADMIN, admin, api, boot, contact, driver, hook, initData, live, need, op, passenger, phoneOf, request, stops, taxi, telegram } from "./helpers";

beforeEach(async () => { await admin(); await stops(); });

describe("Faza 1: kirish va ro'yxatdan o'tish", () => {
  it("soxta va eskirgan imzo rad etiladi", async () => {
    const get = async (h: string) => (await request(new Request("https://x/api/boot", { headers: { authorization: `tma ${h}` } }))).status;
    expect(await get(await initData(1))).toBe(200);
    expect(await get(await initData(1, { token: "999:FAKE" }))).toBe(401);
    expect(await get((await initData(1)).replace("U1", "U2"))).toBe(401);
    expect(await get(await initData(1, { at: nowSec() - DAY - 10 }))).toBe(401);
    expect(await get("")).toBe(401);
  });
  it("BOT_TOKEN kiritilmagan bo'lsa hech kim kira olmaydi", async () => {
    expect(await verifyInitData(await initData(1, { token: "" }), undefined as never, nowSec())).toBeNull();
  });
  it("webhook kalitsiz rad etiladi", async () => {
    expect((await hook({}, "wrong")).status).toBe(401);
    expect((await hook({}, "")).status).toBe(401);
  });
  it("ikkala rolda ro'yxatdan o'tish", async () => {
    await driver(1); await passenger(2);
    const d = await boot(1), p = await boot(2);
    expect(d.me).toMatchObject({ role: "driver", phone: phoneOf(1), vehicle: { brand: "Cobalt", plate: "95A001BC", seats: 4 } });
    expect(p.me).toMatchObject({ role: "passenger", phone: phoneOf(2), vehicle: null });
  });
  it("birovning kontakti rad etiladi", async () => {
    await api(1, "GET", "/boot");
    await contact(1, "+998901112233", 77);
    expect((await boot(1)).me.phone).toBeNull();
    expect(telegram.calls.at(-1)!.body.text).toContain("basqa adamnıń");
  });
  it("raqam yangi hisobga o'tadi, takrorlanmaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    await contact(2, phoneOf(1));
    expect((await boot(1)).me.phone).toBeNull();
    expect((await boot(2)).me.phone).toBe(phoneOf(1));
    expect((await op(1, post.id, "take")).status).toBe(403);
    expect(await env.DB.prepare("SELECT close_reason FROM posts WHERE id = ?").bind(post.id).first("close_reason")).toBe("phone_moved");
  });
  it("admin qo'shgan bekat ilovada chiqadi, versiya o'zgarmasa qayta yuklanmaydi", async () => {
    const a = await boot(1);
    expect(a.places!.stops.map((s) => `${s.d}${s.lat}`).sort()).toEqual(["1Bazar", "1Vokzal", "2Oray"]);
    expect(a.places!.districts).toHaveLength(17);
    expect(a.places!.districts.filter((d) => !d.off).map((d) => d.lat)).toEqual(["Nókis", "Kegeyli"]);
    expect((await boot(1, a.places!.v)).places).toBeNull();
    await api(ADMIN, "PATCH", "/admin/stops/1", { hidden: true });
    expect((await boot(1, a.places!.v)).places!.stops[0].off).toBe(1);
  });
  it("tuman nomi o'zgarsa yoqilgani saqlanadi, alohida o'chiriladi", async () => {
    await api(ADMIN, "PATCH", "/admin/districts/2", { lat: "Kegeyli r.", cyr: "Кегейли р." });
    const d = (await api(ADMIN, "GET", "/admin/places")).data.districts.find((x: { id: number }) => x.id === 2);
    expect(d).toMatchObject({ lat: "Kegeyli r.", cyr: "Кегейли р.", enabled: 1 });
    await api(ADMIN, "PATCH", "/admin/districts/2", { enabled: false });
    expect((await boot(1)).places!.districts.find((x) => x.id === 2)).toMatchObject({ lat: "Kegeyli r.", off: 1 });
  });
  it("bekatlar tartibini o'zgartirish", async () => {
    await api(ADMIN, "PUT", "/admin/stops/order", { ids: [2, 1] });
    expect((await boot(1)).places!.stops.filter((s) => s.d === 1).map((s) => s.id)).toEqual([2, 1]);
  });
  it("oddiy odam admin bo'limini ocholmaydi", async () => {
    await driver(1);
    for (const p of ["/admin/places", "/admin/stats", "/admin/users?q=1234", "/admin/posts", "/admin/log"]) expect((await api(1, "GET", p)).status).toBe(403);
    expect((await api(1, "POST", "/admin/stops", { district: 1, lat: "x", cyr: "x" })).status).toBe(403);
  });
  it("hisobni o'chirish", async () => {
    await driver(1); await taxi(1);
    await api(1, "DELETE", "/me");
    const b = await boot(1);
    expect(b.me).toMatchObject({ phone: null, role: null, vehicle: null, name: "" });
    expect(b.mine).toHaveLength(0);
  });
  it("profilni daqiqasiga 10 martadan ko'p o'zgartirib bo'lmaydi, boshqalarga ta'sir qilmaydi", async () => {
    await driver(1); await passenger(2); // haydovchida 2 ta o'zgarish: rol va mashina
    for (let i = 0; i < 8; i++) expect((await api(1, "PATCH", "/me", { name: `N${i}` })).status).toBe(200);
    expect(await api(1, "PATCH", "/me", { name: "X" })).toMatchObject({ status: 429, data: { e: "rate" } });
    expect((await boot(1)).me.name).toBe("N7");
    expect((await api(2, "PATCH", "/me", { name: "Y" })).status).toBe(200);
  });
});

describe("Faza 2: e'lonlar", () => {
  it("bir vaqtda bitta Hozir va bitta rejalashtirilgan", async () => {
    await driver(1);
    const a = await taxi(1), b = await taxi(1, { seats: 2 });
    expect(b.data).toMatchObject({ existing: true, post: { id: a.data.post.id, total: 4 } });
    const s = await taxi(1, { kind: "sched", date: dateOf(nowSec() + DAY), time: "07:30" });
    expect(s.data.existing).toBe(false);
    expect(s.data.post.exp).toBe(s.data.post.at! + 5400);
    expect((await boot(1)).mine).toHaveLength(2);
  });
  it("noto'g'ri ma'lumot qabul qilinmaydi", async () => {
    await driver(1);
    const e = async (o: object) => (await taxi(1, o as never) as any).data.e;
    expect(await e({ toStop: 1 })).toBe("same");
    expect(await e({ seats: 5 })).toBe("bad");
    expect(await e({ price: 5 })).toBe("price");
    expect(await e({ kind: "sched", date: dateOf(nowSec()), time: "00:00" })).toBe("past");
    expect(await e({ kind: "sched", date: dateOf(nowSec() + 3 * DAY), time: "10:00" })).toBe("bad");
    expect(await e({ kind: "pass", people: 1 })).toBe("forbidden");
    await api(ADMIN, "PATCH", "/admin/stops/3", { hidden: true });
    expect(await e({})).toBe("stop");
  });
  it("parallel +1: son to'g'ri, 0 dan past tushmaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    const two = await Promise.all([op(1, post.id, "take"), op(1, post.id, "take")]);
    expect(two.map((r) => r.data.result)).toEqual(["ok", "ok"]);
    expect((await boot(1)).mine[0].free).toBe(2);
    const many = await Promise.all(Array.from({ length: 8 }, () => op(1, post.id, "take")));
    expect(many.filter((r) => r.data.result === "ok")).toHaveLength(2);
    expect((await boot(1)).mine[0]).toMatchObject({ free: 0, status: "full" });
    expect((await op(1, post.id, "free")).data.post).toMatchObject({ free: 1, status: "active" });
    for (let i = 0; i < 5; i++) await op(1, post.id, "free");
    expect((await boot(1)).mine[0].free).toBe(4);
  });
  it("bir xil kalit ikkinchi marta hisobga olinmaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data, key = crypto.randomUUID();
    const r = await Promise.all([op(1, post.id, "take", key), op(1, post.id, "take", key), op(1, post.id, "take", key)]);
    expect(r.map((x) => x.data.result).sort()).toEqual(["dup", "dup", "ok"]);
    await op(1, post.id, "free"); await op(1, post.id, "take", key);
    expect((await boot(1)).mine[0].free).toBe(4);
  });
  it("bitta e'longa daqiqasiga 20 tadan ortiq amal o'tmaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    for (let i = 0; i < 10; i++) { await op(1, post.id, "take"); await op(1, post.id, "free"); }
    expect((await op(1, post.id, "take")).data.result).toBe("no");
    expect((await boot(1)).mine[0].free).toBe(4);
  });
  it("birovning e'loniga tegib bo'lmaydi", async () => {
    await driver(1); await driver(2); const { post } = (await taxi(1)).data;
    expect((await op(2, post.id, "take")).status).toBe(404);
    expect((await op(2, post.id, "close")).status).toBe(404);
  });
  it("yopish turlari", async () => {
    await driver(1); await passenger(2);
    const t = (await taxi(1)).data.post, p = (await need(2)).data.post;
    expect((await op(1, t.id, "found")).data.result).toBe("no");
    expect((await op(2, p.id, "take")).data.result).toBe("no");
    expect((await op(1, t.id, "depart")).data.post.status).toBe("closed");
    expect((await op(2, p.id, "found")).data.post.status).toBe("closed");
    expect((await boot(1)).last!.id).toBe(t.id);
  });
  it("uzaytirish hozirdan yoki jo'nashdan 1,5 soat beradi", async () => {
    await driver(1); const { post } = (await taxi(1)).data, now = nowSec();
    expect((await applyOp(env, 1, post.id, "extend", "early-key", now)).result).toBe("no");
    const r = await applyOp(env, 1, post.id, "extend", "later-key", post.exp - 600);
    expect(r).toMatchObject({ result: "ok", row: { expires_at: post.exp - 600 + 5400 } });
    expect((await applyOp(env, 1, post.id, "take", "dead-key", r.row!.expires_at)).result).toBe("gone");
  });
  it("soatiga 5 tadan ortiq e'lon berib bo'lmaydi", async () => {
    await driver(1);
    for (let i = 0; i < 5; i++) await op(1, (await taxi(1)).data.post.id, "close");
    expect(await taxi(1)).toMatchObject({ status: 429, data: { e: "rate_post" } });
  });
  it("rol almashsa ochiq e'lon yopiladi", async () => {
    await driver(1); await taxi(1);
    await api(1, "PATCH", "/me", { role: "passenger" });
    expect((await boot(1)).mine).toHaveLength(0);
  });
});

describe("Faza 3: telefon raqami", () => {
  it("yo'lovchi raqami faqat haydovchiga, yashirilgani hech kimga", async () => {
    await driver(1); await passenger(2); await passenger(3);
    const p = (await need(2)).data.post, h = (await need(3, { hide: true })).data.post, t = (await taxi(1)).data.post;
    expect((await api(1, "POST", `/posts/${p.id}/phone`)).data.phone).toBe(phoneOf(2));
    expect((await api(3, "POST", `/posts/${p.id}/phone`)).status).toBe(403);
    expect((await api(1, "POST", `/posts/${h.id}/phone`)).status).toBe(403);
    expect((await api(2, "POST", `/posts/${t.id}/phone`)).data.phone).toBe(phoneOf(1));
  });
  it("soatiga 30 ta", async () => {
    await driver(1); await passenger(2); const t = (await taxi(1)).data.post;
    await env.DB.batch(Array.from({ length: 30 }, (_, i) => env.DB.prepare("INSERT INTO phone_views VALUES (2, ?, ?)").bind(9000 + i, nowSec())));
    expect(await api(2, "POST", `/posts/${t.id}/phone`)).toMatchObject({ status: 429, data: { e: "rate_phone" } });
    // Hisobni o'chirib qayta kirish cheklovni noldan boshlamaydi
    await api(2, "DELETE", "/me"); await passenger(2);
    expect(await api(2, "POST", `/posts/${t.id}/phone`)).toMatchObject({ status: 429, data: { e: "rate_phone" } });
  });
});

describe("Dizayn 2: manzildan manzilga, odam soni, rang", () => {
  it("manzildan manzilga e'lon: belgi saqlanadi, bir tuman ichida bo'lmaydi", async () => {
    await driver(1);
    expect(((await taxi(1, { toStop: 2, door: true })) as any).data.e).toBe("bad");
    const { post } = (await taxi(1, { door: true })).data;
    expect(post).toMatchObject({ door: true, fd: 1, td: 2 });
    expect((await boot(1)).mine[0].door).toBe(true);
    await passenger(2); expect((await need(2)).data.post.door).toBe(false);
  });
  it("yo'lovchi odam sonini o'zgartiradi: 1 dan kam, 20 dan ko'p bo'lmaydi", async () => {
    await driver(1); await passenger(2);
    const t = (await taxi(1)).data.post, p = (await need(2)).data.post;
    expect((await op(1, t.id, "join")).data.result).toBe("no");
    expect((await op(2, p.id, "join")).data.post.people).toBe(3);
    for (const _ of [1, 2]) await op(2, p.id, "part");
    expect((await op(2, p.id, "part")).data).toMatchObject({ result: "no", post: { people: 1 } });
    await env.DB.prepare("UPDATE posts SET people = 20 WHERE id = ?").bind(p.id).run();
    expect((await op(2, p.id, "join")).data.result).toBe("no");
  });
  it("son o'zgarsa muddat qaytadan boshlanadi, hech qachon qisqarmaydi", async () => {
    await driver(1); const { post } = (await taxi(1)).data;
    const r = await applyOp(env, 1, post.id, "take", "later-key", post.exp - 600);
    expect(r.row!.expires_at).toBe(post.exp - 600 + 5400);
    expect((await applyOp(env, 1, post.id, "free", "early-key", nowSec())).row!.expires_at).toBe(r.row!.expires_at);
  });
  it("mashinasiz haydovchi ro'yxatni ko'radi, lekin raqam ocholmaydi va e'lon berolmaydi", async () => {
    await driver(1); await passenger(2); const { post } = (await need(2)).data;
    await env.DB.prepare("DELETE FROM vehicles WHERE user_id = 1").run();
    expect((await live(1)).status).toBe(101);
    expect((await api(1, "POST", `/posts/${post.id}/phone`)).status).toBe(403);
    expect((await taxi(1)).status).toBe(403);
    await api(3, "GET", "/boot"); expect((await live(3)).status).toBe(403);
  });
  it("admin jurnalida ID emas, nomlar yoziladi", async () => {
    await driver(5);
    await api(ADMIN, "PATCH", "/admin/stops/3", { hidden: true });
    await api(ADMIN, "POST", "/admin/users/5/block", { on: true });
    const l = (await api(ADMIN, "GET", "/admin/log")).data;
    expect(l.slice(0, 2).map((x: any) => [x.action, x.detail])).toEqual([["block", "U5, 95 A 005 BC"], ["stop_off", "Kegeyli, Oray"]]);
  });
});
