import { useRef } from "preact/hooks";
import { timeOf } from "../../shared/time";
import type { MyPost, Op } from "../../shared/types";
import { S, dName, doOp, freeOf, go, now, prefill, price, sName, t, toast, useStore, when } from "./store";
import { ask } from "./tg";
import { Btn, Card, Message, Seats } from "./ui";

function Active({ p }: { p: MyPost }) {
  const free = freeOf(p), pass = p.kind === "pass", last = useRef<Partial<Record<Op, number>>>({});
  const later = Math.max(now(), p.at ?? 0) + S.duration * 60 - p.exp >= 300;
  // Tasodifiy ikki marta tegish bitta bosish hisoblanadi
  const seat = (op: Op) => { const n = Date.now(); if (n - (last.current[op] ?? 0) < 250) return; last.current[op] = n; void doOp(p, op); };
  const wait = S.demand[`${p.fd}-${p.td}`];
  return (
    <Card class="flex flex-col gap-4">
      <div>
        <h2 class="text-xl font-semibold leading-snug wrap-break-word">{sName(p.fs)} <span class="text-dim">→</span> {sName(p.ts)}</h2>
        <p class="text-dim">{dName(p.fd)} → {dName(p.td)}</p>
        <p class="mt-1">{when(p)} · {pass ? t("people_n", { n: p.people }) : price(p.price)}</p>
      </div>
      {!pass && <>
        <div class="flex items-end justify-between gap-4">
          <div aria-live="polite">{free ? <><span class="nums text-7xl font-bold leading-none">{free}</span><span class="ml-2 text-lg">{t("free_now")}</span></> : <span class="text-5xl font-bold leading-none">{t("full")}</span>}</div>
          <Seats free={free} total={p.total} big />
        </div>
        {!free && <p class="text-dim">{t("full_d")}</p>}
        <div class="grid grid-cols-2 gap-3">
          <Btn kind="plain" class="min-h-20 flex-col gap-0! text-lg" disabled={free >= p.total} onClick={() => seat("free")}><span class="text-3xl font-bold leading-none">−1</span>{t("left")}</Btn>
          <Btn class="min-h-20 flex-col gap-0! text-lg" disabled={free <= 0} onClick={() => seat("take")}><span class="text-3xl font-bold leading-none">+1</span>{t("took")}</Btn>
        </div>
        {!!wait && <p class="font-medium">{t("waiting_n", { to: dName(p.td), n: wait })}</p>}
      </>}
      <div class="flex items-center justify-between gap-3">
        <span class="text-dim">{t("until", { t: timeOf(p.exp) })}</span>
        {later && <Btn kind="plain" onClick={async () => { if (await doOp(p, "extend")) toast(t("extended")); }}>{t("extend")}</Btn>}
      </div>
      <div class="grid grid-cols-2 gap-3">
        <Btn kind="danger" onClick={async () => { if (await ask(t("close_q"))) void doOp(p, "close"); }}>{t("close_ad")}</Btn>
        <Btn kind={pass ? "main" : "plain"} onClick={() => doOp(p, pass ? "found" : "depart")}>{t(pass ? "found" : "departed")}</Btn>
      </div>
    </Card>
  );
}

export function Mine() {
  const { mine, last, me } = useStore();
  const open = mine.filter((p) => p.exp > now()), driver = me?.role === "driver";
  const usableLast = last && (last.kind !== "pass") === driver ? last : null;
  const missing = driver && open.length === 1 ? (open[0].kind === "now" ? "sched" : "now") : null;
  return (
    <div class="flex flex-col gap-4">
      <h1 class="px-1 text-2xl font-bold">{t("mine_t")}</h1>
      {open.map((p) => <Active key={p.id} p={p} />)}
      {missing && <Btn kind="plain" onClick={() => go({ name: "form", pre: { kind: missing } })}>{t(missing === "sched" ? "add_sched" : "add_now")}</Btn>}
      {!open.length && <>
        <Message title={t("mine_none")} text={t("mine_none_d")}><Btn class="mt-2 w-full" onClick={() => go({ name: "form", pre: {} })}>{t(driver ? "give_ad" : "need_taxi")}</Btn></Message>
        {usableLast && <Card class="flex flex-col gap-3">
          <div><p class="text-sm text-dim">{t("last_t")}</p><p class="font-semibold">{sName(usableLast.fs)} → {sName(usableLast.ts)}</p></div>
          <div class="grid grid-cols-2 gap-3">
            <Btn kind="plain" onClick={() => go({ name: "form", pre: prefill(usableLast, "return") })}>{t("return_ad")}</Btn>
            <Btn kind="plain" onClick={() => go({ name: "form", pre: prefill(usableLast, "repeat") })}>{t("repeat")}</Btn>
          </div>
        </Card>}
      </>}
    </div>
  );
}
