import type { ButtonHTMLAttributes, ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { colorHex, showPlate } from "../../shared/rules";
import type { Post } from "../../shared/types";
import { S, dName, price, sName, set, t, type Ends } from "./store";
import { app } from "./tg";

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
  back: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7", check: "m5 12 5 5L20 7", copy: "M9 9h11v11H9zM5 15H4V4h11v1", go: "M6 18 18 6M9 6h9v9", again: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  filter: "M3 7h8M18 7h3M3 17h3M13 17h8M11.500 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0M6.500 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0", house: "M4 11.500 12 5l8 6.500V20h-5.500v-5.500h-5V20H4Z",
  pen: "M4 20l1-4.500L15.800 4.700a2.100 2.100 0 0 1 3 0l.5.5a2.100 2.100 0 0 1 0 3L8.500 19 4 20zM13.500 7l3.500 3.500", warn: "M12 4 2.500 20h19zM12 10v4.500M12 17.300h.01", clock: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  redo: "M20 11a8 8 0 1 0-1.500 6M20 5v6h-6", bell: "M6 16v-5a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4", lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3", send: "M21 4 3 11l6 2.500L18 7l-6.500 8 6 4.500z",
  offline: "M3 3l18 18M8.500 16.500a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.700M19 13a10 10 0 0 0-3-2.100M2 9.500a15 15 0 0 1 4.500-2.800M22 9.500A15 15 0 0 0 11 5.200M12 20h.01",
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ n, class: c = "size-[21px]", w = 2.4 }: { n: IconName; class?: string; w?: number }) => (
  <svg viewBox="0 0 24 24" class={`shrink-0 ${c}`} fill="none" stroke="currentColor" stroke-width={w} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>
);
export const Person = ({ class: c }: { class: string }) => <svg viewBox="0 0 24 24" class={`shrink-0 ${c}`} fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="4.4" /><path d="M3.5 21c.6-4.800 3.800-7 8.500-7s7.900 2.200 8.500 7Z" /></svg>;
const Seat = () => <svg viewBox="0 0 24 24" class="size-5" fill="currentColor" aria-hidden="true"><path d="M4.300 3.600a2.300 2.300 0 0 1 4.500-.9l2.300 10.100h6.600a3.100 3.100 0 0 1 0 6.200H9.300a3 3 0 0 1-2.900-2.300z" /><rect x="8.500" y="20.300" width="10" height="2.200" rx="1.100" /></svg>;
/** Kutish: to'rt o'rin navbat bilan yonadi */
export const Loader = ({ class: c = "size-[26px]" }: { class?: string }) => (
  <svg viewBox="0 0 40 40" class={`load shrink-0 ${c}`} fill="currentColor" aria-hidden="true">{[[1, 1], [22, 1], [22, 22], [1, 22]].map(([x, y]) => <rect x={x} y={y} width="17" height="17" rx="4" />)}</svg>
);

// ---------- Logo ----------
const ARM = "M795 827 H838 C910 827 970 797 1015 742 L1171 546 L1068.7 473.7 L1441 386 L1430.3 767.7 L1338 683 L1190 867 C1155 910 1110 945 1062 967 C1112 993 1150 1024 1185 1077 L1492 1545 H1183 L976 1187 C945 1135 893 1104 832 1104 H795 Z";
const ROWS = [386, 685.3, 984.7, 1284];
/** `free`: tepadagi o'rin bo'sh (qizil) */
export const Logo = ({ class: c, free }: { class: string; free?: boolean }) => (
  <svg viewBox="490 386 1002 1159" class={`shrink-0 ${c}`} fill="currentColor" role="img" aria-label="Kettik">{ROWS.map((y, i) => <rect x="490" y={y} width="261" height="261" rx="47" class={free && !i ? "fill-free" : ""} />)}<path d={ARM} /></svg>
);
const Arm = () => <svg viewBox="795 386 697 1159" class="h-[184px] w-[111px] min-w-0 shrink text-main" fill="currentColor" aria-hidden="true"><path d={ARM} /></svg>;
export const LogoEmpty = () => (
  <svg viewBox="474 370 1034 1191" class="h-[120px] w-[104px] shrink-0" aria-hidden="true">{ROWS.map((y) => <rect x="490" y={y} width="261" height="261" rx="47" class="fill-none stroke-edge" stroke-width="16" stroke-dasharray="44 34" />)}<path d={ARM} class="fill-line" /></svg>
);

