import { Component } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { LIMITS, REASONS, showPhone } from "../../shared/rules";
import { colorText, type AppKey } from "../../shared/texts";
import { dateOf, timeOf } from "../../shared/time";
import type { Places, Post } from "../../shared/types";
import { EMPTY, S, alpha, arrived, call, codeOf, dName, fail, go, leaving, newAd, now, price, run, sName, set, setFilter, t, toast, useStore, when, type Filter } from "./store";
import { copyText, haptic } from "./tg";
import { Bar, Btn, Card, Choice, Empty, EndsBox, Icon, Loader, Page, PeopleBadge, Pick, PlaceGrid, Plate, RouteRows, SeatBadge, Sheet, Square, Swatch, btn, swapped } from "./ui";

/** Hozirgi e'londa oxirgi o'zgargan soati, rejadagida jo'nash vaqti */
const stamp = (p: Post) => (p.at === null ? timeOf(p.upd) : when(p));

const CarLine = ({ p, plate, children }: { p: Post; plate: string; children?: preact.ComponentChildren }) => p.car && (
  <div class="flex items-center gap-3 border-t border-line pt-[13px] max-[350px]:gap-2">
    <div class="flex min-w-0 flex-1 items-center gap-[9px] max-[350px]:gap-1.5"><Swatch c={p.car.color} class="size-5 rounded-full border-[1.5px]!" />
      <span class="min-w-0 leading-[1.2]"><span class="block font-bold wrap-break-word max-[350px]:text-sm">{p.car.brand}</span><span class="block text-sm text-dim wrap-break-word">{colorText(p.car.color, alpha()).toLowerCase()}</span></span></div>
    <Plate p={p.car.plate} class={plate} />{children}
  </div>
);

/** E'lon yopilgan bo'lsa: ro'yxatga qaytaradi */
export const GoneSheet = ({ title, pass, onClose }: { title: string; pass: boolean; onClose: () => void }) => (
  <Sheet title={title} onClose={onClose}>{(close) => <>
    <section role="status" class="flex flex-col gap-1.5 rounded-[20px] bg-card p-4"><div class="text-xl font-black">{t("gone")}</div><div class="leading-[1.35]">{t(pass ? "gone_pass" : "gone_taxi")}</div></section>
    <Btn icon="list" onClick={() => { close(); go({ name: "list" }); }}>{t(pass ? "see_pass" : "see_taxi")}</Btn>
  </>}</Sheet>
);

function ReportSheet({ p, onClose }: { p: Post; onClose: () => void }) {
  const [r, setR] = useState<(typeof REASONS)[number]>(REASONS[0]), [busy, setBusy] = useState(false);
  return (
    <Sheet title={t("report_t")} onClose={onClose}>{(close) => <>
      <div role="radiogroup" aria-label={t("report_t")} class="flex flex-col gap-2">{REASONS.map((x) => (
        <button type="button" role="radio" aria-checked={x === r} onClick={() => setR(x)} class={`flex min-h-14 items-center gap-3 rounded-2xl px-4 text-left text-[17px] font-bold ${x === r ? "bg-on text-onon" : "bg-card"}`}>
          <span class={`grid size-[22px] shrink-0 place-items-center rounded-full border-2 ${x === r ? "border-accent bg-accent" : "border-edge"}`}>{x === r && <span class="size-2 rounded-full bg-onmain" />}</span>{t(`r_${x}` as AppKey)}
        </button>
      ))}</div>
      <Btn busy={busy} onClick={async () => {
        setBusy(true);
        const ok = await run(() => call("POST", `/posts/${p.id}/report`, { reason: r }));
        setBusy(false); close();
        if (ok) toast(t("report_ok"));
      }}>{t("report_send")}</Btn>
    </>}</Sheet>
  );
}

