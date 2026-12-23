import { useEffect, useRef, useState } from "preact/hooks";
import { BRANDS, CAR_TYPES, COLORS, DEFAULT_SEATS, LIMITS, normPlate, showPhone, showPlate } from "../../shared/rules";
import type { AppKey } from "../../shared/texts";
import type { Alphabet, Me, Role, Vehicle } from "../../shared/types";
import { S, call, err, forget, go, restartLive, run, set, stopLive, t, toast, useStore } from "./store";
import { allowWrite, ask, haptic, shareContact } from "./tg";
import { Btn, Card, Choice, ColorDot, Field, Plate, Sheet, Stepper, Toggle } from "./ui";

export const patchMe = async (b: Partial<Record<"name" | "role" | "alphabet" | "notify" | "botOk", unknown>>) => {
  const me = await run(() => call<Me>("PATCH", "/me", b, 2));
  if (me) set({ me });
  return !!me;
};

export function CarForm({ onDone }: { onDone: () => void }) {
  const v = S.me?.vehicle;
  const [type, setType] = useState<(typeof CAR_TYPES)[number]>((v?.type as "sedan") ?? "sedan");
  const [brand, setBrand] = useState(v?.brand ?? ""), [own, setOwn] = useState(!!v && !BRANDS[v.type as "sedan"]?.includes(v.brand));
  const [color, setColor] = useState(v?.color ?? ""), [plate, setPlate] = useState(v ? showPlate(v.plate) : "");
  const [seats, setSeats] = useState(v?.seats ?? DEFAULT_SEATS.sedan), [busy, setBusy] = useState(false);
  const ok = normPlate(plate);
  const save = async () => {
    if (!brand.trim() || !color) return toast(err("bad"));
    if (!ok) return toast(err("plate"));
    setBusy(true);
    const me = await run(() => call<Me>("PUT", "/vehicle", { type, brand, color, plate: ok, seats } satisfies Vehicle, 2));
    setBusy(false);
    if (me) { haptic("ok"); set({ me }); onDone(); }
  };
  return (
    <div class="flex flex-col gap-4 pb-3">
      <Choice label={t("car_type")} value={type} options={CAR_TYPES.map((x) => [x, t(`t_${x}` as AppKey)])} onPick={(x) => { setType(x); setBrand(""); setOwn(false); setSeats(DEFAULT_SEATS[x]); }} />
      <Field label={t("car_brand")}>
        <select class="field" value={own ? "*" : brand} onChange={(e) => { const x = e.currentTarget.value; setOwn(x === "*"); setBrand(x === "*" ? "" : x); }}>
          <option value="" disabled>…</option>{BRANDS[type].map((b) => <option value={b}>{b}</option>)}<option value="*">{t("other")}</option>
        </select>
      </Field>
      {own && <Field label={t("car_brand_ph")}><input class="field" maxLength={30} value={brand} onInput={(e) => setBrand(e.currentTarget.value)} /></Field>}
      <fieldset><legend class="mb-1.5 text-sm font-medium text-dim">{t("car_color")}</legend>
        <div class="flex flex-wrap gap-2">{COLORS.map((c) => <button type="button" aria-pressed={c === color} onClick={() => setColor(c)} class={`flex min-h-11 items-center gap-2 rounded-xl border bg-card px-3 ${c === color ? "border-ink font-semibold" : "border-line"}`}><ColorDot c={c} />{t(`c_${c}` as AppKey)}</button>)}</div>
      </fieldset>
      <Field label={t("car_plate")}><input class="field nums uppercase" autoCapitalize="characters" autoComplete="off" spellcheck={false} maxLength={14} placeholder="95 A 123 BC" value={plate} onInput={(e) => setPlate(e.currentTarget.value.toUpperCase())} /></Field>
      <Card><Stepper label={t("car_seats")} value={seats} max={LIMITS.maxSeats} onSet={setSeats} /></Card>
      <Btn busy={busy} onClick={save}>{t("save")}</Btn>
    </div>
  );
}

