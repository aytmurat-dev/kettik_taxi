// BARCHA MATNLAR SHU FAYLDA. Qoraqalpoq tilida, lotin grafikasida yoziladi.
// Kirill varianti shared/translit.ts orqali avtomatik olinadi.
// Ikkala alifboni yonma-yon o'qib chiqish uchun: npm run texts → docs/matnlar.md
import { toCyr } from "./translit";
import type { Alphabet } from "./types";
import { dayRef, dateOf, timeOf } from "./time";
import { showSum } from "./rules";

export const APP = {
  // Umumiy
  next: "Dawam etiw", back: "Artqa", save: "Saqlaw", cancel: "Biykar etiw", close: "Jabıw",
  retry: "Qayta urınıw", saved: "Saqlandı", yes: "Awa", all: "Barlıǵı", other: "Basqa", loading: "Júklenbekte",
  // Telegram tashqarisida
  outside_t: "Telegram arqalı ashıń", outside_d: "Kettik tek Telegram ishinde isleydi.", outside_b: "Telegramda ashıw",
  // Ro'yxatdan o'tish
  reg_role: "Siz kimsiz?", passenger: "Jolawshı", passenger_d: "Taksi izleymen",
  driver: "Aydawshı", driver_d: "Jolawshı tasıyman",
  reg_role_note: "Keyin profilden almastırıwǵa boladı.",
  reg_phone: "Telefon nomerińiz", reg_phone_d: "Nomer tek Telegram arqalı alınadı, qolda jazılmaydı.",
  consent_p: "Nomerińizdi tek aydawshı bolıp dizimnen ótkenler kóredi. Qálegen daǵazada onı jasırıwıńız múmkin.",
  consent_d: "Daǵazańız ashıq turǵanda nomerińizdi dizimnen ótken jolawshılar kóredi.",
  consent_x: "Akkauntti óshirseńiz, nomerińiz de óshiriledi.",
  share: "Nomerdi jiberiw", waiting: "Kútilmekte", waiting_d: "Nomerińiz botqa kelip atır.",
  phone_late: "Nomer ele kelmedi.", phone_denied: "Nomer jiberilmedi. Dawam etiw ushın nomer kerek.",
  write_t: "Xabarlarǵa ruqsat", write_d: "Mos taksi shıqqanda yamasa daǵaza waqtı tawsılıp atırǵanda bot sizge jazadı.",
  write_b: "Ruqsat beriw", write_skip: "Házir emes",
  reg_car: "Mashinańız", car_type: "Túri", car_brand: "Markası", car_brand_ph: "Markasın jazıń", car_color: "Reńi",
  car_plate: "Mámleketlik nomeri", car_seats: "Jolawshı orınları",
  t_sedan: "Jeńil mashina", t_minivan: "Miniven", t_bus: "Mikroavtobus",
  c_white: "Aq", c_black: "Qara", c_silver: "Kúmis", c_grey: "Kúl reń", c_blue: "Kók", c_red: "Qızıl",
  c_green: "Jasıl", c_yellow: "Sarı", c_brown: "Qońır", c_beige: "Bej",
  // Pastki menyu
  nav_list: "Dizim", nav_mine: "Daǵazam", nav_me: "Profil",
  // Ro'yxat
  taxis: "Taksiler", passengers: "Jolawshılar", from: "Qay jerden", to: "Qay jerge", swap: "Almastırıw",
  any: "Qálegen jer", any_stop: "Qálegen bándirgi", people_q: "Neshe adam", district: "Rayon", stop: "Bándirgi",
  now: "Házir", now_long: "Házir, tolsa ketemen", sched: "Rejelestirilgen", today: "Búgin", tomorrow: "Erteń",
  seats_n: "{n} orın bos", people_n: "{n} adam", deal: "Kelisiledi", sum: "{n} sum",
  stale: "Jańalanbay atır", updating: "Jańalanbaqta",
  empty_taxi: "Házirshe taksi joq", empty_taxi_d: "Daǵaza beriń: taksi shıqsa, bot sizge xabar beredi.",
  empty_pass: "Házirshe jolawshı joq", empty_pass_d: "Daǵaza beriń: jolawshılar sizdi dizimde kóredi.",
  need_taxi: "Maǵan taksi kerek", give_ad: "Daǵaza beriw", waiting_n: "{to}: házir {n} adam kútip tur",
  call: "Qońıraw etiw", copy: "Nusqa alıw", copied: "Nusqa alındı", hidden_phone: "Nomeri jasırılǵan",
  only_driver: "Jolawshı nomerin tek aydawshılar kóredi.", ago_now: "házir ǵana", ago_min: "{n} min aldın", ago_hour: "{n} saat aldın",
  gone: "Bul daǵaza jabılǵan", mine_badge: "Sizdiki",
  // Shikoyat
  report: "Shaǵım", report_t: "Ne boldı?", r_fake: "Jalǵan daǵaza", r_phone: "Nadurıs nomer", r_rude: "Qopallıq", r_other: "Basqa",
  report_ok: "Shaǵım qabıl etildi",
  // E'lon berish
  new_taxi: "Taksi daǵazası", new_pass: "Taksi kerek", when: "Qashan", plan: "Rejelestiriw", time: "Saat", minute: "Minut",
  when_pass_now: "Házir", free_seats: "Bos orınlar", price: "Baha", price_ph: "Mısalı: 20 000", price_sum: "Summa", people: "Neshe adam",
  note: "Qısqa izoh", note_ph: "Mısalı: júgim bar", hide: "Nomerimdi jasırıw", hide_d: "Aydawshı daǵazanı kóredi, biraq qońıraw ete almaydı.",
  preview: "Kórip shıǵıw", preview_t: "Daǵaza usınday kórinedi", publish: "Daǵazanı shıǵarıw", edit: "Dúzetiw",
  // Mening e'lonim
  mine_t: "Meniń daǵazam", mine_none: "Ashıq daǵazańız joq", mine_none_d: "Bir minutta daǵaza beriń.",
  last_t: "Aqırǵı daǵaza", free_now: "bos orın", of_total: "{n} orınnan", full: "Toldı", took: "Otırdı", left: "Tústi",
  departed: "Kettim", close_ad: "Daǵazanı jabıw", close_q: "Daǵaza jabılsın ba?", found: "Taksi taptım",
  until: "{t} da jabıladı", extend: "Uzaytıw", extended: "Uzaytıldı", return_ad: "Qaytaman", repeat: "Qayta daǵaza beriw", add_sched: "Rejeli daǵaza qosıw", add_now: "Házirgi daǵaza qosıw",
  full_d: "Dizimnen tústi. Orın bosasa «Tústi» basıń.",
  // Profil
  name: "Atıńız", alphabet: "Álipbe", role: "Rol", phone: "Telefon", notify: "Mos daǵazalar haqqında xabar", car: "Mashina",
  phone_new: "Nomerdi jańalaw", delete_me: "Akkauntti óshiriw",
  delete_q: "Akkaunt, nomer hám mashina maǵlıwmatı óshirilsin be? Ashıq daǵazalar jabıladı.",
  role_q: "Rol almassa, ashıq daǵazańız jabıladı. Dawam etesiz be?", admin: "Admin bólimi", deleted: "Akkaunt óshirildi",
  // Holatlar va xatolar
  blocked_t: "Akkaunt bloklanǵan", blocked_d: "Bul qátelik dep oylasańız, adminge jazıń.",
  limit_t: "Xızmet 05:00 de tiklenedi", limit_d: "Búgingi biypul limit tawsıldı. Tómende aqırǵı saqlanǵan dizim.",
  offline_t: "Baylanıs joq", offline_d: "Internetti tekserip, qayta urınıń.",
  e_auth: "Sessiya eskirgen. Qosımshanı Telegramnan qayta ashıń.", e_net: "Baylanıs joq. Qayta urınıń.", e_limit: "Xızmet 05:00 de tiklenedi.",
  e_bad: "Maǵlıwmat tolıq emes.", e_server: "Qátelik shıqtı. Qayta urınıń.", e_gone: "Bul daǵaza jabılǵan.",
  e_seats: "Orın sanı ózgermedi.", e_rate_post: "Bir saatta 5 daǵazadan artıq beriwge bolmaydı.", e_rate_phone: "Bir saatta 30 nomerden artıq ashıwǵa bolmaydı.",
  e_past: "Bul waqıt ótip ketken.", e_same: "Eki tárepte bir bándirgi turıptı.", e_plate: "Nomer úlgisi: 95 A 123 BC",
  e_stop: "Bul bándirgi házir islemeydi.", e_open: "Sizde usınday ashıq daǵaza bar.", e_blocked: "Akkaunt bloklanǵan.",
  e_forbidden: "Ruqsat joq.", e_reported: "Siz shaǵım jibergensiz.", e_price: "Bahanı durıs jazıń.", e_not_yet: "Ele uzaytıwdıń keregi joq.",
} as const;

