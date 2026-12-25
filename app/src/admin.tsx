import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { LIMITS, normPlate, showPhone } from "../../shared/rules";
import { ADMIN, tr, type AdminKey, type AppKey } from "../../shared/texts";
import { DAY, dateOf, timeOf } from "../../shared/time";
import { toCyr } from "../../shared/translit";
import type { MyPost } from "../../shared/types";
import { alphaOptions } from "./profile";
import { alpha, call, dName, go, now, price, run, t, toast, when } from "./store";
import { ask } from "./tg";
import { Btn, Card, Check, Choice, Confirm, Field, Head, Icon, Loader, Page, Plate, RouteRows, Sheet, Square, Stepper, Switch } from "./ui";

const a = (k: AdminKey, v?: Record<string, string | number>) => tr(ADMIN[k], alpha(), v);
const day = (s: number) => dateOf(s).slice(5).split("-").reverse().join(".");
const stamp = (s: number) => (dateOf(s) === dateOf(now()) ? "" : `${day(s)} `) + timeOf(s);

function useLoad<T>(path: string): [T | null, () => Promise<void>] {
  const [d, setD] = useState<T | null>(null);
  const load = async () => { const r = await run(() => call<T>("GET", `/admin${path}`)); if (r) setD(r); };
  useEffect(() => { void load(); }, [path]);
  return [d, load];
}
const Rows = ({ list, none = "a_none", children }: { list: unknown[] | null; none?: AdminKey; children?: ComponentChildren }) =>
  !list ? <p role="status" aria-label={t("loading")} class="a-late grid place-items-center py-10"><Loader class="size-9" /></p> : list.length ? <>{children}</> : <p class="py-10 text-center text-[17px] text-dim">{a(none)}</p>;
const low = "min-h-[52px]! text-base!";

// ---------- Bosh sahifa ----------
const GLYPH = {
  groups: "M4 5h16v11H11l-5 4v-4H4z", users: "M9 12a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20c.5-3.500 3-5 6.500-5s6 1.500 6.500 5M16 5.300a3.500 3.500 0 0 1 0 6.400M18 15.500c2 .7 3.200 2.200 3.500 4.500",
  places: "M12 21c4.500-4.600 7-8 7-11a7 7 0 1 0-14 0c0 3 2.500 6.400 7 11ZM12 12.300a2.300 2.300 0 1 0 0-4.600 2.300 2.300 0 0 0 0 4.600Z", settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5ZM9 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z",
  log: "M6 3h12v18H6zM9 8h6M9 12h6M9 16h3", reports: "M6 21V4h11l-2 4 2 4H6", posts: "M4 6h16M4 12h16M4 18h10", find: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16.200 16.200 21 21",
};
const Glyph = ({ n }: { n: keyof typeof GLYPH }) => <svg viewBox="0 0 24 24" class="size-6 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={GLYPH[n]} /></svg>;
const MENU = ["reports", "groups", "posts", "users", "places", "settings", "log"] as const;
type Tab = (typeof MENU)[number];
interface Stats { today: number; filled: number; drivers: number; users: number; reports: number; pending: number; bot: number; pct: number; usage: ({ at: number } & Record<string, number>) | null; free: Record<string, number> }

