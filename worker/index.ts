import { Hono } from "hono";
import { api, type Ctx } from "./api";
import { sameSecret } from "./auth";
import { handleWebhook, setupBot } from "./bot";
import { scheduled } from "./cron";
import { ApiError, isLimitError, type Env } from "./env";
import { alertAdmins } from "./users";

export { Hub } from "./hub";
export { Sender } from "./sender";

const app = new Hono<Ctx>();
app.route("/api", api);

app.post("/bot/webhook", async (c) => {
  if (!(await sameSecret(c.req.header("x-telegram-bot-api-secret-token") ?? "", c.env.WEBHOOK_SECRET))) return c.body(null, 401);
  return handleWebhook(c.env, (p) => c.executionCtx.waitUntil(p))(c.req.raw);
});
// Joylangandan keyin bir marta: webhook, menyu tugmasi, buyruqlar
app.post("/bot/setup", async (c) => {
  if (!(await sameSecret(c.req.header("x-setup-key") ?? "", c.env.WEBHOOK_SECRET))) return c.body(null, 401);
  try { return c.json(await setupBot(c.env)); } catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, 500); }
});
/** Ilova brauzerda ochilganda bot nomini bilmaydi: havola shu yerdan yo'naltiriladi */
app.get("/bot/open", (c) => c.redirect(`https://t.me/${c.env.BOT_USERNAME}`));
app.notFound((c) => c.json({ e: "bad" }, 404));

/** Bir xil xato haqida adminga soatiga ko'pi bilan bir marta yoziladi */
async function report(env: Env, where: string, e: unknown) {
  const text = e instanceof Error ? e.message : String(e);
  console.error(where, e);
  if (isLimitError(e)) return; // baza limiti tugagan: yozib bo'lmaydi, sarf ogohlantirishi alohida
  await alertAdmins(env, `⚠️ Kettik (${env.ENVIRONMENT}): ${where}\n${text.slice(0, 500).replace(/[<>&]/g, " ")}`, `err:${where}:${text.slice(0, 60)}:${Math.floor(Date.now() / 3.6e6)}`).catch(() => {});
}

app.onError((e, c) => {
  if (e instanceof ApiError) return c.json({ e: e.code, support: e.code === "blocked" ? c.env.SUPPORT : undefined }, e.status);
  c.executionCtx.waitUntil(report(c.env, `${c.req.method} ${c.req.path.replace(/\d+/g, "N")}`, e));
  return isLimitError(e) ? c.json({ e: "limit" }, 503) : c.json({ e: "server" }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(ctl, env) {
    try { await scheduled(env, Math.floor(ctl.scheduledTime / 1000)); } catch (e) { await report(env, "cron", e); }
  },
} satisfies ExportedHandler<Env>;
