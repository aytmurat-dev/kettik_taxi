import { Bot, InlineKeyboard, webhookCallback } from "grammy";
import { normPhone, clean, LIMITS } from "../shared/rules";
import { bt } from "../shared/texts";
import { timeOf } from "../shared/time";
import type { Alphabet } from "../shared/types";
import type { Env } from "./env";
import { applyOp, isOp, publish } from "./posts";
import { setPhone } from "./users";

export function makeBot(env: Env, wait: (p: Promise<unknown>) => void) {
  const bot = new Bot(env.BOT_TOKEN, {
    // getMe so'rovi har safar ketmasligi uchun
    botInfo: { id: Number(env.BOT_TOKEN.split(":")[0]), is_bot: true, first_name: "Kettik", username: env.BOT_USERNAME, can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false } as never,
    client: { apiRoot: env.TG_API ?? "https://api.telegram.org", fetch: ((u: string, i: RequestInit) => fetch(u, i)) as never },
  });
  const alphabet = async (id: number) =>
    (await env.DB.prepare("SELECT alphabet FROM users WHERE id = ?").bind(id).first<{ alphabet: Alphabet | null }>())?.alphabet ?? "lat";

  // Odam botni blokladi yoki qayta ochdi
  bot.on("my_chat_member", async (ctx) => {
    if (ctx.chat.type !== "private") return;
    await env.DB.prepare("UPDATE users SET bot_ok = ? WHERE id = ?").bind(ctx.myChatMember.new_chat_member.status === "member" ? 1 : 0, ctx.chat.id).run();
  });

  const dm = bot.chatType("private");
  dm.command("start", async (ctx) => {
    const [u] = await env.DB.batch<{ alphabet: Alphabet | null }>([
      env.DB.prepare("SELECT alphabet FROM users WHERE id = ?").bind(ctx.from.id),
      env.DB.prepare("UPDATE users SET bot_ok = 1 WHERE id = ? AND bot_ok = 0").bind(ctx.from.id),
    ]);
    const a = u.results[0]?.alphabet ?? "lat";
    await ctx.reply(bt(a, "start"), { parse_mode: "HTML", reply_markup: new InlineKeyboard().webApp(bt(a, "b_app"), env.APP_URL) });
  });
  dm.on("message:contact", async (ctx) => {
    const c = ctx.message.contact, a = await alphabet(ctx.from.id);
    const phone = normPhone(c.phone_number);
    // Faqat odamning o'z kontakti: Telegram user_id ni o'zi qo'yadi
    if (c.user_id !== ctx.from.id || ctx.message.forward_origin || !phone) return void (await ctx.reply(bt(a, "phone_foreign"), { reply_markup: { remove_keyboard: true } }));
    const r = await setPhone(env, ctx.from.id, clean(ctx.from.first_name, LIMITS.nameLen), phone);
    await ctx.reply(bt(a, r === "ok" ? "phone_ok" : "phone_blocked"), { reply_markup: { remove_keyboard: true } });
  });
  dm.on("message", async (ctx) => {
    const a = await alphabet(ctx.from.id);
    await ctx.reply(bt(a, "open"), { reply_markup: new InlineKeyboard().webApp(bt(a, "b_app"), env.APP_URL) });
  });

  bot.on("callback_query:data", async (ctx) => {
    const [op, id, mark] = ctx.callbackQuery.data.split(":");
    if (!isOp(op) || !Number(id)) return void (await ctx.answerCallbackQuery());
    // Kalit xabardagi holatga bog'langan: bitta tugma ikki marta bosilsa, ikkinchisi o'tmaydi
    const { result, row } = await applyOp(env, ctx.from.id, Number(id), op, `b:${op}:${mark}`);
    if (row) wait(publish(env, [row]));
    const a = row ? row.alphabet : await alphabet(ctx.from.id); // e'lon topilsa, egasi shu odamning o'zi
    const text = result === "gone" || !row ? bt(a, "a_gone")
      : result === "dup" ? bt(a, "a_dup")
      : result === "no" ? bt(a, "a_no")
      : result === "rate" || result === "rate_day" ? bt(a, "a_rate")
      : op === "extend" ? bt(a, "a_ext", { t: timeOf(row.expires_at) })
      : row.status === "closed" ? bt(a, "a_closed")
      : row.status === "full" ? bt(a, "a_full") : bt(a, "a_free", { n: row.seats_free });
    await ctx.answerCallbackQuery({ text }).catch(() => {}); // eskirgan so'rov xato emas
    const isAsk = op === "extend" || mark?.startsWith("x") || ctx.callbackQuery.message?.text?.startsWith("⏳");
    // Javob berilgan "Hali joy bormi?" so'rovining tugmalari olib tashlanadi
    if (isAsk && !["no", "rate", "rate_day"].includes(result)) await ctx.editMessageReplyMarkup().catch(() => {});
  });
  return bot;
}

export const handleWebhook = (env: Env, wait: (p: Promise<unknown>) => void) =>
  webhookCallback(makeBot(env, wait), "cloudflare-mod");

/** Bir martalik sozlash: webhook, menyu tugmasi va buyruqlar */
export async function setupBot(env: Env) {
  const { api } = makeBot(env, () => {});
  await api.setWebhook(`${env.APP_URL}/bot/webhook`, {
    secret_token: env.WEBHOOK_SECRET, allowed_updates: ["message", "callback_query", "my_chat_member"], max_connections: 20,
  });
  await api.setChatMenuButton({ menu_button: { type: "web_app", text: bt("lat", "b_app"), web_app: { url: env.APP_URL } } });
  await api.setMyCommands([{ command: "start", description: bt("lat", "open") }], { scope: { type: "all_private_chats" } });
  const me = await api.getMe();
  if (me.username !== env.BOT_USERNAME) throw new Error(`BOT_USERNAME noto'g'ri: sozlamada ${env.BOT_USERNAME}, aslida ${me.username}`);
  return { bot: me.username, webhook: await api.getWebhookInfo().then((w) => w.url) };
}
