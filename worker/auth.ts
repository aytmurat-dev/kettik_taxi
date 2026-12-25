import { LIMITS } from "../shared/rules";

const enc = new TextEncoder();
const hmacKey = (raw: BufferSource, usage: "sign" | "verify") =>
  crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, [usage]);

/** `at`: initData berilgan vaqt */
export interface TgUser { id: number; first_name?: string; last_name?: string; allows_write_to_pm?: boolean; at: number }

/** Telegram initData imzosini tekshiradi. Soxta yoki eskirgan bo'lsa null. */
export async function verifyInitData(raw: string, token: string, now: number): Promise<TgUser | null> {
  // Token hali kiritilmagan bo'lsa kalit bo'sh bo'ladi va imzoni istagan odam yasay oladi
  if (!token || !raw || raw.length > 8192) return null;
  const q = new URLSearchParams(raw);
  const hash = q.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  // Arzon tekshiruvlar oldin: eskirgan yoki buzuq so'rovga imzo hisoblanmaydi
  const at = Number(q.get("auth_date"));
  if (!Number.isFinite(at) || now - at > LIMITS.initDataAge || at - now > 300) return null;
  let user: TgUser;
  try { user = { ...(JSON.parse(q.get("user") ?? "") as TgUser), at }; } catch { return null; }
  if (!Number.isSafeInteger(user.id) || user.id < 1) return null;
  q.delete("hash");
  const data = [...q].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = await crypto.subtle.sign("HMAC", await hmacKey(enc.encode("WebAppData"), "sign"), enc.encode(token));
  const sig = Uint8Array.from(hash.match(/../g)!, (h) => parseInt(h, 16));
  // crypto.subtle.verify vaqt bo'yicha xavfsiz solishtiradi
  return (await crypto.subtle.verify("HMAC", await hmacKey(secret, "verify"), sig, enc.encode(data))) ? user : null;
}

/** Maxfiy kalitlarni vaqt bo'yicha xavfsiz solishtirish */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  return crypto.subtle.timingSafeEqual(x, y);
}
