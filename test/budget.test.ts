// Bepul tarifda bitta chaqiruvga ko'pi bilan 50 ta D1 buyrug'i. Batch ichidagi har buyruq alohida sanaladi
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, scheduled, tick } from "../worker/cron";
import { nowSec, sender } from "../worker/env";
import { closeAllOf, createPost, parseNewPost } from "../worker/posts";
import { Sender } from "../worker/sender";
import { ADMIN, admin, contact, driver, initData, phoneOf, request, stops, taxi, telegram, type Call } from "./helpers";

const MAX = 45, QUEUE = 26; // zaxira bilan; navbatda yozuvlar guruhlangan: xabar soniga qarab o'smaydi
const real = env.DB; // sanoqchi env.DB o'rnida turganda ham bazaning o'zi
/** Har buyruqni va o'qilgan qatorni sanaydi. `bad` ga mos buyruq birinchi marta yiqiladi */
const meter = (bad?: RegExp) => {
  const m = { n: 0, read: 0, DB: null as unknown as D1Database };
  const hit = (q: string) => { m.n++; if (bad?.test(q)) { bad = undefined; throw new Error("D1_ERROR: Network connection lost."); } };
  const add = <T extends D1Result>(r: T) => { m.read += r.meta.rows_read; return r; };
  const wrap = (st: D1PreparedStatement, q: string): object => ({ st, q, bind: (...x: unknown[]) => wrap(st.bind(...x), q),
    all: async () => { hit(q); return add(await st.all()); }, run: async () => { hit(q); return add(await st.run()); }, first: async () => { hit(q); return add(await st.all()).results[0] ?? null; } });
  m.DB = { prepare: (q: string) => wrap(real.prepare(q), q), batch: async (l: { st: D1PreparedStatement; q: string }[]) => { l.forEach((x) => hit(x.q)); return (await real.batch(l.map((x) => x.st))).map(add); } } as unknown as D1Database;
  return m;
};
const sql = (q: string, ...b: unknown[]) => real.prepare(q).bind(...b);
const all = async (q: string) => (await sql(q).all<any>()).results;

