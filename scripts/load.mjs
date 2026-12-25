// 200 ta bir vaqtdagi jonli ulanish, faqat mahalliy muhitda: npm run load
// Haqiqiy hisobda ishlatmang: sinov va asosiy muhit bitta kunlik limitni bo'lishadi.
import assert from "node:assert/strict";
import WebSocket from "ws";
import { ADMIN, initData, sleep, startStack } from "./lib.mjs";
const N = Number(process.argv[2] ?? 200), OPS = 20; // LIMITS.opsPerMinute dan oshmasin
const s = await startStack();
const pool = async (n, k, f) => { let i = 0; await Promise.all(Array.from({ length: k }, async () => { while (i < n) await f(i++); })); };
const pct = (a, p) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
try {
  await s.api(ADMIN, "GET", "/boot");
  for (const [district, lat] of [[1, "A"], [1, "B"], [2, "C"]]) await s.api(ADMIN, "POST", "/admin/stops", { district, lat, cyr: lat });
  let t = Date.now();
  await pool(N + 1, 10, async (i) => {
    const id = 5000 + i, driver = i === N;
    await s.api(id, "GET", "/boot"); await s.api(id, "PATCH", "/me", { alphabet: "lat", role: driver ? "driver" : "passenger" }); await s.contact(id);
    if (driver) await s.api(id, "PUT", "/vehicle", { type: "bus", brand: "Isuzu", color: "white", plate: "95A123BC", seats: 20 });
  });
  console.log(`${N + 1} odam ro'yxatdan o'tdi: ${Date.now() - t} ms`);
  const socks = [], got = Array.from({ length: N }, () => new Map());
  t = Date.now();
  await Promise.all(got.map((m, i) => new Promise((ok, no) => {
    const w = new WebSocket(`${s.base.replace("http", "ws")}/api/live`, ["kettik", Buffer.from(initData(5000 + i)).toString("base64url")]);
    socks.push(w);
    w.on("open", () => w.send(JSON.stringify({ t: "sub", r: { fd: 1, td: i % 2 ? 2 : null } })));
    w.on("message", (d) => { const x = JSON.parse(String(d)); if (x.t === "snap") ok(null); if (x.t === "up") m.set(x.p.rev, Date.now()); });
    w.on("error", no);
  })));
  console.log(`${N} ta ulanish ochildi: ${Date.now() - t} ms`);
  const d = 5000 + N, { post } = (await s.api(d, "POST", "/posts", { kind: "now", fromStop: 1, toStop: 3, seats: 20, price: null })).data;
  const sent = new Map(), ops = [];
  for (let i = 0; i < OPS; i++) {
    const at = Date.now(), r = await s.api(d, "POST", `/posts/${post.id}/op`, { op: i % 3 === 2 ? "free" : "take", key: `load-key-${i}` });
    assert.equal(r.data.result, "ok"); ops.push(Date.now() - at); sent.set(r.data.post.rev, at); await sleep(150);
  }
  await sleep(1500);
  const lat = []; let lost = 0;
  for (const m of got) for (const [rev, at] of sent) m.has(rev) ? lat.push(m.get(rev) - at) : lost++;
  console.log(`+1/−1 javobi: p50 ${pct(ops, 0.5)} ms, p95 ${pct(ops, 0.95)} ms`);
  console.log(`Ekranga yetib borishi (${lat.length} ta): p50 ${pct(lat, 0.5)} ms, p95 ${pct(lat, 0.95)} ms, eng sekin ${Math.max(...lat)} ms; yo'qolgan: ${lost}`);
  assert.equal(lost, 0); assert.ok(pct(lat, 0.95) < 2000);
  socks.forEach((w) => w.terminate());
} catch (e) { console.error(e, s.log().slice(-1500)); process.exitCode = 1; } finally { await s.stop(); }
