import { useState } from "preact/hooks";
import { REASONS, showPhone } from "../../shared/rules";
import type { AppKey } from "../../shared/texts";
import type { Post } from "../../shared/types";
import { S, call, dName, go, now, price, run, sName, set, setFilter, t, toast, useStore, when } from "./store";
import { copyText, haptic } from "./tg";
import { Btn, Card, ColorDot, Icon, Message, PlacePicker, Plate, Seats, Sheet, Stepper } from "./ui";

const ago = (ts: number) => {
  const m = Math.max(0, Math.floor((now() - ts) / 60));
  return m < 1 ? t("ago_now") : m < 60 ? t("ago_min", { n: m }) : t("ago_hour", { n: Math.floor(m / 60) });
};

export function PostCard({ p, preview }: { p: Post; preview?: boolean }) {
  const pass = p.kind === "pass", mine = S.mine.some((m) => m.id === p.id);
  const [phone, setPhone] = useState<string | null>(null), [busy, setBusy] = useState(false), [flag, setFlag] = useState(false);
  const locked = pass && !mine && S.me?.role !== "driver";
  const open = async () => {
    setBusy(true);
    const r = await run(() => call<{ phone: string }>("POST", `/posts/${p.id}/phone`));
    setBusy(false);
    if (r) { haptic("ok"); setPhone(r.phone); }
  };
  return (
    <Card class="flex flex-col gap-3">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 class="text-lg font-semibold leading-snug wrap-break-word">{sName(p.fs)} <span class="text-dim">→</span> {sName(p.ts)}</h3>
          <p class="text-sm text-dim">{dName(p.fd)} → {dName(p.td)}</p>
        </div>
        {!pass && <p class="nums shrink-0 whitespace-nowrap pt-0.5 font-semibold">{price(p.price)}</p>}
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        {pass ? <span class="font-semibold">{t("people_n", { n: p.people })}</span> : <><Seats free={p.free} total={p.total} /><span class="font-semibold">{t("seats_n", { n: p.free })}</span></>}
        <span>{when(p)}</span>
        {!preview && p.at === null && <span class="text-sm text-dim">{ago(p.upd)}</span>}
      </div>
      {p.car && <div class="flex flex-wrap items-center justify-between gap-2"><span class="flex items-center gap-2"><ColorDot c={p.car.color} />{p.car.brand}, {t(`c_${p.car.color}` as AppKey).toLowerCase()}</span><Plate p={p.car.plate} /></div>}
      {pass && <p class="wrap-break-word"><span class="text-dim">{p.name}</span>{p.note && `: ${p.note}`}</p>}
      {preview ? null : mine ? <p class="text-sm font-medium text-dim">{t("mine_badge")}</p> : (
        <div class="flex gap-2">
          {p.hide || locked ? <p class="flex min-h-12 flex-1 items-center text-sm text-dim">{t(p.hide ? "hidden_phone" : "only_driver")}</p>
            : <Btn class="flex-1" busy={busy} onClick={open}><Icon n="phone" />{t("call")}</Btn>}
          <Btn kind="plain" aria-label={t("report")} class="w-12 px-0! text-dim" onClick={() => setFlag(true)}><Icon n="flag" /></Btn>
        </div>
      )}
      {phone && <Sheet title={p.name || t("phone")} onClose={() => setPhone(null)}>
        <div class="flex flex-col gap-3 pb-3">
          <p class="nums select-all py-3 text-center text-2xl font-semibold">{showPhone(phone)}</p>
          <a href={`tel:${phone}`} class="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-taxi font-semibold text-tar no-underline"><Icon n="phone" />{t("call")}</a>
          <Btn kind="plain" onClick={async () => { if (await copyText(phone)) { haptic("ok"); toast(t("copied")); } }}>{t("copy")}</Btn>
        </div>
      </Sheet>}
      {flag && <Sheet title={t("report_t")} onClose={() => setFlag(false)}>
        <div class="flex flex-col gap-2 pb-3">{REASONS.map((r) => <Btn kind="plain" onClick={async () => {
          setFlag(false);
          if (await run(() => call("POST", `/posts/${p.id}/report`, { reason: r }))) toast(t("report_ok"));
        }}>{t(`r_${r}` as AppKey)}</Btn>)}</div>
      </Sheet>}
    </Card>
  );
}

