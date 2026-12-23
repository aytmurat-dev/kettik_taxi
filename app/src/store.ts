import { useEffect, useReducer } from "preact/hooks";
import { APP, placeName, priceText, tr, whenText, type AppKey } from "../../shared/texts";
import type { Boot, ClientMsg, Demand, Me, MyPost, Op, Places, Post, ServerMsg } from "../../shared/types";
import { app, haptic, startLink, userKey } from "./tg";

export interface Filter { fd: number | null; fs: number | null; td: number | null; ts: number | null; n: number }
export type Tab = "taxi" | "pass";
export type Prefill = { kind?: "now" | "sched"; fs?: number; ts?: number; price?: number | null; seats?: number; people?: number; note?: string; hide?: boolean };
export type View = { name: "list" } | { name: "mine" } | { name: "me" } | { name: "admin" } | { name: "form"; pre: Prefill };
type Phase = "load" | "ready" | "outside" | "offline" | "blocked" | "limit" | "auth";

interface State {
  phase: Phase; me: Me | null; mine: MyPost[]; last: MyPost | null; places: Places | null; admin: boolean; bot: string;
  duration: number; skew: number; posts: Map<number, Post>; savedAt: number; live: boolean; fresh: boolean; demand: Demand;
  filter: Filter; tab: Tab; view: View; focus: Post | null; toast: string; pending: { key: string; post: number; d: number }[];
}
const EMPTY: Filter = { fd: null, fs: null, td: null, ts: null, n: 1 };
const KEY = `kettik1:${userKey}`;
export const forget = () => { clearTimeout(saveTimer); localStorage.removeItem(KEY); };

function restore(): Partial<State> {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return c ? { ...c, posts: new Map((c.posts as Post[]).map((p) => [p.id, p])) } : {};
  } catch { return {}; }
}
export const S: State = {
  phase: "load", me: null, mine: [], last: null, places: null, admin: false, bot: "", duration: 90, skew: 0,
  posts: new Map(), savedAt: 0, live: false, fresh: false, demand: {}, filter: EMPTY, tab: "taxi", view: { name: "list" },
  focus: null, toast: "", pending: [], ...restore(),
};

const subs = new Set<() => void>();
let saveTimer = 0;
export function set(p: Partial<State>) {
  Object.assign(S, p);
  subs.forEach((f) => f());
  // Oxirgi ko'rilgan ro'yxat telefonda saqlanadi: keyingi safar darhol chiqadi
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const { me, mine, last, places, admin, bot, duration, skew, filter, tab, posts, savedAt } = S;
    try { localStorage.setItem(KEY, JSON.stringify({ me, mine, last, places, admin, bot, duration, skew, filter, tab, savedAt, posts: [...posts.values()].slice(0, 100) })); } catch { /* joy yo'q */ }
  }, 400);
}
export function useStore() {
  const [, go] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { const f = () => go(0); subs.add(f); return () => void subs.delete(f); }, []);
  return S;
}

// ---------- Yordamchilar ----------

/** Server vaqti: telefon soati noto'g'ri bo'lsa ham muddatlar to'g'ri chiqadi */
export const now = () => Math.floor(Date.now() / 1000) + S.skew;
export const alpha = () => S.me?.alphabet ?? "lat";
export const t = (k: AppKey, v?: Record<string, string | number>) => tr(APP[k], alpha(), v);
export const err = (code: string) => t((`e_${code}` in APP ? `e_${code}` : "e_server") as AppKey);
export const dName = (id: number) => placeName(S.places?.districts.find((d) => d.id === id), alpha());
export const sName = (id: number) => placeName(S.places?.stops.find((d) => d.id === id), alpha());
export const when = (p: Pick<Post, "at" | "kind">) => whenText(p.at, now(), { now: t(p.kind === "pass" ? "now" : "now_long"), today: t("today"), tomorrow: t("tomorrow") });
export const price = (n: number | null) => priceText(n, alpha());
let toastTimer = 0;
export function toast(s: string) {
  set({ toast: s });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => set({ toast: "" }), 3200);
}
export const go = (view: View) => { set({ view }); scrollTo(0, 0); };

// ---------- Server ----------

