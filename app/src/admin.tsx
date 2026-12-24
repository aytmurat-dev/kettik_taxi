import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { LIMITS, showPhone, showPlate } from "../../shared/rules";
import { ADMIN, tr, type AdminKey, type AppKey } from "../../shared/texts";
import { dateOf, timeOf } from "../../shared/time";
import { toCyr } from "../../shared/translit";
import type { MyPost } from "../../shared/types";
import { alpha, call, dName, go, price, run, sName, t, toast, when } from "./store";
import { ask } from "./tg";
import { Btn, Card, Choice, Field, Icon, Sheet, useBack } from "./ui";

const a = (k: AdminKey, v?: Record<string, string | number>) => tr(ADMIN[k], alpha(), v);
const TABS = ["stats", "places", "posts", "reports", "users", "groups", "settings", "log"] as const;
type Tab = (typeof TABS)[number];
const stamp = (s: number) => `${dateOf(s).slice(5).split("-").reverse().join(".")} ${timeOf(s)}`;

function useLoad<T>(path: string): [T | null, () => Promise<void>] {
  const [d, setD] = useState<T | null>(null);
  const load = async () => { const r = await run(() => call<T>("GET", `/admin${path}`)); if (r) setD(r); };
  useEffect(() => { void load(); }, [path]);
  return [d, load];
}
const Rows = ({ list, children }: { list: unknown[] | null; children: ComponentChildren }) =>
  !list ? <p class="py-8 text-center text-dim">{t("loading")}</p> : list.length ? <>{children}</> : <p class="py-8 text-center text-dim">{a("a_none")}</p>;
const small = "grid size-11 shrink-0 place-items-center rounded-lg text-dim active:bg-line disabled:opacity-30";

// ---------- Ko'rsatkichlar ----------
interface Stats { today: number; filled: number; drivers: number; users: number; reports: number; pending: number; bot: number; paused: number; pct: number; usage: ({ at: number } & Record<string, number>) | null; free: Record<string, number> }
function StatsView() {
  const [s] = useLoad<Stats>("/stats");
  if (!s) return <Rows list={null}>{null}</Rows>;
  const bar = (label: string, n: number | undefined, max: number) => {
    const p = n === undefined ? 0 : Math.round((n / max) * 100);
    return <div><div class="flex justify-between gap-3"><span>{label}</span><span class="nums font-semibold">{n === undefined ? "?" : `${p}%`}</span></div><div class="mt-1 h-2 overflow-hidden rounded-full bg-line"><div class={`h-full rounded-full ${p >= 90 ? "bg-danger" : p >= 70 ? "bg-taxi" : "bg-ok"}`} style={{ width: `${Math.min(100, p)}%` }} /></div></div>;
  };
  return <>
    <Card class="divide-y divide-line py-1!">{([["a_today", s.today], ["a_full", s.filled], ["a_drivers", s.drivers], ["a_all_users", s.users], ["a_reports", s.reports]] as const).map(([k, n]) => <p class="flex justify-between gap-3 py-2.5"><span>{a(k)}</span><b class="nums">{n}</b></p>)}</Card>
    <Card class="flex flex-col gap-3">
      <h2 class="font-semibold">{a("a_usage")}</h2>
      {s.usage ? <>{bar(a("a_u_req"), s.usage.req, s.free.req)}{bar(a("a_u_read"), s.usage.read, s.free.read)}{bar(a("a_u_write"), s.usage.write, s.free.write)}{bar(a("a_u_do"), s.usage.do, s.free.do)}</> : <p class="text-dim">{a("a_u_none")}</p>}
      {bar(a("a_u_bot"), s.bot, LIMITS.botPerDay)}
      {!!s.paused && <p class="font-medium text-danger">{a("a_paused")}</p>}
      {s.usage && <p class="text-sm text-dim">{a("a_at", { t: timeOf(s.usage.at) })}</p>}
    </Card>
  </>;
}

