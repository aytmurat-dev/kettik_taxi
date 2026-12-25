import { utcDay } from "../shared/time";
import { adminIds, errMsg, errText, isLimitError, nowSec, sender, type Env } from "./env";
import { tg } from "./telegram";
import { alertAdmins } from "./users";

/** Bepul tarifning kunlik chegaralari (butun Cloudflare hisobi uchun) */
export const FREE = { req: 100_000, read: 5_000_000, write: 100_000, do: 100_000, dur: 13_000 } as const;
/** Bugun limitning 90% i ishlatilganmi (SQL sharti). `day`: UTC kun ifodasi */
export const tight = (day: string) => `EXISTS (SELECT 1 FROM settings WHERE key = 'usage' AND json_extract(value, '$.day') = ${day} AND json_extract(value, '$.pct') >= 90)`;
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

/** Soatiga bir marta: kunlik sarfni oladi, 70% va 90% da adminni ogohlantiradi */
export async function checkUsage(env: Env, now = nowSec()) {
  if (!env.CF_API_TOKEN || !env.CF_ACCOUNT_ID) return;
  const day = utcDay(now);
  const [w, d, o, t] = await Promise.allSettled([
    gql(env, "workersInvocationsAdaptive", "requests", day),
    gql(env, "d1AnalyticsAdaptiveGroups", "rowsRead rowsWritten", day),
    gql(env, "durableObjectsInvocationsAdaptiveGroups", "requests", day),
    gql(env, "durableObjectsPeriodicGroups", "duration", day), // GB-s; alohida: bu maydon olinmasa, qolgan statistika ishlayveradi
  ]);
  const errors = [w, d, o].flatMap((r) => (r.status === "rejected" ? [errMsg(r.reason)] : []));
  if (errors.length) { console.error(errors.join("; ")); await alertAdmins(env, `Kettik: limit statistikası alınbadı. ${errors[0].slice(0, 300).replace(/[<>&]/g, " ")}`, `usage-err:${day}`); }
  if (errors.length === 3) return;
  const u: Usage = { at: now, day };
  if (w.status === "fulfilled") u.req = w.value.requests ?? 0;
  if (d.status === "fulfilled") { u.read = d.value.rowsRead ?? 0; u.write = d.value.rowsWritten ?? 0; }
  if (o.status === "fulfilled") u.do = o.value.requests ?? 0;
  if (t.status === "fulfilled") u.dur = Math.round(t.value.duration ?? 0); else console.error(errText(t.reason));
  await saveUsage(env, u, now);
}

export async function saveUsage(env: Env, u: Usage, now: number) {
  const pct = maxPct(u, now), up = "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value";
  await env.DB.prepare(up).bind("usage", JSON.stringify({ ...u, pct })).run();
  if (pct >= 90) await alertAdmins(env, `🔴 Kettik: kúnlik limittiń ${pct}% jumsaldı. Bottıń eskertiwleri waqtınsha toqtatıldı. Limit tawsılsa, xızmet 05:00 ge shekem toqtaydı.`, `usage90:${u.day}`);
  else if (pct >= 70) await alertAdmins(env, `🟡 Kettik: kúnlik limittiń ${pct}% jumsaldı.`, `usage70:${u.day}`);
}

/**
 * Soatiga bir marta: Telegram xabarlarni bizga yetkazyaptimi. Natija `settings.bot` da turadi:
 * `at` eskirsa cron to'xtagan, `err` bo'lsa bot ishlamayapti (token bekor qilingan bo'lsa, Telegram orqali aytib bo'lmaydi).
 */
export async function checkBot(env: Env, now = nowSec()) {
  const r = await tg(env, "getWebhookInfo", {});
  const w = r.ok ? (r.result as unknown as { url?: string; pending_update_count?: number; last_error_date?: number; last_error_message?: string }) : null;
  const err = !r.ok ? `Telegram ${r.code} ${r.description}`
    : w?.url !== `${env.APP_URL}/bot/webhook` ? "webhook basqa mánzilde"
    // Kutayotgani bo'lmasa, xato bir lahzalik bo'lgan: Telegram qayta yuborib, xabar yetib kelgan
    : (w.last_error_date ?? 0) > now - 3600 && w.pending_update_count ? `${w.last_error_message}, kútip turǵan xabarlar: ${w.pending_update_count}` : null;
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('bot', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(JSON.stringify({ at: now, err })).run();
  // Telegram bir lahza javob bermagani xato emas
  if (err && !(!r.ok && (r.code === 0 || r.code >= 500))) await alertAdmins(env, `⚠️ Kettik (${env.ENVIRONMENT}): botqa xabarlar kelmey atır. ${plain(err)}`, `bot:${utcDay(now)}`);
}

// ---------- Xatolar ----------

const plain = (s: string) => s.slice(0, 500).replace(/[<>&]/g, " ");

/** Qayta urinish foyda bermaydigan xato: kod yoki so'rov noto'g'ri. Baza uzilishi va limit bunga kirmaydi */
export const isBroken = (e: unknown) =>
  e instanceof Error && !isLimitError(e) && (/^(Type|Range|Reference|Syntax)Error$/.test(e.name) || /SQLITE_(ERROR|CONSTRAINT|MISMATCH)|D1_TYPE_ERROR/.test(e.message));

/**
 * Bir xil xato haqida adminga soatiga ko'pi bilan bir marta yoziladi. Navbat bazada turadi:
 * baza yiqilgan yoki limiti tugagan bo'lsa, xabar navbatsiz ketadi.
 */
export async function report(env: Env, where: string, e: unknown) {
  const text = errMsg(e), now = nowSec(), hour = Math.floor(now / 3600);
  console.error(where, errText(e));
  const direct = (key: string, stamp: string, msg: string) => sender(env).alert(adminIds(env), key, stamp, msg).catch((x) => console.error("alert", errText(x)));
  if (isLimitError(e)) return direct("limit", utcDay(now), `🔴 Kettik (${env.ENVIRONMENT}): kúnlik limit tawsıldı, xızmet 05:00 ge shekem toqtadı.\n${plain(text)}`);
  const msg = `⚠️ Kettik (${env.ENVIRONMENT}): ${where}\n${plain(text)}`;
  await alertAdmins(env, msg, `err:${where}:${text.slice(0, 60)}:${hour}`).catch(() => direct("err", String(hour), msg));
}