function FilterBar() {
  const { filter: f, tab } = useStore();
  const [pick, setPick] = useState<"from" | "to" | null>(null);
  const side = (k: "from" | "to", d: number | null, s: number | null) => (
    <button type="button" onClick={() => setPick(k)} class="flex min-h-13 w-full flex-col justify-center px-4 py-1.5 text-left">
      <span class="text-xs text-dim">{t(k)}</span>
      <span class="truncate font-semibold">{d === null ? t("any") : s ? `${sName(s)}, ${dName(d)}` : dName(d)}</span>
    </button>
  );
  return (
    <Card class="p-0!">
      <div class="flex items-center">
        <div class="min-w-0 flex-1 divide-y divide-line">{side("from", f.fd, f.fs)}{side("to", f.td, f.ts)}</div>
        <button type="button" aria-label={t("swap")} onClick={() => setFilter({ fd: f.td, fs: f.ts, td: f.fd, ts: f.fs })} class="mx-2 grid size-12 place-items-center rounded-full bg-line active:opacity-70"><Icon n="swap" /></button>
      </div>
      {tab === "taxi" && <div class="border-t border-line px-4 py-2"><Stepper label={t("people_q")} value={f.n} max={20} onSet={(n) => setFilter({ n })} /></div>}
      {pick && <PlacePicker any title={t(pick)} onClose={() => setPick(null)} onPick={(d, s) => { setFilter(pick === "from" ? { fd: d, fs: s } : { td: d, ts: s }); setPick(null); }} />}
    </Card>
  );
}

export function visible(): Post[] {
  const f = S.filter, n = now(), pass = S.tab === "pass";
  return [...S.posts.values()].filter((p) => (p.kind === "pass") === pass && p.exp > n
    && (f.fd === null || p.fd === f.fd) && (f.td === null || p.td === f.td) && (f.fs === null || p.fs === f.fs) && (f.ts === null || p.ts === f.ts)
    && (pass || p.free >= f.n));
}

export function List() {
  const { tab, live, fresh, filter: f, demand, me, focus } = useStore();
  const all = visible();
  const nowList = all.filter((p) => p.at === null).sort((a, b) => b.upd - a.upd);
  const plan = all.filter((p) => p.at !== null).sort((a, b) => a.at! - b.at!);
  const driver = me?.role === "driver", wait = f.fd && f.td ? demand[`${f.fd}-${f.td}`] : 0;
  const pre = { fs: f.fs ?? undefined, ts: f.ts ?? undefined, people: f.n };
  return (
    <div class="flex flex-col gap-3">
      <FilterBar />
      <div role="tablist" class="flex gap-6 border-b border-line px-1">
        {(["taxi", "pass"] as const).map((k) => (
          <button type="button" role="tab" aria-selected={tab === k} onClick={() => set({ tab: k })}
            class={`-mb-px min-h-11 border-b-3 text-lg ${tab === k ? "border-taxi font-semibold" : "border-transparent text-dim"}`}>{t(k === "taxi" ? "taxis" : "passengers")}</button>
        ))}
        <span role="status" class={`ml-auto self-center text-sm ${live ? "text-dim" : "font-medium text-danger"}`}>{live && fresh ? "" : fresh ? t("stale") : t("updating")}</span>
      </div>
      {driver && !!wait && <p class="px-1 font-medium">{t("waiting_n", { to: dName(f.td!), n: wait })}</p>}
      {!all.length && (fresh
        ? <Message title={t(tab === "taxi" ? "empty_taxi" : "empty_pass")} text={tab === "taxi" && !driver ? t("empty_taxi_d") : tab === "pass" && driver ? t("empty_pass_d") : undefined}>
          {(tab === "taxi") !== driver && !S.mine.length && <Btn class="mt-2 w-full" onClick={() => go({ name: "form", pre })}>{t(driver ? "give_ad" : "need_taxi")}</Btn>}
        </Message>
        : <p class="py-12 text-center text-dim">{t("loading")}</p>)}
      {([["now", nowList], ["sched", plan]] as const).map(([k, l]) => !!l.length && (
        <section class="flex flex-col gap-3" key={k}>
          <h2 class="px-1 pt-1 text-sm font-semibold text-dim">{t(k)}</h2>
          {l.map((p) => <PostCard key={p.id} p={p} />)}
        </section>
      ))}
      {focus && <Sheet title={t(focus.kind === "pass" ? "passengers" : "taxis")} onClose={() => set({ focus: null })}><div class="pb-3"><PostCard p={focus} /></div></Sheet>}
    </div>
  );
}