function Home({ onOpen }: { onOpen: (k: Tab) => void }) {
  const [s] = useLoad<Stats>("/stats");
  const bar = (label: string, n: number, max: number) => {
    const p = Math.round((n / max) * 100);
    return <div><div class="flex justify-between gap-3"><span>{label}</span><b class="nums">{p}%</b></div><div role="progressbar" aria-label={label} aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} class="mt-[5px] h-2.5 overflow-hidden rounded bg-track"><div class={`h-full rounded ${p >= 90 ? "bg-red" : p >= 70 ? "bg-taxi" : "bg-ink"}`} style={{ width: `${Math.min(100, p)}%` }} /></div></div>;
  };
  const badge: Partial<Record<Tab, number>> = { reports: s?.reports, groups: s?.pending };
  return <>
    <div class="grid grid-cols-2 gap-2.5">{([["a_today", s?.today], ["a_full", s?.filled], ["a_drivers", s?.drivers], ["a_users", s?.users]] as const).map(([k, n]) => <div class="rounded-[20px] bg-card px-4 pt-3 pb-[13px]"><div class="nums text-[32px] font-black leading-[1.1]">{n ?? "…"}</div><div class="text-[15px] leading-tight text-dim wrap-break-word">{a(k)}</div></div>)}</div>
    <div class="overflow-hidden rounded-[20px] bg-card">{MENU.map((k) => (
      <button type="button" onClick={() => onOpen(k)} class="flex min-h-14 w-full items-center gap-3.5 border-line pr-3.5 pl-4 text-left text-[17px] font-bold not-first:border-t">
        <Glyph n={k} /><span class="flex-1">{a(`a_${k}`)}</span>{!!badge[k] && <span class="nums grid h-7 min-w-7 place-items-center rounded-[9px] bg-red px-2 text-[15px] font-black text-white">{badge[k]}</span>}<Icon n="next" class="size-5 text-dim" />
      </button>
    ))}</div>
    {s && <Card>
      <div class="flex flex-wrap items-baseline justify-between gap-x-3"><h2 class="text-lg font-black">{a("a_usage")}</h2>{s.usage && <span class="text-sm text-dim">{a("a_at", { t: timeOf(s.usage.at) })}</span>}</div>
      {s.usage ? (["req", "read", "write", "do"] as const).map((k) => bar(a(`a_u_${k}`), s.usage![k], s.free[k])) : <p class="text-dim">{a("a_u_none")}</p>}
      {bar(a("a_u_bot"), s.bot, LIMITS.botPerDay)}
    </Card>}
  </>;
}