function CallSheet({ p, phone, onReport, onClose }: { p: Post; phone: string; onReport: () => void; onClose: () => void }) {
  const pass = p.kind === "pass";
  return (
    <Sheet title={p.name || t("phone")} onClose={onClose}>
      <Card>
        <div class="flex items-baseline justify-between gap-2.5"><span class="text-xl font-black">{pass ? t("people_n", { n: p.people }) : price(p.price)}</span><span class="text-[15px] text-dim">{stamp(p)}</span></div>
        <div class="flex items-end justify-between gap-1"><RouteRows p={p} />{!pass && <SeatBadge n={p.free} />}</div>
        {p.note && <p class="wrap-break-word">{p.note}</p>}
        <CarLine p={p} plate="text-[21px]" />
      </Card>
      <p class="nums select-all pt-2.5 pb-1.5 text-center text-[31px] font-black tracking-[.3px] whitespace-nowrap max-[340px]:text-[26px]">{showPhone(phone)}</p>
      <a href={`tel:${phone}`} class={`press ${btn()} min-h-16! text-[19px]!`}><Icon n="phone" class="size-[21px] text-accent" />{t("call")}</a>
      <Btn kind="plain" icon="copy" onClick={async () => { if (await copyText(phone)) { haptic("ok"); toast(t("copied")); } }}>{t("copy")}</Btn>
      <Btn kind="ghost" icon="flag" onClick={onReport}>{t("report")}</Btn>
    </Sheet>
  );
}

/** Qo'ng'iroq tugmasi. Raqam e'lon bilan birga kelmaydi: faqat bosilganda, serverdagi ruxsat va soatlik cheklov orqali olinadi */
export function CallBtn({ p, class: c = "h-[52px] w-[60px] rounded-[15px] max-[350px]:w-[52px]" }: { p: Post; class?: string }) {
  const [busy, setBusy] = useState(false);
  const tap = async () => {
    if (S.me?.role === "driver" && !S.me.vehicle) { toast(t("need_car"), true); return go({ name: "car" }); }
    setBusy(true);
    try { set({ dial: { p, view: "call", phone: (await call<{ phone: string }>("POST", `/posts/${p.id}/phone`)).phone } }); } catch (e) {
      const code = codeOf(e);
      if (code !== "gone") fail(code); else { haptic("err"); set({ dial: { p, view: "gone", phone: "" } }); }
    }
    setBusy(false);
  };
  return <button type="button" aria-label={`${t("call")}: ${p.name}`} aria-busy={busy} disabled={busy} onClick={tap} class={`grid shrink-0 place-items-center bg-main text-accent ${c}`}>{busy ? <Loader class="size-[22px]" /> : <Icon n="phone" class="size-[25px]" />}</button>;
}
export function Dial() {
  const { dial: d } = useStore(), shut = () => set({ dial: null });
  if (!d) return null;
  return d.view === "call" ? <CallSheet p={d.p} phone={d.phone} onReport={() => set({ dial: { ...d, view: "report" } })} onClose={shut} />
    : d.view === "report" ? <ReportSheet p={d.p} onClose={shut} /> : <GoneSheet title={d.p.name || t("gone")} pass={d.p.kind === "pass"} onClose={shut} />;
}

/** Faqat o'zi o'zgargan karta qayta chiziladi. `day`: kun yoki alifbo almashsa, hammasi */
interface CardProps { p: Post; move: string; day: string; places: Places | null }
export class PostCard extends Component<CardProps> {
  shouldComponentUpdate(n: CardProps) { const o = this.props; return n.p !== o.p || n.move !== o.move || n.day !== o.day || n.places !== o.places; }
  render({ p, move }: CardProps) {
    const pass = p.kind === "pass";
    return (
      <article class={`flex flex-col gap-[13px] rounded-[22px] bg-card p-4 ${move}`}>
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0"><h3 class="text-[22px] font-black leading-[1.15] wrap-break-word">{p.name}</h3><div class="mt-0.5 text-[15px] text-dim">{stamp(p)}</div></div>
          {pass ? <PeopleBadge n={p.people} /> : <div class="shrink-0 text-xl font-black whitespace-nowrap">{price(p.price)}</div>}
        </div>
        <div class="flex items-end justify-between gap-1"><RouteRows p={p} />{!pass && <SeatBadge n={p.free} />}</div>
        {p.note && <p class="wrap-break-word">{p.note}</p>}
        {pass
          ? <div class="flex items-center justify-between gap-3 border-t border-line pt-[13px]"><span class="text-[17px] font-bold">{t("call")}</span><CallBtn p={p} /></div>
          : <CarLine p={p} plate="text-base max-[350px]:text-[13px]"><CallBtn p={p} /></CarLine>}
      </article>
    );
  }
}

