import { utcDay } from "../shared/time";
import { nowSec, type Env } from "./env";
import { alertAdmins } from "./users";

/** Bepul tarifning kunlik chegaralari (butun Cloudflare hisobi uchun) */
export const FREE = { req: 100_000, read: 5_000_000, write: 100_000, do: 100_000 } as const;
export type Usage = { at: number; day: string } & Partial<Record<keyof typeof FREE, number>>;
export const maxPct = (u: Usage | null, now: number) =>
  !u || u.day !== utcDay(now) ? 0 : Math.round(Math.max(0, ...(Object.keys(FREE) as (keyof typeof FREE)[]).map((k) => ((u[k] ?? 0) / FREE[k]) * 100)));

async function gql(env: Env, dataset: string, fields: string, day: string): Promise<Record<string, number>> {
  const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST", headers: { authorization: `Bearer ${env.CF_API_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({
      query: `query($a: String!, $d: Date!) { viewer { accounts(filter: { accountTag: $a }) { rows: ${dataset}(limit: 1000, filter: { date_geq: $d, date_leq: $d }) { sum { ${fields} } } } } }`,
      variables: { a: env.CF_ACCOUNT_ID, d: day },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await res.json()) as { data?: { viewer: { accounts: { rows: { sum: Record<string, number> }[] }[] } }; errors?: { message: string }[] | null };
  if (j.errors?.length || !j.data) throw new Error(`Cloudflare statistikasi (${dataset}): ${j.errors?.[0]?.message ?? res.status}`);
  const out: Record<string, number> = {};
  for (const r of j.data.viewer.accounts[0]?.rows ?? []) for (const [k, v] of Object.entries(r.sum)) out[k] = (out[k] ?? 0) + v;
  return out;
}

/** Soatiga bir marta: kunlik sarfni oladi, 70% va 90% da chora ko'radi */
export async function checkUsage(env: Env, now = nowSec()) {
  if (!env.CF_API_TOKEN || !env.CF_ACCOUNT_ID) return;
  const day = utcDay(now);
  const [w, d, o] = await Promise.allSettled([
    gql(env, "workersInvocationsAdaptive", "requests", day),
    gql(env, "d1AnalyticsAdaptiveGroups", "rowsRead rowsWritten", day),
    gql(env, "durableObjectsInvocationsAdaptiveGroups", "requests", day),
  ]);
  const errors = [w, d, o].flatMap((r) => (r.status === "rejected" ? [String(r.reason)] : []));
  if (errors.length) { console.error(errors.join("; ")); await alertAdmins(env, `Kettik: limit statistikası alınbadı. ${errors[0].slice(0, 300).replace(/[<>&]/g, " ")}`, `usage-err:${day}`); }
  if (errors.length === 3) return;
  const u: Usage = { at: now, day };
  if (w.status === "fulfilled") u.req = w.value.requests ?? 0;
  if (d.status === "fulfilled") { u.read = d.value.rowsRead ?? 0; u.write = d.value.rowsWritten ?? 0; }
  if (o.status === "fulfilled") u.do = o.value.requests ?? 0;
  await saveUsage(env, u, now);
}

export async function saveUsage(env: Env, u: Usage, now: number) {
  const pct = maxPct(u, now), up = "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value";
  const w = [env.DB.prepare(up).bind("usage", JSON.stringify(u))];
  // Kun almashsa pauza o'zi tugaydi: qiymat bugungi sana bilan solishtiriladi
  if (pct >= 90) w.push(env.DB.prepare(up).bind("match_paused", u.day));
  await env.DB.batch(w);
  if (pct >= 90) await alertAdmins(env, `🔴 Kettik: kúnlik limittiń ${pct}% jumsaldı. Mos daǵaza xabarları 05:00 ge shekem toqtatıldı.`, `usage90:${u.day}`);
  else if (pct >= 70) await alertAdmins(env, `🟡 Kettik: kúnlik limittiń ${pct}% jumsaldı.`, `usage70:${u.day}`);
}