// ---------- Rayonlar va bekatlar ----------
interface Place { id: number; lat: string; cyr: string }
interface PlacesData { districts: (Place & { enabled: number })[]; stops: (Place & { districtId: number; hidden: number })[]; open: Record<string, number>; pct: number }
interface Edit { title: string; path: string; method: string; p: Place | null; extra?: object }
function PlaceEdit({ e: x, onSave, onClose }: { e: Edit; onSave: (b: { lat: string; cyr: string }) => Promise<boolean>; onClose: () => void }) {
  const [lat, setLat] = useState(x.p?.lat ?? ""), [cyr, setCyr] = useState(x.p?.cyr ?? ""), [own, setOwn] = useState(!!x.p), [busy, setBusy] = useState(false);
  return <Sheet title={x.title} onClose={onClose}>{(close) => <>
    <Field label={a("a_lat")}><input class="field" maxLength={40} value={lat} onInput={(e) => { const v = e.currentTarget.value; setLat(v); if (!own) setCyr(toCyr(v)); }} /></Field>
    <Field label={a("a_cyr")}><input class="field" maxLength={40} value={cyr} onInput={(e) => { setOwn(true); setCyr(e.currentTarget.value); }} /></Field>
    {!x.p && <p class="mx-0.5 text-[15px] text-dim">{a("a_cyr_d")}</p>}
    <Btn busy={busy} disabled={!lat.trim() || !cyr.trim()} onClick={async () => { setBusy(true); const ok = await onSave({ lat, cyr }); setBusy(false); if (ok) close(); }}>{t("save")}</Btn>
  </>}</Sheet>;
}
function PlacesView() {
  const [d, load] = useLoad<PlacesData>("/places");
  const [open, setOpen] = useState<number | null>(null), [edit, setEdit] = useState<Edit | null>(null);
  if (!d) return <Rows list={null} />;
  const send = async (method: string, path: string, body: object) => { const ok = !!(await run(() => call(method, `/admin${path}`, body))); if (ok) await load(); return ok; };
  const up = (kind: "districts" | "stops", list: Place[], i: number) => {
    const ids = list.map((x) => x.id); [ids[i], ids[i - 1]] = [ids[i - 1], ids[i]];
    return <Square n="up" icon="size-[22px]" class="size-11 rounded-xl bg-track" aria-label={`${a("a_up")}: ${list[i].lat}`} disabled={!i} onClick={() => send("PUT", `/${kind}/order`, { ids })} />;
  };
  const pen = (p: Place, path: string) => <Square n="pen" icon="size-5" class="size-11 rounded-xl bg-track" aria-label={`${a("a_edit")}: ${p.lat}`} onClick={() => setEdit({ title: p.lat, method: "PATCH", path, p })} />;
  const busyOk = async (n: number) => !n || (await ask(a("a_stop_busy", { n })));
  return <>
    {d.districts.map((x, i) => {
      const st = d.stops.filter((s) => s.districtId === x.id), shown = st.filter((s) => !s.hidden), busy = st.reduce((n, s) => n + (d.open[s.id] ?? 0), 0);
      const flip = async () => {
        if (!x.enabled && !shown.length) { setOpen(x.id); return toast(a("a_need_stops"), true); }
        if (x.enabled ? await busyOk(busy) : d.pct <= 50 || (await ask(a("a_usage_warn", { n: d.pct })))) await send("PATCH", `/districts/${x.id}`, { enabled: !x.enabled });
      };
      return <section class="shrink-0 rounded-[20px] bg-card" key={x.id}>
        <div class="flex items-center gap-2 py-1 pr-2.5 pl-4">
          <button type="button" class="min-h-[60px] min-w-0 flex-1 text-left" aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}><span class={`block text-lg font-bold leading-[1.2] ${x.enabled ? "" : "text-dim"}`}>{x.lat}</span><span class="block text-sm text-dim">{x.enabled ? shown.map((s) => s.lat).join(", ") || a("a_need_stops") : a(shown.length ? "a_hidden" : "a_need_stops")}</span></button>
          <Switch on={!!x.enabled} label={x.lat} onSet={flip} />
        </div>
        {open === x.id && <div class="border-t border-line pr-2.5 pb-3 pl-4">
          <div class="flex min-h-[60px] items-center justify-end gap-2 border-b border-line"><span class="min-w-0 flex-1 text-sm text-dim">{x.cyr}</span>{up("districts", d.districts, i)}{pen(x, `/districts/${x.id}`)}</div>
          {st.map((s, j) => <div class="flex min-h-[60px] items-center gap-2 border-b border-line" key={s.id}>
            <span class={`min-w-0 flex-1 leading-tight wrap-break-word ${s.hidden ? "text-dim" : ""}`}><span class="block font-bold">{s.lat}</span><span class="block text-sm">{s.cyr}</span></span>
            {up("stops", st, j)}{pen(s, `/stops/${s.id}`)}
            <Switch on={!s.hidden} label={s.lat} onSet={async () => { if (s.hidden || (await busyOk(d.open[s.id] ?? 0))) await send("PATCH", `/stops/${s.id}`, { hidden: !s.hidden }); }} />
          </div>)}
          <div class="pt-3 pr-1.5"><Btn kind="plain" icon="ad" class={low} onClick={() => setEdit({ title: a("a_new_stop", { d: x.lat }), method: "POST", path: "/stops", p: null, extra: { district: x.id } })}>{a("a_add_stop")}</Btn></div>
        </div>}
      </section>;
    })}
    {edit && <PlaceEdit e={edit} onClose={() => setEdit(null)} onSave={(b) => send(edit.method, edit.path, { ...b, ...edit.extra })} />}
  </>;
}

// ---------- Shikoyatlar, e'lonlar, odamlar ----------
/** Bloklash tasdiqlanadi, blokdan chiqarish esa darhol */
function BlockBtn({ id, name, blocked, after }: { id: number; name: string; blocked?: boolean; after: () => void }) {
  const [q, setQ] = useState(false);
  const send = async (on: boolean) => { if (await run(() => call("POST", `/admin/users/${id}/block`, { on }))) { toast(a(on ? "a_block_ok" : "a_unblock_ok")); after(); } };
  return <>
    <Btn kind="plain" class={`${low} ${blocked ? "" : "text-danger!"}`} onClick={() => (blocked ? send(false) : setQ(true))}>{a(blocked ? "a_unblock" : "a_block")}</Btn>
    {q && <Confirm title={a("a_block_q", { u: name || `ID ${id}` })} text={a("a_block_d")} yes={a("a_block_yes")} onYes={() => send(true)} onClose={() => setQ(false)} />}
  </>;
}
const Who = ({ name, phone, plate }: { name: string; phone: string | null; plate: string | null }) => (
  <div class="flex items-center justify-between gap-2.5"><div class="min-w-0"><div class="text-lg font-black leading-[1.2] wrap-break-word">{name}</div>{phone && <a class="nums no-underline" href={`tel:${phone}`}>{showPhone(phone)}</a>}</div>{plate && <Plate p={plate} class="text-[15px]" />}</div>
);

