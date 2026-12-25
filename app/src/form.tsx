import { useRef, useState } from "preact/hooks";
import { LIMITS, showSum } from "../../shared/rules";
import { DAY, dateOf, toTs } from "../../shared/time";
import type { MyPost } from "../../shared/types";
import { districtOf, endsOf, sameWay, type Ends, type Prefill, type Way } from "./logic";
import { S, call, dName, err, go, newKey, now, price as money, run, sName, set, setMine, t, toast } from "./store";
import { haptic } from "./tg";
import { Bad, Btn, Check, Choice, EndsBox, Head, Page, Pick, PlaceGrid, Radios, Sheet, Stepper, reshape, swapped } from "./ui";

const distOf = (id: number) => districtOf(S.places, id), ends = (w: Prefill) => endsOf(S.places, w);
const same = (w: Way, v: Ends) => sameWay({ fd: distOf(w.fs), td: distOf(w.ts) }, v);
const digits = (s: string) => s.replace(/\D/g, "");
const two = (n: number) => String(n).padStart(2, "0");
const box = "flex flex-col gap-3 rounded-[20px] bg-card p-2.5";

/** Telefon tili qanday bo'lsa ham doim 24 soatlik ko'rinish (brauzerning vaqt maydoni AM/PM ko'rsatishi mumkin) */
function Clock({ value, onSet }: { value: string; onSet: (v: string) => void }) {
  const [h, m] = value.split(":");
  const sel = (label: string, v: string, n: number, by: number, f: (v: string) => void) => (
    <select aria-label={label} class="nums min-h-[50px] w-[60px] rounded-xl bg-bg px-1.5 text-center [text-align-last:center]" value={v} onChange={(e) => f(e.currentTarget.value)}>{Array.from({ length: n }, (_, i) => two(i * by)).map((x) => <option value={x}>{x}</option>)}</select>
  );
  return <div class="flex items-center gap-[5px] text-[21px] font-black">{sel(t("hour"), h, 24, 1, (x) => onSet(`${x}:${m}`))}:{sel(t("minute"), m, 12, 5, (x) => onSet(`${h}:${x}`))}</div>;
}

