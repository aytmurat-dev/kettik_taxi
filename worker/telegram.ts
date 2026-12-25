import type { InlineKeyboard } from "grammy";
import type { Env } from "./env";

export type TgResult =
  | { ok: true; result: { message_id: number } }
  | { ok: false; code: number; description: string; retryAfter?: number };

/** Sender uchun yengil chaqiruv: xatoni otmaydi, natijani qaytaradi */
export async function tg(env: Env, method: string, body: Record<string, unknown>): Promise<TgResult> {
  try {
    const res = await fetch(`${env.TG_API ?? "https://api.telegram.org"}/bot${env.BOT_TOKEN}/${method}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    });
    const j = (await res.json().catch(() => null)) as { ok: boolean; result: { message_id: number }; error_code?: number; description?: string; parameters?: { retry_after?: number } } | null;
    // Shlyuz xatosi (HTML 502): so'rov qabul qilinmagan. 200 bo'lib javobi buzilsa, xabar ketgan bo'lishi mumkin: 0
    if (!j) return { ok: false, code: res.ok ? 0 : res.status, description: "not json" };
    if (j.ok) return { ok: true, result: j.result };
    return { ok: false, code: j.error_code ?? res.status, description: j.description ?? "", retryAfter: j.parameters?.retry_after };
  } catch (e) {
    return { ok: false, code: 0, description: e instanceof Error ? e.message : String(e) };
  }
}
export const message = (chat: number, m: { text: string; kb?: InlineKeyboard }) => ({
  chat_id: chat, text: m.text, parse_mode: "HTML", link_preview_options: { is_disabled: true },
  // Tugmasiz tahrirda eski tugmalar ham olib tashlanadi
  reply_markup: { inline_keyboard: m.kb?.inline_keyboard.filter((r) => r.length) ?? [] },
});
