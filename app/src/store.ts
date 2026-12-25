import { useLayoutEffect, useReducer } from "preact/hooks";
import { APP, placeName, priceText, tr, whenText, type AppKey } from "../../shared/texts";
import { dateOf } from "../../shared/time";
import { covers, freshMine, type Boot, type ClientMsg, type Me, type MyPost, type Op, type Places, type Post, type Route, type ServerMsg } from "../../shared/types";
import { LIMITS } from "../../shared/rules";
import { haptic, initData, startLink, userKey } from "./tg";

/** Yo'lning ikki uchi. `door`: manzildan manzilga, bekatlar ahamiyatsiz */
export interface Ends { fd: number | null; fs: number | null; td: number | null; ts: number | null; door: boolean }
export interface Filter extends Ends { n: number }
/** Haydovchi avval bergan yo'llar: formada bir bosishda tanlanadi. Faqat shu telefonda saqlanadi. */
export interface Way { fs: number; ts: number; door: boolean; price: number | null }
export type Prefill = { kind?: "now" | "sched"; fs?: number; ts?: number; price?: number | null; people?: number; note?: string; door?: boolean };
export type View = { name: "list" } | { name: "mine" } | { name: "me" } | { name: "admin" } | { name: "car"; next?: View } | { name: "bye"; p: MyPost } | { name: "form"; pre: Prefill };
type Phase = "load" | "ready" | "outside" | "offline" | "blocked" | "limit" | "auth";

interface State {
  phase: Phase; me: Me | null; mine: MyPost[]; last: MyPost | null; places: Places | null; admin: boolean; bot: string;
  duration: number; skew: number; posts: Map<number, Post>; savedAt: number; live: boolean; fresh: boolean;
  filter: Filter; ways: Way[]; sched: boolean; view: View; toast: { text: string; bad?: boolean } | null;
  /** Raqam oynasi umumiy: e'lon ro'yxatdan tushsa ham ochiq turadi */
  dial: { p: Post; phone: string; view: "call" | "report" | "gone" } | null; pending: { key: string; post: number; d: number }[];
}
export const EMPTY: Filter = { fd: null, fs: null, td: null, ts: null, door: false, n: 1 };
const KEY = `kettik1:${userKey}`;
export const forget = () => { clearTimeout(saveTimer); saveTimer = 0; localStorage.removeItem(KEY); };

function restore(): Partial<State> {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return c ? { ...c, filter: { ...EMPTY, ...c.filter }, posts: new Map((c.posts as Post[]).map((p) => [p.id, p])) } : {};
  } catch { return {}; }
}
export const S: State = {
  phase: "load", me: null, mine: [], last: null, places: null, admin: false, bot: "", duration: 90, skew: 0,
  posts: new Map(), savedAt: 0, live: false, fresh: false, filter: EMPTY, ways: [], sched: false, view: { name: "list" },
  toast: null, dial: null, pending: [], ...restore(),
};

const subs = new Set<() => void>();
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer); saveTimer = 0;
  const { me, mine, last, places, admin, bot, duration, skew, filter, ways, savedAt } = S;
  const posts = [...S.posts.values()].sort((a, b) => b.upd - a.upd).slice(0, 100);
  try { localStorage.setItem(KEY, JSON.stringify({ me, mine, last, places, admin, bot, duration, skew, filter, ways, savedAt, posts })); } catch { /* joy yo'q */ }
}
export function set(p: Partial<State>) {
  Object.assign(S, p);
  subs.forEach((f) => f());
  // Oxirgi ko'rilgan ro'yxat telefonda saqlanadi: keyingi safar darhol chiqadi
  saveTimer ||= window.setTimeout(save, 400);
}
export function useStore() {
  const [, go] = useReducer((n: number) => n + 1, 0);
  // Layout: obuna chizish bilan birga ochiladi. useEffect kechroq ishlaydi va undan oldin kelgan server javobi ekranga chiqmay qolardi
  useLayoutEffect(() => { const f = () => go(0); subs.add(f); return () => void subs.delete(f); }, []);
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
export const when = (p: Pick<Post, "at" | "kind">) => whenText(p.at, now(), { now: t("now"), today: t("today"), tomorrow: t("tomorrow") });
export const price = (n: number | null) => priceText(n, alpha());
let toastTimer = 0;
export function toast(text: string, bad = false) {
  set({ toast: { text, bad } });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => set({ toast: null }), bad ? 4000 : 2500);
}
/** Haydovchida mashina bo'lmasa, avval mashina so'raladi */
export const newAd = (pre: Prefill = {}) => go(S.me?.role === "driver" && !S.me.vehicle ? { name: "car", next: { name: "form", pre } } : { name: "form", pre });
export const go = (view: View) => { set({ view }); scrollTo(0, 0); resub(); };

// ---------- Server ----------