// ---------- Filtr ----------

const passes = (p: Post, f: Filter) => (f.fd === null || p.fd === f.fd) && (f.td === null || p.td === f.td)
  && (f.door ? p.door : (!f.fs || (!p.door && p.fs === f.fs)) && (!f.ts || (!p.door && p.ts === f.ts)))
  && (p.kind === "pass" || p.free >= f.n);
const role = () => S.me?.role === "driver";
export function visible(f: Filter = S.filter): Post[] {
  const n = now(), pass = role();
  return [...S.posts.values()].filter((p) => (p.kind === "pass") === pass && p.exp > n && passes(p, f));
}
const isEmpty = (f: Filter) => (Object.keys(EMPTY) as (keyof Filter)[]).every((k) => f[k] === EMPTY[k]);

function FilterSheet({ sched, onClose }: { sched: boolean; onClose: () => void }) {
  const [f, setF] = useState(S.filter), [side, setSide] = useState<"from" | "to" | null>(null), pass = role();
  // Boshqa tuman tanlansa, u yerdagi e'lonlar hali telefonda yo'q: soni yozilmaydi
  const known = S.fresh && (S.filter.fd === null || S.filter.fd === f.fd) && (S.filter.td === null || S.filter.td === f.td);
  const n = visible(f).filter((p) => (p.at !== null) === sched).reduce((k, p) => k + (pass ? p.people : 1), 0);
  return (
    <Sheet title={t(side ?? "filter")} onClose={onClose} onBack={side ? () => setSide(null) : undefined}>{(close) => side
      ? <PlaceGrid any side={side} v={f} doorText={t(pass ? "door_find_d" : "door_find")} onSet={(v) => setF({ ...f, ...v })} onDone={() => setSide(null)} />
      : <>
        <section class="rounded-[20px] bg-card p-2.5"><EndsBox any v={f} onOpen={setSide} onSwap={() => setF(swapped(f))} /></section>
        {!pass && <section role="radiogroup" aria-label={t("people_q")} class="flex items-center gap-1.5 rounded-[20px] bg-card py-2.5 pr-2.5 pl-4"><span class="flex-1 text-[17px] font-bold">{t("people_q")}</span>{[1, 2, 3, 4].map((x) => <Pick on={x === f.n} class="w-12 text-lg font-bold! max-[340px]:w-10" onClick={() => setF({ ...f, n: x })}>{x}</Pick>)}</section>}
        <Btn class="min-h-[58px]! text-lg!" onClick={() => { setFilter(f); close(); }}>{known ? t(pass ? "show_pass" : "show_taxi", { n }) : t(pass ? "see_pass" : "see_taxi")}</Btn>
        {!isEmpty(f) && <Btn kind="ghost" class="min-h-11! text-ink!" onClick={() => setF(EMPTY)}>{t("clear")}</Btn>}
      </>}</Sheet>
  );
}

// ---------- Ro'yxat ----------

const Skeleton = () => (
  <div class="a-late flex flex-col gap-2.5" role="status" aria-label={t("loading")}>{[0, 1, 2].map(() => (
    <div class="flex flex-col gap-[13px] rounded-[22px] bg-card p-4">
      <div class="flex justify-between"><span><i class="sk block h-[22px] w-26 rounded-lg" /><i class="sk mt-[7px] block h-3.5 w-[46px] rounded-md" /></span><i class="sk h-[22px] w-[110px] rounded-lg" /></div>
      <div class="flex items-end justify-between"><span><i class="sk block h-[18px] w-[190px] rounded-lg" /><i class="sk mt-[9px] block h-[18px] w-[140px] rounded-lg" /></span><i class="sk h-8 w-[54px] rounded-[10px]" /></div>
      <div class="flex items-center gap-2.5 border-t border-line pt-[13px]"><i class="sk size-5 rounded-full" /><span class="flex-1"><i class="sk block h-4 w-[60px] rounded-lg" /><i class="sk mt-[5px] block h-3 w-[34px] rounded-md" /></span><i class="sk h-7 w-28 rounded-md" /><i class="sk h-[52px] w-[60px] rounded-[15px]" /></div>
    </div>
  ))}</div>
);