// ---------- Orinlar ----------
interface Place { id: number; lat: string; cyr: string }
interface PlacesData { districts: (Place & { enabled: number })[]; stops: (Place & { districtId: number; hidden: number })[]; open: Record<string, number>; pct: number }
function PlaceEdit({ p, onSave, onClose }: { p: Place | null; onSave: (b: { lat: string; cyr: string }) => Promise<void>; onClose: () => void }) {
  const [lat, setLat] = useState(p?.lat ?? ""), [cyr, setCyr] = useState(p?.cyr ?? ""), [own, setOwn] = useState(!!p), [busy, setBusy] = useState(false);
  return <Sheet title={p ? p.lat : a("a_add_stop")} onClose={onClose}><div class="flex flex-col gap-3 pb-3">
    <Field label={a("a_lat")}><input class="field" maxLength={40} value={lat} onInput={(e) => { const v = e.currentTarget.value; setLat(v); if (!own) setCyr(toCyr(v)); }} /></Field>
    <Field label={a("a_cyr")}><input class="field" maxLength={40} value={cyr} onInput={(e) => { setOwn(true); setCyr(e.currentTarget.value); }} /></Field>
    <Btn busy={busy} disabled={!lat.trim() || !cyr.trim()} onClick={async () => { setBusy(true); await onSave({ lat, cyr }); setBusy(false); }}>{t("save")}</Btn>
  </div></Sheet>;
}
function PlacesView() {
  const [d, load] = useLoad<PlacesData>("/places");
  const [open, setOpen] = useState<number | null>(null), [edit, setEdit] = useState<{ path: string; method: string; p: Place | null; extra?: object } | null>(null);
  if (!d) return <Rows list={null}>{null}</Rows>;
  const send = async (method: string, path: string, body: object) => { if (await run(() => call(method, `/admin${path}`, body))) await load(); };
  const move = (kind: "districts" | "stops", list: Place[], i: number, by: number) => {
    const ids = list.map((x) => x.id); [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    return send("PUT", `/${kind}/order`, { ids });
  };
  const arrows = (kind: "districts" | "stops", list: Place[], i: number) => <>
    <button type="button" class={small} aria-label={a("a_up")} disabled={!i} onClick={() => move(kind, list, i, -1)}><Icon n="up" /></button>
    <button type="button" class={small} aria-label={a("a_down")} disabled={i === list.length - 1} onClick={() => move(kind, list, i, 1)}><Icon n="down" /></button></>;
  const hideAsk = async (n: number) => !n || (await ask(a("a_stop_busy", { n })));
  const link = "min-h-11 px-2 font-medium text-link";
  return <>
    {d.districts.map((x, i) => {
      const st = d.stops.filter((s) => s.districtId === x.id), busy = st.reduce((n, s) => n + (d.open[s.id] ?? 0), 0);
      return <Card class="p-0!" key={x.id}>
        <div class="flex items-center gap-1 pl-4 pr-1">
          <button type="button" class="min-h-14 min-w-0 flex-1 text-left" aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}><span class={`block font-semibold ${x.enabled ? "" : "text-dim"}`}>{x.lat} / {x.cyr}</span><span class="text-sm text-dim">{x.enabled ? st.filter((s) => !s.hidden).map((s) => s.lat).join(", ") || a("a_need_stops") : a("a_hidden")}</span></button>
          {arrows("districts", d.districts, i)}
        </div>
        {open === x.id && <div class="border-t border-line px-4 pb-3">
          {st.map((s, j) => <div class="flex flex-wrap items-center justify-end gap-x-1 border-b border-line pt-2" key={s.id}>
            <span class={`basis-full font-medium ${s.hidden ? "text-dim line-through" : ""}`}>{s.lat} / {s.cyr}</span>
            <button type="button" class={link} onClick={() => setEdit({ method: "PATCH", path: `/stops/${s.id}`, p: s })}>{t("edit")}</button>
            <button type="button" class={link} onClick={async () => { if (s.hidden || (await hideAsk(d.open[s.id] ?? 0))) await send("PATCH", `/stops/${s.id}`, { hidden: !s.hidden }); }}>{a(s.hidden ? "a_on" : "a_off")}</button>
            {arrows("stops", st, j)}
          </div>)}
          <div class="flex flex-wrap gap-x-3 pt-1">
            <button type="button" class={link} onClick={() => setEdit({ method: "POST", path: "/stops", p: null, extra: { district: x.id } })}>{a("a_add_stop")}</button>
            <button type="button" class={link} onClick={() => setEdit({ method: "PATCH", path: `/districts/${x.id}`, p: x })}>{t("edit")}</button>
            <button type="button" class={link} onClick={async () => {
              if (x.enabled ? !(await hideAsk(busy)) : d.pct > 50 && !(await ask(a("a_usage_warn", { n: d.pct })))) return;
              if (!x.enabled && !st.some((s) => !s.hidden)) return toast(a("a_need_stops"));
              await send("PATCH", `/districts/${x.id}`, { enabled: !x.enabled });
            }}>{a(x.enabled ? "a_off" : "a_on")}</button>
          </div>
        </div>}
      </Card>;
    })}
    {edit && <PlaceEdit p={edit.p} onClose={() => setEdit(null)} onSave={async (b) => { await send(edit.method, edit.path, { ...b, ...edit.extra }); setEdit(null); }} />}
  </>;
}

