import { useState } from "preact/hooks";
import { LIMITS, showSum } from "../../shared/rules";
import { DAY, dateOf, toTs } from "../../shared/time";
import type { MyPost, Post } from "../../shared/types";
import { PostCard } from "./list";
import { S, call, dName, err, go, now, run, sName, setMine, t, toast, type Prefill } from "./store";
import { haptic } from "./tg";
import { Btn, Card, Choice, Field, Icon, PlacePicker, Sheet, Stepper, Toggle, useBack } from "./ui";

const usable = (id?: number) => {
  const s = S.places?.stops.find((x) => x.id === id && !x.off);
  return s && S.places?.districts.some((d) => d.id === s.d && !d.off) ? s.id : null;
};

const two = (n: number) => String(n).padStart(2, "0");
/** Telefon tili qanday bo'lsa ham doim 24 soatlik ko'rinish (brauzerning vaqt maydoni AM/PM ko'rsatishi mumkin) */
function Clock({ value, onSet }: { value: string; onSet: (v: string) => void }) {
  const [h, m] = value.split(":");
  const sel = (label: string, v: string, list: string[], f: (v: string) => void) => (
    <select aria-label={label} class="field nums text-center text-xl font-semibold" value={v} onChange={(e) => f(e.currentTarget.value)}>{list.map((x) => <option value={x}>{x}</option>)}</select>
  );
  return (
    <div class="flex items-center gap-2">
      <span class="flex-1 font-medium">{t("time")}</span>
      <span class="w-22">{sel(t("time"), h, Array.from({ length: 24 }, (_, i) => two(i)), (x) => onSet(`${x}:${m}`))}</span><b>:</b>
      <span class="w-22">{sel(t("minute"), m, Array.from({ length: 12 }, (_, i) => two(i * 5)), (x) => onSet(`${h}:${x}`))}</span>
    </div>
  );
}