// ---------- Tugmalar va maydonlar ----------
const LOOK = {
  main: "min-h-14 bg-main text-[17px] font-bold text-onmain", plain: "min-h-14 bg-card text-[17px] font-bold text-ink inset-ring-2 inset-ring-line",
  red: "min-h-14 bg-red text-[17px] font-bold text-white", danger: "min-h-12 text-base font-bold text-danger", ghost: "min-h-12 text-base font-medium text-dim",
};
export const btn = (kind: keyof typeof LOOK = "main") => `flex w-full items-center justify-center gap-2.5 rounded-2xl px-4 py-2 text-center no-underline ${LOOK[kind]}`;
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof LOOK; busy?: boolean; icon?: IconName };
export function Btn({ kind = "main", busy, icon, class: c = "", children, ...p }: BtnProps) {
  return (
    <button type="button" {...p} disabled={busy || !!p.disabled} aria-busy={busy} class={`${btn(kind)} ${p.disabled ? "opacity-35" : ""} ${c}`}>
      {busy ? <Loader class={`size-[26px] ${kind === "main" ? "text-accent" : ""}`} /> : icon && <Icon n={icon} class={`size-[21px] ${kind === "main" ? "text-accent" : ""}`} />}{children}
    </button>
  );
}
/** Faqat belgili kvadrat tugma */
export const Square = ({ n, class: c = "size-12 rounded-[14px] bg-track text-ink", icon = "size-6", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { n: IconName; class?: string; icon?: string }) => (
  <button type="button" {...p} class={`grid shrink-0 place-items-center disabled:opacity-35 ${c}`}><Icon n={n} class={icon} /></button>
);
export const Field = ({ label, children }: { label: string; children: ComponentChildren }) => (
  <label class="flex flex-col gap-1.5"><span class="text-[15px] font-medium text-dim">{label}</span>{children}</label>
);
export function Choice<T extends string>({ label, value, options, onPick, fit }: { label: string; value: T | null; options: [T, string][]; onPick: (v: T) => void; fit?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} class="flex gap-1 rounded-[14px] bg-track p-1">
      {options.map(([v, s]) => (
        <button type="button" role="radio" aria-checked={v === value} onClick={() => onPick(v)}
          class={`min-h-[46px] min-w-0 rounded-[10px] px-1 text-base leading-tight ${fit ? "flex-auto" : "flex-1 max-[350px]:flex-auto max-[350px]:text-[15px]"} ${v === value ? "bg-sel font-bold" : "font-medium text-dim"}`}>{s}</button>
      ))}
    </div>
  );
}
/** Panjaradagi tanlov: tuman, bekat, kun, odam soni */
export const Pick = ({ on, class: c = "", children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { on: boolean; class?: string }) => (
  <button type="button" role="radio" aria-checked={on} {...p} class={`min-h-12 rounded-xl px-1.5 py-1 leading-[1.1] wrap-break-word ${on ? "bg-on font-bold text-onon" : "bg-bg font-medium"} ${c}`}>{children}</button>
);
/** Yumaloq −/+ emas, kvadrat: o'rinlar tili */
export function Stepper({ label, value, min = 1, max, step = 1, onSet, children, size = "size-12 rounded-[14px] text-[26px]" }: { label: string; value: number; min?: number; max: number; step?: number; onSet: (n: number) => void; children: ComponentChildren; size?: string }) {
  const b = (d: number, off: boolean) => <button type="button" class={`grid shrink-0 place-items-center bg-track font-medium leading-none disabled:opacity-35 ${size}`} aria-label={`${label} ${d < 0 ? "−" : "+"}${step}`} disabled={off} onClick={() => onSet(Math.min(max, Math.max(min, value + d)))}>{d < 0 ? "−" : "+"}</button>;
  return <>{b(-step, value <= min)}{children}{b(step, value >= max)}</>;
}
export const Switch = ({ on, label, onSet }: { on: boolean; label: string; onSet: () => void }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onSet} class="grid h-12 w-14 shrink-0 place-items-center">
    <span class={`flex h-8 w-[52px] rounded-[10px] p-[3px] transition-colors ${on ? "bg-ok" : "bg-edge"}`}><span class={`size-[26px] rounded-[7px] bg-white transition-transform ${on ? "translate-x-5" : ""}`} /></span>
  </button>
);
export const Check = ({ on, label, onSet }: { on: boolean; label: string; onSet: (v: boolean) => void }) => (
  <button type="button" role="checkbox" aria-checked={on} onClick={() => onSet(!on)} class="flex min-h-12 items-center gap-3 px-1.5 text-left text-[17px] font-medium">
    <span class={`grid size-7 shrink-0 place-items-center rounded-lg border-[2.5px] ${on ? "border-on bg-on text-onon" : "border-dim"}`}>{on && <Icon n="check" class="size-[18px]" w={4} />}</span>{label}
  </button>
);