/** Raqam ilovaga emas, botga keladi. Ilova faqat "ulashildi" javobini oladi va kelishini kutadi. */
export function PhoneStep({ onDone }: { onDone: () => void }) {
  const [st, setSt] = useState<"idle" | "wait" | "late" | "no">("idle"), alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const start = async () => {
    const before = S.me?.phone ?? null;
    if (!(await shareContact())) return setSt("no");
    setSt("wait");
    for (const s of [1, 2, 3, 5, 8]) {
      await new Promise((r) => setTimeout(r, s * 1000));
      if (!alive.current) return;
      const me = await call<Me>("GET", "/me").catch(() => null);
      if (me?.phone && (me.phone !== before || s >= 3)) { haptic("ok"); set({ me }); return onDone(); }
    }
    setSt("late");
  };
  return (
    <div class="flex flex-col gap-4 pb-3">
      <p>{t("reg_phone_d")}</p>
      <Card class="flex flex-col gap-2 text-sm"><p>{t(S.me?.role === "driver" ? "consent_d" : "consent_p")}</p><p>{t("consent_x")}</p></Card>
      {st === "wait" && <p role="status" class="font-medium">{t("waiting")}. {t("waiting_d")}</p>}
      {st === "late" && <p role="alert" class="font-medium text-danger">{t("phone_late")}</p>}
      {st === "no" && <p role="alert" class="font-medium text-danger">{t("phone_denied")}</p>}
      <Btn busy={st === "wait"} onClick={start}>{t(st === "late" || st === "no" ? "retry" : st === "wait" ? "waiting" : "share")}</Btn>
    </div>
  );
}

const ALPHA: [Alphabet, string][] = [["lat", "Latınsha"], ["cyr", "Кириллше"]];

export function Register({ onDone }: { onDone: () => void }) {
  const { me } = useStore();
  const [busy, setBusy] = useState(false);
  const save = async (b: Parameters<typeof patchMe>[0]) => { setBusy(true); await patchMe(b); setBusy(false); };
  const step = !me?.alphabet ? 1 : !me.role ? 2 : !me.phone ? 3 : me.role === "driver" && !me.vehicle ? 4 : 5;
  const finish = async (ask: boolean) => { if (ask && (await allowWrite())) await patchMe({ botOk: true }); onDone(); };
  const skip = step === 5 && me?.botOk; // raqam ulashilganda bot bilan suhbat allaqachon ochilgan
  useEffect(() => { if (skip) onDone(); }, [skip]);
  if (skip) return null;
  const big = "flex min-h-20 w-full flex-col justify-center rounded-2xl bg-card px-5 py-3 text-left active:opacity-75 disabled:opacity-50";
  const total = me?.role === "passenger" ? 3 : 4;
  return (
    <main class="mx-auto flex min-h-dvh max-w-lg flex-col gap-5 px-4 pb-6 pt-8">
      {step < 5 && <div role="progressbar" aria-valuenow={step} aria-valuemax={total} class="flex gap-1.5">{Array.from({ length: total }, (_, i) => <span class={`h-1.5 flex-1 rounded-full ${i < step ? "bg-taxi" : "bg-line"}`} />)}</div>}
      <h1 class="text-3xl font-bold text-balance">{step === 1 ? "Álipbe / Әлипбе" : t(step === 2 ? "reg_role" : step === 3 ? "reg_phone" : step === 4 ? "reg_car" : "write_t")}</h1>
      {step === 1 && ALPHA.map(([a, s]) => <button type="button" disabled={busy} class={`${big} text-xl font-semibold`} onClick={() => save({ alphabet: a })}>{s}</button>)}
      {step === 2 && <>{(["passenger", "driver"] as const).map((r) => <button type="button" disabled={busy} class={big} onClick={() => save({ role: r })}><span class="text-xl font-semibold">{t(r)}</span><span class="text-dim">{t(`${r}_d`)}</span></button>)}<p class="text-sm text-dim">{t("reg_role_note")}</p></>}
      {step === 3 && <PhoneStep onDone={() => {}} />}
      {step === 4 && <CarForm onDone={() => {}} />}
      {step > 1 && step < 5 && <Btn kind="plain" disabled={busy} onClick={() => save(step === 2 ? { alphabet: null } : { role: null })}>{t("back")}</Btn>}
      {step === 5 && <><p>{t("write_d")}</p><Btn onClick={() => finish(true)}>{t("write_b")}</Btn><Btn kind="plain" onClick={() => finish(false)}>{t("write_skip")}</Btn></>}
    </main>
  );
}

