// Mahalliy sinov muhiti: wrangler dev + soxta Telegram serveri. Haqiqiy botga hech narsa ketmaydi.
import { spawn, execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const TOKEN = "123456:TEST", SECRET = "local-secret", ADMIN = 1000;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function initData(id, name = `U${id}`) {
  const p = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: "q", user: JSON.stringify({ id, first_name: name }) };
  const key = createHmac("sha256", "WebAppData").update(TOKEN).digest();
  const hash = createHmac("sha256", key).update(Object.entries(p).map(([k, v]) => `${k}=${v}`).sort().join("\n")).digest("hex");
  return new URLSearchParams({ ...p, hash }).toString();
}

/** Bo'sh port: qat'iy raqamda eski yoki begona server turgan bo'lsa, sinov o'shanga ulanib ketardi */
const freePort = async () => {
  const s = createServer().listen(0, "127.0.0.1"); await once(s, "listening");
  const { port } = /** @type {import("node:net").AddressInfo} */ (s.address());
  s.close(); await once(s, "close");
  return port;
};

export async function startStack() {
  const port = await freePort(), calls = []; let mid = 1;
  const tg = createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d)).on("end", () => {
      const method = req.url.split("/").pop();
      calls.push({ method, body: JSON.parse(b || "{}"), at: Date.now() });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ ok: true, result: method === "sendMessage" ? { message_id: ++mid } : true }));
    });
  }).listen(0, "127.0.0.1");
  await new Promise((r) => tg.once("listening", r));
  const dir = mkdtempSync(join(tmpdir(), "kettik-")), wr = "node_modules/wrangler/bin/wrangler.js";
  const env = { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false", NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };
  execFileSync("node", [wr, "d1", "migrations", "apply", "DB", "--local", "--persist-to", dir], { env, stdio: "pipe" });
  const vars = { BOT_TOKEN: TOKEN, WEBHOOK_SECRET: SECRET, ADMIN_IDS: String(ADMIN), TG_API: `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (tg.address()).port}`, APP_URL: `http://localhost:${port}` };
  const p = spawn("node", [wr, "dev", "--port", String(port), "--inspector-port", "0", "--ip", "127.0.0.1", "--persist-to", dir, "--test-scheduled", "--show-interactive-dev-session=false",
    ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])], { env, stdio: "pipe" });
  let log = ""; p.stdout.on("data", (d) => (log += d)); p.stderr.on("data", (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  // Baza ham, Worker ham tayyor bo'lgunicha. Server o'lgan bo'lsa, kutilmaydi
  for (let i = 0; !(await fetch(`${base}/api/health`).then((r) => r.ok, () => false)); i++) {
    if (i > 120 || p.exitCode !== null) { p.kill(); tg.close(); throw new Error(`wrangler dev ochilmadi:\n${log}`); }
    await sleep(500);
  }
  let upd = 1;
  const hook = (u) => fetch(`${base}/bot/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET }, body: JSON.stringify({ update_id: upd++, ...u }) });
  const who = (id) => ({ id, is_bot: false, first_name: `U${id}` });
  const chat = (id) => ({ id, type: "private", first_name: `U${id}` });
  return {
    base, calls, log: () => log,
    api: async (id, method, path, body) => {
      const r = await fetch(`${base}/api${path}`, { method, headers: { authorization: `tma ${initData(id)}`, "content-type": "application/json" }, body: body && JSON.stringify(body) });
      return { status: r.status, data: await r.json() };
    },
    contact: (id) => hook({ message: { message_id: 1, date: 1, chat: chat(id), from: who(id), contact: { phone_number: `99890${String(id).padStart(7, "0")}`, first_name: "x", user_id: id } } }),
    press: (id, data) => hook({ callback_query: { id: String(upd), from: who(id), chat_instance: "1", data, message: { message_id: 5, date: 1, chat: chat(id), text: "x" } } }),
    cron: () => fetch(`${base}/__scheduled?cron=*+*+*+*+*`),
    async stop() {
      // Windows'da signal faqat wrangler'ni o'ldiradi, workerd esa papkani band qilib qoladi
      const exit = new Promise((r) => { p.once("exit", r); setTimeout(r, 4000); });
      if (process.platform === "win32") execFileSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" }); else p.kill("SIGINT");
      await exit; tg.close(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}