beforeEach(async () => { await admin(); await stops(); vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("bitta chaqiruvdagi baza buyruqlari: navbat", () => {
  const N = 10;
  /** To'la partiya: 10 ta boshqaruv xabari (`fresh`: yangi) va boshqa 10 kishiga so'rov. `odd`: jo'natilmaydiganlari ham bor. `FROM`: birinchi odam */
  const load = async (fresh: boolean, odd = false, FROM = 5000) => {
    const now = nowSec(), ids = `WITH RECURSIVE c(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM c WHERE i < ${2 * N - 1})`;
    await real.batch([sql("DELETE FROM outbox"), sql("DELETE FROM posts"),
      sql(`${ids} INSERT OR REPLACE INTO users (id, name, bot_ok, created_at) SELECT ${FROM} + i, 'x', 1, 1 FROM c`),
      sql(`${ids} INSERT INTO posts (id, owner_id, kind, from_district, from_stop, to_district, to_stop, people, expires_at, created_at, updated_at, rev) SELECT ${FROM} + i, ${FROM} + i, 'pass', 1, 1, 2, 3, 1, ?1 + 600, ?1, ?1, 5 FROM c`, now),
      sql(`${ids} INSERT INTO bot_messages (post_id, chat_id, message_id, want_rev) SELECT ${FROM} + i, ${FROM} + i, ${fresh ? "NULL" : "100 + i"}, 5 FROM c WHERE i < ${N}`),
      sql(`${ids} INSERT INTO outbox (user_id, kind, prio, payload, dedupe, not_before, expires_at, created_at) SELECT ${FROM} + i, 'ask', 1, json_object('post', ${FROM} + i, 'exp', ?1 + 600), 'a' || i, 0, ?1 + 600, ?1 FROM c WHERE i >= ${N}`, now)]);
    if (odd) await real.batch([sql(`UPDATE posts SET status = 'closed' WHERE id = ${FROM}`), sql(`UPDATE bot_messages SET message_id = -1 WHERE post_id = ${FROM + 1}`), sql(`UPDATE posts SET status = 'closed' WHERE id = ${FROM + N}`)]);
  };
  const isAsk = (c: Call) => String(c.body.text).startsWith("⏳"), at = (c: Call) => Number(c.body.chat_id) < 5000 ? -1 : Number(c.body.chat_id) % N;
  const REPLY: Record<string, () => unknown> = {
    ok: () => null, "403": () => ({ ok: false, error_code: 403, description: "Forbidden" }), "400": () => ({ ok: false, error_code: 400, description: "Bad Request: can't parse entities" }),
    "429": () => ({ ok: false, error_code: 429, description: "Too Many", parameters: { retry_after: 60 } }), "5xx": () => new Response("", { status: 502 }), uzilish: () => { throw new Error("timeout"); },
  };
  const alarm = (DB: D1Database) => runInDurableObject(sender(env), async (o: Sender, s) => { const x = o as any; x.env = { ...env, DB }; await s.storage.delete("paused"); await o.alarm(); await s.storage.deleteAlarm(); });
  /** Kim qanday javob olishi: e'lon xabari va so'rovga alohida */
  const run = async (mirror: (i: number) => string, job: (i: number) => string, fresh: boolean, odd = false, flushed = false, more = async () => {}) => {
    if (flushed) { // oldingi partiyaning natijasi bazaga yozilmay qolgan
      await load(fresh, false, 6000); telegram.reply = (c) => REPLY[mirror(at(c))](); await alarm(meter(/^UPDATE bot_messages SET .*shown_rev/).DB);
      expect(await runInDurableObject(sender(env), (_, s) => s.storage.get("unsaved"))).toBeTruthy();
    }
    await load(fresh, odd); await more(); telegram.calls = []; telegram.reply = (c) => (at(c) < 0 ? null : REPLY[isAsk(c) ? job(at(c)) : mirror(at(c))]()); const m = meter(); await alarm(m.DB); telegram.reply = null;
    return { ...m, sent: telegram.calls.filter((c) => at(c) >= 0).length };
  };
  beforeEach(() => { vi.spyOn(Sender.prototype, "kick").mockResolvedValue(); }); // partiyalar aralashib ketmasin
  const mix = (...l: string[]) => (i: number) => l[i % l.length];
  it("hamma javob turlarida chegaradan past, partiya esa to'la ketadi", async () => {
    const out: Record<string, number> = {};
    for (const fresh of [true, false]) for (const a of Object.keys(REPLY)) for (const b of Object.keys(REPLY)) out[`${fresh ? "yangi" : "tahrir"} ${a} + ${b}`] = (await run(() => a, () => b, fresh)).n;
    const m = mix("ok", "403", "5xx", "400", "uzilish"), j = mix("ok", "403", "5xx", "400", "uzilish", "ok", "ok", "ok", "429", "ok");
    out["aralash"] = (await run(m, j, true, true)).n; out["aralash, qolgan yozuv bilan"] = (await run(m, j, true, true, true)).n;
    out["403 + 5xx, qolgan yozuv bilan"] = (await run(() => "403", () => "5xx", true, false, true)).n;
    const top = Object.entries(out).sort((x, y) => y[1] - x[1]).slice(0, 4);
    expect(top[0][1], JSON.stringify(top)).toBeLessThanOrEqual(QUEUE);
    expect((await run(() => "ok", () => "ok", true)).sent).toBe(20);
  }, 60_000);
  it("aralash javoblarda har xabar o'z holatini oladi", async () => {
    const t = nowSec(); await run(mix("ok", "403", "5xx", "400", "uzilish"), mix("ok", "403", "5xx", "400", "uzilish"), true, true);
    const m = await all("SELECT post_id % 10 AS i, message_id AS id, want_rev > shown_rev AS due, next_at AS at FROM bot_messages ORDER BY post_id");
    expect(m.map((x) => [x.id > 0 ? "bor" : x.id, x.due, x.at > t ? 1 : 0])).toEqual([[null, 0, 0], [-1, 0, 0], [null, 1, 1], [null, 0, 0], [-1, 0, 0], ["bor", 0, 0], [null, 0, 0], [null, 1, 1], [null, 0, 0], [-1, 0, 0]]);
    expect((await all("SELECT status FROM outbox WHERE kind = 'ask' ORDER BY id")).map((x) => x.status)).toEqual(["dropped", "failed", "pending", "failed", "failed", "sent", "failed", "pending", "failed", "failed"]);
    expect((await all("SELECT id % 100 AS i FROM users WHERE id >= 5000 AND bot_ok = 0 ORDER BY id")).map((x) => x.i)).toEqual([6, 11, 16]);
  });
  it("jadvallar katta bo'lsa ham faqat shu partiyaning qatorlari o'qiladi", async () => {
    const small = (await run(() => "ok", () => "5xx", true)).read; const ids = "WITH RECURSIVE c(i) AS (SELECT 90000 UNION ALL SELECT i + 1 FROM c WHERE i < 91999)";
    const big = async () => { await real.batch([sql(`${ids} INSERT OR IGNORE INTO users (id, created_at) SELECT i, 1 FROM c`), sql(`${ids} INSERT INTO posts (id, owner_id, kind, status, from_district, from_stop, to_district, to_stop, expires_at, created_at, updated_at) SELECT i, i, 'now', 'closed', 1, 1, 2, 3, 1, 1, 1 FROM c`),
      sql(`${ids} INSERT INTO bot_messages (post_id, chat_id, message_id, want_rev, shown_rev) SELECT i, i, 1, 1, 1 FROM c`), sql(`${ids} INSERT INTO outbox (user_id, kind, prio, payload, dedupe, status, not_before, expires_at, created_at) SELECT i, 'text', 0, '{}', 'b' || i, 'sent', 0, 9999999999, 0 FROM c`)]); };
    expect((await run(() => "ok", () => "5xx", true, false, false, big)).read).toBeLessThan(small + 50);
  });
});

describe("bitta chaqiruvdagi baza buyruqlari: server", () => {
  const ad = { kind: "now", fromStop: 1, toStop: 3, seats: 4, price: 20000 };
  const note = (k: string, n: number) => expect(n, k).toBeLessThanOrEqual(MAX);
  const call = async (k: string, id: number, method: string, path: string, body?: unknown) => {
    const m = meter(), r = await request(new Request(`https://x/api${path}`, { method, headers: { authorization: `tma ${await initData(id)}` }, body: body === undefined ? undefined : JSON.stringify(body) }), { DB: m.DB });
    note(k, m.n); return r.status;
  };
  it("e'lonlar ko'p bo'lsa ham son o'zgarmaydi", async () => {
    await driver(1); for (const kind of ["now", "sched", "pass"]) await sql("INSERT INTO posts (owner_id, kind, from_district, from_stop, to_district, to_stop, seats_total, seats_free, expires_at, created_at, updated_at) VALUES (1, ?, 1, 1, 2, 3, 4, 4, 5, 1, 1)", kind).run();
    const m = meter(); await createPost({ ...env, DB: m.DB }, 1, parseNewPost(ad, nowSec())); note("createPost", m.n); expect(await all("SELECT id FROM posts WHERE status <> 'closed'")).toHaveLength(1);
    expect(await call("POST /posts", 1, "POST", "/posts", ad)).toBe(200); expect(await call("GET /boot, yangi odam", 50, "GET", "/boot")).toBe(200); expect(await call("GET /boot", 1, "GET", "/boot")).toBe(200);
    expect(await call("PUT /vehicle", 1, "PUT", "/vehicle", { type: "sedan", brand: "a", color: "b", plate: "95A777BC", seats: 2 })).toBe(200);
    expect(await call("PATCH /me", 1, "PATCH", "/me", { name: "Ali", role: "passenger", botOk: true })).toBe(200); expect(await call("DELETE /me", 1, "DELETE", "/me")).toBe(200);
    await driver(2); await taxi(2); const c = meter(); await closeAllOf({ ...env, DB: c.DB }, 2, "x"); note("closeAllOf", c.n);
    await driver(3); await taxi(3); expect(await call("blok", ADMIN, "POST", "/admin/users/3/block", { on: true })).toBe(200);
  });
  it("cron: yuzlab e'lon birdan tugasa ham", async () => {
    const ids = "WITH RECURSIVE c(i) AS (SELECT 5000 UNION ALL SELECT i + 1 FROM c WHERE i < 5299)";
    await real.batch([sql(`${ids} INSERT INTO users (id, bot_ok, created_at) SELECT i, 1, 1 FROM c`), sql(`${ids} INSERT INTO posts (owner_id, kind, from_district, from_stop, to_district, to_stop, people, expires_at, created_at, updated_at) SELECT i, 'pass', 1, 1, 2, 3, 1, 5, 1, 1 FROM c`)]);
    const t = meter(); expect(await tick({ ...env, DB: t.DB })).toHaveLength(300); note("tick", t.n);
    const c = meter(); await cleanup({ ...env, DB: c.DB }, 23 * 3600 + 86400 * 20000); note("cleanup, tungi", c.n);
    telegram.reply = () => ({ ok: false, error_code: 401, description: "Unauthorized" }); telegram.other = () => ({ errors: [{ message: "x" }] });
    for (const min of [5, 30, 35]) { const s = meter(); await scheduled({ ...env, DB: s.DB, CF_ACCOUNT_ID: "a", CF_API_TOKEN: "b" }, 23 * 3600 + 86400 * 20000 + min * 60); note(`cron :${min}`, s.n); }
  });
  it("bot: kontakt boshqa hisobdan ko'chsa", async () => {
    await driver(1); await taxi(1); const m = meter(), was = env.DB; (env as { DB: D1Database }).DB = m.DB;
    try { await contact(2, phoneOf(1)); } finally { (env as { DB: D1Database }).DB = was; }
    note("kontakt", m.n); expect(m.n).toBeGreaterThan(5);
  });
});
