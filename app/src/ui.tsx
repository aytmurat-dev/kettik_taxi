import type { ButtonHTMLAttributes, ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { COLOR_HEX, showPlate } from "../../shared/rules";
import { app } from "./tg";
import { S, dName, sName, t } from "./store";

// ---------- Telegram'ning "Artqa" tugmasi ----------
const stack: (() => void)[] = [];
const onBack = () => stack.at(-1)?.();
let bound = false;
function syncBack() {
  if (!app?.isVersionAtLeast("6.1")) return;
  if (!bound) { app.BackButton.onClick(onBack); bound = true; }
  if (stack.length) app.BackButton.show(); else app.BackButton.hide();
}
export function useBack(f: () => void) {
  const ref = useRef(f); ref.current = f;
  useEffect(() => {
    const g = () => ref.current();
    stack.push(g); syncBack();
    return () => { stack.splice(stack.indexOf(g), 1); syncBack(); };
  }, []);
}

// ---------- Belgilar ----------
const PATHS = {
  swap: "M7 4v14m0 0-3-3m3 3 3-3M17 20V6m0 0-3 3m3-3 3 3", phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1Z",
  list: "M4 6h16M4 12h16M4 18h10", ad: "M12 5v14M5 12h14", me: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c.6-3.6 3.4-5 7-5s6.400 1.400 7 5",
  down: "m6 9 6 6 6-6", x: "M6 6l12 12M18 6 6 18", flag: "M6 21V4h11l-2 4 2 4H6", up: "m6 15 6-6 6 6", car: "M4 16v-3l2-5h12l2 5v3M4 16h16M4 16v2m16-2v2M7.500 13h.01M16.500 13h.01",
} as const;
export const Icon = ({ n, class: c = "size-5" }: { n: keyof typeof PATHS; class?: string }) => (
  <svg viewBox="0 0 24 24" class={`shrink-0 ${c}`} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>
);

// ---------- Tugmalar va maydonlar ----------
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "main" | "plain" | "danger"; busy?: boolean };
export function Btn({ kind = "main", busy, class: c = "", children, ...p }: BtnProps) {
  const look = { main: "bg-taxi text-tar font-semibold", plain: "bg-card text-ink border border-line font-medium", danger: "bg-card text-danger border border-line font-medium" }[kind];
  return <button type="button" {...p} disabled={busy || !!p.disabled} class={`flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-center active:opacity-75 disabled:opacity-50 ${look} ${c}`}>{children}</button>;
}
export const Field = ({ label, children, hint }: { label: string; children: ComponentChildren; hint?: string }) => (
  <label class="block"><span class="mb-1.5 block text-sm font-medium text-dim">{label}</span>{children}{hint && <span class="mt-1 block text-sm text-dim">{hint}</span>}</label>
);
export function Choice<T extends string>({ label, value, options, onPick }: { label: string; value: T | null; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} class="flex rounded-xl bg-line p-1">
      {options.map(([v, s]) => (
        <button type="button" role="radio" aria-checked={v === value} onClick={() => onPick(v)}
          class={`min-h-11 flex-1 rounded-lg px-2 leading-tight ${v === value ? "bg-card font-semibold shadow-sm" : "text-dim"}`}>{s}</button>
      ))}
    </div>
  );
}
export function Stepper({ label, value, min = 1, max, onSet }: { label: string; value: number; min?: number; max: number; onSet: (n: number) => void }) {
  const b = "size-12 rounded-xl border border-line bg-card text-2xl leading-none active:opacity-75 disabled:opacity-35";
  return (
    <div class="flex items-center justify-between gap-3">
      <span class="font-medium">{label}</span>
      <div class="flex items-center gap-1">
        <button type="button" class={b} aria-label={`${label} −1`} disabled={value <= min} onClick={() => onSet(value - 1)}>−</button>
        <output class="nums w-12 text-center text-xl font-semibold" aria-live="polite">{value}</output>
        <button type="button" class={b} aria-label={`${label} +1`} disabled={value >= max} onClick={() => onSet(value + 1)}>+</button>
      </div>
    </div>
  );
}
export const Toggle = ({ label, hint, on, onSet }: { label: string; hint?: string; on: boolean; onSet: (v: boolean) => void }) => (
  <button type="button" role="switch" aria-checked={on} onClick={() => onSet(!on)} class="flex min-h-12 w-full items-center justify-between gap-4 text-left">
    <span><span class="font-medium">{label}</span>{hint && <span class="block text-sm text-dim">{hint}</span>}</span>
    <span class={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors ${on ? "bg-ok" : "bg-line"}`}><span class={`size-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} /></span>
  </button>
);