// ---------- Sahifa ----------
export const Card = ({ children, class: c = "" }: { children: ComponentChildren; class?: string }) => <section class={`flex flex-col gap-3 rounded-[20px] bg-card p-4 ${c}`}>{children}</section>;
export const Page = ({ children, class: c = "" }: { children: ComponentChildren; class?: string }) => <main class={`mx-auto flex w-full max-w-lg flex-1 flex-col gap-2.5 px-4 pb-[104px] pt-3.5 ${c}`}>{children}</main>;
/** Pastki menyusiz to'liq ekran: ro'yxatdan o'tish va holatlar */
export const Full = ({ children, class: c = "" }: { children: ComponentChildren; class?: string }) => <main class={`mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-4 px-4 pb-6 pt-[22px] ${c}`}>{children}</main>;
export const Title = ({ children }: { children: ComponentChildren }) => <h1 class="mx-0.5 text-[28px] font-black leading-[1.15] text-balance">{children}</h1>;
/** Sariq tepa: o'rtadagi ustun keng ekranda ham sahifa bilan bir tekisda turadi */
export const Bar = ({ children }: { children: ComponentChildren }) => <header class="rounded-b-3xl bg-head"><div class="mx-auto flex max-w-lg items-center gap-3 px-4 pb-4 pt-3.5">{children}</div></header>;
export function Head({ title, onBack }: { title: string; onBack: () => void }) {
  useBack(onBack);
  return <Bar><Square n="back" aria-label={t("back")} onClick={onBack} class="size-12 rounded-[14px] bg-main text-accent" /><h1 class="text-2xl font-black leading-[1.15]">{title}</h1></Bar>;
}
export const Steps = ({ at, total }: { at: number; total: number }) => (
  <div role="progressbar" aria-valuenow={at} aria-valuemin={1} aria-valuemax={total} class="flex gap-1.5">{Array.from({ length: total }, (_, i) => <span class={`size-[26px] rounded-md ${i + 1 < at ? "bg-taken" : i + 1 === at ? "bg-taxi" : "bg-track"}`} />)}</div>
);
/** To'liq ekranli holat: aloqa yo'q, blok, sessiya */
export const Message = ({ icon, red, title, text, children }: { icon: IconName; red?: boolean; title: string; text: string; children?: ComponentChildren }) => (
  <Full class="px-6! pt-0!">
    <div class="flex flex-1 flex-col items-center justify-center gap-3.5 text-center">
      <span class={`mb-2 grid size-28 place-items-center rounded-[22px] ${red ? "bg-red text-white" : "bg-main text-accent"}`}><Icon n={icon} class="size-[60px]" w={2} /></span>
      <h1 class="text-[26px] font-black leading-[1.15] text-balance">{title}</h1><p class="max-w-[300px] text-[17px] leading-[1.35] text-dim text-pretty">{text}</p>
    </div>
    {children}
  </Full>
);