export class ApiErr extends Error { constructor(public code: string) { super(code); } }
export async function call<T>(method: string, path: string, body?: unknown, tries = 1): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, signal: AbortSignal.timeout?.(15_000),
      headers: { authorization: `tma ${initData}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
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
export const codeOf = (e: unknown) => (e instanceof ApiErr ? e.code : "server");
export const fail = (code: string) => { haptic("err"); toast(err(code), true); };
export async function run<T>(f: () => Promise<T>): Promise<T | undefined> {
  try { return await f(); } catch (e) { fail(codeOf(e)); if (!(e instanceof ApiErr)) console.error(e); }
}

export async function boot() {
  const had = [...S.mine, S.last];
  const b = await call<Boot>("GET", `/boot?lv=${S.places?.v ?? 0}`, undefined, 2);
  const f = S.filter;
  // Serverdagidan yangi bo'lishi mumkin bo'lgani faqat shu so'rov yo'lda ekan o'zgargani. Baza eski nusxadan tiklansa, keshdagi katta `rev` to'sqinlik qilmaydi
  const mine = freshMine(b.mine, [...S.mine, S.last].filter((p) => !had.includes(p)));
  const first = !S.savedAt && f.fd === null && f.td === null;
  set({
    me: b.me, mine: mine.open, last: mine.closed ?? b.last, places: b.places ?? S.places, admin: b.admin, bot: b.bot, duration: b.duration,
    skew: b.now - Math.floor(Date.now() / 1000), phase: "ready",
    // Javobi hali kelmagan bosishlar qoladi, aks holda son bir zumga orqaga qaytadi
    pending: S.pending.filter((x) => !b.mine.some((p) => p.key === x.key)),
    filter: first ? { ...f, fd: b.me.lastFrom, td: b.me.lastTo } : f,
  });
  resub(); // birinchi ochilishda filtr, boshqa qurilmada rol o'zgargan bo'lishi mumkin
  return b;
}

// ---------- Jonli ulanish ----------

let ws: WebSocket | null = null, wanted = false, fails = 0, retry = 0, ping = 0, pongAt = 0, hideTimer = 0, placesTimer = 0;
let sub: Route | null = null, full = false; // oxirgi so'ralgan yo'nalish; ro'yxat to'liq keldimi
const send = (m: ClientMsg) => ws?.readyState === 1 && ws.send(JSON.stringify(m));
/** Odatda filtr. Haydovchi o'z e'lonini ko'rib turganda, filtr uni qamramasa, e'lon yo'nalishi: "Usı jónelistegi jolawshılar" uchun */
const route = (): Route => {
  const pass = S.me?.role === "driver", f = { fd: S.filter.fd, td: S.filter.td, pass }, p = S.view.name === "mine" && pass ? ownAd() : undefined, own = p && { fd: p.fd, td: p.td, pass };
  return own && !covers(f, own) ? own : f;
};
const subscribe = () => {
  sub = route(); full = false; send({ t: "sub", r: sub });
};
/** Kerakli e'lonlar telefonda bo'lmasagina qayta so'raydi */
export function resub() {
  const r = route();
  if (!sub || (covers(sub, r) && (full || covers(r, sub)))) return;
  set({ fresh: false, posts: new Map() }); subscribe();
}

export function startLive(refresh = false) {
  wanted = true;
  clearTimeout(retry);
  if (ws || !initData) return;
  const proto = btoa(initData).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  // Yo'nalish manzilda ketadi: ro'yxat ulanish bilan birga keladi, alohida so'rov kutilmaydi
  const first = (sub = route()); full = false;
  const s = (ws = new WebSocket(`${location.protocol === "http:" ? "ws" : "wss"}://${location.host}/api/live?r=${encodeURIComponent(JSON.stringify(first))}`, ["kettik", proto, "snap"]));
  s.onopen = () => {
    fails = 0; pongAt = Date.now();
    // Ulanguncha filtr o'zgargan yoki server eski (rollback): u manzildagi yo'nalishni bilmaydi va `snap` demaydi
    if (sub !== first || s.protocol !== "snap") subscribe();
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
    const wait = Math.min(120_000, 1000 * 2 ** fails++) * (0.8 + Math.random() * 0.4);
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

/** Ro'yxatga hozir qo'shilgan va hozir chiqib ketayotgan e'lonlar: faqat harakat uchun */
export const arrived = new Set<number>(), leaving = new Set<number>();

function receive(m: ServerMsg) {
  if (m.t === "snap") {
    full = m.posts.length < LIMITS.list; arrived.clear(); leaving.clear();
    set({ posts: new Map(m.posts.map((p) => [p.id, p])), live: true, fresh: true, skew: m.now - Math.floor(Date.now() / 1000), savedAt: m.now });
  } else if (m.t === "up") {
    const old = S.posts.get(m.p.id);
    if ((old?.rev ?? 0) > m.p.rev) return;
    if (!old) { arrived.add(m.p.id); setTimeout(() => arrived.delete(m.p.id), 1600); }
    leaving.delete(m.p.id);
    set({ posts: new Map(S.posts).set(m.p.id, m.p) });
  } else if (m.t === "del") {
    if (!S.posts.has(m.id)) return;
    leaving.add(m.id); set({}); // karta so'nib bo'lgach olib tashlanadi
    setTimeout(() => {
      if (!leaving.delete(m.id)) return;
      const posts = new Map(S.posts); posts.delete(m.id);
      set({ posts });
    }, 220);
  } else if (m.t === "mine") setMine(m.p);
  else if (m.t === "places") {
    // Admin ketma-ket tahrirlaydi: hamma telefon har tahrirda emas, oxirgisidan keyin bir marta so'raydi
    clearTimeout(placesTimer);
    placesTimer = window.setTimeout(() => boot().catch(() => {}), 30_000 + Math.random() * 10_000);
  }
  else if (m.t === "blocked") { stopLive(); set({ phase: "blocked" }); }
}

document.addEventListener("visibilitychange", () => {
  clearTimeout(hideTimer);
  if (document.hidden && saveTimer) save();
  if (document.hidden) hideTimer = window.setTimeout(() => { if (document.hidden && ws) { const w = wanted; stopLive(); wanted = w; } }, 60_000);
  else if (wanted && !ws) { fails = 0; startLive(true); }
});
addEventListener("online", () => { if (wanted && !ws) { fails = 0; startLive(true); } });

export function setFilter(f: Partial<Filter>) {
  set({ filter: { ...S.filter, ...f } });
  resub();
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
/** Ekrandagi son: server tasdiqlagani + hali javobi kelmagan bosishlar. Taksida bo'sh o'rin, yo'lovchida odam soni */
export const countOf = (p: MyPost) => {
  const [n, min, max] = p.kind === "pass" ? [p.people, 1, LIMITS.maxSeats] : [p.free, 0, p.total];
  return Math.min(max, Math.max(min, S.pending.filter((x) => x.post === p.id).reduce((k, x) => k + x.d, n)));
};
export const openAds = () => S.mine.filter((p) => p.exp > now());
/** Ikkita e'lon ochiq bo'lsa, tanlangani; bitta bo'lsa, o'shaning o'zi */
export const ownAd = (): MyPost | undefined => { const l = openAds(); return l.find((p) => (p.kind === "sched") === S.sched) ?? l[0]; };
/** Shu yo'lga mos yo'lovchilar: vaqti mos, sig'adigan yoki bir nechta taksi oladigan katta guruh. Bekati ayni bo'lganlar oldinda. */
export function matching(p: MyPost, free: number): Post[] {
  const day = p.at === null ? null : dateOf(p.at), exact = (x: Post) => Number(x.door === p.door && (p.door || (x.fs === p.fs && x.ts === p.ts)));
  return [...S.posts.values()].filter((x) => x.kind === "pass" && x.exp > now() && x.fd === p.fd && x.td === p.td && (x.at === null ? null : dateOf(x.at)) === day && (x.people <= free || x.people > p.total))
    .sort((a, b) => exact(b) - exact(a) || (a.at ?? 0) - (b.at ?? 0) || b.upd - a.upd);
}

/** So'rov kaliti: bir xil kalit bilan qayta yuborilgan so'rov ikki marta bajarilmaydi */
export const newKey = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
export async function doOp(p: MyPost, op: Op): Promise<boolean> {
  const key = newKey();
  const d = op === "take" || op === "part" ? -1 : op === "free" || op === "join" ? 1 : 0;
  if (d) haptic("tap");
  if (d) set({ pending: [...S.pending, { key, post: p.id, d }] });
  try {
    // Aloqa uzilsa, o'sha kalit bilan qayta yuboriladi: amal ikki marta hisoblanmaydi
    const r = await call<{ result: string; post: MyPost }>("POST", `/posts/${p.id}/op`, { op, key }, 3);
    setMine(r.post);
    const ok = r.result === "ok" || r.result === "dup";
    if (!ok) toast(r.result === "no" ? t("e_seats") : err("gone"), true); else if (!d) haptic("ok");
    return ok;
  } catch (e) {
    fail(codeOf(e));
    return false;
  } finally {
    set({ pending: S.pending.filter((x) => x.key !== key) }); // xato bo'lsa son ortga qaytadi
  }
}

export const prefill = (p: Post, how: "repeat" | "return"): Prefill => ({
  fs: how === "return" ? p.ts : p.fs, ts: how === "return" ? p.fs : p.ts, door: p.door, price: p.price, people: p.people || undefined, note: p.note,
});

/** Bot xabaridagi tugma orqali ochilgan bo'lsa */
let linkDone = false;
export function followLink() {
  if (linkDone) return;
  linkDone = true;
  const l = startLink();
  if (!l) return;
  if (S.last?.id === l.id) return newAd(prefill(S.last, l.how));
  void run(async () => newAd(prefill(await call<Post>("GET", `/posts/${l.id}`), l.how)));
}