// ---------- E'lonlar, shikoyatlar, odamlar ----------
const block = async (id: number, on: boolean) => (!on || (await ask(a("a_block_q")))) && !!(await run(() => call("POST", `/admin/users/${id}/block`, { on })));
const BlockBtn = ({ id, blocked, after }: { id: number; blocked: boolean; after: () => void }) =>
  <Btn kind={blocked ? "plain" : "danger"} onClick={async () => { if (await block(id, !blocked)) after(); }}>{a(blocked ? "a_unblock" : "a_block")}</Btn>;

function PostsView() {
  const [l, load] = useLoad<(MyPost & { owner: number })[]>("/posts");
  return <Rows list={l}>{l?.map((p) => <Card class="flex items-center justify-between gap-3" key={p.id}>
    <div class="min-w-0"><p class="font-semibold">{sName(p.fs)} → {sName(p.ts)}</p><p class="text-sm text-dim">{dName(p.fd)} → {dName(p.td)}</p><p>{p.name}, {when(p)}, {p.kind === "pass" ? t("people_n", { n: p.people }) : `${t("seats_n", { n: p.free })}, ${price(p.price)}`}</p>{p.car && <p class="nums text-sm">{p.car.brand}, {showPlate(p.car.plate)}</p>}{p.note && <p class="text-sm wrap-break-word">{p.note}</p>}</div>
    <BlockBtn id={p.owner} blocked={false} after={load} />
  </Card>)}</Rows>;
}
interface Rep { post: number; reason: string; at: number; reporter: number; owner: number; name: string; phone: string | null; plate: string | null; blocked: number; total: number }
function ReportsView() {
  const [l, load] = useLoad<Rep[]>("/reports");
  return <Rows list={l}>{l?.map((r) => <Card class="flex flex-col gap-3" key={`${r.post}-${r.reporter}`}>
    <div><p class="font-semibold">{t(`r_${r.reason}` as AppKey)}</p><p class="nums">{r.name} {r.phone && showPhone(r.phone)} {r.plate && showPlate(r.plate)}</p><p class="text-sm text-dim">{stamp(r.at)}, {a("a_rep_n", { n: r.total })}</p></div>
    <div class="grid grid-cols-2 gap-3"><BlockBtn id={r.owner} blocked={!!r.blocked} after={load} /><Btn kind="plain" onClick={async () => { if (await run(() => call("POST", "/admin/reports/done", { post: r.post, reporter: r.reporter }))) await load(); }}>{a("a_done")}</Btn></div>
  </Card>)}</Rows>;
}
interface U { id: number; name: string; phone: string | null; role: string; plate: string | null; brand: string | null; blocked: boolean; open: number; reports: number }
function UsersView() {
  const [q, setQ] = useState(""), [l, setL] = useState<U[] | null>(null);
  const find = async () => { const r = await run(() => call<U[]>("GET", `/admin/users?q=${encodeURIComponent(q)}`)); if (r) setL(r); };
  return <>
    <form class="flex gap-2" onSubmit={(e) => { e.preventDefault(); void find(); }}><input class="field" aria-label={a("a_find")} placeholder={a("a_find")} value={q} onInput={(e) => setQ(e.currentTarget.value)} /><Btn type="submit">{a("a_search")}</Btn></form>
    {l && <Rows list={l}>{l.map((u) => <Card class="flex items-center justify-between gap-3" key={u.id}>
      <div><p class="font-semibold">{u.name} {u.blocked && <span class="text-danger">{a("a_blocked")}</span>}</p><p class="nums">{u.phone && showPhone(u.phone)}</p>{u.plate && <p class="nums">{u.brand}, {showPlate(u.plate)}</p>}<p class="text-sm text-dim">ID {u.id}, {a("a_open_n", { n: u.open })}, {a("a_rep_n", { n: u.reports })}</p></div>
      <BlockBtn id={u.id} blocked={u.blocked} after={find} />
    </Card>)}</Rows>}
  </>;
}