export class ApiErr extends Error { constructor(public code: string) { super(code); } }
export async function call<T>(method: string, path: string, body?: unknown, tries = 1): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, signal: AbortSignal.timeout?.(15_000),
      headers: { authorization: `tma ${app?.initData ?? ""}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    if (tries > 1) { await new Promise((r) => setTimeout(r, 800)); return call(method, path, body, tries - 1); }
    throw new ApiErr("net");
  }
  const j = await res.json().catch(() => null) as (T & { e?: string }) | null;
  if (res.ok && j) return j;
  // Worker limiti tugasa, Cloudflare JSON emas, o'zining 429 sahifasini qaytaradi
  const code = j?.e ?? (res.status === 429 ? "limit" : "server");
  if (code === "blocked" || code === "limit" || code === "auth") { stopLive(); set({ phase: code }); }
  throw new ApiErr(code);
}
export async function run<T>(f: () => Promise<T>): Promise<T | undefined> {
  try { return await f(); } catch (e) { haptic("err"); toast(err(e instanceof ApiErr ? e.code : "server")); if (!(e instanceof ApiErr)) console.error(e); }
}

export async function boot() {
  const b = await call<Boot>("GET", `/boot?lv=${S.places?.v ?? 0}`, undefined, 2);
  const f = S.filter;
  const first = !S.savedAt && f.fd === null && f.td === null;
  set({
    me: b.me, mine: b.mine, last: b.last, places: b.places ?? S.places, admin: b.admin, bot: b.bot, duration: b.duration,
    skew: b.now - Math.floor(Date.now() / 1000), phase: "ready", pending: [],
    filter: first ? { ...f, fd: b.me.lastFrom, td: b.me.lastTo } : f,
  });
  return b;
}

// ---------- Jonli ulanish ----------

let ws: WebSocket | null = null, wanted = false, fails = 0, retry = 0, ping = 0, pongAt = 0, hideTimer = 0;
let focusId: number | null = null;
const send = (m: ClientMsg) => ws?.readyState === 1 && ws.send(JSON.stringify(m));
const subscribe = (save = false) => {
  send({ t: "sub", r: { fd: S.filter.fd, td: S.filter.td }, ...(focusId ? { focus: focusId } : {}), ...(save ? { save } : {}) });
  focusId = null;
};

export function startLive(refresh = false) {
  wanted = true;
  clearTimeout(retry);
  if (ws || !app) return;
  const proto = btoa(app.initData).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const s = (ws = new WebSocket(`${location.protocol === "http:" ? "ws" : "wss"}://${location.host}/api/live`, ["kettik", proto]));
  s.onopen = () => {
    fails = 0; pongAt = Date.now();
    subscribe();
    // Uzilish paytida bot chatida o'zgargan bo'lishi mumkin: o'z e'lonlarimiz qayta olinadi
    if (refresh) boot().catch(() => {});
    ping = window.setInterval(() => { if (Date.now() - pongAt > 60_000) s.close(); else s.send("ping"); }, 25_000);
  };
  s.onmessage = (e) => { if (e.data === "pong") pongAt = Date.now(); else receive(JSON.parse(e.data)); };
  s.onclose = () => {
    if (ws !== s) return;
    clearInterval(ping); ws = null;
    if (S.live) set({ live: false });
    if (!wanted) return;
    const wait = Math.min(30_000, 1000 * 2 ** fails++) * (0.8 + Math.random() * 0.4);
    // Qayta-qayta ulanmasa, sababini (limit, blok, eskirgan sessiya) bitta so'rov bilan bilib olamiz
    if (fails === 3) boot().catch(() => {});
    retry = window.setTimeout(() => startLive(true), wait);
  };
}
export function stopLive() {
  wanted = false;
  clearTimeout(retry); clearInterval(ping);
  const s = ws; ws = null; s?.close();
  if (S.live) set({ live: false });
}
export const restartLive = () => { stopLive(); startLive(); };