/** Pastdan chiqadigan oyna */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  useBack(onClose);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    document.body.style.overflow = "hidden";
    const esc = (e: KeyboardEvent) => e.key === "Escape" && stack.at(-1)?.();
    addEventListener("keydown", esc);
    return () => { document.body.style.overflow = ""; removeEventListener("keydown", esc); prev?.focus?.({ preventScroll: true }); };
  }, []);
  return (
    <div class="fixed inset-0 z-30 flex items-end justify-center bg-black/50" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} class="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-2xl bg-bg outline-none">
        <div class="flex items-center justify-between gap-3 py-2 pl-4 pr-2">
          <h2 class="text-lg font-semibold">{title}</h2>
          <button type="button" aria-label={t("close")} onClick={onClose} class="grid size-11 place-items-center rounded-full text-dim"><Icon n="x" /></button>
        </div>
        <div class="safe-b overflow-y-auto px-4">{children}</div>
      </div>
    </div>
  );
}

/** Tuman → bekat. `any` bo'lsa (filtr) bekatsiz ham tanlash mumkin */
export function PlacePicker({ title, any, onPick, onClose }: { title: string; any?: boolean; onPick: (d: number | null, s: number | null) => void; onClose: () => void }) {
  const ds = (S.places?.districts ?? []).filter((d) => !d.off);
  const [d, setD] = useState<number | null>(null);
  const row = "flex min-h-13 w-full items-center justify-between border-b border-line px-4 py-3 text-left last:border-0 active:bg-line";
  const stops = (S.places?.stops ?? []).filter((s) => s.d === d && !s.off);
  return (
    <Sheet title={d === null ? title : dName(d)} onClose={() => (d === null ? onClose() : setD(null))}>
      <div class="mb-3 overflow-hidden rounded-xl bg-card">
        {d === null ? <>
          {any && <button type="button" class={row} onClick={() => onPick(null, null)}>{t("any")}</button>}
          {ds.map((x) => <button type="button" class={row} onClick={() => setD(x.id)}><span class="font-medium">{dName(x.id)}</span><Icon n="down" class="size-5 -rotate-90 text-dim" /></button>)}
        </> : <>
          {any && <button type="button" class={row} onClick={() => onPick(d, null)}>{t("any_stop")}</button>}
          {stops.map((s) => <button type="button" class={row} onClick={() => onPick(d, s.id)}>{sName(s.id)}</button>)}
          {!stops.length && !any && <p class="px-4 py-5 text-dim">{t("e_stop")}</p>}
        </>}
      </div>
    </Sheet>
  );
}

/** Haqiqiy davlat raqami ko'rinishida: mashinani ko'chada topish oson bo'ladi */
export function Plate({ p }: { p: string }) {
  const s = showPlate(p);
  return (
    <span class="nums inline-flex items-stretch overflow-hidden rounded-md border-2 border-[#1b1b1b] bg-white text-[0.95rem] font-bold leading-none text-[#1b1b1b]">
      <span class="border-r-2 border-[#1b1b1b] px-1.5 py-1">{s.slice(0, 2)}</span><span class="whitespace-nowrap px-1.5 py-1">{s.slice(3)}</span>
    </span>
  );
}
export const ColorDot = ({ c }: { c: string }) => <span class="inline-block size-3.5 shrink-0 rounded-full border border-dim" style={{ background: COLOR_HEX[c] }} />;

/** O'rinlar: to'q = band, sariq = bo'sh */
export const Seats = ({ free, total, big }: { free: number; total: number; big?: boolean }) => (
  <span class="flex flex-wrap gap-1" aria-hidden="true">
    {Array.from({ length: total }, (_, i) => <span class={`${big ? "h-7 w-6 rounded-t-lg rounded-b" : "h-4 w-3.5 rounded-t-md rounded-b-xs"} border ${i < total - free ? "border-transparent bg-ink/30" : "border-tar/40 bg-taxi"}`} />)}
  </span>
);
export const Card = ({ children, class: c = "" }: { children: ComponentChildren; class?: string }) => <div class={`rounded-2xl bg-card p-4 ${c}`}>{children}</div>;
export const Message = ({ title, text, children }: { title: string; text?: string; children?: ComponentChildren }) => (
  <div class="mx-auto flex max-w-sm flex-col items-center gap-3 px-6 py-12 text-center"><h2 class="text-xl font-semibold text-balance">{title}</h2>{text && <p class="text-dim text-pretty">{text}</p>}{children}</div>
);