export function List({ notice }: { notice?: preact.ComponentChildren }) {
  const { live, fresh, filter: f } = useStore();
  const [open, setOpen] = useState(false), [sched, setSched] = useState(false), pass = role();
  const all = visible(), some = (s: boolean) => all.filter((p) => (p.at !== null) === s);
  const shown = some(sched).sort((a, b) => (sched ? a.at! - b.at! : b.upd - a.upd));
  const nm = (d: number | null) => (d === null ? t("any") : dName(d)), sm = (s: number | null) => (s ? sName(s) : t("any"));
  const line = f.fd === null && f.td === null ? t("all_routes") : `${nm(f.fd)} → ${nm(f.td)}`;
  const extra = [f.door ? t("door") : f.fs || f.ts ? `${sm(f.fs)} → ${sm(f.ts)}` : "", !pass && f.n > 1 ? t("people_n", { n: f.n }) : ""].filter(Boolean).join(" · ");
  const [lim, setLim] = useState(20), end = useRef<HTMLDivElement>(null), more = shown.length > lim, day = dateOf(now()) + alpha();
  // Kartalar 20 tadan chiziladi: oxiriga ikki ekran qolganda keyingisi qo'shiladi
  useEffect(() => {
    if (!more) return;
    const o = new IntersectionObserver((e) => { if (e.at(-1)!.isIntersecting) setLim(lim + 20); }, { rootMargin: "1500px" });
    o.observe(end.current!);
    return () => o.disconnect();
  }, [lim, more]);
  const wait = !fresh && !S.posts.size && !notice;
  return <>
    <Bar>
      <div class="min-w-0 flex-1">
        <span class="flex min-h-[18px] flex-wrap items-center gap-2 text-sm font-medium">{t(pass ? "passengers" : "taxis")}
          {!notice && !wait && !(live && fresh) && <span role="status" class={`a-late rounded-md px-2 text-[13px] font-bold ${fresh ? "bg-navy text-white" : "bg-track text-ink"}`}>{t(fresh ? "stale" : "updating")}</span>}</span>
        <h1 class={`font-black leading-[1.2] wrap-break-word ${line.length > 24 ? "text-lg" : line.length > 21 ? "text-xl" : "text-[22px]"}`}>{line}</h1>
        {extra && <span class="mt-px block text-[15px] font-medium leading-tight">{extra}</span>}
      </div>
      <Square n="filter" icon="size-[26px]" class="size-[52px] rounded-2xl bg-main text-accent" aria-haspopup="dialog" aria-label={t("filter")} onClick={() => setOpen(true)} />
    </Bar>
    <Page>
      {notice}
      <Choice fit label={t("when")} value={sched ? "sched" : "now"} onPick={(k) => setSched(k === "sched")} options={[["now", `${t("now")} (${some(false).length})`], ["sched", `${t("sched")} (${some(true).length})`]]} />
      {S.posts.size >= LIMITS.list && (f.fd === null || f.td === null) && <p class="mx-1.5 text-[15px] text-dim text-pretty">{t("many", { n: LIMITS.list })}</p>}
      {shown.slice(0, lim).map((p) => <PostCard key={p.id} p={p} day={day} places={S.places} move={leaving.has(p.id) ? "a-gone" : arrived.has(p.id) ? "a-new" : ""} />)}
      {more && <div ref={end} />}
      {!shown.length && (wait ? <Skeleton /> : (
        <Empty title={t(pass ? "empty_pass" : "empty_taxi")} text={notice || S.mine.length ? undefined : t(pass ? "empty_pass_d" : "empty_taxi_d")}>
          {!notice && !S.mine.length && <Btn icon="ad" onClick={() => newAd({ kind: sched ? "sched" : "now", fs: f.fs ?? undefined, ts: f.ts ?? undefined, door: f.door, people: f.n })}>{t(pass ? "give_ad" : "need_taxi")}</Btn>}
          {!isEmpty(f) && !notice && <Btn kind="plain" onClick={() => setFilter(EMPTY)}>{t(pass ? "all_pass" : "all_taxi")}</Btn>}
        </Empty>
      ))}
    </Page>
    {open && <FilterSheet sched={sched} onClose={() => setOpen(false)} />}
  </>;
}
