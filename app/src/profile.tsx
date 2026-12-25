import { useEffect, useRef, useState } from "preact/hooks";
import { BRANDS, CAR_TYPES, COLORS, DEFAULT_SEATS, LIMITS, PAINT, PAINTS, fitPlate, normPlate, showPhone, showPlate } from "../../shared/rules";
import { bt, colorText } from "../../shared/texts";
import type { Alphabet, Me, Role, Vehicle } from "../../shared/types";
import { AdBadge } from "./mine";
import { EMPTY } from "./logic";
import { S, alpha, call, forget, go, openAds, restartLive, run, set, setMe, stopLive, t, toast, useStore, type View } from "./store";
import { allowWrite, haptic, shareContact } from "./tg";
import { Bad, Brief, Btn, Card, Choice, Confirm, Flag, Full, Head, Icon, Loader, Logo, Page, Person, Radios, Sheet, Square, Stepper, Steps, Swatch, Title, enter, reshape } from "./ui";

export const patchMe = async (b: Partial<Record<"name" | "role" | "alphabet" | "botOk", unknown>>) => {
  const me = await run(() => call<Me>("PATCH", "/me", b, 2));
  if (me) setMe(me);
  return !!me;
};

// ---------- Mashina ----------

const typeOf = (brand: string) => CAR_TYPES.find((x) => BRANDS[x].includes(brand));
const label = "text-sm font-medium text-dim";

function ColorSheet({ brand, value, onPick, onClose }: { brand: string; value: string; onPick: (c: string) => void; onClose: () => void }) {
  const list: readonly string[] = PAINTS[brand] ?? COLORS;
  const [text, setText] = useState(value && !list.includes(value) && !(COLORS as readonly string[]).includes(value) && !PAINT[value] ? value : ""), [own, setOwn] = useState(!!text);
  const row = "flex min-h-[60px] items-center gap-2.5 text-left", name = "block text-[15px] font-bold leading-[1.15] wrap-break-word";
  const save = (close: () => void) => { if (text.trim()) { onPick(text.trim()); close(); } };
  return (
    <Sheet title={t("car_color")} onClose={onClose}>{(close) => own ? <>
      <input class="field min-h-[60px]! text-xl! inset-ring-2 inset-ring-ink" aria-label={t("car_color")} maxLength={24} placeholder={t("color_ph")} value={text} enterKeyHint="done" onKeyDown={enter(() => save(close))} onInput={(e) => setText(e.currentTarget.value)} />
      <Btn disabled={!text.trim()} onClick={() => save(close)}>{t("ready")}</Btn>
      <Btn kind="ghost" onClick={() => setOwn(false)}>{t("color_list")}</Btn>
    </> : <>
      <section class="rounded-[20px] bg-card p-2"><Radios label={t("car_color")} class="grid grid-cols-2 gap-1">{list.map((c) => (
        <button type="button" role="radio" aria-checked={c === value} onClick={() => { onPick(c); close(); }} class={`${row} rounded-[14px] p-2 ${c === value ? "bg-bg inset-ring-2 inset-ring-ink" : ""}`}>
          <Swatch c={c} class="size-10 rounded-[9px]" /><span class="min-w-0"><span class={name}>{PAINT[c] ? c : colorText(c, alpha())}</span>{PAINT[c] && <span class="text-sm text-dim">{colorText(c, alpha())}</span>}</span>
        </button>
      ))}</Radios></section>
      <button type="button" onClick={() => setOwn(true)} class={`${row} shrink-0 rounded-[20px] bg-card px-4 py-2`}>
        <span class="grid size-10 shrink-0 place-items-center rounded-[9px] border-2 border-dashed border-edge text-[22px] leading-none text-dim">+</span><span><span class={name}>{t("color_own")}</span><span class="text-sm text-dim">{t("color_own_d")}</span></span>
      </button>
    </>}</Sheet>
  );
}

