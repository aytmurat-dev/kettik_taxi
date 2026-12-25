import { Bot, BotError, GrammyError, InlineKeyboard, webhookCallback, type Context } from "grammy";
import { normPhone, clean, LIMITS } from "../shared/rules";
import { APP, bt, tr } from "../shared/texts";
import { timeOf } from "../shared/time";
import type { Alphabet } from "../shared/types";
import { adminIds, errText, sender, type Env } from "./env";
import { OPEN_OF, applyOp, isOp, publish } from "./posts";
import { isBroken, report } from "./usage";
import { setPhone } from "./users";

/**
 * Bot endi yoza oladi. Oldin yoza olmagan bo'lsa, ochiq e'lonlarning boshqaruv xabari ham yuboriladi
 * (-1: xabar ketgan bo'lishi mumkin, ikkinchi nusxa yuborilmaydi).
 */
export async function botOn(env: Env, id: number) {
  const db = env.DB, WAS_OFF = "(SELECT bot_ok FROM users WHERE id = ?1) = 0", OPEN = OPEN_OF.replace("?", "?1");
  const res = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO bot_messages (post_id, chat_id, want_rev) SELECT id, owner_id, rev FROM posts WHERE ${OPEN} AND ${WAS_OFF}`).bind(id),
    db.prepare(`UPDATE bot_messages SET shown_rev = 0, next_at = 0 WHERE ${WAS_OFF} AND post_id IN (SELECT id FROM posts WHERE ${OPEN}) AND message_id IS NOT -1`).bind(id),
    db.prepare("UPDATE users SET bot_ok = 1 WHERE id = ? AND bot_ok = 0").bind(id),
  ]);
  if (res[0].meta.changes + res[1].meta.changes) await sender(env).kick();
}

export function makeBot(env: Env, wait: (p: Promise<unknown>) => void) {
  const bot = new Bot(env.BOT_TOKEN, {
    // getMe so'rovi har safar ketmasligi uchun
    botInfo: { id: Number(env.BOT_TOKEN.split(":")[0]), is_bot: true, first_name: "Kettik", username: env.BOT_USERNAME, can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false } as never,
    client: { apiRoot: env.TG_API ?? "https://api.telegram.org", fetch: ((u: string, i: RequestInit) => fetch(u, i)) as never },
  });
  const alphabet = async (id: number) =>
    (await env.DB.prepare("SELECT alphabet FROM users WHERE id = ?").bind(id).first<{ alphabet: Alphabet | null }>())?.alphabet ?? "lat";

  // Ish bajarilgan: javob yetmagani uchun Telegram butun xabarni qayta yubormasin
  const tell = (p: Promise<unknown>, id = 0) => wait(p.catch(async (e) => {
    console.error("bot javobi", errText(e));
    if (id && e instanceof GrammyError && e.error_code === 403) await env.DB.prepare("UPDATE users SET bot_ok = 0 WHERE id = ?").bind(id).run();
  }));
  const say = (ctx: Context, text: string, x?: Parameters<Context["reply"]>[1]) => tell(ctx.reply(text, x), ctx.from!.id);

  // Odam botni blokladi yoki qayta ochdi
  bot.on("my_chat_member", async (ctx) => {
    if (ctx.chat.type !== "private") return;
    if (ctx.myChatMember.new_chat_member.status === "member") return botOn(env, ctx.chat.id);
    await env.DB.prepare("UPDATE users SET bot_ok = 0 WHERE id = ?").bind(ctx.chat.id).run();
  });

  const dm = bot.chatType("private");
  dm.command("start", async (ctx) => {
    const [a] = await Promise.all([alphabet(ctx.from.id), botOn(env, ctx.from.id)]);
    say(ctx, bt(a, "start"), { parse_mode: "HTML", reply_markup: new InlineKeyboard().webApp(bt(a, "b_app"), env.APP_URL) });
  });
  dm.on("message:contact", async (ctx) => {
    const c = ctx.message.contact, a = await alphabet(ctx.from.id);
    const phone = normPhone(c.phone_number);
    // Faqat odamning o'z kontakti: Telegram user_id ni o'zi qo'yadi
    if (c.user_id !== ctx.from.id || ctx.message.forward_origin || !phone) return say(ctx, bt(a, "phone_foreign"), { reply_markup: { remove_keyboard: true } });
    await botOn(env, ctx.from.id); // setPhone ham `bot_ok` ni yoqadi: undan oldin
    const r = await setPhone(env, ctx.from.id, clean(ctx.from.first_name, LIMITS.nameLen), phone);
    say(ctx, bt(a, r === "ok" ? "phone_ok" : "phone_blocked"), { reply_markup: { remove_keyboard: true } });
  });
  dm.on("message:write_access_allowed", (ctx) => botOn(env, ctx.from.id));
  // Faqat odam yozganiga: xizmat xabarlariga (qadash, ruxsat) javob berilmaydi
  dm.on(["message:text", "message:file", "message:location"], async (ctx) => {
    const a = await alphabet(ctx.from.id);
    say(ctx, bt(a, "open"), { reply_markup: new InlineKeyboard().webApp(bt(a, "b_app"), env.APP_URL) });
  });

  bot.on("callback_query:data", async (ctx) => {
    const [op, id, mark] = ctx.callbackQuery.data.split(":"), post = Number(id), uid = ctx.from.id;
    const answer = (text?: string) => tell(ctx.answerCallbackQuery({ text }));
    if (!isOp(op) || !post) return answer();
    const m = ctx.callbackQuery.message, isAsk = op === "extend" || mark?.startsWith("x") || m?.text?.startsWith("⏳");
    try {
      // Kalit xabardagi holatga bog'langan: bitta tugma ikki marta bosilsa, ikkinchisi o'tmaydi
      const { result, row } = await applyOp(env, uid, post, op, `b:${op}:${mark}`);
      // `dup`: birinchi urinish bazaga yozib, tarqatolmay qolgan bo'lishi mumkin
      if (row && (result === "ok" || result === "dup")) wait(publish(env, [row]));
      if (m?.text && !isAsk) wait(adopt(uid, post, m.message_id));
      const a = row ? row.alphabet : await alphabet(uid); // e'lon topilsa, egasi shu odamning o'zi
      // Uzaytirilgan yoki to'lgan e'londa tugma aytgan holat allaqachon bor
      const no = result === "no" && op !== "extend" && row?.status !== "full", rate = result === "rate" || result === "rate_day";
      // `dup` da ham haqiqiy son aytiladi: odam ikkinchi bosishi hisoblanmaganini ko'radi
      answer(result === "gone" || !row ? bt(a, "a_gone")
        : no ? bt(a, "a_no")
        : rate ? bt(a, "a_rate")
        : row.status === "closed" ? bt(a, "a_closed")
        : op === "extend" ? bt(a, "a_ext", { t: timeOf(row.expires_at) })
        : row.status === "full" ? bt(a, "a_full") : bt(a, "a_free", { n: row.seats_free }));
      // Javob berilgan "Hali joy bormi?" so'rovining tugmalari olib tashlanadi
      if (isAsk && !no && !rate) tell(ctx.editMessageReplyMarkup());
    } catch (e) {
      // Odam qayta bosadi (kalit o'sha, ikki marta hisoblanmaydi). Kechikkan qayta yuborish esa orada o'zgargan sonni buzardi
      answer(tr(APP.e_server, "lat"));
      await report(env, "bot tugmasi", e);
    }
  });
  /** Yuborilgani noma'lum qolgan boshqaruv xabari chatda bor ekan: ID si yozib olinadi va u yangilanadi */
  const adopt = async (chat: number, post: number, message: number) => {
    const r = await env.DB.prepare("UPDATE bot_messages SET message_id = ?, shown_rev = 0, next_at = 0 WHERE post_id = ? AND chat_id = ? AND message_id = -1").bind(message, post, chat).run();
    if (r.meta.changes) await sender(env).kick();
  };
  return bot;
}

export const handleWebhook = (env: Env, wait: (p: Promise<unknown>) => void) => async (req: Request): Promise<Response> => {
  try {
    return await webhookCallback(makeBot(env, wait), "cloudflare-mod")(req);
  } catch (x) {
    const e = x instanceof BotError ? x.error : x;
    // Baza uzilishi: 5xx, Telegram keyinroq qayta yuboradi. Koddagi xato esa qayta yuborishdan tuzalmaydi
    if (!isBroken(e)) throw e;
    await report(env, "bot", e);
    return new Response(null);
  }
};

/** Bir martalik sozlash: webhook, menyu tugmasi va buyruqlar */
export async function setupBot(env: Env) {
  // Hammasi webhook'dan oldin tekshiriladi: xato sozlama boshqa botning ishlab turgan webhook'ini burib yubormasin
  for (const k of ["BOT_USERNAME", "APP_URL"] as const) if (!env[k] || /PRODUCTION_|STAGING_|SUBDOMAIN/.test(env[k])) throw new Error(`${k} to'ldirilmagan (wrangler.jsonc)`);
  if (!adminIds(env).length) throw new Error("ADMIN_IDS bo'sh: admin bo'lmasa bekat qo'shib bo'lmaydi va ogohlantirishlar hech kimga bormaydi (wrangler secret put ADMIN_IDS)");
  // SETUP_KEY alohida bo'lsa, bu yergacha usiz ham kelinadi: webhook kalitsiz ulanib, Telegram xabarlari rad etilar edi
  if (!env.WEBHOOK_SECRET) throw new Error("WEBHOOK_SECRET kiritilmagan (wrangler secret put WEBHOOK_SECRET)");
  const { api } = makeBot(env, () => {}), me = await api.getMe();
  if (me.username !== env.BOT_USERNAME) throw new Error(`BOT_USERNAME noto'g'ri: sozlamada ${env.BOT_USERNAME}, aslida ${me.username}`);
  await api.setWebhook(`${env.APP_URL}/bot/webhook`, {
    secret_token: env.WEBHOOK_SECRET, allowed_updates: ["message", "callback_query", "my_chat_member"], max_connections: 20,
  });
  await api.setChatMenuButton({ menu_button: { type: "web_app", text: bt("lat", "b_app"), web_app: { url: env.APP_URL } } });
  await api.setMyCommands([{ command: "start", description: bt("lat", "open") }], { scope: { type: "all_private_chats" } });
  return { bot: me.username, webhook: await api.getWebhookInfo().then((w) => w.url) };
}