interface Rep { post: number; reason: string; at: number; reporter: number; owner: number; name: string; phone: string | null; plate: string | null; blocked: number; total: number }
function ReportsView() {
  const [l, load] = useLoad<Rep[]>("/reports");
  return <Rows list={l} none="a_none_rep">{l?.map((r) => <Card key={`${r.post}-${r.reporter}`}>
    <div class="flex items-baseline justify-between gap-2.5"><h2 class="text-xl font-black text-danger">{t(`r_${r.reason}` as AppKey)}</h2><span class="nums text-[15px] text-dim">{stamp(r.at)}</span></div>
    <Who {...r} /><div class="text-[15px] text-dim">{a("a_rep_of", { n: r.total })}</div>
    <div class="grid grid-cols-2 gap-2.5"><BlockBtn id={r.owner} name={r.name} blocked={!!r.blocked} after={load} /><Btn icon="check" class={low} onClick={async () => { if (await run(() => call("POST", "/admin/reports/done", { post: r.post, reporter: r.reporter }))) await load(); }}>{a("a_done")}</Btn></div>
  </Card>)}</Rows>;
}
function PostsView() {
  const [l, load] = useLoad<(MyPost & { owner: number })[]>("/posts"), [kind, setKind] = useState<"taxi" | "pass">("taxi");
  const of = (k: "taxi" | "pass") => l?.filter((p) => (p.kind === "pass") === (k === "pass")) ?? null;
  return <>
    <Choice label={a("a_posts")} value={kind} onPick={setKind} options={[["taxi", `${t("taxis")} (${of("taxi")?.length ?? "…"})`], ["pass", `${t("passengers")} (${of("pass")?.length ?? "…"})`]]} />
    <Rows list={of(kind)}>{of(kind)?.map((p) => <Card key={p.id}>
      <div class="flex items-start justify-between gap-2.5"><div class="min-w-0"><h2 class="text-xl font-black leading-[1.15] wrap-break-word">{p.name}</h2><div class="mt-0.5 text-[15px] text-dim">{p.at === null ? timeOf(p.upd) : when(p)}</div></div>{p.car && <Plate p={p.car.plate} class="text-[15px]" />}</div>
      <RouteRows p={p} /><div class="font-bold wrap-break-word">{p.kind === "pass" ? [t("people_n", { n: p.people }), p.note].filter(Boolean).join(" · ") : `${t("seats_n", { n: p.free })} · ${price(p.price)}`}</div>
      <BlockBtn id={p.owner} name={p.name} after={load} />
    </Card>)}</Rows>
  </>;
}
interface U { id: number; name: string; phone: string | null; plate: string | null; blocked: boolean; open: number; reports: number }
function UsersView() {
  const [q, setQ] = useState(""), [l, setL] = useState<U[] | null>(null), [n, setN] = useState(0);
  const ok = q.replace(/\D/g, "").length >= 4 || !!normPlate(q);
  // Yozib bo'lishi kutiladi: har harfga so'rov ketmaydi, kechikkan eski javob esa tashlanadi
  useEffect(() => {
    if (!ok) return setL(null);
    let live = true;
    const i = setTimeout(async () => { const r = await run(() => call<U[]>("GET", `/admin/users?q=${encodeURIComponent(q)}`)); if (r && live) setL(r); }, 400);
    return () => { live = false; clearTimeout(i); };
  }, [q, n]);
  return <>
    <label class="flex min-h-14 items-center gap-3 rounded-2xl bg-card px-4 inset-ring-2 inset-ring-line"><span class="text-dim"><Glyph n="find" /></span><input type="search" aria-label={a("a_find")} placeholder={a("a_find")} class="h-[52px] min-w-0 flex-1 bg-transparent text-[17px] font-medium outline-none" value={q} onInput={(e) => setQ(e.currentTarget.value)} /></label>
    {ok && <Rows list={l} none="a_none_user">{l?.map((u) => <Card key={u.id}>
      <Who {...u} />
      <div class="flex items-center gap-2 text-[15px] text-dim"><span>{a("a_open_n", { n: u.open })} · {a("a_rep_n", { n: u.reports })} · ID {u.id}</span>{u.blocked && <span class="ml-auto rounded-lg bg-danger/12 px-2.5 py-[3px] font-bold text-danger">{a("a_blocked")}</span>}</div>
      <BlockBtn id={u.id} name={u.name} blocked={u.blocked} after={() => setN(n + 1)} />
    </Card>)}</Rows>}
  </>;
}

