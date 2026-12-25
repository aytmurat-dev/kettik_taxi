import { createExecutionContext, runDurableObjectAlarm, runInDurableObject, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { vi } from "vitest";
import worker from "../worker/index";
import { sender } from "../worker/env";
import type { Boot, MyPost, Route, ServerMsg } from "../shared/types";

export const ADMIN = 1000;
export interface Call { method: string; body: any }
/** Soxta Telegram: barcha chiqqan xabarlarni yozib boradi */
export const telegram = {
  calls: [] as Call[],
  reply: null as null | ((c: Call) => unknown),
  other: null as null | ((url: string, init: RequestInit) => unknown),
  mid: 100,
  reset() { this.calls = []; this.reply = null; this.other = null; this.mid = 100; },
  of(method: string, chat?: number) { return this.calls.filter((c) => c.method === method && (chat === undefined || Number(c.body.chat_id) === chat)); },
  fetch: async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url instanceof Request ? url.url : url);
    if (!u.startsWith("https://api.telegram.org")) return Response.json(telegram.other?.(u, init!) ?? {});
    const c: Call = { method: u.split("/").pop()!, body: JSON.parse(String(init?.body ?? "{}")) };
    telegram.calls.push(c);
    const r = telegram.reply?.(c);
    if (r) return r instanceof Response ? r : Response.json(r);
    return Response.json({ ok: true, result: c.method === "sendMessage" ? { message_id: ++telegram.mid } : true });
  },
};

const enc = new TextEncoder();
const hmac = async (key: BufferSource, data: string) =>
  crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), enc.encode(data));