export function Profile() {
  const { me, admin, mine } = useStore();
  const [name, setName] = useState(me!.name), [sheet, setSheet] = useState<"car" | "phone" | null>(null);
  const role = async (r: Role) => {
    if (r === me!.role || (mine.length && !(await ask(t("role_q"))))) return;
    // Mashina ma'lumoti yo'q haydovchidan ro'yxatdan o'tishning 4-qadami so'raladi
    if (await patchMe({ role: r })) { set({ mine: [], tab: r === "driver" ? "pass" : "taxi" }); if (r === "passenger" || S.me?.vehicle) restartLive(); else stopLive(); }
  };
  return (
    <div class="flex flex-col gap-4">
      <h1 class="px-1 text-2xl font-bold">{t("nav_me")}</h1>
      <Card class="flex flex-col gap-4">
        <Field label={t("name")}><input class="field" maxLength={LIMITS.nameLen} value={name} onInput={(e) => setName(e.currentTarget.value)}
          onBlur={async () => { const n = name.trim(); if (!n) return setName(me!.name); if (n !== me!.name && (await patchMe({ name: n }))) toast(t("saved")); }} /></Field>
        <div class="flex items-center justify-between gap-3"><span><span class="block text-sm text-dim">{t("phone")}</span><span class="nums font-semibold">{showPhone(me!.phone ?? "")}</span></span><Btn kind="plain" onClick={() => setSheet("phone")}>{t("phone_new")}</Btn></div>
      </Card>
      <Card class="flex flex-col gap-3">
        <Choice label={t("role")} value={me!.role} options={[["passenger", t("passenger")], ["driver", t("driver")]]} onPick={role} />
        {me!.role === "driver" && me!.vehicle && <div class="flex items-center justify-between gap-3"><span class="flex flex-col items-start gap-1.5"><span class="flex items-center gap-2"><ColorDot c={me!.vehicle.color} />{me!.vehicle.brand}</span><Plate p={me!.vehicle.plate} /></span><Btn kind="plain" onClick={() => setSheet("car")}>{t("edit")}</Btn></div>}
      </Card>
      <Card class="flex flex-col gap-3">
        <Choice label={t("alphabet")} value={me!.alphabet} options={ALPHA} onPick={(a) => patchMe({ alphabet: a })} />
        <Toggle label={t("notify")} on={me!.notify && me!.botOk} onSet={async (on) => { if (on && !me!.botOk && !(await allowWrite())) return; await patchMe({ notify: on, ...(on ? { botOk: true } : {}) }); }} />
      </Card>
      {admin && <Btn kind="plain" onClick={() => go({ name: "admin" })}>{t("admin")}</Btn>}
      <Btn kind="danger" onClick={async () => {
        if (!(await ask(t("delete_q")))) return;
        if (!(await run(() => call("DELETE", "/me")))) return;
        stopLive(); toast(t("deleted"));
        set({ me: { ...me!, name: "", phone: null, role: null, alphabet: null, vehicle: null }, mine: [], last: null, savedAt: 0, filter: { fd: null, fs: null, td: null, ts: null, n: 1 }, view: { name: "list" } });
        forget();
      }}>{t("delete_me")}</Btn>
      {sheet && <Sheet title={t(sheet === "car" ? "car" : "phone_new")} onClose={() => setSheet(null)}>{sheet === "car" ? <CarForm onDone={() => { setSheet(null); toast(t("saved")); }} /> : <PhoneStep onDone={() => { setSheet(null); toast(t("saved")); }} />}</Sheet>}
    </div>
  );
}