// ---------- Guruhlar ----------
interface G { chatId: number; title: string; status: "pending" | "active" | "off" | "removed"; alphabet: "lat" | "cyr"; routes: { from: number; to: number }[] }
const CHIP = { pending: "bg-taxi text-navy", active: "bg-ok/15 text-ok", off: "bg-track text-dim", removed: "bg-track text-dim" };
function GroupsView() {
  const [l, load] = useLoad<G[]>("/groups"), [d] = useLoad<PlacesData>("/places"), [add, setAdd] = useState<number | null>(null);
  const send = async (m: string, p: string, b: object) => { const ok = !!(await run(() => call(m, `/admin/groups/${p}`, b))); if (ok) await load(); return ok; };
  return <Rows list={l}>{l?.map((g) => {
    const id = String(g.chatId), status = (s: "active" | "off") => () => send("PATCH", id, { status: s });
    return <Card key={g.chatId}>
      <div class="flex items-start justify-between gap-2.5"><h2 class="min-w-0 text-[19px] font-black leading-[1.2] wrap-break-word">{g.title}</h2><span class={`shrink-0 rounded-lg px-2.5 py-1 text-sm font-bold ${CHIP[g.status]}`}>{a(`a_g_${g.status}`)}</span></div>
      {g.status === "pending" && <><p class="mx-0.5 text-[15px] leading-[1.35] text-dim text-pretty">{a("a_g_d")}</p><div class="grid grid-cols-2 gap-2.5"><Btn kind="plain" class={low} onClick={status("off")}>{a("a_g_no")}</Btn><Btn icon="check" class={low} onClick={status("active")}>{a("a_g_yes")}</Btn></div></>}
      {g.status === "off" && <Btn kind="plain" class={low} onClick={status("active")}>{a("a_g_on")}</Btn>}
      {g.status === "active" && <>
        <Choice label={t("alphabet")} value={g.alphabet} options={alphaOptions} onPick={(v) => send("PATCH", id, { alphabet: v })} />
        {!!g.routes.length && <ul>{g.routes.map((x) => <li class="flex min-h-12 items-center justify-between gap-2 border-t border-line"><span class="font-bold">{dName(x.from)} → {dName(x.to)}</span><Square n="x" icon="size-5" class="-mr-2.5 size-11 text-dim" aria-label={`${a("a_del")}: ${dName(x.from)} → ${dName(x.to)}`} onClick={() => send("POST", `${id}/routes`, { ...x, on: false })} /></li>)}</ul>}
        <Btn kind="plain" icon="ad" class={low} onClick={() => setAdd(g.chatId)}>{a("a_add_route")}</Btn>
        <Btn kind="danger" onClick={status("off")}>{a("a_g_stop")}</Btn>
        {add === g.chatId && <RouteSheet on={d?.districts.filter((x) => x.enabled) ?? []} add={(r) => send("POST", `${id}/routes`, r)} onClose={() => setAdd(null)} />}
      </>}
    </Card>;
  })}</Rows>;
}
function RouteSheet({ on, add, onClose }: { on: Place[]; add: (r: { from: number; to: number; both: boolean }) => Promise<boolean>; onClose: () => void }) {
  const [r, setR] = useState({ from: 0, to: 0, both: true }), [busy, setBusy] = useState(false);
  const sel = (k: "from" | "to") => <Field label={t(k)}><span class="relative"><select class="field" value={r[k]} onChange={(e) => setR({ ...r, [k]: Number(e.currentTarget.value) })}><option value={0} disabled>…</option>{on.map((x) => <option value={x.id}>{dName(x.id)}</option>)}</select><Icon n="down" class="pointer-events-none absolute top-[18px] right-3.5 size-5" /></span></Field>;
  return <Sheet title={a("a_add_route")} onClose={onClose}>{(close) => <>
    {sel("from")}{sel("to")}<Check on={r.both} label={a("a_both")} onSet={(both) => setR({ ...r, both })} />
    <Btn icon="ad" busy={busy} disabled={!r.from || !r.to} onClick={async () => { setBusy(true); const ok = await add(r); setBusy(false); if (ok) close(); }}>{a("a_g_on")}</Btn>
  </>}</Sheet>;
}