export async function initData(id: number, opt: { at?: number; token?: string; name?: string } = {}) {
  const p: Record<string, string> = {
    auth_date: String(opt.at ?? Math.floor(Date.now() / 1000)), query_id: "q", signature: "x",
    user: JSON.stringify({ id, first_name: opt.name ?? `U${id}` }),
  };
  const data = Object.entries(p).map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const sig = await hmac(await hmac(enc.encode("WebAppData"), opt.token ?? env.BOT_TOKEN), data);
  return new URLSearchParams({ ...p, hash: [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("") }).toString();
}

// Haqiqiy cheklov daqiqa bo'yicha sanaydi va testlar orasida nolga tushmaydi: shu yerda soxtasi, chegarasi bir xil
const hits = new Map<string, number>();
export const resetCalm = () => hits.clear();
const CALM = { limit: async ({ key }: { key: string }) => { hits.set(key, (hits.get(key) ?? 0) + 1); return { success: hits.get(key)! <= 10 }; } };

/** `over`: bitta so'rov uchun almashtiriladigan binding (masalan, xato beradigan baza) */
export async function request(req: Request, over: Record<string, unknown> = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch!(req as never, { ...env, CALM, ...over }, ctx);
  await waitOnExecutionContext(ctx);
  return res as Response;
}
export async function api<T = any>(id: number, method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await request(new Request(`https://x/api${path}`, {
    method, headers: { authorization: `tma ${await initData(id)}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  }));
  return { status: res.status, data: await res.json() as T };
}
let upd = 1;
export const hook = (update: Record<string, unknown>, secret = "hook-secret") =>
  request(new Request("https://x/bot/webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret, "content-type": "application/json" }, body: JSON.stringify({ update_id: upd++, ...update }) }));
const from = (id: number) => ({ id, is_bot: false, first_name: `U${id}` });
const dm = (id: number) => ({ id, type: "private", first_name: `U${id}` });
export const contact = (id: number, phone: string, owner = id) =>
  hook({ message: { message_id: 1, date: 1, chat: dm(id), from: from(id), contact: { phone_number: phone, first_name: "x", user_id: owner } } });
export const press = (id: number, data: string) =>
  hook({ callback_query: { id: String(upd), from: from(id), chat_instance: "1", data, message: { message_id: 5, date: 1, chat: dm(id), text: data.startsWith("extend") ? "⏳" : "x" } } });

export const phoneOf = (id: number) => `+99890${String(id).padStart(7, "0")}`;
export async function passenger(id: number) {
  await api(id, "GET", "/boot");
  await api(id, "PATCH", "/me", { alphabet: "lat", role: "passenger" });
  await contact(id, phoneOf(id));
}
export async function driver(id: number, seats = 4) {
  await api(id, "GET", "/boot");
  await api(id, "PATCH", "/me", { alphabet: "lat", role: "driver" });
  await contact(id, phoneOf(id));
  await api(id, "PUT", "/vehicle", { type: "sedan", brand: "Cobalt", color: "white", plate: `95 A ${String(id).padStart(3, "0").slice(-3)} BC`, seats });
}
/** Nókis (1,2) va Kegeyli (3) bekatlari */
export async function stops() {
  for (const [district, lat] of [[1, "Bazar"], [1, "Vokzal"], [2, "Oray"]] as const) await api(ADMIN, "POST", "/admin/stops", { district, lat, cyr: lat });
}
export async function admin() { await api(ADMIN, "GET", "/boot"); }
export const taxi = async (id: number, over: Record<string, unknown> = {}) =>
  (await api<{ post: MyPost; existing: boolean }>(id, "POST", "/posts", { kind: "now", fromStop: 1, toStop: 3, seats: 4, price: 20000, ...over }));
export const need = async (id: number, over: Record<string, unknown> = {}) =>
  (await api<{ post: MyPost; existing: boolean }>(id, "POST", "/posts", { kind: "pass", fromStop: 1, toStop: 3, people: 2, ...over }));
export const op = (id: number, post: number, o: string, key: string = crypto.randomUUID()) => api<{ result: string; post: MyPost }>(id, "POST", `/posts/${post}/op`, { op: o, key });
export const boot = async (id: number, lv = 0) => (await api<Boot>(id, "GET", `/boot?lv=${lv}`)).data;

/** Soatni suradi: Worker va Durable Object ham shu vaqtni ko'radi */
export const clock = (ts: number) => { const real = performance.now(); vi.spyOn(Date, "now").mockImplementation(() => ts * 1000 + performance.now() - real); };
/** Sender navbati tinchiguncha kutadi (alarm o'zi ham ishga tushishi mumkin) */
export async function drain(max = 40) {
  for (let i = 0, quiet = 0; i < max && quiet < 3; i++) {
    const next = await runInDurableObject(sender(env), (_, s) => s.storage.getAlarm());
    const ran = next !== null && next < Date.now() + 20_000 && (await runDurableObjectAlarm(sender(env)));
    quiet = ran ? 0 : quiet + 1;
    await new Promise((r) => setTimeout(r, 15));
  }
}
/** Ulanish so'rovi. `r`: manzildagi yo'nalish, xom holida */
export const connect = async (id: number, r?: string) => request(new Request(`https://x/api/live${r === undefined ? "" : `?r=${encodeURIComponent(r)}`}`,
  { headers: { upgrade: "websocket", "sec-websocket-protocol": `kettik, ${btoa(await initData(id)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "")}, snap` } }));
/** `first`: yo'nalish ulanish manzilida ketadi (hozirgi ilova), aks holda alohida `sub` bilan (eski ilova) */
export async function live(id: number, r: Route = { fd: null, td: null }, first = false) {
  const res = await connect(id, first ? JSON.stringify(r) : undefined);
  const msgs: ServerMsg[] = [];
  const ws = res.webSocket;
  if (!ws) return { status: res.status, msgs, ws: null, wait: async () => undefined as never };
  ws.accept();
  ws.addEventListener("message", (e) => { if (e.data !== "pong") msgs.push(JSON.parse(e.data as string)); });
  const wait = async <T extends ServerMsg["t"]>(t: T, ok: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true) => {
    for (let i = 0; i < 100; i++) {
      const m = msgs.find((x) => x.t === t && ok(x as never));
      if (m) return m as Extract<ServerMsg, { t: T }>;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`"${t}" kelmadi: ${JSON.stringify(msgs)}`);
  };
  if (!first) ws.send(JSON.stringify({ t: "sub", r }));
  await wait("snap");
  return { status: res.status, msgs, ws, wait };
}
