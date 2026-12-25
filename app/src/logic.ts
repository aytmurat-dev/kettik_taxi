// Ilovaning brauzerga bog'liq bo'lmagan qoidalari: test/app-fixes.test.ts shu yerdan tekshiradi
import { timeOf, utcDay } from "../../shared/time";
import type { MyPost, Places, Post } from "../../shared/types";

/** Yo'lning ikki uchi. `door`: manzildan manzilga, bekatlar ahamiyatsiz */
export interface Ends { fd: number | null; fs: number | null; td: number | null; ts: number | null; door: boolean }
export interface Filter extends Ends { n: number }
/** Haydovchi avval bergan yo'llar: formada bir bosishda tanlanadi. Faqat shu telefonda saqlanadi. */
export interface Way { fs: number; ts: number; door: boolean; price: number | null }
/** `fd`/`td`: faqat tuman ma'lum (filtrdan), bekatni forma o'zi tanlaydi */
export type Prefill = { kind?: "now" | "sched"; time?: string; fd?: number | null; fs?: number | null; td?: number | null; ts?: number | null; price?: number | null; people?: number; note?: string; door?: boolean };
export const EMPTY: Filter = { fd: null, fs: null, td: null, ts: null, door: false, n: 1 };

/** Telefondagi nusxa shu versiyaga mosmi: buzuq kesh ilovani ochilmaydigan qilib qo'ymasin */
export const validCache = (c: any) => !!c && ["posts", "mine", "ways"].every((k) => Array.isArray(c[k])) && (!c.places || (Array.isArray(c.places.districts) && Array.isArray(c.places.stops)));

/** O'z e'lonimning yangi holati. Eskirgan xabar bo'lsa null: yopilgan e'lon ham kechikkan xabardan qayta ochilmaydi */
export function mergeMine(s: { mine: MyPost[]; last: MyPost | null }, p: MyPost): { mine: MyPost[]; last: MyPost | null } | null {
  const cur = s.mine.find((x) => x.id === p.id), known = cur ?? (s.last?.id === p.id ? s.last : undefined);
  if (known && known.rev > p.rev) return null;
  const rest = s.mine.filter((x) => x.id !== p.id);
  if (p.status === "closed") return { mine: rest, last: cur || !s.last || s.last.id <= p.id ? p : s.last };
  return { mine: [...rest, p].sort((a, b) => a.id - b.id), last: s.last };
}

// ---------- Joylar ----------
export const districtOn = (l: Places | null, id?: number | null) => l?.districts.find((d) => d.id === id && !d.off)?.id ?? null;
export const stopsOn = (l: Places | null, d: number | null) => (l?.stops ?? []).filter((s) => s.d === d && !s.off);
/** Bekatning tumani; bekat yoki tuman yashirilgan bo'lsa null */
export const districtOf = (l: Places | null, stop?: number | null) => districtOn(l, l?.stops.find((s) => s.id === stop && !s.off)?.d);
/** Admin yashirgan joy filtrda qolsa, ro'yxat sababsiz bo'sh ko'rinardi */
export function cleanFilter(f: Filter, l: Places | null): Filter {
  if (!l) return f;
  const fd = districtOn(l, f.fd), td = districtOn(l, f.td);
  return { ...f, fd, td, fs: fd && districtOf(l, f.fs) === fd ? f.fs : null, ts: td && districtOf(l, f.ts) === td ? f.ts : null, door: f.door && (fd !== null || td !== null) };
}
/** Formaning yo'nalishi. Faqat tuman ma'lum bo'lsa, uning birinchi bekati turadi */
export function endsOf(l: Places | null, w: Prefill): Ends {
  const end = (d: number | null | undefined, s: number | null | undefined) => {
    const of = districtOf(l, s), on = of ?? districtOn(l, d);
    return [on, of ? s! : stopsOn(l, on)[0]?.id ?? null] as const;
  };
  const [fd, fs] = end(w.fd, w.fs), [td, ts] = end(w.td, w.ts);
  return { fd, fs, td, ts, door: !!w.door };
}
/** Narx yo'l bilan bog'liq, tomoni ahamiyatsiz */
export const sameWay = (a: Pick<Ends, "fd" | "td">, b: Pick<Ends, "fd" | "td">) => (a.fd === b.fd && a.td === b.td) || (a.fd === b.td && a.td === b.fd);

/** Avvalgi e'londan yangisi. Qayta berilsa turi va soati ham qoladi, qaytishda esa vaqt boshqa bo'ladi */
export const prefill = (p: Post, how: "repeat" | "return"): Prefill => ({
  fs: how === "return" ? p.ts : p.fs, ts: how === "return" ? p.fs : p.ts, door: p.door, people: p.people || undefined, note: p.note,
  // Yo'lovchi e'lonida narx yo'q: haydovchi formasida bu «kelishiladi» degani emas
  price: p.kind === "pass" ? undefined : p.price,
  ...(how === "repeat" && (p.at === null ? { kind: "now" as const } : { kind: "sched" as const, time: timeOf(p.at - (p.at % 300)) })),
});

// ---------- Vaqt ----------
/** Limit har kuni 05:00 da (UTC yarim tun) tiklanadi. Qisqa cheklov ham bo'lishi mumkin: yarim soatda bir tekshiriladi */
export const limitOver = (since: number, now: number) => utcDay(since) !== utcDay(now) || now - since >= 1800;

// ---------- Maydonlar ----------
/** Matn qayta shakllangach kursor o'rni: undan oldingi harf va raqamlar soni o'zgarmaydi ("20 0|00" → "2 0|00") */
export function caret(before: string, value: string): number {
  let n = before.replace(/[^\p{L}\d]/gu, "").length, i = 0;
  while (n && i < value.length) if (/[\p{L}\d]/u.test(value[i++])) n--;
  return i;
}
