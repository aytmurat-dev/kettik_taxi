import type { Hub } from "./hub";
import type { Sender } from "./sender";

export interface Env {
  DB: D1Database;
  HUB: DurableObjectNamespace<Hub>;
  SENDER: DurableObjectNamespace<Sender>;
  /** Daqiqasiga 10 ta profil o'zgarishi (wrangler.jsonc) */
  CALM: RateLimit;
  ENVIRONMENT: string;
  BOT_USERNAME: string;
  APP_URL: string;
  ADMIN_IDS: string;
  DO_HINT: DurableObjectLocationHint;
  /** Bloklangan odam yozadigan havola: https://t.me/... Bo'lmasa, ilovada tugma chiqmaydi */
  SUPPORT?: string;
  // Maxfiy: wrangler secret put
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  CF_ACCOUNT_ID?: string;
  CF_API_TOKEN?: string;
  /** Faqat testlar uchun: soxta Telegram serveri */
  TG_API?: string;
}
declare global {
  namespace Cloudflare {
    interface Env extends Omit<import("./env").Env, never> {}
  }
}

export const hub = (env: Env) => env.HUB.get(env.HUB.idFromName("main"), { locationHint: env.DO_HINT });
export const sender = (env: Env) => env.SENDER.get(env.SENDER.idFromName("main"), { locationHint: env.DO_HINT });
export const adminIds = (env: Env) => env.ADMIN_IDS.split(/[\s,]+/).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
export const nowSec = () => Math.floor(Date.now() / 1000);

/** Bepul tarifning kunlik limiti tugaganini bildiruvchi xatolar */
export const isLimitError = (e: unknown) =>
  /exceeded.{0,60}(daily|free|limit|quota)|(daily|free).{0,60}(limit|quota).{0,40}exceed/i.test(e instanceof Error ? e.message : String(e));

export class ApiError extends Error {
  constructor(public code: string, public status: 400 | 401 | 403 | 404 | 409 | 429 = 400) { super(code); }
}

export const body = async (req: { json: () => Promise<unknown> }): Promise<Record<string, unknown>> => {
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new ApiError("bad");
  return b as Record<string, unknown>;
};
