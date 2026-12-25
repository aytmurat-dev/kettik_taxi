// BARCHA MATNLAR SHU FAYLDA. Qoraqalpoq tilida, lotin grafikasida yoziladi.
// Kirill varianti shared/translit.ts orqali avtomatik olinadi.
// Ikkala alifboni yonma-yon o'qib chiqish uchun: npm run texts → docs/matnlar.md
import { toCyr } from "./translit";
import type { Alphabet } from "./types";
import { dayRef, dateOf, timeOf } from "./time";
import { COLORS, PAINT, showSum } from "./rules";

export const APP = {
  // Umumiy
  back: "Artqa", save: "Saqlaw", cancel: "Biykar etiw", close: "Jabıw", done: "Tayın", ready: "Tayar", go_back: "Artqa qaytıw",
  retry: "Qayta urınıw", saved: "Saqlandı", other: "Basqa", loading: "Júklenbekte",
  // Telegram tashqarisida
  outside_t: "Telegram arqalı ashıń", outside_d: "Kettik tek Telegram ishinde isleydi.", outside_b: "Telegramda ashıw",
  // Ro'yxatdan o'tish
  slogan: "Orın bar.\nKettik!",
  reg_role: "Siz kimsiz?", passenger: "Jolawshı", passenger_d: "Taksi izleymen",
  driver: "Aydawshı", driver_d: "Jolawshı tasıyman",
  reg_role_note: "Keyin profilden almastırıwǵa boladı.",
  reg_phone: "Telefon nomerińiz", reg_phone_d: "Nomer tek Telegram arqalı alınadı, qolda jazılmaydı.",
  consent: "Daǵazańız ashıq turǵanda nomerińizdi ekinshi tárep kóredi.",
  consent_x: "Akkauntti óshirseńiz, nomerińiz de óshiriledi.",
  share: "Nomerdi jiberiw", waiting: "Kútilmekte", waiting_d: "Telegram aynasında ruqsat beriń.",
  phone_late: "Nomer ele kelmedi", phone_late_d: "Bot jazǵan juwaptı kóriń. Juwap joq bolsa, qayta urınıń.",
  phone_no: "Nomer jiberilmedi", phone_no_new: "Dawam etiw ushın nomer kerek.", phone_no_old: "Siz ruqsat bermedińiz. Eski nomer ózgermedi.",
  phone_same: "Nomer ózgermedi", phone_old: "Telegram eskirgen", phone_old_d: "Telegramdı jańalap, qayta urınıń.",
  write_t: "Xabarlarǵa ruqsat", write_d: "Daǵazańız ózi jabılsa, bot sizge xabar beredi.",
  write_b: "Ruqsat beriw", write_skip: "Házir emes", bot_off: "Bot sizge jaza almay atır: daǵazańız jabılatuǵınında xabar kelmeydi.",
  reg_car: "Mashinańız", car_brand: "Markası", car_brand_ph: "Markasın jazıń", car_color: "Reńi",
  car_plate: "Mámleketlik nomeri", car_sample: "Úlgi: {s}", car_region: "Region kodı", plate_own: "Jeke", plate_state: "Mámleketlik", plate_kind: "Nomer túri", car_seats: "Jolawshı orınları",
  color_own: "Basqa reń", color_own_d: "Dizimde joq bolsa, ózińiz jazıń", color_ph: "Mısalı: Kók-jasıl", color_list: "Dizimge qaytıw",
  c_white: "Aq", c_black: "Qara", c_silver: "Kúmis", c_grey: "Kúl reń", c_blue: "Kók", c_red: "Qızıl",
  c_green: "Jasıl", c_yellow: "Sarı", c_brown: "Qońır", c_beige: "Bej",
  // Pastki menyu
  nav_mine: "Daǵazam", nav_me: "Profil",
  // Ro'yxat
  taxis: "Taksiler", passengers: "Jolawshılar", from: "Qay jerden", to: "Qay jerge", swap: "Almastırıw",
  all_routes: "Barlıq jónelisler", many: "Eń sońǵı {n} daǵaza kórsetildi. Basqaların kóriw ushın jónelisti tańlań.", filter: "Filtr", show_taxi: "Kórsetiw: {n} taksi", show_pass: "Kórsetiw: {n} adam", clear: "Tazalaw",
  any: "Qálegen jer", which_stop: "{d}: qaysı bándirgi?", people_q: "Neshe adam",
  door: "Mánzilden mánzilge", door_a: "Mánzilden", door_b: "Mánzilge",
  door_find: "Úyińizden alıp, úyge shekem aparadı", door_find_d: "Úyinen alıp, úyge shekem aparıw kerek",
  door_pick: "Úyińizden alıp, úyge shekem aparıw kerek", door_pick_d: "Úyinen alıp, úyge shekem alıp barasız",
  door_note: "Aydawshı sizdi úyińizden alıp, mánzilińizge shekem aparadı. Anıq mánzildi telefonda kelisesiz.",
  door_note_d: "Jolawshını úyinen alıp, mánziline shekem alıp barasız. Anıq mánzildi telefonda kelisesiz.",
  now: "Házir", sched: "Rejelestirilgen", today: "Búgin", tomorrow: "Erteń",
  seats_n: "{n} orın bos", people_n: "{n} adam", deal: "Kelisiledi", currency: "swm",
  stale: "Jańalanbay atır", updating: "Jańalanbaqta",
  empty_taxi: "Házirshe taksi joq", empty_taxi_d: "Daǵaza beriń: aydawshılar sizdi dizimde kóredi.",
  empty_pass: "Házirshe jolawshı joq", empty_pass_d: "Daǵaza beriń: jolawshılar sizdi dizimde kóredi.",
  all_taxi: "Barlıq taksilerdi kóriw", all_pass: "Barlıq jolawshılardı kóriw",
  need_taxi: "Maǵan taksi kerek", give_ad: "Daǵaza beriw",
  call: "Qońıraw etiw", copy: "Nusqa alıw", copied: "Nusqa alındı",
  need_car: "Aldın mashinańızdı qosıń",
  gone: "Bul daǵaza jabılǵan", gone_taxi: "Taksi tolǵan yamasa ketip qalǵan. Dizimnen basqa taksini tańlań.", gone_pass: "Jolawshı taksi tapqan yamasa daǵazasın japqan. Dizimnen basqasın tańlań.",
  see_taxi: "Taksilerdi kóriw", see_pass: "Jolawshılardı kóriw",
  // Shikoyat
  report: "Shaǵım", report_t: "Ne boldı?", r_fake: "Jalǵan daǵaza", r_phone: "Nadurıs nomer", r_rude: "Qopallıq", r_other: "Basqa",
  report_send: "Shaǵım jiberiw", report_ok: "Shaǵım qabıl etildi",
  // E'lon berish
  need_way: "Qay jerden hám qay jerge ekenin tańlań.", need_brand: "Markasın tańlań.", need_color: "Reńin tańlań.",
  new_taxi: "Taksi daǵazası", new_pass: "Taksi kerek", my_ways: "Meniń jollarım", when: "Qashan", day: "Kún", hour: "Saat", minute: "Minut",
  price: "Baha", price_ph: "Mısalı: 20 000", price_need: "Bahanı jazıń yamasa «Kelisiledi»ni belgileń.",
  cars_n: "Bir taksige 4 adam sıyadı. Keminde {n} taksi kerek boladı.",
  note: "Túsindirme", note_ph: "Mısalı: júgim bar", phone_seen: "Nomerińizdi aydawshılar kóredi hám sizge qońıraw etedi.",
  publish: "Daǵazanı shıǵarıw", sending: "Jiberilmekte", published: "Daǵazańız dizimge shıqtı",
  // Mening e'lonim
  mine_t: "Meniń daǵazam", mine_none: "Bir minutta daǵaza beriń", new_ad: "Jańa daǵaza beriw",
  auto_t: "Daǵaza ózi jabıldı", auto_d: "{n} minut dawamında orın sanı ózgermedi.", auto_p: "{n} minut dawamında adam sanı ózgermedi.",
  last_t: "Sońǵı daǵaza", free_now: "bos orın", people_now: "adam", full: "Toldı", took: "Otırdı", left: "Tústi", joined: "Qosıldı", parted: "Ketti",
  departed: "Kettim", close_ad: "Daǵazanı jabıw", close_q: "Daǵaza jabılsın ba?", close_yes: "Awa, jabıw", closed: "Daǵaza jabıldı", found: "Taksi taptım",
  match: "Usı jónelistegi jolawshılar", return_ad: "Qaytaman", repeat: "Qayta daǵaza beriw", add_sched: "Rejelestirilgen daǵaza qosıw", add_now: "Házirgi daǵaza qosıw",
  until: "{t} da jabıladı", extend: "Uzaytıw", extended: "{t} ǵa shekem uzaytıldı", expired: "Daǵaza waqtı tawsıldı hám jabıldı.",
  full_d: "Daǵaza dizimnen alındı. Orın bosasa, «Tústi» túymesin basıń.",
  pass_d: "Daǵazańızdı aydawshılar dizimde kórip tur. Bir bólegińiz taksi tapsa, adam sanın azaytıń.",
  bye: "Aq jol!", bye_return: "Qaytıwǵa daǵaza beriw",
  // Profil
  name: "Atıńız", alphabet: "Álipbe", alphabet_swap: "Álipbe: {a}. Almastırıw", role: "Rol", phone: "Telefon", car: "Mashina",
  phone_t: "Telefon nomeri", phone_cur: "Házirgi nomer", phone_edit: "Telefon nomerin ózgertiw", phone_done: "Nomer jańalandı",
  phone_new_d: "Nomer tek Telegramnan alınadı. Basqa nomer kerek bolsa, dáslep onı Telegram sazlawlarında almastırıń.",
  car_edit: "Mashinanı ózgertiw", car_none: "Mashinańızdı qosıń", car_none_d: "Daǵaza beriw ushın mashina maǵlıwmatı kerek.", car_add: "Mashina qosıw",
  role_q: "Roldi almastırasız ba?", role_to_p: "Jolawshı bolsańız, ashıq daǵazańız jabıladı.", role_to_d: "Aydawshı bolsańız, ashıq daǵazańız jabıladı.",
  role_yes: "Awa, almastırıw", role_no_d: "Aydawshı bolıp qalıw", role_no_p: "Jolawshı bolıp qalıw",
  delete_me: "Akkauntti óshiriw", delete_q: "Akkaunt óshirilsin be?", delete_d: "Atıńız, nomerińiz hám mashina maǵlıwmatı óshiriledi. Ashıq daǵazalarıńız jabıladı. Kórilmegen shaǵım bolsa, nomerińiz kóbi menen 30 kún saqlanadı.", delete_yes: "Awa, óshiriw",
  admin: "Admin bólimi", deleted: "Akkaunt óshirildi",
  // Holatlar va xatolar
  blocked_t: "Akkaunt bloklanǵan", blocked_d: "Bul qátelik dep oylasańız, adminge jazıń.", support_b: "Adminge jazıw",
  limit_t: "Xızmet 05:00 de tiklenedi", limit_d: "Búgingi limit tawsıldı. Tómende sońǵı saqlanǵan dizim.",
  offline_t: "Baylanıs joq", offline_d: "Internetti tekserip, qayta urınıń.", offline_at: "{t} da saqlanǵan dizim",
  auth_t: "Sessiya eskirgen", auth_d: "Qosımshanı jabıp, Telegramnan qayta ashıń.", auth_b: "Qosımshanı jabıw",
  e_auth: "Sessiya eskirgen. Qosımshanı Telegramnan qayta ashıń.", e_net: "Baylanıs joq. Qayta urınıń.", e_limit: "Xızmet 05:00 de tiklenedi.",
  e_bad: "Maǵlıwmat tolıq emes.", e_server: "Qátelik shıqtı. Qayta urınıń.", e_gone: "Bul daǵaza jabılǵan.",
  e_seats: "Orın sanı ózgermedi.", e_rate: "Júdá tez-tez ózgerttińiz. Bir minuttan keyin qayta urınıń.", e_rate_post: "Bir saatta 5 daǵazadan artıq beriwge bolmaydı.", e_rate_phone: "Bir saatta 30 nomerden artıq ashıwǵa bolmaydı.",
  e_rate_day: "Búgin júdá kóp ózgerttińiz. Saat 05:00 den keyin qayta urınıń.", e_rate_report: "Bir kúnde 10 shaǵımnan artıq jiberiwge bolmaydı.",
  e_rate_phone_day: "Bir kúnde 100 nomerden artıq ashıwǵa bolmaydı.", e_rate_phone_new: "Birinshi kúni bir saatta 10 nomerden artıq ashıwǵa bolmaydı.",
  e_phone_old: "Nomerińizdi qayta tastıyıqlań: Profil → Telefon nomerin ózgertiw.",
  e_past: "Bul waqıt ótip ketken.", e_same: "Eki tárepte bir bándirgi turıptı.", e_plate: "Nomer úlgisi: {s}",
  e_stop: "Bul bándirgi házir islemeydi.", e_open: "Sizde usınday ashıq daǵaza bar.", e_blocked: "Akkaunt bloklanǵan.",
  e_forbidden: "Ruqsat joq.", e_reported: "Siz shaǵım jibergensiz.", e_price: "Bahanı durıs jazıń.",
} as const;