/** Pastdan chiqadigan oyna. Ichidagi tugmalar `close` orqali yopsa, oyna sirg'alib tushadi */
export function Sheet({ title, onClose, onBack, children }: { title: string; onClose: () => void; onBack?: () => void; children: ComponentChildren | ((close: () => void) => ComponentChildren) }) {
  const [out, setOut] = useState(false), box = useRef<HTMLDivElement>(null);
  const close = () => { if (!out) { setOut(true); setTimeout(onClose, 180); } };
  useBack(onBack ?? close);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    if (S.toast) set({ toast: null }); // oldingi xabar oynaning tugmalarini yopib qo'ymasin
    document.body.style.overflow = "hidden";
    const esc = (e: KeyboardEvent) => e.key === "Escape" && stack.at(-1)?.();
    addEventListener("keydown", esc);
    return () => { document.body.style.overflow = ""; removeEventListener("keydown", esc); prev?.focus?.({ preventScroll: true }); };
  }, []);
  return (
    <div class={`a-scrim fixed inset-0 z-30 flex items-end justify-center bg-[rgba(11,18,34,.62)] ${out ? "a-out" : ""}`} onClick={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} class="a-sheet flex max-h-[94dvh] w-full max-w-lg flex-col gap-3 rounded-t-[28px] bg-bg px-4 pt-2.5 text-ink outline-none">
        <div class="h-[5px] w-11 shrink-0 self-center rounded-[3px] bg-edge" />
        <div class="flex items-center gap-2.5">
          {onBack && <Square n="back" icon="size-[22px]" class="size-11 rounded-[14px] bg-track" aria-label={t("back")} onClick={onBack} />}
          <h2 class="mx-0.5 min-w-0 flex-1 text-2xl font-black wrap-break-word">{title}</h2>
          <Square n="x" icon="size-[22px]" class="size-11 rounded-[14px] bg-track" aria-label={t("close")} onClick={close} />
        </div>
        <div class="no-bar -mx-4 flex min-h-0 flex-col gap-3 overflow-y-auto px-4 pb-[max(24px,env(safe-area-inset-bottom),var(--tg-safe-area-inset-bottom,0px))]">{typeof children === "function" ? children(close) : children}</div>
      </div>
    </div>
  );
}
/** "Rostdan ham?" oynasi */
export const Confirm = ({ title, text, yes, no, main, onYes, onClose, children }: { title: string; text?: string; yes: string; no?: string; main?: boolean; onYes: () => void; onClose: () => void; children?: ComponentChildren }) => (
  <Sheet title={title} onClose={onClose}>{(close) => <>
    {text && <p class="mx-0.5 text-[17px] leading-[1.35] text-pretty">{text}</p>}{children}
    <Btn kind={main ? "main" : "red"} onClick={() => { close(); onYes(); }}>{yes}</Btn><Btn kind="plain" onClick={close}>{no ?? t("go_back")}</Btn>
  </>}</Sheet>
);

// ---------- Yo'l ----------
/** Aylana = qayerdan, kvadrat = qayerga, uy = manzildan manzilga */
const Mark = ({ to, door }: { to?: boolean; door?: boolean }) => door ? <Icon n="house" class="size-[17px]" /> : (
  <svg viewBox="0 0 18 18" class="size-[17px] shrink-0" aria-hidden="true">{to ? <rect x="3" y="3" width="12" height="12" rx="3" fill="currentColor" /> : <circle cx="9" cy="9" r="5" fill="none" stroke="currentColor" stroke-width="3" />}</svg>
);
type Trip = Pick<Post, "fd" | "td" | "fs" | "ts" | "door">;
export const RouteRows = ({ p }: { p: Trip }) => (
  <div class="flex min-w-0 flex-col gap-1.5">
    {([[p.fd, p.fs, "door_a"], [p.td, p.ts, "door_b"]] as const).map(([d, s, k], i) => (
      <div class="flex items-center gap-[7px] leading-tight"><Mark to={!!i} door={p.door} /><span class="text-[17px] font-bold whitespace-nowrap">{dName(d)}</span><span class="min-w-0 truncate text-[15px] text-dim">{p.door ? t(k) : sName(s)}</span></div>
    ))}
  </div>
);
export const wayName = (p: Pick<Trip, "fd" | "td">, by = "→") => `${dName(p.fd)} ${by} ${dName(p.td)}`;
export const wayStops = (p: Trip, by = "→") => (p.door ? t("door") : `${sName(p.fs)} ${by} ${sName(p.ts)}`);
/** Oynalardagi e'lonning qisqa ko'rinishi */
export const Brief = ({ p, extra }: { p: Post; extra?: ComponentChildren }) => (
  <section class="flex items-center justify-between gap-3 rounded-[20px] bg-card px-4 py-3.5"><div class="min-w-0"><div class="text-lg font-bold">{wayName(p)}</div><div class="text-[15px] text-dim">{wayStops(p)}{p.kind !== "pass" && ` · ${price(p.price)}`}</div></div>{extra}</section>
);