export function Form({ pre }: { pre: Prefill }) {
  const driver = S.me?.role === "driver";
  const ways = driver ? S.ways.filter((w) => distOf(w.fs) && distOf(w.ts)) : [];
  // Yo'l oldindan ma'lum bo'lmasa, haydovchining oxirgi yo'li turadi
  const [start] = useState<Prefill>(() => {
    const v = ends(pre);
    if (v.fd || v.td) return pre.price === undefined ? { ...pre, price: ways.find((w) => same(w, v))?.price } : pre;
    return { ...pre, ...ways[0] };
  });
  const [v, setV] = useState(() => ends(start));
  const [plan, setPlan] = useState<"now" | "sched">(pre.kind ?? "now");
  const [day, setDay] = useState<"today" | "tomorrow">("tomorrow"), [time, setTime] = useState(pre.time ?? "07:30");
  const [n, setN] = useState(Math.min(LIMITS.maxSeats, pre.people ?? 1)), [note, setNote] = useState(pre.note ?? "");
  const [deal, setDeal] = useState(start.price === null), [sum, setSum] = useState(start.price ? String(start.price) : ""), [bad, setBad] = useState<"" | "way" | "same" | "past" | "need" | "price">("");
  const [side, setSide] = useState<"from" | "to" | null>(null), [opened, setOpened] = useState(v), [busy, setBusy] = useState(false);
  const sent = useRef({ ad: "", key: "" }); // javob kelmay, tugma qayta bosilsa, o'sha e'lon o'sha kalit bilan ketadi
  const wrong = (k: typeof bad) => { haptic("err"); setBad(k); };
  const leave = () => go({ name: S.mine.length || S.last ? "mine" : "list" });

  const exact = (w: Way) => same(w, v) && w.door === v.door && (v.door || (w.fs === v.fs ? w.ts === v.ts : w.fs === v.ts && w.ts === v.fs));
  const setPrice = (p: number | null | undefined) => { setSum(p ? String(p) : ""); setDeal(p === null); setBad(""); };
  // Yo'nalish almashsa: tanish yo'lning narxi o'zi qo'yiladi, yangisida maydon bo'shaydi. Yo'nalishdan oldin yozilgan narx esa qoladi
  const closePick = () => {
    setSide(null); setBad("");
    const w = ways.find((x) => same(x, v));
    if (driver && !sameWay(opened, v) && (w || (opened.fd && opened.td))) setPrice(w?.price);
  };

  const publish = async () => {
    if (!v.fs || !v.ts) return wrong("way");
    if (v.fs === v.ts || (v.door && v.fd === v.td)) return wrong("same");
    const date = dateOf(now() + (day === "tomorrow" ? DAY : 0)), at = plan === "sched" ? toTs(date, time) : null;
    if (at !== null && at <= now()) return wrong("past");
    const price = driver && !deal ? Number(sum) : null;
    if (driver && !deal && !sum) return wrong("need");
    if (price !== null && (price < LIMITS.priceMin || price > LIMITS.priceMax)) return wrong("price");
    setBad(""); setBusy(true);
    const ad = {
      kind: driver ? plan : "pass", fromStop: v.fs, toStop: v.ts, door: v.door, date: at ? date : null, time: at ? time : null,
      seats: S.me?.vehicle?.seats ?? 0, people: n || 1, price, note: note.trim(),
    }, text = JSON.stringify(ad);
    if (sent.current.ad !== text) sent.current = { ad: text, key: newKey() };
    const r = await run(() => call<{ post: MyPost; existing: boolean }>("POST", "/posts", { ...ad, key: sent.current.key }, 3));
    setBusy(false);
    if (!r) return;
    setMine(r.post);
    if (!r.existing) {
      haptic("ok");
      const w: Way = { fs: v.fs, ts: v.ts, door: v.door, price };
      if (driver) set({ ways: [w, ...S.ways.filter((x) => !same(x, v))].slice(0, 5) });
    }
    set({ sched: r.post.kind === "sched" });
    go({ name: "mine" });
    toast(r.existing ? err("open") : t("published"), r.existing);
  };

  const badPrice = bad === "need" || bad === "price";
  return <>
    <Head title={t(driver ? "new_taxi" : "new_pass")} onBack={leave} />
    <Page>
      <section class={box}>
        {!!ways.length && <div>
          <h2 class="mx-1.5 mt-0.5 mb-2 text-sm font-medium text-dim">{t("my_ways")}</h2>
          <div class="no-bar -mx-2.5 flex gap-1.5 overflow-x-auto px-2.5">{ways.map((w) => {
            const e = ends(w), on = exact(w);
            return (
              <button type="button" aria-pressed={on} onClick={() => { setV(e); setPrice(w.price); }} class={`min-h-14 shrink-0 rounded-[14px] px-3 py-2 text-left text-sm leading-tight whitespace-nowrap ${on ? "bg-on text-onon" : "bg-bg"}`}>
                <span class="block text-[15px] font-bold">{dName(e.fd!)} – {dName(e.td!)}</span><span class="mt-px block">{w.door ? t("door") : `${sName(w.fs)} – ${sName(w.ts)}`}</span><span class="mt-[3px] block font-bold">{money(w.price)}</span>
              </button>
            );
          })}</div>
        </div>}
        <EndsBox v={v} onOpen={(s) => { setOpened(v); setSide(s); }} onSwap={() => setV(swapped(v))} />
        {(bad === "way" || bad === "same") && <Bad>{bad === "way" ? t("need_way") : err(bad)}</Bad>}
        {v.door && <p class="px-1.5 pb-1 text-[15px] leading-[1.35] text-dim">{t(driver ? "door_note_d" : "door_note")}</p>}
      </section>
      <section class={box}>
        <Choice label={t("when")} value={plan} onPick={(x) => { setPlan(x); setBad(""); }} options={[["now", t("now")], ["sched", t("sched")]]} />
        {plan === "sched" && <div class="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <Radios label={t("day")} class="flex min-w-[140px] flex-1 gap-1.5">{(["today", "tomorrow"] as const).map((d) => <Pick on={d === day} class="min-h-[50px]! flex-1" onClick={() => { setDay(d); setBad(""); }}>{t(d)}</Pick>)}</Radios>
          <Clock value={time} onSet={(x) => { setTime(x); setBad(""); }} />
        </div>}
        {bad === "past" && <Bad>{err(bad)}</Bad>}
      </section>
      {driver ? (
        <section class="flex flex-col gap-1 rounded-[20px] bg-card px-2.5 pt-3 pb-1.5">
          <label class="flex flex-col gap-1.5"><span class="pl-1.5 text-[17px] font-bold">{t("price")}</span>
            <span class={`flex min-h-[58px] items-center gap-2.5 rounded-[14px] px-4 ${deal ? "bg-track" : "bg-bg"} ${badPrice ? "a-shake inset-ring-2 inset-ring-danger" : "focus-within:inset-ring-2 focus-within:inset-ring-ink"}`}>
              <input inputMode="numeric" class={`nums min-w-0 flex-1 bg-transparent outline-none ${sum ? "text-2xl font-black" : "text-lg"} ${deal ? "text-dim" : ""}`} disabled={deal} aria-invalid={badPrice} enterKeyHint="done" placeholder={deal ? "" : t("price_ph")} value={sum && showSum(Number(sum))}
                onInput={(e) => { const x = digits(e.currentTarget.value).slice(0, 8); reshape(e.currentTarget, x && showSum(Number(x))); setSum(x); setBad(""); }} />
              <span class="text-[17px] font-medium text-dim">{t("currency")}</span>
            </span></label>
          {badPrice && <Bad>{bad === "need" ? t("price_need") : err(bad)}</Bad>}
          <Check on={deal} label={t("deal")} onSet={(x) => { setDeal(x); setBad(""); }} />
        </section>
      ) : <>
        <section class="rounded-[20px] bg-card py-2.5 pr-2.5 pl-4">
          <div class="flex items-center gap-1.5"><span class="flex-1 text-[17px] font-bold">{t("people_q")}</span>
            <Stepper label={t("people_q")} value={n} max={LIMITS.maxSeats} onSet={setN} size="size-[52px] rounded-[14px] text-[28px]">
              <input inputMode="numeric" maxLength={2} enterKeyHint="done" aria-label={t("people_q")} class="nums h-[52px] w-16 min-w-0 rounded-[14px] bg-bg text-center text-[26px] font-black" value={n || ""} onInput={(e) => { const x = Math.min(LIMITS.maxSeats, Number(digits(e.currentTarget.value))); e.currentTarget.value = x ? String(x) : ""; setN(x); }} onBlur={() => n || setN(1)} />
            </Stepper></div>
          {n > 4 && <p class="mt-2.5 mb-1 text-[15px] leading-[1.35] text-dim">{t("cars_n", { n: Math.ceil(n / 4) })}</p>}
        </section>
        <section class={box}><label class="flex flex-col gap-1.5"><span class="pl-1.5 text-[17px] font-bold">{t("note")}</span><input class="min-h-[50px] w-full rounded-[14px] bg-bg px-3.5" maxLength={LIMITS.noteLen} enterKeyHint="done" placeholder={t("note_ph")} value={note} onInput={(e) => setNote(e.currentTarget.value)} /></label></section>
        <p class="mx-1.5 text-[15px] leading-[1.35] text-dim">{t("phone_seen")}</p>
      </>}
    </Page>
    <div class="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-card pt-3"><div class="safe-b mx-auto max-w-lg px-4"><Btn busy={busy} onClick={publish}>{t(busy ? "sending" : "publish")}</Btn></div></div>
    {side && <Sheet title={t(side)} onClose={closePick}>{(close) => <PlaceGrid side={side} v={v} doorText={t(driver ? "door_pick_d" : "door_pick")} onSet={setV} onDone={close} />}</Sheet>}
  </>;
}