// ---------- Sozlamalar, jurnal ----------
function SettingsView() {
  const [s, load] = useLoad<{ duration: number; warn: number }>("/settings"), [v, setV] = useState<{ duration: number; warn: number } | null>(null), [busy, setBusy] = useState(false);
  if (!s) return <Rows list={null} />;
  const cur = v ?? s;
  const card = (k: "duration" | "warn", title: AdminKey, text: AdminKey, min: number, max: number, step: number, onSet: (n: number) => void) => (
    <Card><div><h2 class="text-lg font-black">{a(title)}</h2><p class="mt-1 leading-[1.35] text-dim">{a(text)}</p></div>
      <div class="flex items-center gap-2.5"><Stepper label={a(title)} value={cur[k]} min={min} max={max} step={step} onSet={onSet} size="size-[60px] rounded-2xl text-[30px]"><output aria-live="polite" class="nums flex-1 text-center text-[34px] font-black leading-none">{cur[k]} <span class="text-lg font-bold">{a("a_min")}</span></output></Stepper></div></Card>
  );
  return <>
    {card("duration", "a_dur", "a_dur_d", 30, 180, 10, (n) => setV({ duration: n, warn: Math.min(cur.warn, n - 5) }))}
    {card("warn", "a_warn", "a_warn_d", 5, cur.duration - 5, 5, (n) => setV({ ...cur, warn: n }))}
    <Btn busy={busy} disabled={cur.duration === s.duration && cur.warn === s.warn} onClick={async () => { setBusy(true); if (await run(() => call("PUT", "/admin/settings", cur))) { await load(); setV(null); toast(t("saved")); } setBusy(false); }}>{t("save")}</Btn>
  </>;
}
function LogView() {
  const [l] = useLoad<{ id: number; adminId: number; action: string; detail: string; createdAt: number }[]>("/log");
  const today = dateOf(now()), days = [...new Set(l?.map((x) => dateOf(x.createdAt)))];
  return <Rows list={l}>{days.map((k) => {
    const of = l!.filter((x) => dateOf(x.createdAt) === k);
    return <><h2 class="mx-0.5 mt-1.5 text-[15px] font-bold text-dim">{k === today ? t("today") : k === dateOf(now() - DAY) ? a("a_yesterday") : day(of[0].createdAt)}</h2>
      <ul class="rounded-[20px] bg-card px-4 py-1">{of.map((x) => (
        <li class="flex justify-between gap-3 border-line py-[11px] not-first:border-t" key={x.id}><span class="min-w-0"><span class="block font-bold leading-tight">{`a_l_${x.action}` in ADMIN ? a(`a_l_${x.action}` as AdminKey) : x.action}</span><span class="block text-[15px] text-dim wrap-break-word">{[x.detail, `ID ${x.adminId}`].filter(Boolean).join(" · ")}</span></span><span class="nums shrink-0 text-[15px] text-dim">{timeOf(x.createdAt)}</span></li>
      ))}</ul></>;
  })}</Rows>;
}

const VIEWS: Record<Tab, () => preact.JSX.Element> = { places: PlacesView, posts: PostsView, reports: ReportsView, users: UsersView, groups: GroupsView, settings: SettingsView, log: LogView };
export function Admin() {
  const [tab, setTab] = useState<Tab | null>(null), V = tab && VIEWS[tab];
  const open = (k: Tab | null) => { setTab(k); scrollTo(0, 0); };
  return <><Head key={tab ?? "home"} title={V ? a(`a_${tab!}`) : t("admin")} onBack={() => (V ? open(null) : go({ name: "me" }))} /><Page>{V ? <V /> : <Home onOpen={open} />}</Page></>;
}