export function Form({ pre }: { pre: Prefill }) {
  const driver = S.me?.role === "driver", max = driver ? S.me!.vehicle!.seats : LIMITS.maxSeats;
  const [fs, setFs] = useState(usable(pre.fs)), [ts, setTs] = useState(usable(pre.ts));
  const [plan, setPlan] = useState<"now" | "sched">(pre.kind ?? "now");
  const [day, setDay] = useState<"today" | "tomorrow">("tomorrow"), [time, setTime] = useState("07:30");
  const [n, setN] = useState(Math.min(max, (driver ? pre.seats : pre.people) ?? (driver ? max : 1)));
  const [deal, setDeal] = useState<"deal" | "sum">(pre.price ? "sum" : "deal"), [sum, setSum] = useState(pre.price ? String(pre.price) : "");
  const [note, setNote] = useState(pre.note ?? ""), [hide, setHide] = useState(!!pre.hide);
  const [pick, setPick] = useState<"from" | "to" | null>(null), [show, setShow] = useState<Post | null>(null), [busy, setBusy] = useState(false);
  const leave = () => go({ name: S.mine.length || S.last ? "mine" : "list" });
  useBack(leave);
  const dist = (s: number) => S.places!.stops.find((x) => x.id === s)!.d;

  const check = () => {
    const bad = (c: string) => { haptic("err"); toast(err(c)); };
    if (!fs || !ts) return bad("bad");
    if (fs === ts) return bad("same");
    const at = plan === "sched" ? toTs(dateOf(now() + (day === "tomorrow" ? DAY : 0)), time) : null;
    if (plan === "sched" && at === null) return bad("bad");
    if (at !== null && at <= now()) return bad("past");
    const p = driver && deal === "sum" ? Number(sum) : null;
    if (p !== null && (p < LIMITS.priceMin || p > LIMITS.priceMax)) return bad("price");
    setShow({
      id: 0, kind: driver ? plan : "pass", name: S.me!.name, fs, ts, fd: dist(fs), td: dist(ts), price: p, at, free: driver ? n : 0, total: driver ? n : 0, people: driver ? 0 : n,
      note: driver ? "" : note.trim(), hide: !driver && hide, exp: 0, upd: now(), rev: 0, car: driver ? S.me!.vehicle : null,
    });
  };
  const publish = async () => {
    if (!show) return;
    setBusy(true);
    const r = await run(() => call<{ post: MyPost; existing: boolean }>("POST", "/posts", {
      kind: show.kind, fromStop: show.fs, toStop: show.ts, date: show.at ? dateOf(show.at) : null, time: show.at ? time : null,
      seats: n, people: n, price: show.price, note: show.note, hide: show.hide,
    }));
    setBusy(false); setShow(null);
    if (!r) return;
    setMine(r.post); haptic("ok");
    if (r.existing) toast(t("e_open"));
    go({ name: "mine" });
  };
  const place = (k: "from" | "to", s: number | null) => (
    <button type="button" onClick={() => setPick(k)} class="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left">
      <span class="min-w-0"><span class="block text-sm text-dim">{t(k)}</span><span class="block truncate font-semibold">{s ? `${sName(s)}, ${dName(dist(s))}` : "…"}</span></span><Icon n="down" class="size-5 text-dim" />
    </button>
  );
  return (
    <div class="flex flex-col gap-4">
      <h1 class="px-1 text-2xl font-bold">{t(driver ? "new_taxi" : "new_pass")}</h1>
      <Card class="divide-y divide-line p-0!">{place("from", fs)}{place("to", ts)}</Card>
      <Card class="flex flex-col gap-3">
        <Choice label={t("when")} value={plan} onPick={setPlan} options={[["now", t(driver ? "now_long" : "when_pass_now")], ["sched", t("plan")]]} />
        {plan === "sched" && <>
          <Choice label={t("when")} value={day} onPick={setDay} options={[["today", t("today")], ["tomorrow", t("tomorrow")]]} />
          <Clock value={time} onSet={setTime} />
        </>}
      </Card>
      <Card><Stepper label={t(driver ? "free_seats" : "people")} value={n} max={max} onSet={setN} /></Card>
      {driver ? <Card class="flex flex-col gap-3">
        <Choice label={t("price")} value={deal} onPick={setDeal} options={[["deal", t("deal")], ["sum", t("price_sum")]]} />
        {deal === "sum" && <Field label={t("price")}><input inputMode="numeric" class="field nums" placeholder={t("price_ph")} value={sum && showSum(Number(sum))} onInput={(e) => { const v = e.currentTarget.value.replace(/\D/g, "").slice(0, 8); e.currentTarget.value = v && showSum(Number(v)); setSum(v); }} /></Field>}
      </Card> : <Card class="flex flex-col gap-3">
        <Field label={t("note")}><input class="field" maxLength={LIMITS.noteLen} placeholder={t("note_ph")} value={note} onInput={(e) => setNote(e.currentTarget.value)} /></Field>
        <Toggle label={t("hide")} hint={t("hide_d")} on={hide} onSet={setHide} />
      </Card>}
      <Btn onClick={check}>{t("preview")}</Btn>
      <Btn kind="plain" onClick={leave}>{t("cancel")}</Btn>
      {pick && <PlacePicker title={t(pick)} onClose={() => setPick(null)} onPick={(_, s) => { (pick === "from" ? setFs : setTs)(s); setPick(null); }} />}
      {show && <Sheet title={t("preview_t")} onClose={() => setShow(null)}>
        <div class="flex flex-col gap-3 pb-3"><PostCard p={show} preview />{show.hide && <p class="px-1 text-sm text-dim">{t("hidden_phone")}</p>}<Btn busy={busy} onClick={publish}>{t("publish")}</Btn><Btn kind="plain" onClick={() => setShow(null)}>{t("edit")}</Btn></div>
      </Sheet>}
    </div>
  );
}