function receive(m: ServerMsg) {
  if (m.t === "snap") {
    set({ posts: new Map(m.posts.map((p) => [p.id, p])), demand: m.demand, live: true, fresh: true, skew: m.now - Math.floor(Date.now() / 1000), savedAt: m.now });
    if (m.focus !== undefined) { if (m.focus) set({ focus: m.focus }); else toast(t("gone")); }
  } else if (m.t === "up") {
    if ((S.posts.get(m.p.id)?.rev ?? 0) > m.p.rev) return;
    set({ posts: new Map(S.posts).set(m.p.id, m.p), focus: S.focus?.id === m.p.id ? m.p : S.focus });
  } else if (m.t === "del") {
    const posts = new Map(S.posts); posts.delete(m.id);
    set({ posts });
  } else if (m.t === "demand") set({ demand: m.d });
  else if (m.t === "mine") setMine(m.p);
  else if (m.t === "places") boot().catch(() => {});
  else if (m.t === "blocked") { stopLive(); set({ phase: "blocked" }); }
}

document.addEventListener("visibilitychange", () => {
  clearTimeout(hideTimer);
  if (document.hidden) hideTimer = window.setTimeout(() => { if (document.hidden && ws) { const w = wanted; stopLive(); wanted = w; } }, 60_000);
  else if (wanted && !ws) { fails = 0; startLive(true); }
});
addEventListener("online", () => { if (wanted && !ws) { fails = 0; startLive(true); } });

export function setFilter(f: Partial<Filter>) {
  const old = S.filter, next = { ...old, ...f };
  const moved = old.fd !== next.fd || old.td !== next.td;
  set({ filter: next, ...(moved ? { fresh: false, posts: new Map() } : {}) });
  if (moved) subscribe(true);
}

// ---------- Mening e'lonim ----------

export function setMine(p: MyPost) {
  const cur = S.mine.find((x) => x.id === p.id);
  const pending = S.pending.filter((x) => x.key !== p.key);
  if (cur && cur.rev > p.rev) return set({ pending });
  const rest = S.mine.filter((x) => x.id !== p.id);
  if (p.status === "closed") return set({ mine: rest, last: cur || !S.last || S.last.id <= p.id ? p : S.last, pending });
  set({ mine: [...rest, p].sort((a, b) => a.id - b.id), pending });
}
/** Ekrandagi son: server tasdiqlagani + hali javobi kelmagan bosishlar */
export const freeOf = (p: MyPost) => Math.min(p.total, Math.max(0, S.pending.filter((x) => x.post === p.id).reduce((n, x) => n + x.d, p.free)));

export async function doOp(p: MyPost, op: Op): Promise<boolean> {
  const key = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  const d = op === "take" ? -1 : op === "free" ? 1 : 0;
  haptic("tap");
  if (d) set({ pending: [...S.pending, { key, post: p.id, d }] });
  try {
    // Aloqa uzilsa, o'sha kalit bilan qayta yuboriladi: amal ikki marta hisoblanmaydi
    const r = await call<{ result: string; post: MyPost }>("POST", `/posts/${p.id}/op`, { op, key }, 3);
    setMine(r.post);
    if (r.result === "no") toast(t(op === "extend" ? "e_not_yet" : "e_seats"));
    if (r.result === "gone") toast(err("gone"));
    return r.result === "ok" || r.result === "dup";
  } catch (e) {
    haptic("err"); toast(err(e instanceof ApiErr ? e.code : "server"));
    return false;
  } finally {
    set({ pending: S.pending.filter((x) => x.key !== key) }); // xato bo'lsa son ortga qaytadi
  }
}

export const prefill = (p: Post, how: "repeat" | "return"): Prefill => ({
  fs: how === "return" ? p.ts : p.fs, ts: how === "return" ? p.fs : p.ts, price: p.price, seats: p.total || undefined, people: p.people || undefined, note: p.note, hide: p.hide,
});

/** Bot xabaridagi yoki guruhdagi tugma orqali ochilgan bo'lsa */
let linkDone = false;
export function followLink() {
  if (linkDone) return;
  linkDone = true;
  const l = startLink();
  if (!l) return;
  if (l.how === "p") { focusId = l.id; if (ws?.readyState === 1) subscribe(); return; }
  const how = l.how;
  if (S.last?.id === l.id) return go({ name: "form", pre: prefill(S.last, how) });
  void run(async () => go({ name: "form", pre: prefill(await call<Post>("GET", `/posts/${l.id}`), how) }));
}