export const BOT = {
  start: "<b>Kettik</b>: rayonlar aralıq taksiler bir dizimde.\n\nKim házir qay jaqqa júrip atır hám neshe orın qaldı, qosımshadan kóriń.",
  open: "Qosımshanı ashıw", b_app: "🚕 Taksi",
  phone_ok: "✅ Nomerińiz qabıl etildi. Qosımshaǵa qaytıń.",
  phone_foreign: "Bul basqa adamnıń nomeri. Qosımshadaǵı «Nomerdi jiberiw» túymesin basıń.",
  phone_blocked: "Bul nomer yamasa akkaunt bloklanǵan.",
  phone_moved: "Telefon nomerińiz basqa Telegram akkauntına ótti hám ashıq daǵazańız jabıldı. Dawam etiw ushın qosımshada nomerdi qayta jiberiń.",
  plate_same: "⚠️ {p} mashina nomeri eki akkauntta tur: ID {a} hám ID {b}.",
  now: "Házir, tolsa ketemen", now_p: "Házir",
  left_n: "{n} orın qaldı", full: "TOLDI", closed: "Jabıldı", people: "{n} adam",
  b_take: "+1 otırdı", b_free: "−1 tústi", b_depart: "Kettim", b_close: "Jabıw", b_extend: APP.extend, b_full: "Toldı",
  b_found: "Taksi taptım", b_return: "Qaytaman", b_repeat: "Qayta daǵaza beriw",
  until: APP.until,
  ask_d: "⏳ Ele orın bar ma?\nDaǵazańız {t} da jabıladı.", ask_p: "⏳ Taksi ele kerek pe?\nDaǵazańız {t} da jabıladı.",
  expired: APP.expired,
  a_free: "Bos orın: {n}", a_full: "Toldı", a_no: "Orın sanı ózgermedi", a_rate: "Júdá kóp ózgerttińiz. Keyinirek qayta urınıń.", a_gone: "Daǵaza jabılǵan",
  a_ext: APP.extended, a_closed: "Daǵaza jabıldı",
} as const;

