import { Hono } from "hono";
import { routePath } from "hono/route";
import { api, type Ctx } from "./api";
import { sameSecret } from "./auth";
import { handleWebhook, setupBot } from "./bot";
import { scheduled } from "./cron";
import { ApiError, errMsg, isLimitError, type Env } from "./env";
import { report } from "./usage";

export { Hub } from "./hub";
export { Sender } from "./sender";

const app = new Hono<Ctx>();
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
