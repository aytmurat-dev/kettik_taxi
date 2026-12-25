// Asosiy yo'l boshidan oxirigacha, ikkita "telefon"da: npm run e2e [rasmlar papkasi]
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ADMIN, initData, sleep, startStack } from "./lib.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const shots = process.argv[2]; if (shots) mkdirSync(shots, { recursive: true });

const browser = await chromium.launch(); // avval: ochilmasa server ishga tushmaydi va qolib ketmaydi
const s = await startStack();
const errors = [];
let step = "";
const log = (m) => { step = m; console.log("•", m); };

/** @param {number} id @param {any} [o] */
async function phone(id, { dark = false, width = 390, path = "/", tz = "America/New_York", name, live = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 780 }, timezoneId: tz, deviceScaleFactor: 1, locale: "en-US" });
  ctx.setDefaultTimeout(15_000); // band mashinada birinchi ochilish sekin; tezlik sharti bor joylarda chegara alohida yozilgan
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${id}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/status of (4\d\d)/.test(m.text())) errors.push(`${id}: ${m.text()}`); });
  await page.exposeFunction("__contact", async () => { await s.contact(id); });
  const stub = `(() => { let back; const on = []; window.Telegram = { WebApp: { initData: ${JSON.stringify(initData(id, name))}, initDataUnsafe: { user: {} }, colorScheme: "${dark ? "dark" : "light"}", platform: "android",
    ready() {}, expand() {}, close() {}, isVersionAtLeast: () => true, disableVerticalSwipes() {}, requestContact(cb) { window.__contact().then(() => cb(true)); }, requestWriteAccess(cb) { cb(true); },
    showConfirm(t, cb) { cb(true); }, onEvent() {}, BackButton: { show() {}, hide() {}, onClick(f) { window.__back = f; }, offClick() {} }, HapticFeedback: { impactOccurred() {}, notificationOccurred() {} } } }; })()`;
  await page.route("https://telegram.org/**", (r) => r.fulfill({ contentType: "text/javascript", body: stub }));
  const theme = dark ? { bg_color: "#17212b", secondary_bg_color: "#0e1621", section_bg_color: "#17212b", text_color: "#f5f5f5", link_color: "#6ab3f3" } : { bg_color: "#ffffff", secondary_bg_color: "#efeff3", section_bg_color: "#ffffff", text_color: "#000000", link_color: "#2481cc" };
  const url = `${s.base}${path}#tgWebAppData=${encodeURIComponent(initData(id, name))}&tgWebAppVersion=8.0&tgWebAppPlatform=android&tgWebAppThemeParams=${encodeURIComponent(JSON.stringify(theme))}`;
  // `live: false`: jonli ulanishni `cut` bilan uzib, qaytadan ulanmaydigan qilsa bo'ladi
  let sock, off = false, tried = 0;
  if (!live) await page.routeWebSocket(/api\/live/, (w) => { if (off) { tried++; return void setTimeout(() => w.close(), 30); } sock = w; w.connectToServer(); });
  await page.goto(url);
  const btn = (n) => page.getByRole("button", { name: n, exact: true });
  return { page, ctx, url, btn, cut: () => { off = true; return sock.close(); }, tried: () => tried, shot: async (n) => { if (shots) { await sleep(150); await page.screenshot({ path: `${shots}/${n}.png` }); } } };
}
const radio = (x, n) => x.getByRole("radio", { name: n, exact: true });
const pickPlace = async (p, which, d, stop, done = "Tayın") => {
  await p.page.getByRole("button", { name: new RegExp(`^${which}`) }).click();
  const box = p.page.getByRole("dialog"); await radio(box, d).click(); await radio(box, stop).click(); await box.getByRole("button", { name: done }).click(); await box.waitFor({ state: "detached" });
};
const seats = (p, n) => p.page.getByRole("img", { name: `${n} orın bos` });
const nav = (p, n) => p.page.getByRole("navigation").getByRole("button", { name: n }).click();
const share = "Nomerdi jiberiw";
const hide = (page, on) => page.evaluate((h) => { Object.defineProperty(document, "hidden", { value: h, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, on);

try {
  await s.api(ADMIN, "GET", "/boot");
  for (const [district, lat, cyr] of [[1, "Oraylıq bazar", "Орайлық базар"], [1, "Avtovokzal", "Автовокзал"], [2, "Kegeyli orayı", "Кегейли орайы"], [2, "Kegeyli bazarı", "Кегейли базары"]]) assert.equal((await s.api(ADMIN, "POST", "/admin/stops", { district, lat, cyr })).status, 200);

  log("Telegram tashqarisida");
  const out = await browser.newPage(); await out.goto(s.base); await out.getByText("Telegram arqalı ashıń").waitFor(); assert.equal(await out.getByRole("link").getAttribute("href"), "/bot/open"); await out.close();
  // Yo'q manzil: 404 sahifasi, Worker'siz (u JSON qaytaradi) va uzoq keshsiz. Bir yil faqat bor fayl saqlanadi
  const file = async (path) => { const r = await fetch(s.base + path); return [r.status, r.headers.get("content-type").split(";")[0], r.headers.get("cache-control").includes("immutable")]; };
  for (const path of ["/assets/yoq.js", "/wp-login.php"]) assert.deepEqual(await file(path), [404, "text/html", false]);
  assert.deepEqual(await file(/\/assets\/index-[^"]+\.js/.exec(await (await fetch(s.base)).text())[0]), [200, "text/javascript", true]);

  log("haydovchi ro'yxatdan o'tadi");
  const d = await phone(11, { name: "Azamat" });
  await d.page.getByRole("button", { name: /^Latınsha/ }).waitFor(); await d.shot("01-alifbo"); await d.page.getByRole("button", { name: /^Latınsha/ }).click();
  await d.page.getByRole("button", { name: /^Aydawshı/ }).waitFor(); await d.shot("02-rol"); await d.page.getByRole("button", { name: /^Aydawshı/ }).click();
  await d.btn(share).waitFor(); await d.shot("03-telefon"); await d.btn(share).click();
  await d.page.getByLabel("Markası").selectOption("Cobalt"); await d.page.getByRole("button", { name: /^Reńi/ }).click(); await d.shot("04-ranglar"); await d.page.getByRole("radio", { name: /^Summit White/ }).click();
  await d.page.getByLabel("Region kodı").fill("95"); await d.page.getByLabel("Mámleketlik nomeri").fill("a123bc"); await d.page.getByRole("dialog").waitFor({ state: "detached" }); await d.shot("05-mashina"); await d.btn("Saqlaw").click();
  await d.page.getByText("Házirshe jolawshı joq").waitFor(); await d.shot("06-bosh-jolawshilar");

  log("yo'lovchi ro'yxatdan o'tadi (qorong'i mavzu, kichik ekran)");
  const p = await phone(22, { dark: true, width: 320, name: "Gulnara" });
  await p.page.getByRole("button", { name: /^Latınsha/ }).click(); await p.page.getByRole("button", { name: /^Jolawshı/ }).waitFor(); await p.shot("07-rol-320"); await p.page.getByRole("button", { name: /^Jolawshı/ }).click(); await p.btn(share).click();
  await p.page.getByText("Házirshe taksi joq").waitFor(); await p.shot("08-bosh-royxat");

  log("haydovchi e'lon beradi");
  await nav(d, "Daǵazam"); await d.shot("09-elon-yoq"); await d.btn("Daǵaza beriw").click();
  await d.btn("Daǵazanı shıǵarıw").click(); await d.page.getByRole("alert").getByText("Qay jerden hám qay jerge").waitFor();
  await pickPlace(d, "Qay jerden", "Nókis", "Oraylıq bazar"); await pickPlace(d, "Qay jerge", "Kegeyli", "Kegeyli orayı");
  await d.btn("Daǵazanı shıǵarıw").click(); await d.page.getByText("Bahanı jazıń yamasa").waitFor(); await sleep(400); await d.shot("10-narx-xatosi");
  await d.page.getByPlaceholder("Mısalı: 20 000").fill("20000"); await d.shot("11-elon-formasi");
  await d.btn("Daǵazanı shıǵarıw").click(); await d.page.getByRole("button", { name: /^\+1/ }).waitFor(); await sleep(400); await d.shot("12-mening-elonim");

  log("yo'lovchida darhol chiqadi");
  await seats(p, 4).waitFor({ timeout: 3000 }); await sleep(1700); await p.shot("13-taksi-kartasi");
  assert.ok(await p.page.getByText("20 000 swm").isVisible());

  log("+1 → boshqa telefonda 2 soniya ichida");
  let t0 = Date.now(); await d.page.getByRole("button", { name: /^\+1/ }).click(); await seats(p, 3).waitFor({ timeout: 2000 }); console.log(`  ilovadan: ${Date.now() - t0} ms`);
  for (let i = 0; i < 40 && !s.calls.some((c) => c.method === "sendMessage" && c.body.text.includes("🚕") && c.body.chat_id === 11); i++) await sleep(100);
  const id = (await s.api(11, "GET", "/boot")).data.mine[0];
  t0 = Date.now(); await s.press(11, `take:${id.id}:${id.rev}`); await seats(p, 2).waitFor({ timeout: 2000 }); console.log(`  bot chatidan: ${Date.now() - t0} ms`);
  await d.page.locator("text=/^2$/").first().waitFor({ timeout: 2000 });

  log("qo'ng'iroq oynasi: raqam faqat bosilganda keladi");
  assert.equal(await p.page.getByText("+998 90 000 00 11").count(), 0);
  await p.page.getByRole("button", { name: /^Qońıraw etiw/ }).click(); await p.page.getByText("+998 90 000 00 11").waitFor(); assert.equal(await p.page.locator("a[href^='tel:']").getAttribute("href"), "tel:+998900000011"); await sleep(300); await p.shot("14-qongiroq");
  await p.btn("Shaǵım").click(); await radio(p.page, "Nadurıs nomer").click(); await sleep(300); await p.shot("15-shikoyat"); await p.btn("Shaǵım jiberiw").click(); await p.page.getByText("Shaǵım qabıl etildi").waitFor(); await p.page.getByRole("dialog").waitFor({ state: "detached" });

  log("to'ldi → ro'yxatdan tushadi, −1 → qaytadi");
  await sleep(300); // ilova 250 ms ichidagi ikkinchi tegishni hisoblamaydi, oldingi +1 dan uzoqlashamiz
  for (let i = 0; i < 2; i++) { await d.page.getByRole("button", { name: /^\+1/ }).click(); await sleep(300); }
  await d.page.getByText("Toldı", { exact: true }).waitFor(); await d.shot("16-toldi"); await p.page.getByText("Házirshe taksi joq").waitFor({ timeout: 2000 });
  await d.page.getByRole("button", { name: /^−1/ }).click(); await seats(p, 1).waitFor({ timeout: 2000 });

  log("aloqa uzilsa son ortga qaytadi va yozuv chiqadi");
  await d.ctx.setOffline(true); await d.page.getByRole("button", { name: /^\+1/ }).click(); await d.page.getByText("Baylanıs joq. Qayta urınıń.").waitFor({ timeout: 8000 });
  await d.page.locator("text=/^1$/").first().waitFor(); await d.ctx.setOffline(false);

  log("muddat ilovadan uzaytiriladi, aloqa uzilsa saqlangan ro'yxat turadi");
  const e = 33, set = (duration, warn) => s.api(ADMIN, "PUT", "/admin/settings", { duration, warn });
  await s.api(e, "GET", "/boot"); await s.api(e, "PATCH", "/me", { alphabet: "lat", role: "passenger", botOk: true }); await s.contact(e);
  await set(30, 15); const ad = (await s.api(e, "POST", "/posts", { kind: "pass", fromStop: 1, toStop: 3, people: 2, price: null, note: "" })).data.post; await set(90, 45);
  const x = await phone(e, { live: false }); await seats(x, 1).waitFor(); await nav(x, "Daǵazam"); await x.btn("Uzaytıw").click(); await x.page.getByText("ǵa shekem uzaytıldı").waitFor(); await x.btn("Uzaytıw").waitFor({ state: "detached" }); await x.shot("16b-uzaytirildi");
  assert.ok((await s.api(e, "GET", "/boot")).data.mine[0].exp - ad.exp > 3000);
  await x.cut(); await x.page.getByText("Jańalanbay atır").waitFor(); await x.page.route("**/api/**", (r) => r.abort());
  await nav(x, "Taksiler"); await x.btn("Filtr").click(); await x.page.getByRole("dialog").getByRole("button", { name: /^Qay jerge/ }).click(); await radio(x.page, "Qálegen jer").first().click(); /* kengroq filtr: telefondagi ro'yxat uni to'liq qoplamaydi, lekin baribir turadi */ await x.btn("Tayın").click(); await x.btn("Taksilerdi kóriw").or(x.btn("Kórsetiw: 1 taksi")).click(); await seats(x, 1).waitFor();
  await s.api(e, "POST", `/posts/${ad.id}/op`, { op: "close", key: crypto.randomUUID() }); await set(90, 15);
  await x.page.unroute("**/api/**"); await sleep(5000); assert.ok(x.tried() <= 4, `${x.tried()} marta ulanishga urindi`); // ulanib darhol yopilsa ham oralig'i uzayib boradi
  // Server bekatlarni bermasa (juda tez-tez ochilgan) va telefonda nusxasi yo'q bo'lsa, kirish ekranida qotib qolmaydi
  await x.page.addInitScript(() => localStorage.clear()); await x.page.route("**/api/boot*", async (r) => { const response = await r.fetch(); await r.fulfill({ response, json: { ...(await response.json()), places: null } }); });
  await x.page.reload(); await x.page.getByText("Baylanıs joq", { exact: true }).waitFor(); await x.page.unroute("**/api/boot*"); await x.btn("Qayta urınıw").click(); await x.page.getByRole("navigation").waitFor(); await x.ctx.close();

  log("ketma-ket bosishlar: aloqasiz ham, ilova yopilganda ham son to'g'ri qoladi");
  const q = 44; await s.api(q, "GET", "/boot"); await s.api(q, "PATCH", "/me", { alphabet: "lat", role: "passenger", botOk: true }); await s.contact(q);
  await s.api(q, "POST", "/posts", { kind: "pass", fromStop: 1, toStop: 3, people: 2, price: null, note: "" });
  const y = await phone(q), more = y.page.getByRole("button", { name: /^\+1/ }), tap = async (n) => { for (let i = 0; i < n; i++) { await more.click(); await sleep(270); } };
  await nav(y, "Daǵazam"); await more.waitFor(); await sleep(300);
  await y.ctx.setOffline(true); await tap(5); await y.page.locator("text=/^2$/").first().waitFor({ timeout: 2500 }); await y.ctx.setOffline(false);
  let sent = 0; await y.page.route("**/op", async (r) => { sent++; await sleep(1500); await r.continue(); });
  await tap(3); assert.equal(sent, 1); await hide(y.page, true); await sleep(200); assert.equal(sent, 3); await hide(y.page, false);
  await sleep(2000); assert.equal((await s.api(q, "GET", "/boot")).data.mine[0].people, 5); await y.page.locator("text=/^5$/").first().waitFor();

  log("raqami boshqa hisobga o'tdi: qayta ulashguncha server bezovta qilinmaydi");
  let lives = 0; y.page.on("websocket", () => lives++);
  const from = { id: 45, is_bot: false, first_name: "x" }; await s.api(45, "GET", "/boot");
  await fetch(`${s.base}/bot/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": "local-secret" }, body: JSON.stringify({ update_id: 99999, message: { message_id: 1, date: 1, chat: { ...from, type: "private" }, from, contact: { phone_number: "998900000044", first_name: "x", user_id: 45 } } }) });
  await y.btn(share).waitFor({ timeout: 15000 }); lives = 0; await sleep(6000); assert.equal(lives, 0);
  await y.btn(share).click(); await y.page.getByRole("navigation").waitFor({ timeout: 9000 }); await sleep(500); assert.equal(lives, 1); await y.ctx.close();

  log("qayta ochish: tezlik va so'rovlar soni");
  const p2 = await p.ctx.newPage(); let api = 0;
  await p2.route("https://telegram.org/**", (r) => setTimeout(() => r.abort().catch(() => {}), 1500)); // Telegram skripti sekin, keyin umuman kelmaydi
  await p2.route("**/api/**", (r) => r.abort()); // server ham: ro'yxat endi Telegram skriptini kutmaydi, aloqa yo'qligi alohida beriladi
  t0 = Date.now(); await p2.goto(p.url, { waitUntil: "commit" }); await seats({ page: p2 }, 1).waitFor(); const seen = Date.now() - t0; console.log(`  saqlangan ro'yxat: ${seen} ms`); assert.ok(seen < 1000);
  await p2.getByText("da saqlanǵan dizim").waitFor(); if (shots) await p2.screenshot({ path: `${shots}/17-aloqa-yoq.png` });
  // Fonda server so'ralmaydi, ekranga qaytganda darhol so'raladi
  let asked = 0; p2.on("request", (r) => { if (r.url().includes("/api/")) asked++; });
  await hide(p2, true); await p2.evaluate(() => dispatchEvent(new Event("online"))); await sleep(400); assert.equal(asked, 0); await hide(p2, false); await sleep(400); assert.ok(asked > 0);
  // Sessiya eskirgan, Telegram skripti esa kelmagan: yopish tugmasi baribir ishlaydi
  await p2.addInitScript(() => { const w = /** @type {any} */ (window); w.TelegramWebviewProxy = { postEvent: (/** @type {string} */ n) => { (w.__sent ??= []).push(n); } }; }); await p2.unroute("**/api/**"); await p2.route("**/api/**", (r) => r.fulfill({ status: 401, json: { e: "auth" } }));
  await p2.reload({ waitUntil: "commit" }); await p2.getByRole("button", { name: "Qosımshanı jabıw" }).click(); assert.ok((await p2.evaluate(() => /** @type {any} */ (window).__sent)).includes("web_app_close")); await p2.close();
  p.page.on("request", (r) => { if (r.url().includes("/api/")) api++; }); p.page.on("websocket", () => api++);
  await p.page.reload(); await seats(p, 1).waitFor(); await sleep(1500); console.log(`  server so'rovlari: ${api}`); assert.ok(api <= 5);

  log("yo'lovchi e'loni, kirill, haydovchida ko'rinishi");
  await nav(p, "Profil"); await p.page.getByRole("button", { name: /^Álipbe/ }).click(); await p.page.getByRole("button", { name: /^Әлипбе/ }).waitFor(); await p.shot("18-profil-kirill"); await nav(p, "Дағазам"); await p.btn("Маған такси керек").click();
  await pickPlace(p, "Қай жерден", "Нөкис", "Автовокзал", "Тайын"); await pickPlace(p, "Қай жерге", "Кегейли", "Кегейли базары", "Тайын");
  await radio(p.page, "Режелестирилген").click(); await p.page.getByLabel("Саат").selectOption("06"); await p.page.getByLabel("Минут").selectOption("45"); await p.page.getByRole("button", { name: /\+1$/ }).click(); await p.page.getByPlaceholder("Мысалы: жүгим бар").fill("Eki sumka bar"); await p.shot("19-yolovchi-formasi");
  await p.btn("Дағазаны шығарыў").click(); await p.btn("Такси таптым").waitFor(); await sleep(400); await p.shot("20-yolovchi-eloni");
  await p.page.getByRole("button", { name: /^\+1/ }).click(); await p.page.locator("text=/^3$/").first().waitFor();
  await nav(d, "Jolawshılar"); await radio(d.page, "Rejelestirilgen (1)").click(); await d.page.getByText("Erteń 06:45").waitFor({ timeout: 3000 }); await d.page.getByRole("img", { name: "3 adam" }).waitFor(); await d.page.getByRole("button", { name: /^Qońıraw etiw/ }).waitFor(); await d.shot("21-yolovchilar");

  log("manzildan manzilga: faqat shu filtrda ko'rinadi");
  await nav(p, "Дағазам"); await p.btn("Дағазаны жабыў").click(); await sleep(300); await p.shot("22-yopish"); await p.btn("Аўа, жабыў").click(); await p.btn("Маған такси керек").waitFor();
  assert.equal((await s.api(22, "POST", "/posts", { kind: "pass", fromStop: 1, toStop: 3, door: true, people: 2, price: null, note: "", seats: 0, date: null, time: null })).status, 200);
  await radio(d.page, "Házir (1)").click(); await d.page.getByText("Mánzilge", { exact: true }).waitFor(); await d.btn("Filtr").click(); await d.page.getByRole("dialog").getByRole("button", { name: /^Qay jerden/ }).click(); await radio(d.page, "Nókis").click();
  await d.page.getByRole("radio", { name: /^Mánzilden mánzilge/ }).click(); await sleep(300); await d.shot("23-filtr-joy"); await d.btn("Tayın").click(); await d.shot("24-filtr"); await d.btn("Kórsetiw: 2 adam").click(); await d.page.getByText("Nókis → Qálegen jer").waitFor();

  log("jo'nadi, qaytaman");
  await nav(d, "Daǵazam"); await d.page.getByText("Usı jónelistegi jolawshılar").waitFor(); await d.btn("Kettim").click(); await d.page.getByText("Aq jol!").waitFor(); await sleep(1500); await d.shot("25-jonadi"); await d.btn("Qaytıwǵa daǵaza beriw").click();
  await d.page.getByRole("button", { name: /^Qay jerden.*Kegeyli orayı/ }).waitFor(); await d.btn("Artqa").click(); await d.btn("Qaytaman").waitFor(); await d.shot("26-songgi-elon");

  log("bot xabaridagi «qayta berish» tugmasi formani ochadi");
  const l = await phone(11, { path: `/?go=repeat-${id.id}` }); await l.page.getByRole("button", { name: /^Qay jerden.*Oraylıq bazar/ }).waitFor();

  log("profil: rol almashadi, mashina o'zgaradi");
  await nav(d, "Profil"); await d.shot("28-profil"); await d.btn("Mashinanı ózgertiw").click(); assert.equal(await d.page.getByLabel("Mámleketlik nomeri").inputValue(), "A 123 BC"); await radio(d.page, "Mámleketlik").click(); await d.page.getByLabel("Mámleketlik nomeri").fill("456xyz"); await d.btn("Saqlaw").click(); await d.page.getByRole("img", { name: /95 456 XYZ/ }).waitFor();
  await d.btn("Telefon nomerin ózgertiw").click(); await sleep(300); await d.shot("29-telefon-oynasi"); await d.btn(share).click(); await d.page.getByText("Nomer ózgermedi").waitFor({ timeout: 9000 }); await d.page.getByRole("dialog").waitFor({ state: "detached" });
  await radio(d.page, "Jolawshı").click(); await d.page.getByRole("navigation").getByRole("button", { name: "Taksiler" }).waitFor();
  await nav(p, "Профил"); await radio(p.page, "Айдаўшы").click(); await p.btn("Аўа, алмастырыў").click(); await p.page.getByText("Машинаңызды қосың").waitFor(); await p.shot("30-mashinasiz");

  log("admin bo'limi");
  await s.api(ADMIN, "PATCH", "/me", { alphabet: "lat", role: "passenger", botOk: true }); await s.contact(ADMIN);
  const a = await phone(ADMIN), back = () => a.btn("Artqa").click(), open = async (k) => { await a.page.getByRole("button", { name: new RegExp(`^${k}`) }).click(); await a.page.getByRole("heading", { name: k, level: 1 }).waitFor(); await sleep(400); };
  await nav(a, "Profil"); await a.btn("Admin bólimi").click(); await a.page.getByText("Búgingi daǵazalar").waitFor(); await sleep(400);
  await a.btn("Tezlikti ólshew").click(); await a.page.getByText(/Baza: \d+ ms, janlı baylanıs: \d+ ms/).waitFor(); await a.shot("31-admin");
  await open("Rayonlar"); await a.page.getByRole("button", { name: /^Nókis Oraylıq/ }).click(); await a.shot("32-rayonlar");
  await a.btn("Bándirgi qosıw").click(); await a.page.getByLabel("Latınsha").fill("Aeroport"); assert.equal(await a.page.getByLabel("Kirillshe").inputValue(), "Аеропорт"); await a.btn("Saqlaw").click(); await a.page.getByText("Аеропорт").waitFor(); await a.page.getByRole("dialog").waitFor({ state: "detached" }); await back();
  await p.page.reload(); // ochiq ilova yangi bekatni 30-40 soniyada o'zi oladi, sinov kutib turmaydi
  await nav(p, "Жолаўшылар"); await p.btn("Филтр").click(); await p.page.getByRole("dialog").getByRole("button", { name: /^Қай жерден/ }).click(); await radio(p.page, "Нөкис").click(); await radio(p.page, "Аеропорт").waitFor({ timeout: 3000 }); await sleep(300); await p.shot("33-filtr-kirill");
  await open("Shaǵımlar"); await a.page.getByText("Nadurıs nomer").waitFor(); await a.shot("34-shikoyatlar"); await a.btn("Kórildi").click(); await a.page.getByText("Jańa shaǵım joq").waitFor(); await back();
  await open("Paydalanıwshılar"); await a.page.getByRole("searchbox").fill("0000022"); await a.btn("Bloklaw").click(); await sleep(300); await a.shot("35-bloklash"); await a.btn("Awa, bloklaw").click(); await a.page.getByText("Bloklanǵan", { exact: true }).waitFor(); await p.page.getByText("Аккаунт блокланған").waitFor({ timeout: 3000 }); await p.shot("36-bloklangan");
  await a.btn("Bloktan shıǵarıw").click(); await a.btn("Bloklaw").waitFor(); await back();
  await open("Sazlawlar"); await a.page.getByRole("button", { name: /jabılıwı −10/ }).click(); await a.btn("Saqlaw").click(); await a.page.getByText("Saqlandı").waitFor(); await a.shot("37-sozlamalar"); assert.equal((await s.api(ADMIN, "GET", "/admin/settings")).data.duration, 80); await back();
  await open("Jurnal"); await a.page.getByText("Sazlaw ózgerdi").nth(3).waitFor(); assert.equal(await a.page.getByText("Sazlaw ózgerdi").count(), 4); /* uchtasi muddat qadamidan */ await a.shot("38-jurnal"); await back();
  await open("Daǵazalar"); await a.shot("39-elonlar"); await back(); assert.equal(await a.page.getByText("Toparlar").count(), 0);

  log("akkauntni o'chirish boshiga qaytaradi");
  await d.btn("Akkauntti óshiriw").click(); await d.btn("Awa, óshiriw").click(); await d.page.getByRole("button", { name: /^Latınsha/ }).waitFor();

  log("gorizontal siljish yo'q");
  for (const [n, x] of Object.entries({ d, p, a, l })) assert.ok(await x.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), n);
  assert.deepEqual(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|WebSocket/.test(e)), []);
  console.log("\nHammasi o'tdi");
} catch (e) {
  console.error(`\nXATO: "${step}"\n`, e, "\nBrauzer:", errors, "\n", s.log().slice(-2500));
  if (shots) for (const [i, c] of browser.contexts().entries()) for (const [j, pg] of c.pages().entries()) await pg.screenshot({ path: `${shots}/xato-${i}-${j}.png` }).catch(() => {});
  process.exitCode = 1;
} finally { await browser.close(); await s.stop(); }