export function CarForm({ onDone }: { onDone: () => void }) {
  const v = S.me?.vehicle, old = v ? showPlate(v.plate) : "";
  const [brand, setBrand] = useState(v?.brand ?? ""), [own, setOwn] = useState(!!v && !typeOf(v.brand));
  const [color, setColor] = useState(v?.color ?? ""), [pal, setPal] = useState(false);
  const [state, setState] = useState(/^\d\d \d/.test(old)), [region, setRegion] = useState(old.slice(0, 2) || "95"), [plate, setPlate] = useState(old.slice(3));
  const [seats, setSeats] = useState(v?.seats ?? DEFAULT_SEATS.sedan), [busy, setBusy] = useState(false), [bad, setBad] = useState<"" | "brand" | "color" | "plate">("");
  const save = async () => {
    const ok = normPlate(region + plate), miss = !brand.trim() ? "brand" : !color ? "color" : !ok ? "plate" : "";
    setBad(miss);
    if (miss || !ok) return haptic("err");
    // Ro'yxatda yo'q markaning turi o'rinlar sonidan aniqlanadi
    const type = (own ? undefined : typeOf(brand)) ?? (seats <= 4 ? "sedan" : seats <= 8 ? "minivan" : "bus");
    setBusy(true);
    const me = await run(() => call<Me>("PUT", "/vehicle", { type, brand: brand.trim(), color, plate: ok, seats } satisfies Vehicle, 2));
    setBusy(false);
    if (me) { haptic("ok"); setMe(me); onDone(); }
  };
  const ring = (k: typeof bad) => (bad === k ? "inset-ring-2 inset-ring-danger" : "");
  const pickBrand = (x: string) => { setBad(""); const type = typeOf(x); setOwn(x === "*"); setBrand(x === "*" ? "" : x); setColor(""); if (type) setSeats(DEFAULT_SEATS[type]); };
  return <>
    <Card>
      <label class="flex flex-col gap-1.5"><span class={label}>{t("car_brand")}</span>
        <span class="relative"><select aria-invalid={bad === "brand"} class={`field rounded-[14px]! bg-bg! px-3.5! ${own ? "" : ring("brand")}`} value={own ? "*" : brand} onChange={(e) => pickBrand(e.currentTarget.value)}>
          <option value="" disabled>…</option>{CAR_TYPES.flatMap((x) => BRANDS[x]).map((b) => <option value={b}>{b}</option>)}<option value="*">{t("other")}</option>
        </select><Icon n="down" class="pointer-events-none absolute top-[18px] right-3.5 size-5" /></span></label>
      {own && <input class={`field rounded-[14px]! bg-bg! px-3.5! ${ring("brand")}`} aria-invalid={bad === "brand"} enterKeyHint="done" aria-label={t("car_brand_ph")} placeholder={t("car_brand_ph")} maxLength={30} value={brand} onInput={(e) => { setBrand(e.currentTarget.value); setBad(""); }} />}
      {bad === "brand" && <Bad>{t(own ? "car_brand_ph" : "need_brand")}</Bad>}
      <div class="flex flex-col gap-1.5"><span class={label}>{t("car_color")}</span>
        <button type="button" aria-haspopup="dialog" aria-label={`${t("car_color")}: ${color && colorText(color, alpha())}`} onClick={() => setPal(true)} class={`flex min-h-14 items-center gap-3 rounded-[14px] bg-bg py-2 pr-3.5 pl-2 text-left ${ring("color")}`}>
          <Swatch c={color} class="size-10 rounded-[9px]" /><span class="min-w-0 flex-1"><span class="block text-lg font-bold leading-[1.15] wrap-break-word">{!color ? "…" : PAINT[color] ? color : colorText(color, alpha())}</span>{PAINT[color] && <span class="text-sm text-dim">{colorText(color, alpha())}</span>}</span><Icon n="down" class="size-5" />
        </button>{bad === "color" && <Bad>{t("need_color")}</Bad>}</div>
    </Card>
    <Card>
      <div class="flex flex-wrap items-baseline justify-between gap-x-2.5"><span class={label}>{t("car_plate")}</span><span class="text-sm text-dim">{t("car_sample", { s: state ? "123 ABC" : "A 123 BC" })}</span></div>
      <Choice label={t("plate_kind")} value={state ? "s" : "p"} options={[["p", t("plate_own")], ["s", t("plate_state")]]} onPick={(k) => { setState(k === "s"); setPlate(""); setBad(""); }} />
      <div class={`nums flex min-h-[62px] items-stretch overflow-hidden rounded-xl border-3 bg-white text-[30px] font-black leading-none text-navy ${bad === "plate" ? "border-red" : "border-navy"}`}>
        <input inputMode="numeric" aria-label={t("car_region")} aria-invalid={bad === "plate"} enterKeyHint="done" maxLength={2} class="w-[62px] shrink-0 border-r-3 border-navy bg-transparent text-center" value={region} onInput={(e) => { const x = e.currentTarget.value.replace(/\D/g, ""); reshape(e.currentTarget, x); setRegion(x); setBad(""); }} />
        <input aria-label={t("car_plate")} aria-invalid={bad === "plate"} enterKeyHint="done" autoCapitalize="characters" autoComplete="off" spellcheck={false} class="min-w-0 flex-1 bg-transparent pl-3.5" value={plate} onInput={(e) => { const x = fitPlate(e.currentTarget.value, state); reshape(e.currentTarget, x); setPlate(x); setBad(""); }} />
        <Flag />
      </div>
      {bad === "plate" && <Bad>{t("e_plate", { s: state ? "95 123 ABC" : "95 A 123 BC" })}</Bad>}
    </Card>
    <Card class="flex-row! items-center gap-3!"><span class="flex-1 font-medium">{t("car_seats")}</span><Stepper label={t("car_seats")} value={seats} max={LIMITS.maxSeats} onSet={setSeats}><output class="nums min-w-6 text-center text-2xl font-black">{seats}</output></Stepper></Card>
    <Btn busy={busy} class="shrink-0" onClick={save}>{t("save")}</Btn>
    {pal && <ColorSheet brand={own ? "" : brand} value={color} onPick={(c) => { setColor(c); setBad(""); }} onClose={() => setPal(false)} />}
  </>;
}
export function Car({ next }: { next?: View }) {
  const [had] = useState(!!S.me?.vehicle);
  return <><Head title={t(had ? "car_edit" : "car_add")} onBack={() => go({ name: next ? "list" : "me" })} /><Page class="safe-b6!"><CarForm onDone={() => { toast(t("saved")); go(next ?? { name: "me" }); }} /></Page></>;
}

