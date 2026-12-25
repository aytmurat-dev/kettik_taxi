import { useRef, useState } from "preact/hooks";
import { timeOf } from "../../shared/time";
import type { MyPost, Op } from "../../shared/types";
import { S, countOf, doOp, go, matching, newAd, now, openAds, ownAd, prefill, price, set, t, toast, useStore, when } from "./store";
import { CallBtn } from "./list";
import { patchMe } from "./profile";
import { allowWrite } from "./tg";
import { Brief, Btn, Card, Choice, Confirm, Icon, Logo, Page, PeopleBadge, Person, SeatBadge, SeatsK, Title, btn, wayName, wayStops } from "./ui";

const Info = ({ p }: { p: MyPost }) => <div><h1 class="text-[21px] font-black leading-[1.2] wrap-break-word">{wayName(p)}</h1><div class="text-[15px] font-medium wrap-break-word">{wayStops(p)} · <span class="whitespace-nowrap">{p.kind === "pass" ? when(p) : price(p.price)}</span></div></div>;
const yellow = "flex flex-col gap-3.5 rounded-3xl bg-head p-4";

function Active({ p }: { p: MyPost }) {
  const pass = p.kind === "pass", n = countOf(p), full = !pass && !n, last = useRef<Partial<Record<Op, number>>>({}), [ask, setAsk] = useState(false);
  // Tasodifiy ikki marta tegish bitta bosish hisoblanadi
  const seat = (op: Op) => { const x = Date.now(); if (x - (last.current[op] ?? 0) < 250) return; last.current[op] = x; void doOp(p, op); };
  const big = (op: Op, sign: string, label: string, off: boolean, main: boolean) => (
    <button type="button" disabled={off} onClick={() => seat(op)} class={`flex min-h-[76px] flex-col items-center justify-center gap-0.5 rounded-[20px] text-[17px] font-bold disabled:opacity-35 ${main ? "bg-main text-onmain" : "bg-card inset-ring-2 inset-ring-line"}`}><span class="text-[32px] font-black leading-none">{sign}</span>{label}</button>
  );
  const near = full || pass ? [] : matching(p, n);
  return <>
    <section class={yellow}>
      <Info p={p} />
      <SeatsK taken={pass ? Math.min(4, n) : p.total - n} total={pass ? Math.min(4, n) : p.total} n={n} label={t(pass ? "people_now" : "free_now")} />
    </section>
    <div class="grid grid-cols-2 gap-2.5">
      {pass ? <>{big("part", "−1", t("parted"), n <= 1, false)}{big("join", "+1", t("joined"), n >= 20, false)}</>
        : <>{big("free", "−1", t("left"), n >= p.total, false)}{big("take", "+1", t("took"), full, true)}</>}
    </div>
    {/* Rejadagi e'londa «Kettim» jo'nashga bir soat qolganda chiqadi */}
    {!pass && (p.at === null || p.at - now() < 3600) && <button type="button" class={`${btn(full ? "main" : "ghost")} min-h-[54px]! text-lg! font-bold! ${full ? "" : "bg-card text-ink!"}`} onClick={async () => { if (await doOp(p, "depart")) go({ name: "bye", p }); }}>{t("departed")}<Icon n="go" class={`size-[22px] ${full ? "text-accent" : ""}`} w={2.6} /></button>}
    {full && <p class="mx-1.5 my-0.5 leading-[1.35] text-pretty">{t("full_d")}</p>}
    {pass && <>
      <p class="mx-1.5 my-0.5 leading-[1.35] text-pretty">{t("pass_d")}</p>
      <Btn icon="check" class="min-h-16! text-[19px]!" onClick={async () => { if (await doOp(p, "found")) toast(t("closed")); }}>{t("found")}</Btn>
    </>}
    {!pass && !full && <section class="rounded-[20px] bg-card pt-3 pr-3 pb-1 pl-3.5">
      <h2 class="mb-1 text-sm font-medium text-dim">{t("match")}</h2>
      {near.length ? <ul>{near.map((x) => (
        <li key={x.id} class="flex items-center gap-3 border-t border-line py-[9px] first:border-0">
          <span role="img" aria-label={t("people_n", { n: x.people })} class="flex shrink-0 items-center gap-1.5"><span class="grid size-8 place-items-center rounded-md bg-taken text-white"><Person class="size-[19px]" /></span><span class="min-w-3.5 text-[21px] font-black leading-none">{x.people}</span></span>
          <span class="min-w-0 flex-1"><span class="block text-[17px] font-bold leading-[1.2] wrap-break-word">{x.name}</span><span class="block text-sm text-dim wrap-break-word">{timeOf(x.at ?? x.upd)} · {wayStops(x)}{x.note && ` · ${x.note}`}</span></span>
          <CallBtn p={x} class="h-12 w-[52px] rounded-[13px]" />
        </li>
      ))}</ul> : <p class="pt-1.5 pb-3">{t("empty_pass")}</p>}
    </section>}
    {!pass && openAds().length === 1 && <Btn kind="ghost" icon="ad" class="text-ink!" onClick={() => newAd({ ...prefill(p, "repeat"), kind: p.kind === "now" ? "sched" : "now" })}>{t(p.kind === "now" ? "add_sched" : "add_now")}</Btn>}
    <Btn kind="danger" onClick={() => setAsk(true)}>{t("close_ad")}</Btn>
    {!S.me?.botOk && <Card><p class="text-[17px] text-pretty">{t("bot_off")}</p><Btn icon="bell" onClick={async () => { if (await allowWrite()) await patchMe({ botOk: true }); }}>{t("write_b")}</Btn></Card>}
    {ask && <Confirm title={t("close_q")} yes={t("close_yes")} onClose={() => setAsk(false)} onYes={() => void doOp(p, "close")}><Brief p={p} extra={<AdBadge p={p} />} /></Confirm>}
  </>;
}
export const AdBadge = ({ p }: { p: MyPost }) => (p.kind === "pass" ? <PeopleBadge n={countOf(p)} /> : <SeatBadge n={countOf(p)} />);

