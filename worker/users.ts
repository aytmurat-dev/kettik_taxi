import type { Me } from "../shared/types";
import { adminIds, hub, nowSec, sender, type Env } from "./env";
import { closeAllOf, publish } from "./posts";

export interface UserRow {
  id: number; name: string; phone: string | null; role: "passenger" | "driver" | null; alphabet: "lat" | "cyr" | null;
  bot_ok: number; last_from: number | null; last_to: number | null; deleted_at: number | null;
  type: string | null; brand: string; color: string; plate: string; seats: number; blocked: number;
}
export const SELECT_USER = `SELECT u.id, u.name, u.phone, u.role, u.alphabet, u.bot_ok, u.last_from, u.last_to, u.deleted_at,
  v.type, v.brand, v.color, v.plate, v.seats, EXISTS (SELECT 1 FROM blocks WHERE value = 'tg:' || u.id OR value = 'ph:' || u.phone) AS blocked
  FROM users u LEFT JOIN vehicles v ON v.user_id = u.id`;
export const getUser = (env: Env, id: number) => env.DB.prepare(`${SELECT_USER} WHERE u.id = ?`).bind(id).first<UserRow>();
export const toMe = (u: UserRow): Me => ({
  name: u.name, phone: u.phone, role: u.role, alphabet: u.alphabet, botOk: u.bot_ok === 1,
  lastFrom: u.last_from, lastTo: u.last_to,
  vehicle: u.type ? { type: u.type, brand: u.brand, color: u.color, plate: u.plate, seats: u.seats } : null,
});

/** Telegram tasdiqlagan raqamni saqlaydi. Raqam boshqa hisobda bo'lsa, yangi egasiga o'tadi. */
export async function setPhone(env: Env, id: number, name: string, phone: string): Promise<"ok" | "blocked"> {
  const now = nowSec(), db = env.DB;
  const [bl, old] = await db.batch([
    db.prepare("SELECT 1 FROM blocks WHERE value IN (?, ?)").bind(`tg:${id}`, `ph:${phone}`),
    db.prepare("SELECT id FROM users WHERE phone = ? AND id <> ?").bind(phone, id),
  ]);
  if (bl.results.length) return "blocked";
  const prev = (old.results[0] as { id: number } | undefined)?.id;
  if (prev) await publish(env, await closeAllOf(env, prev, "phone_moved", now));
  await db.batch([
    db.prepare("UPDATE users SET phone = NULL WHERE phone = ? AND id <> ?").bind(phone, id),
    db.prepare(`INSERT INTO users (id, name, phone, bot_ok, created_at) VALUES (?1, ?2, ?3, 1, ?4)
      ON CONFLICT (id) DO UPDATE SET phone = ?3, bot_ok = 1, deleted_at = NULL, name = CASE name WHEN '' THEN ?2 ELSE name END`).bind(id, name, phone, now),
  ]);
  if (prev) await hub(env).kickOut(prev, "gone").catch(() => {}); // raqamsiz odam ro'yxatni ko'rmaydi
  return "ok";
}

/** Adminlarga xabar; bir xil `dedupe` faqat bir marta boradi */
export async function alertAdmins(env: Env, text: string, dedupe: string) {
  const ids = adminIds(env);
  if (!ids.length) return;
  const now = nowSec();
  await env.DB.prepare(`INSERT OR IGNORE INTO outbox (user_id, kind, prio, payload, dedupe, not_before, expires_at, created_at)
    SELECT value, 'text', 0, ?1, ?2 || ':' || value, ?3, ?3 + 86400, ?3 FROM json_each(?4)`)
    .bind(JSON.stringify({ text: text.slice(0, 1500) }), dedupe, now, JSON.stringify(ids)).run();
  await sender(env).kick();
}