// ---------- Guruhlar ----------
interface G { chatId: number; title: string; status: "pending" | "active" | "off" | "removed"; alphabet: "lat" | "cyr"; routes: { from: number; to: number }[] }
function GroupsView() {
  const [l, load] = useLoad<G[]>("/groups"), [d] = useLoad<PlacesData>("/places");
  const send = async (m: string, p: string, b: object) => { if (await run(() => call(m, `/admin/groups/${p}`, b))) await load(); };
  const on = d?.districts.filter((x) => x.enabled) ?? [];
  return <Rows list={l}>{l?.map((g) => <Card class="flex flex-col gap-3" key={g.chatId}>
    <div class="flex items-center justify-between gap-3"><div><p class="font-semibold wrap-break-word">{g.title}</p><p class={`text-sm ${g.status === "pending" ? "font-medium text-danger" : "text-dim"}`}>{a(`a_g_${g.status}`)}</p></div>
      {g.status !== "removed" && <Btn kind={g.status === "active" ? "danger" : "main"} onClick={() => send("PATCH", String(g.chatId), { status: g.status === "active" ? "off" : "active" })}>{a(g.status === "active" ? "a_off" : "a_on")}</Btn>}</div>
    {g.status !== "removed" && <>
      <Choice label={t("alphabet")} value={g.alphabet} options={[["lat", "Latınsha"], ["cyr", "Кириллше"]]} onPick={(v) => send("PATCH", String(g.chatId), { alphabet: v })} />
      {g.routes.map((x) => <div class="flex items-center justify-between border-b border-line"><span>{dName(x.from)} → {dName(x.to)}</span><button type="button" class={small} aria-label={a("a_off")} onClick={() => send("POST", `${g.chatId}/routes`, { ...x, on: false })}><Icon n="x" /></button></div>)}
      <RouteAdd on={on} add={(r) => send("POST", `${g.chatId}/routes`, r)} />
    </>}
  </Card>)}</Rows>;
}

// Har guruh kartasining o'z tanlovi bo'ladi
function RouteAdd({ on, add }: { on: Place[]; add: (r: { from: number; to: number; both: boolean }) => void }) {
  const [r, setR] = useState({ from: 0, to: 0, both: true });
  const sel = (k: "from" | "to") => <select class="field" aria-label={t(k)} value={r[k]} onChange={(e) => setR({ ...r, [k]: Number(e.currentTarget.value) })}><option value={0} disabled>{t(k)}</option>{on.map((x) => <option value={x.id}>{dName(x.id)}</option>)}</select>;
  return <>
    <div class="grid grid-cols-2 gap-2">{sel("from")}{sel("to")}</div>
    <label class="flex min-h-11 items-center gap-3"><input type="checkbox" class="size-5" checked={r.both} onChange={(e) => setR({ ...r, both: e.currentTarget.checked })} />{a("a_both")}</label>
    <Btn kind="plain" disabled={!r.from || !r.to} onClick={() => add(r)}>{a("a_add_route")}</Btn>
  </>;
}

// ---------- Sozlamalar, jurnal ----------
function SettingsView() {
  const [s] = useLoad<{ duration: number; warn: number }>("/settings");
  const [v, setV] = useState<{ duration: string; warn: string } | null>(null);
  if (!s) return <Rows list={null}>{null}</Rows>;
  const cur = v ?? { duration: String(s.duration), warn: String(s.warn) };
  const inp = (k: "duration" | "warn", l: string) => <Field label={l}><input class="field nums" inputMode="numeric" value={cur[k]} onInput={(e) => setV({ ...cur, [k]: e.currentTarget.value.replace(/\D/g, "") })} /></Field>;
  return <Card class="flex flex-col gap-4">{inp("duration", a("a_dur"))}{inp("warn", a("a_warn"))}<Btn onClick={async () => { if (await run(() => call("PUT", "/admin/settings", { duration: Number(cur.duration), warn: Number(cur.warn) }))) toast(t("saved")); }}>{t("save")}</Btn></Card>;
}
function LogView() {
  const [l] = useLoad<{ id: number; adminId: number; action: string; detail: string; createdAt: number }[]>("/log");
  return <Rows list={l}><Card class="divide-y divide-line py-1!">{l?.map((x) => <p class="py-2 wrap-break-word" key={x.id}><b>{x.action}</b> {x.detail}<span class="nums block text-sm text-dim">{stamp(x.createdAt)}, ID {x.adminId}</span></p>)}</Card></Rows>;
}

const VIEWS: Record<Tab, () => preact.JSX.Element> = { stats: StatsView, places: PlacesView, posts: PostsView, reports: ReportsView, users: UsersView, groups: GroupsView, settings: SettingsView, log: LogView };
export function Admin() {
  const [tab, setTab] = useState<Tab>("stats");
  useBack(() => go({ name: "me" }));
  const V = VIEWS[tab];
  return <div class="flex flex-col gap-3">
    <h1 class="px-1 text-2xl font-bold">{t("admin")}</h1>
    <div role="tablist" class="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1">{TABS.map((k) => <button type="button" role="tab" aria-selected={k === tab} onClick={() => setTab(k)} class={`min-h-11 shrink-0 rounded-full px-4 ${k === tab ? "bg-taxi font-semibold text-tar" : "bg-card"}`}>{a(`a_${k}`)}</button>)}</div>
    <V />
  </div>;
}
