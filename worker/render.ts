import { InlineKeyboard } from "grammy";
import { showPlate } from "../shared/rules";
import { APP, bt, colorText, placeName, priceText, tr } from "../shared/texts";
import { dateOf, timeOf } from "../shared/time";
import type { Alphabet } from "../shared/types";
import type { Env } from "./env";
import { SELECT_POST, type Row } from "./posts";

type Place = { id: number; lat: string; cyr: string };
export interface PlaceMap { d: Map<number, Place>; s: Map<number, Place> }
/** E'lonlar va faqat ularga kerakli joy nomlari: bitta so'rovda */
export async function loadForBot(env: Env, ids: number[]): Promise<{ rows: Map<number, Row>; places: PlaceMap }> {
  if (!ids.length) return { rows: new Map(), places: { d: new Map(), s: new Map() } };
  const db = env.DB, list = JSON.stringify(ids), IN = "p.id IN (SELECT value FROM json_each(?1))";
  const names = (table: string, col: string) => db.prepare(`SELECT x.id, x.name_lat AS lat, x.name_cyr AS cyr
    FROM posts p JOIN ${table} x ON x.id IN (p.from_${col}, p.to_${col}) WHERE ${IN}`).bind(list);
  const [p, d, s] = await db.batch([db.prepare(`${SELECT_POST} WHERE ${IN}`).bind(list), names("districts", "district"), names("stops", "stop")]);
  const byId = <T extends { id: number }>(r: D1Result) => new Map((r.results as unknown as T[]).map((x) => [x.id, x]));
  return { rows: byId<Row>(p), places: { d: byId<Place>(d), s: byId<Place>(s) } };
}
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Chatdagi xabar ertasiga ham turadi: "Erteń" emas, sananing o'zi yoziladi */
const when = (r: Row, a: Alphabet | null) =>
  r.depart_at === null ? bt(a, r.kind === "pass" ? "now_p" : "now") : `${dateOf(r.depart_at).split("-").slice(1).reverse().join(".")} ${timeOf(r.depart_at)}`;
const route = (r: Row, a: Alphabet | null, m: PlaceMap) =>
  `<b>${esc(placeName(m.d.get(r.from_district), a))} → ${esc(placeName(m.d.get(r.to_district), a))}</b>\n📍 ${r.door ? tr(APP.door, a) : `${esc(placeName(m.s.get(r.from_stop), a))} → ${esc(placeName(m.s.get(r.to_stop), a))}`}`;
const head = (r: Row, a: Alphabet | null, m: PlaceMap) => `${r.kind === "pass" ? "🙋" : "🚕"} ${route(r, a, m)}\n🕐 ${when(r, a)}`;

export function postText(r: Row, a: Alphabet | null, m: PlaceMap, now: number): string {
  const lines = [head(r, a, m)];
  const closed = r.status === "closed" || r.expires_at <= now;
  if (r.kind === "pass") lines.push(`👥 ${bt(a, "people", { n: r.people })}`);
  else {
    if (!closed) lines.push(r.status === "full" ? `🔴 <b>${bt(a, "full")}</b>` : `💺 <b>${bt(a, "left_n", { n: r.seats_free })}</b>`);
    lines.push(`💰 ${priceText(r.price, a)}`);
    if (r.type) lines.push(`🚗 ${esc(r.brand)}, ${esc(colorText(r.color, a))}, <code>${showPlate(r.plate)}</code>`);
  }
  if (closed) lines.push(`⚪️ <b>${bt(a, "closed")}</b>`);
  return lines.join("\n");
}

export const formUrl = (env: Env, how: "repeat" | "return", id: number) => `${env.APP_URL}/?go=${how}-${id}`;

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

export function askMessage(r: Row, m: PlaceMap) {
  const a = r.alphabet, kb = new InlineKeyboard().text(bt(a, "b_extend"), `extend:${r.id}:${r.expires_at}`).row();
  if (r.kind === "pass") kb.text(bt(a, "b_found"), `found:${r.id}:${r.rev}`);
  else kb.text(bt(a, "b_full"), `fill:${r.id}:x${r.expires_at}`);
  kb.text(bt(a, "b_close"), `close:${r.id}:${r.rev}`);
  // Haydovchining ikkita ochiq e'loni bo'lishi mumkin: qaysi biri haqida ekani yoziladi
  return { text: `${bt(a, r.kind === "pass" ? "ask_p" : "ask_d", { t: timeOf(r.expires_at) })}\n\n${head(r, a, m)}`, kb };
}
export function expiredMessage(env: Env, r: Row, m: PlaceMap) {
  return {
    text: `${bt(r.alphabet, "expired")}\n${route(r, r.alphabet, m)}`,
    kb: new InlineKeyboard().webApp(bt(r.alphabet, "b_repeat"), formUrl(env, "repeat", r.id)),
  };
}