// ---------- Telefon ----------

type PhoneSt = "idle" | "wait" | "late" | "no" | "old" | "net";
/** Raqam ilovaga emas, botga keladi. Ilova faqat "ulashildi" javobini oladi va kelishini kutadi. `onDone(false)`: raqam o'sha-o'sha */
function usePhone(onDone: (changed: boolean) => void) {
  const [st, setSt] = useState<PhoneSt>("idle"), turn = useRef(0);
  const stop = () => { turn.current++; };
  useEffect(() => stop, []);
  // Xabar kechiksa yoki bot rad etsa, odam bot chatiga o'tadi: qaytganda raqam bir marta qayta so'raladi
  useEffect(() => {
    if (st !== "late") return;
    const back = async () => {
      if (document.hidden) return;
      const before = S.me?.phone, mine = turn.current, me = await call<Me>("GET", "/me").catch(() => null);
      if (mine === turn.current && me?.phone && me.phone !== before) { haptic("ok"); setMe(me); onDone(true); }
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [st]);
  const start = async () => {
    const before = S.me?.phone ?? null, mine = ++turn.current, gone = () => mine !== turn.current;
    setSt("wait");
    const shared = await shareContact();
    if (gone()) return;
    if (shared !== "ok") return setSt(shared);
    for (const s of [1, 2, 3, 5, 8]) {
      await new Promise((r) => setTimeout(r, s * 1000));
      if (gone()) return;
      const me = await call<Me>("GET", "/me").catch(() => null);
      if (gone()) return;
      if (me?.phone && (me.phone !== before || s >= 3)) { haptic("ok"); setMe(me); return onDone(me.phone !== before); }
    }
    setSt("late");
  };
  return { st, start };
}
function PhoneState({ st, fresh }: { st: PhoneSt; fresh: boolean }) {
  const [a, b] = st === "wait" ? [t("waiting"), t("waiting_d")] : st === "late" ? [t("phone_late"), t("phone_late_d")] : st === "old" ? [t("phone_old"), t("phone_old_d")] : st === "net" ? [t("offline_t"), t("offline_d")] : [t("phone_no"), t(fresh ? "phone_no_new" : "phone_no_old")];
  return (
    <section role={st === "wait" ? "status" : "alert"} class={`flex items-center gap-3.5 rounded-[20px] p-4 ${st === "wait" ? "bg-card" : "bg-danger/12"}`}>
      {st === "wait" ? <Loader class="size-10" /> : <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-red text-white"><Icon n="x" class="size-6" w={3} /></span>}
      <div class="min-w-0 flex-1"><div class="text-lg font-bold leading-[1.2]">{a}</div><div class="mt-[3px]">{b}</div></div>
    </section>
  );
}
function PhoneSheet({ onClose }: { onClose: () => void }) {
  const { st, start } = usePhone((changed) => { onClose(); toast(t(changed ? "phone_done" : "phone_same")); });
  return (
    <Sheet title={t("phone_t")} onClose={onClose}>{(close) => <>
      {st === "idle" ? <>
        <Card class="gap-1!"><span class={label}>{t("phone_cur")}</span><span class="nums text-2xl font-black">{showPhone(S.me?.phone ?? "")}</span></Card>
        <p class="mx-0.5 text-[17px] leading-[1.35] text-pretty">{t("phone_new_d")}</p>
      </> : <PhoneState st={st} fresh={false} />}
      {st !== "wait" && <Btn icon={st === "idle" ? "phone" : undefined} onClick={start}>{t(st === "idle" ? "share" : "retry")}</Btn>}
      <Btn kind={st === "wait" ? "plain" : "ghost"} onClick={close}>{t("cancel")}</Btn>
    </>}</Sheet>
  );
}

// ---------- Ro'yxatdan o'tish ----------

// Alifbo nomlari har doim o'z yozuvida turadi, shuning uchun shared/texts.ts da emas
const ALPHA: Record<Alphabet, [string, string, string]> = { lat: ["Latınsha", "Qosımsha latın álipbesinde", "Á"], cyr: ["Кириллше", "Қосымша кирилл әлипбесинде", "Ә"] };

const PassengerArt = () => (
  <svg width="150" viewBox="0 0 160 160" class="fill-navy" aria-hidden="true">
    <g fill="none" stroke="#14213d" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="15" d="M64 108V141M86 108V141" /><path stroke-width="13" d="M90 72 113 36M57 72 41 100" /><path stroke-width="5" d="M27 108v-5a5 5 0 0 1 5-5h13a5 5 0 0 1 5 5v5" /></g>
    <circle cx="75" cy="34" r="17" /><rect x="50" y="58" width="50" height="58" rx="17" /><rect x="15" y="108" width="47" height="40" rx="8" fill="#fff" stroke="#14213d" stroke-width="5" style={{ fill: "#fff" }} /><path d="M29 111v34M48 111v34" stroke="#14213d" stroke-width="4" />
  </svg>
);
const DriverArt = () => (
  <svg width="150" viewBox="0 0 160 160" fill="#14213d" aria-hidden="true">
    <rect x="64" y="30" width="36" height="17" rx="5" fill="#fff" stroke="#14213d" stroke-width="5" /><path d="M8 110V91Q8 78 21 76L36 73 53 53Q58 47 66 47H98Q106 47 111 53L129 73 141 76Q152 79 152 91V110Q152 118 144 118H16Q8 118 8 110Z" />
    <path fill="#fff" d="M49 73 62 58Q64 56 67 56H77V73ZM85 56H97Q100 56 102 58L116 73H85Z" /><path fill="#ffc61a" d="M37 83h8v8h-8zM53 83h8v8h-8zM69 83h8v8h-8zM85 83h8v8h-8zM101 83h8v8h-8zM117 83h8v8h-8zM45 91h8v8h-8zM61 91h8v8h-8zM77 91h8v8h-8zM93 91h8v8h-8zM109 91h8v8h-8z" />
    {[42, 118].map((x) => <><circle cx={x} cy="118" r="20" fill="#ffc61a" /><circle cx={x} cy="118" r="15" /><circle cx={x} cy="118" r="5.5" fill="#fff" /></>)}
  </svg>
);

function PhoneStep() {
  const { st, start } = usePhone(() => {});
  const row = (icon: preact.JSX.Element, tile: string, text: string) => <div class="flex items-center gap-3.5 border-line not-first:border-t not-first:pt-3"><span class={`grid size-10 shrink-0 place-items-center rounded-lg ${tile}`}>{icon}</span><p class="flex-1 text-[17px] text-pretty">{text}</p></div>;
  return <>
    <p class="mx-0.5 text-lg text-pretty">{t("reg_phone_d")}</p>
    <Card>{row(<Person class="size-[23px]" />, "bg-taken text-white", t("consent"))}{row(<Icon n="x" class="size-[22px]" />, "bg-track", t("consent_x"))}</Card>
    {st !== "idle" && <PhoneState st={st} fresh />}
    <div class="flex-1" />
    <Btn busy={st === "wait"} icon="phone" class="min-h-16! text-[19px]!" onClick={start}>{t(st === "wait" ? "waiting" : st === "idle" ? "share" : "retry")}</Btn>
  </>;
}

export function Register({ onDone }: { onDone: () => void }) {
  const { me } = useStore();
  const [busy, setBusy] = useState(false);
  const save = async (b: Parameters<typeof patchMe>[0]) => { setBusy(true); await patchMe(b); setBusy(false); };
  const step = !me?.alphabet ? 1 : !me.role ? 2 : !me.phone ? 3 : me.role === "driver" && !me.vehicle ? 4 : 5;
  const finish = async (ask: boolean) => { if (ask && (await allowWrite())) await patchMe({ botOk: true }); onDone(); };
  const skip = step === 5 && me?.botOk; // raqam ulashilganda bot bilan suhbat allaqachon ochilgan
  useEffect(() => { if (skip) onDone(); }, [skip]);
  if (skip) return null;
  const title = t(step === 2 ? "reg_role" : step === 3 ? "reg_phone" : step === 4 ? "reg_car" : "write_t");
  if (step === 1) return (
    <div class="on-taxi flex min-h-dvh"><main class="safe-b6 mx-auto flex w-full max-w-lg flex-col px-4">
      <div class="flex flex-1 flex-col items-center justify-center gap-[30px] py-6"><Logo free class="h-[250px] w-[216px]" /><h1 class="text-center text-[34px] font-black leading-[1.1] whitespace-pre-line">{t("slogan")}</h1></div>
      <div class="flex flex-col gap-2.5">{(["lat", "cyr"] as const).map((a) => (
        <button type="button" lang={a === "lat" ? "kaa-Latn" : "kaa-Cyrl"} disabled={busy} onClick={() => save({ alphabet: a })} class={`flex min-h-[84px] items-center justify-between rounded-[20px] px-5 py-2.5 text-left ${a === "lat" ? "bg-navy text-white" : "bg-white text-navy"}`}>
          <span><span class="block text-[23px] font-black">{ALPHA[a][0]}</span><span class="font-medium">{ALPHA[a][1]}</span></span><Icon n="next" class="size-[26px]" />
        </button>
      ))}</div>
    </main></div>
  );
  return (
    <Full key={step}>
      <Steps at={Math.min(step, 4)} total={4} label={title} />
      <Title>{title}</Title>
      {step === 2 && <>{(["passenger", "driver"] as const).map((r) => (
        <button type="button" disabled={busy} onClick={() => save({ role: r })} class="flex min-h-[206px] items-center justify-between gap-2.5 rounded-3xl bg-card py-3.5 pr-3.5 pl-5 text-left max-[350px]:min-h-40">
          <span class="min-w-0"><span class="block text-[25px] font-black leading-[1.2] max-[350px]:text-xl">{t(r)}</span><span class="text-[17px] leading-tight text-dim">{t(`${r}_d`)}</span></span>
          <span class="grid size-[178px] shrink-0 place-items-center rounded-[18px] bg-taxi max-[350px]:size-32 max-[350px]:[&_svg]:w-26">{r === "driver" ? <DriverArt /> : <PassengerArt />}</span>
        </button>
      ))}<p class="mx-1 text-dim">{t("reg_role_note")}</p><div class="flex-1" /></>}
      {step === 3 && <PhoneStep />}
      {step === 4 && <CarForm onDone={() => {}} />}
      {step < 5 && <Btn kind="ghost" class="shrink-0" disabled={busy} onClick={() => save(step === 2 ? { alphabet: null } : { role: null })}>{t("back")}</Btn>}
      {step === 5 && <>
        <p class="mx-0.5 text-[17px] leading-[1.35] text-pretty">{t("write_d")}</p>
        <Card class="flex-row!"><span class="grid size-12 shrink-0 place-items-center rounded-xl bg-taxi text-navy"><Logo free class="h-[30px] w-[26px]" /></span><div class="min-w-0"><div class="font-bold">Kettik</div><div class="leading-[1.35]">{bt(alpha(), "expired")}</div></div></Card>
        <div class="flex-1" />
        <Btn icon="bell" class="min-h-16! text-[19px]!" onClick={() => finish(true)}>{t("write_b")}</Btn><Btn kind="ghost" onClick={() => finish(false)}>{t("write_skip")}</Btn>
      </>}
    </Full>
  );
}

// ---------- Profil ----------

/** TAXI yozuvi ikkala alifboda ham bir xil: bu belgi, matn emas */
const TaxiSign = ({ face }: { face: string }) => (
  <svg viewBox="4 14 168 80" class="w-[142px] min-w-0 shrink max-[350px]:w-[104px]" fill="#14213d" aria-hidden="true">
    <path d="M4 88.5Q4 85 8 85H168Q172 85 172 88.5T168 92H8Q4 92 4 88.5Z" /><path d="M12 85 16.5 54Q19 36 38 35H59.5Q68.5 18.5 88 18.5T116.5 35H138Q157 36 159.5 54L164 85Z" fill={face} stroke="#14213d" stroke-width="5" stroke-linejoin="round" />
    <path d="M42 41H134Q150.5 41 152.5 58.5 154 76.5 137 76.5H39Q22 76.5 23.5 58.5 25.5 41 42 41ZM78.7 24.5h6.2v5h-6.2ZM91.1 24.5h6.2v5h-6.2ZM72.5 29.5h6.2v5h-6.2ZM84.9 29.5h6.2v5h-6.2ZM97.3 29.5h6.2v5h-6.2Z" />
    <path transform="translate(88 58.8) scale(1.27 1.16) translate(-73.25 -59.25)" fill={face} fill-rule="evenodd" d="M31.5 49.5H52.5V56.5H49.5L48.5 53.5H45V66H48V69H36V66H39V53.5H35.5L34.5 56.5H31.5ZM53 69V66H55L61.5 49.5H67L73.5 66H75.5V69H65V66H67.2L66.2 63H60.5L59.5 66H61.7V69ZM61.5 60H65.3L63.4 54.5ZM77 49.5H87V52.5H85.2L88 56.5 90.8 52.5H89V49.5H98V52.5H96L90.7 59.2 96.5 66H98.5V69H88V66H90L87.2 62 84.3 66H86.3V69H77V66H79.2L84.8 59 79.3 52.5H77ZM101.5 49.5H115V52.5H111.3V66H115V69H101.5V66H105.2V52.5H101.5Z" />
  </svg>
);
function CarCard({ v }: { v: Vehicle }) {
  const p = showPlate(v.plate), li = "flex items-center gap-2 text-[17px] font-medium leading-[1.15]";
  return (
    <section aria-label={t("reg_car")} class="on-taxi flex flex-col gap-4 rounded-[20px] p-4">
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0 flex-1"><div class="text-[32px] font-black leading-none wrap-break-word max-[350px]:text-[26px]">{v.brand}</div>
          <ul class="mt-3 flex flex-col gap-1.5">
            <li class={li} aria-label={`${t("car_color")}: ${colorText(v.color, alpha())}`}><svg width="26" viewBox="0 0 32 32" class="shrink-0" fill="#14213d" aria-hidden="true"><path stroke="#14213d" stroke-width="2.6" fill="#f4f5f3" d="M16 3.5C8.5 3.5 3 8.7 3 15.8S8.7 28.5 15.5 28.5C18 28.5 19 27 18.6 25.2 18 22.8 19 21 21.7 21H24.5C27.3 21 29 19 29 16 29 8.5 23.5 3.5 16 3.5Z" /><circle cx="9.5" cy="15.5" r="2.2" /><circle cx="14" cy="9.7" r="2.2" /><circle cx="21.3" cy="11.2" r="2.2" /></svg>{PAINT[v.color] ? v.color : colorText(v.color, alpha())}</li>
            <li class={li} aria-label={`${t("car_seats")}: ${v.seats}`}><svg width="26" viewBox="0 0 32 32" class="shrink-0" fill="none" stroke="#14213d" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13.5" cy="6" r="4" fill="#14213d" stroke="none" /><path stroke-width="5.2" d="M13.7 14.5 15.3 21.3H22L24 28" /><path stroke-width="2.8" d="M5.5 11.5 8.3 24.3Q8.9 27.3 12 27.3H17" /></svg>{v.seats}</li>
          </ul></div>
        <TaxiSign face="#ffd84d" />
      </div>
      <div class="flex gap-2.5">
        <span role="img" aria-label={`${t("car_plate")}: ${p}`} class="nums flex h-[52px] min-w-0 flex-1 items-stretch rounded-xl border-3 border-navy bg-white text-[26px] font-black leading-none whitespace-nowrap max-[350px]:text-xl"><span class="grid place-items-center border-r-3 border-navy px-[11px] max-[350px]:px-1.5">{p.slice(0, 2)}</span><span class="grid flex-1 place-items-center tracking-[.5px]">{p.slice(3)}</span><Flag /></span>
        <Square n="pen" aria-label={t("car_edit")} class="size-[52px] rounded-[14px] bg-navy text-taxi" onClick={() => go({ name: "car" })} />
      </div>
    </section>
  );
}

function NameSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(S.me!.name), [busy, setBusy] = useState(false);
  const save = async (close: () => void) => {
    if (busy || !name.trim()) return;
    setBusy(true); const ok = await patchMe({ name: name.trim() }); setBusy(false);
    if (ok) { toast(t("saved")); close(); }
  };
  return (
    <Sheet title={t("name")} onClose={onClose}>{(close) => <>
      <input class="field" enterKeyHint="done" onKeyDown={enter(() => void save(close))} aria-label={t("name")} maxLength={LIMITS.nameLen} value={name} onInput={(e) => setName(e.currentTarget.value)} />
      <Btn busy={busy} disabled={!name.trim()} onClick={() => save(close)}>{t("save")}</Btn>
    </>}</Sheet>
  );
}

export function Profile({ onDelete }: { onDelete: () => void }) {
  const { me, admin } = useStore(), a = me!.alphabet ?? "lat", b = a === "lat" ? "cyr" : "lat", driver = me!.role === "driver";
  const [sheet, setSheet] = useState<"name" | "phone" | "role" | "delete" | null>(null), shut = () => setSheet(null);
  const other: Role = driver ? "passenger" : "driver";
  const swapRole = async () => { if (await patchMe({ role: other })) { set({ mine: [], posts: new Map(), fresh: false }); restartLive(); } };
  const tile = "absolute grid place-items-center rounded-[7px] font-black leading-none";
  return (
    <Page class="gap-3! pt-4!">
      <div class="flex items-center justify-between gap-3">
        <h1 class="min-w-0"><button type="button" aria-haspopup="dialog" aria-label={`${t("name")}: ${me!.name}`} onClick={() => setSheet("name")} class="flex min-h-12 max-w-full items-center gap-2 px-0.5 text-[28px] font-black leading-[1.15]"><span class="truncate">{me!.name}</span><Icon n="pen" class="size-[18px] text-dim max-[350px]:hidden" /></button></h1>
        <button type="button" aria-label={t("alphabet_swap", { a: ALPHA[a][0] })} onClick={() => patchMe({ alphabet: b })} class="flex min-h-[52px] shrink-0 items-center gap-2.5 rounded-2xl bg-card py-1.5 pr-2 pl-3.5 font-bold">
          {ALPHA[a][0]}<span class="relative h-[42px] w-[50px] shrink-0" aria-hidden="true"><span class={`${tile} right-0 bottom-0 size-[26px] bg-track text-sm text-dim`}>{ALPHA[b][2]}</span><span class={`${tile} top-0 left-0 size-7 bg-taxi text-lg text-navy ring-2 ring-card`}>{ALPHA[a][2]}</span></span>
        </button>
      </div>
      <Card class="flex-row! items-center justify-between"><span><span class={label}>{t("phone")}</span><span class="nums block text-lg font-bold">{showPhone(me!.phone ?? "")}</span></span><Square n="pen" aria-label={t("phone_edit")} onClick={() => setSheet("phone")} /></Card>
      <Card><span class={label}>{t("role")}</span><Choice label={t("role")} value={me!.role} options={[["passenger", t("passenger")], ["driver", t("driver")]]} onPick={(r) => { if (r !== me!.role) { if (openAds().length) setSheet("role"); else void swapRole(); } }} /></Card>
      {driver && (me!.vehicle ? <CarCard v={me!.vehicle} /> : (
        <section aria-label={t("car")} class="on-taxi flex flex-col gap-4 rounded-[20px] border-[2.5px] border-dashed border-navy bg-[#fff1c2]! p-4">
          <div class="flex items-center justify-between gap-3"><div class="min-w-0 flex-1"><div class="text-[23px] font-black leading-[1.1]">{t("car_none")}</div><p class="mt-2 text-[15px] leading-tight text-pretty">{t("car_none_d")}</p></div><TaxiSign face="#fff" /></div>
          <Btn icon="ad" onClick={() => go({ name: "car" })}>{t("car_add")}</Btn>
        </section>
      ))}
      {admin && <Btn kind="plain" onClick={() => go({ name: "admin" })}>{t("admin")}</Btn>}
      <Btn kind="danger" onClick={() => setSheet("delete")}>{t("delete_me")}</Btn>
      {sheet === "name" && <NameSheet onClose={shut} />}
      {sheet === "phone" && <PhoneSheet onClose={shut} />}
      {sheet === "role" && <Confirm main title={t("role_q")} text={t(driver ? "role_to_p" : "role_to_d")} yes={t("role_yes")} no={t(driver ? "role_no_d" : "role_no_p")} onYes={swapRole} onClose={shut}>{openAds().map((p) => <Brief p={p} extra={<AdBadge p={p} />} />)}</Confirm>}
      {sheet === "delete" && <Confirm title={t("delete_q")} text={t("delete_d")} yes={t("delete_yes")} onClose={shut} onYes={async () => {
        if (!(await run(() => call("DELETE", "/me")))) return;
        stopLive(); toast(t("deleted")); onDelete();
        setMe({ ...me!, name: "", phone: null, role: null, alphabet: null, vehicle: null });
        set({ mine: [], last: null, savedAt: 0, filter: EMPTY, ways: [], view: { name: "list" } });
        forget();
      }} />}
    </Page>
  );
}
