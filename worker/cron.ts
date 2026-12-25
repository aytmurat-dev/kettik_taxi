import { hub, nowSec, sender, type Env } from "./env";
import { LISTED, loadRows, publish } from "./posts";
import { checkBot, checkUsage, tight } from "./usage";
import { ACCUSED } from "./users";

const WARN = "(SELECT CAST(value AS INTEGER) * 60 FROM settings WHERE key = 'warn')";
// Limitning 90% i ishlatilgan bo'lsa, eslatmalar navbatga ham yozilmaydi. E'lon berish, +1/−1 va muddat ishlayveradi
const ASK = `u.bot_ok = 1 AND NOT ${tight("date(?1, 'unixepoch')")}`;
const ADD = "INSERT OR IGNORE INTO outbox (user_id, kind, prio, payload, dedupe, not_before, expires_at, created_at)";

/** Har daqiqa: ogohlantirish va muddati tugaganlarni yopish. Bitta tranzaksiyada. */
export async function tick(env: Env, now = nowSec()) {
  const db = env.DB;
  const res = await db.batch([
    // Har muddat uchun so'rov bir marta: kalitda tugash vaqti bor
    db.prepare(`${ADD} SELECT p.owner_id, 'ask', 1, json_object('post', p.id, 'exp', p.expires_at), 'ask:' || p.id || ':' || p.expires_at, ?1, p.expires_at, ?1
      FROM posts p JOIN users u ON u.id = p.owner_id
      WHERE ${LISTED} AND p.expires_at > ?1 AND p.expires_at <= ?1 + ${WARN} AND ${ASK}`).bind(now),
    db.prepare(`${ADD} SELECT p.owner_id, 'expired', 2, json_object('post', p.id), 'exp:' || p.id, ?1, ?1 + 7200, ?1
      FROM posts p JOIN users u ON u.id = p.owner_id WHERE ${LISTED} AND p.expires_at <= ?1 AND ${ASK}`).bind(now),
    db.prepare(`UPDATE bot_messages SET want_rev = want_rev + 1 WHERE post_id IN (SELECT id FROM posts WHERE status <> 'closed' AND expires_at <= ?)`).bind(now),
    db.prepare(`UPDATE posts SET status = 'closed', close_reason = 'expired', rev = rev + 1, updated_at = ?1, last_key = NULL
      WHERE status <> 'closed' AND expires_at <= ?1 RETURNING id`).bind(now),
    db.prepare(`SELECT EXISTS (SELECT 1 FROM outbox WHERE status = 'pending' AND not_before <= ?1 AND expires_at > ?1)
      OR EXISTS (SELECT 1 FROM bot_messages WHERE want_rev > shown_rev AND next_at <= ?1) AS due`).bind(now),
  ]);
  const closed = (res[3].results as { id: number }[]).map((r) => r.id);
  if (closed.length) await publish(env, await loadRows(env, closed));
  else if ((res[4].results[0] as { due: number }).due) await sender(env).kick();
  return closed;
}

/** Eski ma'lumotlarni oz-ozdan tozalash (yozish limitini birdan yemaslik uchun) */
export async function cleanup(env: Env, now = nowSec()) {
  const db = env.DB, days = (n: number) => now - n * 86400;
  // Butun jadvalni o'qiydiganlari kuniga bir marta, limit yangilanishidan oldin (Toshkent vaqti 04:35)
  const daily = new Date(now * 1000).getUTCHours() === 23 ? [
    db.prepare("DELETE FROM phone_views WHERE created_at < ?").bind(days(1)),
    db.prepare("DELETE FROM admin_log WHERE created_at < ?").bind(days(365)),
    // Raqam yangi egasiga o'tgan bo'lishi mumkin, Telegram ID esa muddatsiz bloklanadi
    db.prepare("DELETE FROM blocks WHERE value >= 'ph:' AND value < 'ph;' AND created_at < ?").bind(days(180)),
    // Qayta ochilgan hisobda ham saqlangan raqam shikoyat bilan birga eskiradi
    db.prepare(`UPDATE users SET phone_kept = NULL WHERE phone_kept IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM posts y JOIN reports x ON x.post_id = y.id WHERE y.owner_id = users.id AND x.done = 0 AND x.created_at >= ?)`).bind(days(30)),
    // Ochib ko'rib, raqam bermay ketganlar
    db.prepare("DELETE FROM users WHERE id IN (SELECT id FROM users WHERE phone IS NULL AND deleted_at IS NULL AND created_at < ? AND NOT EXISTS (SELECT 1 FROM posts WHERE owner_id = users.id) LIMIT 100)").bind(days(90)),
  ] : [];
  await db.batch([
    ...daily,
    // Eng eski qatorlar id bo'yicha boshida turadi: jadval to'liq o'qilmaydi
    db.prepare("DELETE FROM posts WHERE id IN (SELECT id FROM (SELECT id, status, created_at FROM posts ORDER BY id LIMIT 200) WHERE status = 'closed' AND created_at < ?)").bind(days(90)),
    db.prepare("DELETE FROM outbox WHERE id IN (SELECT id FROM (SELECT id, created_at FROM outbox ORDER BY id LIMIT 500) WHERE created_at < ?)").bind(days(2)),
    // O'chirilgan hisob bir kundan keyin e'lonlari bilan butunlay yo'qoladi; ko'rilmagan shikoyati bo'lsa, ko'pi bilan 30 kundan keyin
    db.prepare(`DELETE FROM users WHERE id IN (SELECT id FROM users WHERE deleted_at < ?1 AND (deleted_at < ?2 OR NOT ${ACCUSED}) LIMIT 20)`).bind(days(1), days(30)),
    db.prepare("DELETE FROM counters WHERE day < date(?, 'unixepoch')").bind(days(90)),
  ]);
}

export async function scheduled(env: Env, at: number) {
  await tick(env, at);
  const minute = Math.floor(at / 60) % 60;
  if (minute % 10 === 0) await hub(env).resync();
  if (minute === 5) { await checkBot(env, at); await checkUsage(env, at); }
  if (minute === 35) await cleanup(env, at);
}