function None() {
  const { mine, last, me, duration } = useStore(), driver = me?.role === "driver";
  // Cron hali yopmagan bo'lsa ham muddati o'tgan e'lon tugagan hisoblanadi
  const ended = mine.find((p) => p.exp <= now()), p = ended ?? (last && (last.kind !== "pass") === driver ? last : null);
  // Muddat tugab yopilgan e'lon: yopilgan vaqti muddatidan keyin
  const auto = !!p && (p === ended || p.upd >= p.exp) && now() - p.exp < 86400;
  const again = p && <Btn kind={auto ? "main" : "plain"} icon={auto ? "again" : undefined} onClick={() => newAd(prefill(p, "repeat"))}>{t("repeat")}</Btn>;
  return <>
    <Title>{t("mine_t")}</Title>
    {auto ? (
      <section role="status" class={yellow}>
        <div class="flex items-center gap-3.5"><Icon n="clock" class="size-11" w={2.2} /><div><div class="text-[22px] font-black leading-[1.15]">{t("auto_t")}</div><div class="mt-1">{t(driver ? "auto_d" : "auto_p", { n: duration })}</div></div></div>{again}
      </section>
    ) : (
      <section class={yellow}>
        <div class="flex items-center gap-[18px]"><Logo free class="h-[120px] w-[104px] text-main" /><div class="flex-1 text-2xl font-black leading-[1.15]">{t("mine_none")}</div></div>
        <Btn icon="ad" onClick={() => newAd()}>{t(driver ? "give_ad" : "need_taxi")}</Btn>
      </section>
    )}
    {p && <>
      <h2 class="mx-0.5 mt-1.5 text-[15px] font-bold text-dim">{t("last_t")}</h2>
      {auto ? <><Brief p={p} /><Btn kind="plain" icon="ad" onClick={() => newAd()}>{t("new_ad")}</Btn></>
        : <Card><div><div class="text-lg font-bold">{wayName(p)}</div><div class="text-[15px] text-dim">{wayStops(p)}{driver && ` · ${price(p.price)}`}</div></div><Btn icon="again" onClick={() => newAd(prefill(p, "return"))}>{t("return_ad")}</Btn>{again}</Card>}
    </>}
  </>;
}

export function Mine() {
  useStore();
  const p = ownAd(), two = openAds().length > 1;
  return (
    <Page class="pt-4!">
      {two && <Choice label={t("when")} value={p!.kind} onPick={(k) => set({ sched: k === "sched" })} options={openAds().sort((a, b) => (a.at ?? 0) - (b.at ?? 0)).map((x) => [x.kind, when(x)])} />}
      {p ? <Active key={p.id} p={p} /> : <None />}
    </Page>
  );
}

/** «Kettim» dan keyingi to'liq ekran */
export function Bye({ p }: { p: MyPost }) {
  return (
    <div class="on-taxi flex min-h-dvh flex-col overflow-hidden"><div class="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 pb-6">
      <div class="flex flex-1 flex-col items-center justify-center gap-[34px] py-8">
        <Logo class="a-leave h-[220px] w-[190px]" />
        <div class="text-center"><h1 class="text-[40px] font-black leading-[1.1]">{t("bye")}</h1><div class="mt-2 text-lg font-bold">{wayName(p)}</div></div>
      </div>
      <Btn icon="again" class="min-h-16! text-lg!" onClick={() => newAd(prefill(p, "return"))}>{t("bye_return")}</Btn>
      <Btn kind="ghost" class="font-bold! text-navy!" onClick={() => go({ name: "mine" })}>{t("close")}</Btn>
    </div></div>
  );
}