/** Qay jerden / Qay jerge / almashtirish. Filtr ham, forma ham shu ko'rinishda */
export function EndsBox({ v, any, onOpen, onSwap }: { v: Ends; any?: boolean; onOpen: (side: "from" | "to") => void; onSwap: () => void }) {
  const row = (side: "from" | "to", d: number | null, s: number | null) => (
    <button type="button" aria-haspopup="dialog" onClick={() => onOpen(side)} class="flex min-h-[60px] w-full items-center gap-2.5 rounded-[14px] bg-bg px-3 py-1.5 text-left">
      <Mark to={side === "to"} />
      <span class="flex min-w-0 flex-1 items-center gap-2.5 max-[350px]:flex-col max-[350px]:items-start max-[350px]:gap-0"><span class="min-w-0 flex-1"><span class="block text-[13px] leading-tight text-dim">{t(side)}</span><span class="block text-[17px] font-bold leading-[1.2] wrap-break-word">{d === null ? (any ? t("any") : "…") : dName(d)}</span></span>
      <span class="max-w-[45%] text-right text-[15px] leading-tight text-dim max-[350px]:max-w-full max-[350px]:text-left">{v.door ? t(side === "from" ? "door_a" : "door_b") : d === null ? "" : s ? sName(s) : any ? t("any") : ""}</span></span><Icon n="next" class="size-4 text-dim" w={3} />
    </button>
  );
  return (
    <div class="flex items-center gap-2">
      <div class="flex min-w-0 flex-1 flex-col gap-1.5">{row("from", v.fd, v.fs)}{row("to", v.td, v.ts)}</div>
      <Square n="swap" aria-label={t("swap")} onClick={onSwap} />
    </div>
  );
}
export const swapped = <T extends Ends>(v: T): T => ({ ...v, fd: v.td, fs: v.ts, td: v.fd, ts: v.fs });
export const stopsOf = (d: number | null) => (S.places?.stops ?? []).filter((s) => s.d === d && !s.off);

/** Tuman va bekat panjarasi. `any`: filtrda aniq joysiz ham bo'ladi; formada birinchi bekat o'zi tanlanadi */
export function PlaceGrid({ side, v, any, doorText, onSet, onDone }: { side: "from" | "to"; v: Ends; any?: boolean; doorText: string; onSet: (v: Ends) => void; onDone: () => void }) {
  const [dk, sk, od] = side === "from" ? (["fd", "fs", "td"] as const) : (["td", "ts", "fd"] as const), d = v[dk];
  const first = (x: number | null) => (any ? null : stopsOf(x)[0]?.id ?? null);
  const pickD = (x: number | null) => {
    // Ikki tomonda bir xil tuman bo'lmaydi: tanlansa, joylari almashadi
    if (x !== null && x === v[od]) return onSet(swapped(v));
    onSet({ ...v, [dk]: x, [sk]: first(x), door: v.door && (!any || x !== null || v[od] !== null) });
  };
  const pickS = (s: number | null) => onSet({ ...v, door: false, [sk]: s });
  const stops = stopsOf(d), box = "rounded-[20px] bg-card p-2.5";
  return <>
    <section class={box}><div role="radiogroup" aria-label={t(side)} class="grid grid-cols-3 gap-1.5 text-[15px]">
      {any && <Pick on={d === null} onClick={() => pickD(null)}>{t("any")}</Pick>}
      {(S.places?.districts ?? []).filter((x) => !x.off).map((x) => <Pick on={x.id === d} onClick={() => pickD(x.id)}>{dName(x.id)}</Pick>)}
    </div></section>
    {d !== null && <>
      <h3 class="mx-0.5 mt-0.5 -mb-1 text-[17px] font-bold">{t("which_stop", { d: dName(d) })}</h3>
      <section class={box}><div role="radiogroup" aria-label={t("which_stop", { d: dName(d) })} class="grid grid-cols-2 gap-1.5 text-[15px]">
        {any && <Pick on={!v.door && !v[sk]} onClick={() => pickS(null)}>{t("any")}</Pick>}
        {stops.map((s) => <Pick on={!v.door && s.id === v[sk]} onClick={() => pickS(s.id)}>{sName(s.id)}</Pick>)}
        <Pick on={v.door} class="col-span-2 flex min-h-[60px] items-center gap-3 px-3.5! text-left" onClick={() => onSet({ ...v, door: true, fs: first(v.fd), ts: first(v.td) })}>
          <Icon n="house" class="size-[26px]" /><span><span class="block text-[17px] font-bold leading-tight">{t("door")}</span><span class="block text-sm font-normal leading-tight">{doorText}</span></span>
        </Pick>
      </div></section>
    </>}
    <Btn class="min-h-[58px]! text-lg!" onClick={onDone}>{t("done")}</Btn>
  </>;
}