export const ADMIN = {
  a_places: "Rayonlar hám bándirgiler", a_posts: "Daǵazalar", a_reports: "Shaǵımlar", a_users: "Paydalanıwshılar",
  a_settings: "Sazlawlar", a_log: "Jurnal", a_none: "Bos", a_none_rep: "Jańa shaǵım joq", a_none_user: "Tabılmadı. Nomerdiń keminde 4 sanın jazıń.",
  a_hidden: "Jasırılǵan", a_up: "Joqarı", a_edit: "Dúzetiw", a_add_stop: "Bándirgi qosıw", a_new_stop: "{d}: jańa bándirgi", a_lat: "Latınsha", a_cyr: "Kirillshe", a_cyr_d: "Kirillshesi ózi jazıladı, kerek bolsa dúzetiń.",
  a_stop_busy: "Bul orında {n} ashıq daǵaza bar. Sonda da jasırılsın ba?",
  a_usage_warn: "Kúnlik limit {n}% jumsalǵan. Jańa rayon qosılsın ba?",
  a_need_stops: "Aldın bándirgi qosıń",
  a_today: "Búgingi daǵazalar", a_full: "Tolǵan taksiler", a_drivers: "Belsendi aydawshılar",
  a_usage: "Kúnlik limit", a_u_req: "Server sorawları", a_u_read: "Bazadan oqıw", a_u_write: "Bazaǵa jazıw", a_u_do: "Janlı baylanıs", a_u_bot: "Bot xabarları",
  a_u_none: "Statistika ele jalǵanbaǵan", a_at: "{t} da jańalanǵan",
  a_speed: "Tezlikti ólshew", a_speed_r: "{c} → {h}. Baza: {d} ms, janlı baylanıs: {l} ms",
  a_find: "Telefon yamasa mashina nomeri", a_block: "Bloklaw", a_unblock: "Bloktan shıǵarıw", a_block_q: "{u} bloklansın ba?", a_block_d: "Ashıq daǵazaları jabıladı. Usı nomer hám Telegram akkauntı menen qosımshaǵa kire almaydı.", a_block_yes: "Awa, bloklaw",
  a_block_ok: "Bloklandı", a_unblock_ok: "Bloktan shıǵarıldı",
  a_blocked: "Bloklanǵan", a_open_n: "{n} ashıq daǵaza", a_rep_n: "{n} shaǵım", a_rep_of: "Usı adam haqqında: {n} shaǵım", a_done: "Kórildi",
  a_dur: "Daǵazanıń ózi jabılıwı", a_dur_d: "Orın yamasa adam sanı usı waqıt ishinde ózgermese, daǵaza jabıladı.",
  a_warn: "Bottıń sorawı", a_warn_d: "Jabılıwına usınsha waqıt qalǵanda bot «Ele orın bar ma?» dep soraydı.", a_min: "minut",
  a_yesterday: "Keshe",
  a_l_block: "Paydalanıwshı bloklandı", a_l_unblock: "Paydalanıwshı bloktan shıǵarıldı", a_l_report: "Shaǵım kórildi",
  a_l_stop_new: "Bándirgi qosıldı", a_l_stop_edit: "Bándirgi dúzetildi", a_l_stop_on: "Bándirgi kórsetildi", a_l_stop_off: "Bándirgi jasırıldı",
  a_l_district_edit: "Rayon dúzetildi", a_l_district_on: "Rayon qosıldı", a_l_district_off: "Rayon jasırıldı",
  a_l_settings: "Sazlaw ózgerdi", a_l_search: "Paydalanıwshı izlendi",
  a_blocks: "Bloklanǵanlar",
} as const;

