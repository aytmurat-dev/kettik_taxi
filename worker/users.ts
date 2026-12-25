import { bt } from "../shared/texts";
import type { Alphabet, Me } from "../shared/types";
import { adminIds, hub, nowSec, sender, type Env } from "./env";
import { closeWith, publish } from "./posts";

export interface UserRow {
  id: number; name: string; phone: string | null; role: "passenger" | "driver" | null; alphabet: "lat" | "cyr" | null;
  bot_ok: number; last_from: number | null; last_to: number | null; deleted_at: number | null;
  ops_day: number; ops_n: number; phone_at: number | null;
  type: string | null; brand: string; color: string; plate: string; seats: number; blocked: number;
}
export const SELECT_USER = `SELECT u.id, u.name, u.phone, u.role, u.alphabet, u.bot_ok, u.last_from, u.last_to, u.deleted_at, u.ops_day, u.ops_n, u.phone_at,
  v.type, v.brand, v.color, v.plate, v.seats, EXISTS (SELECT 1 FROM blocks WHERE value = 'tg:' || u.id OR value = 'ph:' || u.phone) AS blocked
  FROM users u LEFT JOIN vehicles v ON v.user_id = u.id`;
/** `users` qatoridagi odamga ko'rilmagan shikoyat bormi */
export const ACCUSED = "EXISTS (SELECT 1 FROM posts y JOIN reports x ON x.post_id = y.id WHERE y.owner_id = users.id AND x.done = 0)";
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
    db.prepare("SELECT id, alphabet, bot_ok, phone_at FROM users WHERE phone = ?").bind(phone),
  ]);
  if (bl.results.length) return "blocked";
  const has = old.results[0] as { id: number; alphabet: Alphabet | null; bot_ok: number; phone_at: number | null } | undefined;
  if (has?.id === id && has.bot_ok && (has.phone_at ?? 0) > now - 3600) return "ok"; // qayta-qayta ulashish bazaga yozmaydi
  const save = [
    db.prepare("UPDATE users SET phone = NULL WHERE phone = ? AND id <> ?").bind(phone, id),
    db.prepare(`INSERT INTO users (id, name, phone, phone_at, bot_ok, created_at) VALUES (?1, ?2, ?3, ?4, 1, ?4)
      ON CONFLICT (id) DO UPDATE SET phone = ?3, phone_at = ?4, bot_ok = 1, deleted_at = NULL, name = CASE name WHEN '' THEN ?2 ELSE name END`).bind(id, name, phone, now),
  ];
  if (!has || has.id === id) { await db.batch(save); return "ok"; }
  const { rows } = await closeWith(env, has.id, "phone_moved", [...save, ...(has.bot_ok ? [textTo(env, [has.id], bt(has.alphabet, "phone_moved"), `moved:${id}:${now}`, 2, now)] : [])], now);
  await publish(env, rows);
  if (has.bot_ok) await sender(env).kick();
  await hub(env).kickOut(has.id, "gone").catch(() => {}); // raqamsiz odam ro'yxatni ko'rmaydi
  return "ok";
}

const textTo = (env: Env, ids: number[], text: string, dedupe: string, prio: number, now: number) =>
  env.DB.prepare(`INSERT OR IGNORE INTO outbox (user_id, kind, prio, payload, dedupe, not_before, expires_at, created_at)
    SELECT value, 'text', ?5, ?1, ?2 || ':' || value, ?3, ?3 + 86400, ?3 FROM json_each(?4)`)
    .bind(JSON.stringify({ text: text.slice(0, 1500) }), dedupe, now, JSON.stringify(ids), prio);

/** Adminlarga xabar; bir xil `dedupe` faqat bir marta boradi */
export async function alertAdmins(env: Env, text: string, dedupe: string) {
  const ids = adminIds(env);
  if (!ids.length) return;
  await textTo(env, ids, text, dedupe, 0, nowSec()).run();
  await sender(env).kick();
}