// ---------- E'lon bo'laklari ----------
/** Haqiqiy davlat raqami ko'rinishida: mashinani ko'chada topish oson bo'ladi */
export function Plate({ p, class: c = "text-base" }: { p: string; class?: string }) {
  const s = showPlate(p);
  return <span class={`nums inline-flex shrink-0 rounded-md border-2 border-navy bg-white font-bold leading-none whitespace-nowrap text-navy ${c}`}><span class="border-r-2 border-navy px-[.36em] py-[.28em]">{s.slice(0, 2)}</span><span class="px-[.42em] py-[.28em]">{s.slice(3)}</span></span>;
}
export const Flag = () => <span class="flex w-9 shrink-0 flex-col items-center justify-center gap-1" aria-hidden="true"><span class="h-[13px] w-[22px] border border-[#c9d0de] bg-[linear-gradient(#1c9ad6_0_33%,#fff_33%_67%,#1e9e4a_67%)]" /><span class="text-xs font-bold leading-none text-[#1777ad]">UZ</span></span>;
export const Swatch = ({ c, class: k }: { c: string; class: string }) => { const hex = colorHex(c); return <span class={`shrink-0 border-edge ${hex ? "border" : "border-2 border-dashed"} ${k}`} style={{ background: hex }} />; };
export const SeatBadge = ({ n }: { n: number }) => <span role="img" aria-label={t("seats_n", { n })} class="inline-flex h-8 shrink-0 items-center gap-[5px] rounded-[10px] bg-free pl-[7px] pr-[11px] text-navy"><Seat /><span class="text-[19px] font-black leading-none">{n}</span></span>;
export const PeopleBadge = ({ n }: { n: number }) => <span role="img" aria-label={t("people_n", { n })} class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[10px] bg-taken pl-2 pr-[11px] text-white"><Person class="size-[19px]" /><span class="text-[19px] font-black leading-none">{n}</span></span>;

/** Mening e'lonim kartasidagi K: ustun = o'rinlar (pastdan to'ladi), yonida o'q va katta son */
export function SeatsK({ taken, total, n, label }: { taken: number; total: number; n: number; label: string }) {
  const small = total > 8, box = small ? "size-[22px] rounded-[4px]" : "size-10 rounded-lg";
  return (
    <div class="flex items-center gap-[9px]">
      <div class={`flex h-[184px] shrink-0 flex-col-reverse flex-wrap content-start ${small ? "gap-[5px]" : "gap-2"}`} aria-hidden="true">
        {Array.from({ length: total }, (_, i) => <span class={`grid place-items-center text-accent transition-colors duration-200 ${box} ${i < taken ? "bg-main" : "bg-free"}`}>{i < taken && <Person class={`a-pop ${small ? "size-[13px]" : "size-[23px]"}`} />}</span>)}
      </div>
      <Arm />
      <div aria-live="polite" class="min-w-[76px] flex-1 text-center">
        {n ? <><div class={`nums text-[84px] font-black leading-[.95] a-bump${n & 1}`}>{n}</div><div class="text-lg font-bold">{label}</div></> : <div class="text-[34px] font-black">{t("full")}</div>}
      </div>
    </div>
  );
}
/** Bosh bo'sh holat */
export const Empty = ({ title, text, children }: { title: string; text?: string; children?: ComponentChildren }) => (
  <div class="flex flex-1 flex-col items-center justify-center gap-3 px-3 pb-5 text-center"><LogoEmpty /><h2 class="mt-3.5 text-2xl font-black">{title}</h2>{text && <p class="mb-2 text-[17px] text-dim text-balance">{text}</p>}{children}</div>
);