export type AppKey = keyof typeof APP;
export type BotKey = keyof typeof BOT;
export type AdminKey = keyof typeof ADMIN;

type Vars = Record<string, string | number>;
const fill = (s: string, v?: Vars) => (v ? s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? "")) : s);
// Har matn bir marta o'giriladi. `raw` faqat shu fayldagi matnlar, shuning uchun ro'yxat o'sib ketmaydi
const cyr = new Map<string, string>();
const cyrOf = (raw: string) => { let s = cyr.get(raw); if (s === undefined) cyr.set(raw, s = toCyr(raw)); return s; };
// O'zgaruvchilar alifbo o'girilgandan keyin qo'yiladi: ism va mashina markasi o'zgarmaydi.
export const tr = (raw: string, a: Alphabet | null, v?: Vars) => fill(a === "cyr" ? cyrOf(raw) : raw, v);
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
export const priceText = (price: number | null, a: Alphabet | null) => (price === null ? tr(APP.deal, a) : `${showSum(price)} ${tr(APP.currency, a)}`);
/** Oddiy rang nomi: "Summit White" → "Aq". Haydovchi o'zi yozgan rang o'zgarmaydi */
export const colorText = (c: string, a: Alphabet | null) => {
  const base = (COLORS as readonly string[]).includes(c) ? c : PAINT[c]?.[0];
  return base ? tr(APP[`c_${base}` as AppKey], a) : c;
};
