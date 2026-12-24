import { Bot, InlineKeyboard, webhookCallback } from "grammy";
import { normPhone, clean, LIMITS } from "../shared/rules";
import { bt } from "../shared/texts";
import { timeOf } from "../shared/time";
import type { Alphabet } from "../shared/types";
import type { Env } from "./env";
import { nowSec } from "./env";
import { applyOp, isOp, publish } from "./posts";
import { esc } from "./render";
import { alertAdmins, setPhone } from "./users";

export function makeBot(env: Env, wait: (p: Promise<unknown>) => void) {
  const bot = new Bot(env.BOT_TOKEN, {
    // getMe so'rovi har safar ketmasligi uchun
    botInfo: { id: Number(env.BOT_TOKEN.split(":")[0]), is_bot: true, first_name: "Kettik", username: env.BOT_USERNAME, can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false } as never,
    client: { apiRoot: env.TG_API ?? "https://api.telegram.org", fetch: ((u: string, i: RequestInit) => fetch(u, i)) as never },
  });
  const alphabet = async (id: number) =>
    (await env.DB.prepare("SELECT alphabet FROM users WHERE id = ?").bind(id).first<{ alphabet: Alphabet | null }>())?.alphabet ?? "lat";

  // Bot guruhga qo'shildi/chiqarildi yoki odam botni blokladi
  bot.on("my_chat_member", async (ctx) => {
    const st = ctx.myChatMember.new_chat_member.status, chat = ctx.chat;
    const inside = st === "member" || st === "administrator" || (st === "restricted" && ctx.myChatMember.new_chat_member.is_member);
    if (chat.type === "private") {
      await env.DB.prepare("UPDATE users SET bot_ok = ? WHERE id = ?").bind(inside ? 1 : 0, chat.id).run();
    } else if (chat.type !== "channel") {
      if (!inside) { await env.DB.prepare("UPDATE groups SET status = 'removed' WHERE chat_id = ?").bind(chat.id).run(); return; }
      const r = await env.DB.prepare(`INSERT INTO groups (chat_id, title, created_at) VALUES (?, ?, ?)
        ON CONFLICT (chat_id) DO UPDATE SET title = excluded.title, status = 'pending' WHERE status = 'removed'`).bind(chat.id, chat.title, nowSec()).run();
      if (r.meta.changes) await alertAdmins(env, `Kettik: "${esc(chat.title)}" topar tastıyıqlawdı kútip tur.`, `group:${chat.id}:${ctx.update.update_id}`);
    }
  });
  bot.on("message:migrate_to_chat_id", async (ctx) => {
    await env.DB.prepare("UPDATE OR REPLACE groups SET chat_id = ? WHERE chat_id = ?").bind(ctx.message.migrate_to_chat_id, ctx.chat.id).run();
  });

  const dm = bot.chatType("private");
  dm.command("start", async (ctx) => {
    const a = await alphabet(ctx.from.id);
    await env.DB.prepare("UPDATE users SET bot_ok = 1 WHERE id = ? AND bot_ok = 0").bind(ctx.from.id).run();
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
    const a = await alphabet(ctx.from.id);
    if (!isOp(op) || !Number(id)) return void (await ctx.answerCallbackQuery());
    // Kalit xabardagi holatga bog'langan: bitta tugma ikki marta bosilsa, ikkinchisi o'tmaydi
    const { result, row } = await applyOp(env, ctx.from.id, Number(id), op, `b:${op}:${mark}`);
    if (row) wait(publish(env, [row]));
    const text = result === "gone" || !row ? bt(a, "a_gone")
      : result === "dup" ? bt(a, "a_dup")
      : result === "no" ? bt(a, "a_no")
      : op === "extend" ? bt(a, "a_ext", { t: timeOf(row.expires_at) })
      : row.status === "closed" ? bt(a, "a_closed")
      : row.status === "full" ? bt(a, "a_full") : bt(a, "a_free", { n: row.seats_free });
    await ctx.answerCallbackQuery({ text }).catch(() => {}); // eskirgan so'rov xato emas
    const isAsk = op === "extend" || mark?.startsWith("x") || ctx.callbackQuery.message?.text?.startsWith("⏳");
    // Javob berilgan "Hali joy bormi?" so'rovining tugmalari olib tashlanadi
    if (isAsk && result !== "no") await ctx.editMessageReplyMarkup().catch(() => {});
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
