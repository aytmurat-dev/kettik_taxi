import { Hono } from "hono";
import { routePath } from "hono/route";
import { api, type Ctx } from "./api";
import { sameSecret } from "./auth";
import { handleWebhook, setupBot } from "./bot";
import { scheduled } from "./cron";
import { ApiError, adminIds, errMsg, isLimitError, nowSec, type Env } from "./env";
import { report } from "./usage";

export { Hub } from "./hub";
export { Sender } from "./sender";

const app = new Hono<Ctx>();
/**
 * Joylagandan keyingi tekshiruv va tashqi kuzatuvchi uchun, kirishsiz. Javob faqat ha yoki yo'q, sababi aytilmaydi.
 * `?full`: soatlik bot tekshiruvi (checkBot) ham yangi va xatosiz. Cron yoki bot butunlay to'xtasa, buni ichkaridan aytib bo'lmaydi.
 */
app.get("/api/health", async (c) => {
  let ok = !!c.env.BOT_TOKEN && !!c.env.WEBHOOK_SECRET;
  try {
    const r = await c.env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('duration', 'bot')").all<{ key: string; value: string }>();
    const v = Object.fromEntries(r.results.map((x) => [x.key, x.value]));
    ok &&= !!v.duration;
    if (c.req.query("full") !== undefined) {
      const bot = JSON.parse(v.bot ?? "{}") as { at?: number; err?: string | null };
      // Telegramning o'zi bir lahza javob bermagani hisobga olinmaydi
      ok &&= !!adminIds(c.env).length && (bot.at ?? 0) > nowSec() - 9000 && (!bot.err || /^Telegram (0|5\d\d) /.test(bot.err));
    }
  } catch (e) {
    ok = false;
    c.executionCtx.waitUntil(report(c.env, "health", e));
  }
  return c.json({ ok }, ok ? 200 : 503, { "cache-control": "no-store" });
});
app.route("/api", api);

app.post("/bot/webhook", async (c) => {
  if (!(await sameSecret(c.req.header("x-telegram-bot-api-secret-token") ?? "", c.env.WEBHOOK_SECRET))) return c.body(null, 401);
  return handleWebhook(c.env, (p) => c.executionCtx.waitUntil(p.catch((e) => report(c.env, "bot", e))))(c.req.raw);
});
// Joylangandan keyin bir marta: webhook, menyu tugmasi, buyruqlar. SETUP_KEY bo'lsa, webhook kalitini qo'lda yozish kerak emas
app.post("/bot/setup", async (c) => {
  if (!(await sameSecret(c.req.header("x-setup-key") ?? "", c.env.SETUP_KEY || c.env.WEBHOOK_SECRET))) return c.body(null, 401);
  try { return c.json(await setupBot(c.env)); } catch (e) { return c.json({ error: errMsg(e) }, 500); }
});
/** Ilova brauzerda ochilganda bot nomini bilmaydi: havola shu yerdan yo'naltiriladi */
app.get("/bot/open", (c) => c.redirect(`https://t.me/${c.env.BOT_USERNAME}`));
app.notFound((c) => c.json({ e: "bad" }, 404));

app.onError((e, c) => {
  if (e instanceof ApiError) return c.json({ e: e.code, support: e.code === "blocked" ? c.env.SUPPORT : undefined }, e.status);
  c.executionCtx.waitUntil(report(c.env, `${c.req.method} ${routePath(c)}`, e));
  return isLimitError(e) ? c.json({ e: "limit" }, 503) : c.json({ e: "server" }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(ctl, env) {
    try { await scheduled(env, Math.floor(ctl.scheduledTime / 1000)); } catch (e) { await report(env, "cron", e); }
  },
} satisfies ExportedHandler<Env>;
