import { InlineKeyboard } from "grammy";
import { showPlate } from "../shared/rules";
import { APP, bt, placeName, priceText, tr, whenText, type AppKey } from "../shared/texts";
import { timeOf } from "../shared/time";
import type { Alphabet, District, Stop } from "../shared/types";
import type { Env } from "./env";
import type { Row } from "./posts";

export interface PlaceMap { d: Map<number, District>; s: Map<number, Stop> }
export async function loadPlaces(env: Env): Promise<PlaceMap> {
  const [d, s] = await env.DB.batch([
    env.DB.prepare("SELECT id, name_lat AS lat, name_cyr AS cyr FROM districts"),
    env.DB.prepare("SELECT id, name_lat AS lat, name_cyr AS cyr, district_id AS d FROM stops"),
  ]);
  return {
    d: new Map((d.results as unknown as District[]).map((x) => [x.id, x])),
    s: new Map((s.results as unknown as Stop[]).map((x) => [x.id, x])),
  };
}
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const when = (r: Row, a: Alphabet | null, now: number) =>
  whenText(r.depart_at, now, { now: bt(a, r.kind === "pass" ? "now_p" : "now"), today: bt(a, "today"), tomorrow: bt(a, "tomorrow") });
const route = (r: Row, a: Alphabet | null, m: PlaceMap) =>
  `<b>${esc(placeName(m.d.get(r.from_district), a))} → ${esc(placeName(m.d.get(r.to_district), a))}</b>\n📍 ${esc(placeName(m.s.get(r.from_stop), a))} → ${esc(placeName(m.s.get(r.to_stop), a))}`;

export function postText(r: Row, a: Alphabet | null, m: PlaceMap, now: number): string {
  const lines = [`${r.kind === "pass" ? "🙋" : "🚕"} ${route(r, a, m)}`, `🕐 ${when(r, a, now)}`];
  const closed = r.status === "closed" || r.expires_at <= now;
  if (r.kind === "pass") lines.push(`👥 ${bt(a, "people", { n: r.people })}`);
  else {
    if (!closed) lines.push(r.status === "full" ? `🔴 <b>${bt(a, "full")}</b>` : `💺 <b>${bt(a, "left_n", { n: r.seats_free })}</b>`);
    lines.push(`💰 ${priceText(r.price, a)}`);
    if (r.type) lines.push(`🚗 ${esc(r.brand)}, ${tr(APP[`c_${r.color}` as AppKey] ?? "", a)}, <code>${showPlate(r.plate)}</code>`);
  }
  if (closed) lines.push(`⚪️ <b>${bt(a, "closed")}</b>`);
  return lines.join("\n");
}

export const formUrl = (env: Env, how: "repeat" | "return", id: number) => `${env.APP_URL}/?go=${how}-${id}`;
export const deepLink = (env: Env, id: number) => `https://t.me/${env.BOT_USERNAME}?startapp=p${id}`;

/** Guruh posti: telefon raqami hech qachon yozilmaydi */
export function groupPost(env: Env, r: Row, a: Alphabet, m: PlaceMap, now: number) {
  const kb = new InlineKeyboard();
  if (r.status === "active" && r.expires_at > now) kb.url(bt(a, "b_open"), deepLink(env, r.id));
  return { text: postText(r, a, m, now), kb };
}

/** Egasining bot chatidagi boshqaruv xabari */
export function controlPost(env: Env, r: Row, m: PlaceMap, now: number) {
  const a = r.alphabet, kb = new InlineKeyboard();
  const open = r.status !== "closed" && r.expires_at > now;
  if (!open) {
    kb.webApp(bt(a, "b_return"), formUrl(env, "return", r.id)).webApp(bt(a, "b_repeat"), formUrl(env, "repeat", r.id));
  } else if (r.kind === "pass") {
    kb.text(bt(a, "b_found"), `found:${r.id}:${r.rev}`).text(bt(a, "b_close"), `close:${r.id}:${r.rev}`);
  } else {
    // Tugmadagi raqam (rev) amal kaliti: xabar yangilanguncha ikkinchi bosish hisobga olinmaydi
    kb.text(bt(a, "b_take"), `take:${r.id}:${r.rev}`).text(bt(a, "b_free"), `free:${r.id}:${r.rev}`).row()
      .text(bt(a, "b_depart"), `depart:${r.id}:${r.rev}`).text(bt(a, "b_close"), `close:${r.id}:${r.rev}`);
  }
  const text = postText(r, a, m, now) + (open ? `\n⏳ ${bt(a, "until", { t: timeOf(r.expires_at) })}` : "");
  return { text, kb };
}

export function askMessage(r: Row) {
  const a = r.alphabet, kb = new InlineKeyboard().text(bt(a, "b_extend"), `extend:${r.id}:${r.expires_at}`).row();
  if (r.kind === "pass") kb.text(bt(a, "b_found"), `found:${r.id}:${r.rev}`);
  else kb.text(bt(a, "b_full"), `fill:${r.id}:x${r.expires_at}`);
  kb.text(bt(a, "b_close"), `close:${r.id}:${r.rev}`);
  return { text: bt(a, r.kind === "pass" ? "ask_p" : "ask_d", { t: timeOf(r.expires_at) }), kb };
}
export function expiredMessage(env: Env, r: Row, m: PlaceMap) {
  return {
    text: `${bt(r.alphabet, "expired")}\n${route(r, r.alphabet, m)}`,
    kb: new InlineKeyboard().webApp(bt(r.alphabet, "b_repeat"), formUrl(env, "repeat", r.id)),
  };
}

/** Bir nechta mos e'lon bitta xabarda */
export function matchMessage(env: Env, a: Alphabet | null, rows: Row[], m: PlaceMap, now: number, demand: number) {
  const pass = rows[0].kind === "pass";
  const head = bt(a, pass ? "match_d" : "match_p");
  const kb = new InlineKeyboard();
  const list = rows.slice(0, 5).map((r) => {
    const bits = [when(r, a, now), pass ? bt(a, "people", { n: r.people }) : bt(a, "left_n", { n: r.seats_free })];
    if (!pass) bits.push(priceText(r.price, a), esc(r.brand));
    kb.webApp(`${bt(a, "b_call")}${rows.length > 1 ? `: ${r.name}` : ""}`, `${env.APP_URL}/?go=p-${r.id}`).row();
    return `${route(r, a, m)}\n${bits.join(" · ")}`;
  });
  const tail = pass && demand ? `\n\n👥 ${bt(a, "demand", { to: esc(placeName(m.d.get(rows[0].to_district), a)), n: demand })}` : "";
  return { text: `${head}\n\n${list.join("\n\n")}${tail}`, kb };
}