export const BOT = {
  start: "<b>Kettik</b>: rayonlar aralıq taksiler bir dizimde.\n\nKim házir qay jaqqa júrip atır hám neshe orın qaldı, qosımshadan kóriń.",
  open: "Qosımshanı ashıw", b_app: "🚕 Taksi",
  phone_ok: "✅ Nomerińiz qabıl etildi. Qosımshaǵa qaytıń.",
  phone_foreign: "Bul basqa adamnıń nomeri. Qosımshadaǵı «Nomerdi jiberiw» túymesin basıń.",
  phone_blocked: "Bul nomer yamasa akkaunt bloklanǵan.",
  now: "Házir, tolsa ketemen", now_p: "Házir", today: "Búgin", tomorrow: "Erteń", deal: "Kelisiledi", sum: "{n} sum",
  left_n: "{n} orın qaldı", full: "TOLDI", closed: "Jabıldı", people: "{n} adam",
  b_take: "+1 otırdı", b_free: "−1 tústi", b_depart: "Kettim", b_close: "Jabıw", b_extend: "Uzaytıw", b_full: "Toldı",
  b_found: "Taksi taptım", b_return: "Qaytaman", b_repeat: "Qayta daǵaza beriw", b_open: "Ashıw", b_call: "Kóriw hám qońıraw etiw",
  until: "{t} da jabıladı",
  ask_d: "⏳ Ele orın bar ma?\nDaǵazańız {t} da jabıladı.", ask_p: "⏳ Taksi ele kerek pe?\nDaǵazańız {t} da jabıladı.",
  expired: "Daǵaza waqtı tawsıldı hám jabıldı.",
  match_d: "🙋 Jolıńızda jolawshı bar", match_p: "🚕 Jolıńızda taksi bar", demand: "{to}: házir {n} adam kútip tur",
  a_free: "Bos orın: {n}", a_full: "Toldı", a_dup: "Qabıl etilgen", a_no: "Orın sanı ózgermedi", a_gone: "Daǵaza jabılǵan",
  a_ext: "{t} ǵa shekem uzaytıldı", a_closed: "Daǵaza jabıldı", a_err: "Qátelik shıqtı, qayta urınıń",
} as const;

export const ADMIN = {
  a_places: "Orınlar", a_posts: "Daǵazalar", a_reports: "Shaǵımlar", a_users: "Paydalanıwshılar", a_groups: "Toparlar",
  a_settings: "Sazlawlar", a_log: "Jurnal", a_stats: "Kórsetkishler", a_none: "Bos",
  a_on: "Qosıw", a_off: "Jasırıw", a_hidden: "Jasırılǵan", a_up: "Joqarı", a_down: "Tómen", a_add_stop: "Bándirgi qosıw", a_lat: "Latınsha", a_cyr: "Kirillshe",
  a_stop_busy: "Bul orında {n} ashıq daǵaza bar. Sonda da jasırılsın ba?",
  a_usage_warn: "Kúnlik limit {n}% jumsalǵan. Jańa rayon qosılsın ba?",
  a_need_stops: "Aldın bándirgi qosıń",
  a_today: "Búgingi daǵazalar", a_full: "Tolǵan taksiler", a_drivers: "Belsendi aydawshılar", a_all_users: "Paydalanıwshılar",
  a_usage: "Kúnlik limit", a_u_req: "Server sorawları", a_u_read: "Bazadan oqıw", a_u_write: "Bazaǵa jazıw", a_u_do: "Janlı baylanıs", a_u_bot: "Bot xabarları",
  a_u_none: "Cloudflare statistikası ele jalǵanbaǵan", a_paused: "Mos daǵaza xabarları toqtatılǵan", a_at: "{t} da jańalanǵan",
  a_find: "Telefon yamasa mashina nomeri", a_search: "Izlew", a_block: "Bloklaw", a_unblock: "Bloktan shıǵarıw", a_block_q: "Bloklansın ba? Ashıq daǵazaları jabıladı.",
  a_blocked: "Bloklanǵan", a_open_n: "{n} ashıq daǵaza", a_rep_n: "{n} shaǵım", a_done: "Kórildi",
  a_g_pending: "Tastıyıqlaw kútilmekte", a_g_active: "Qosılǵan", a_g_off: "Óshirilgen", a_g_removed: "Bot shıǵarılǵan", a_add_route: "Baǵdar qosıw", a_both: "Eki tárepke de",
  a_dur: "Daǵaza múddeti, minut", a_warn: "Eskertiw, minut qalǵanda",
} as const;

export type AppKey = keyof typeof APP;
export type BotKey = keyof typeof BOT;
export type AdminKey = keyof typeof ADMIN;

type Vars = Record<string, string | number>;
const fill = (s: string, v?: Vars) => (v ? s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? "")) : s);
// O'zgaruvchilar alifbo o'girilgandan keyin qo'yiladi: ism va mashina markasi o'zgarmaydi.
export const tr = (raw: string, a: Alphabet | null, v?: Vars) => fill(a === "cyr" ? toCyr(raw) : raw, v);
export const bt = (a: Alphabet | null, k: BotKey, v?: Vars) => tr(BOT[k], a, v);

export const placeName = (p: { lat: string; cyr: string } | undefined, a: Alphabet | null) => (p ? (a === "cyr" ? p.cyr : p.lat) : "?");

/** "Házir" / "Búgin 18:00" / "Erteń 07:30" */
export function whenText(at: number | null, now: number, words: { now: string; today: string; tomorrow: string }): string {
  if (at === null) return words.now;
  const d = dayRef(at, now);
  if (d === "today") return `${words.today} ${timeOf(at)}`;
  if (d === "tomorrow") return `${words.tomorrow} ${timeOf(at)}`;
  const [, m, day] = dateOf(at).split("-");
  return `${day}.${m} ${timeOf(at)}`;
}
export const priceText = (price: number | null, a: Alphabet | null) => (price === null ? bt(a, "deal") : bt(a, "sum", { n: showSum(price) }));
