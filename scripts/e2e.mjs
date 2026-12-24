// Asosiy yo'l boshidan oxirigacha, ikkita "telefon"da: npm run e2e [rasmlar papkasi]
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ADMIN, initData, sleep, startStack } from "./lib.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const shots = process.argv[2]; if (shots) mkdirSync(shots, { recursive: true });

const browser = await chromium.launch(); // avval: ochilmasa server ishga tushmaydi va qolib ketmaydi
const s = await startStack(8791);
const errors = [];
let step = "";
const log = (m) => { step = m; console.log("•", m); };

async function phone(id, { dark = false, width = 390, path = "/", tz = "America/New_York", name } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 780 }, timezoneId: tz, deviceScaleFactor: 1, locale: "en-US" });
  ctx.setDefaultTimeout(6000);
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
  await page.goto(url);
  const btn = (n) => page.getByRole("button", { name: n, exact: true });
  return { page, ctx, url, btn, shot: async (n) => { if (shots) { await sleep(150); await page.screenshot({ path: `${shots}/${n}.png` }); } } };
}
const pickPlace = async (p, which, d, stop) => { await p.page.getByRole("button", { name: new RegExp(`^${which}`) }).first().click(); await p.page.getByRole("dialog").getByRole("button", { name: d, exact: true }).click(); await p.page.getByRole("dialog").getByRole("button", { name: stop, exact: true }).click(); };

try {
  await s.api(ADMIN, "GET", "/boot");
  for (const [district, lat, cyr] of [[1, "Oraylıq bazar", "Орайлық базар"], [1, "Avtovokzal", "Автовокзал"], [2, "Kegeyli orayı", "Кегейли орайы"], [2, "Kegeyli bazarı", "Кегейли базары"]]) assert.equal((await s.api(ADMIN, "POST", "/admin/stops", { district, lat, cyr })).status, 200);

  log("Telegram tashqarisida");
  const out = await browser.newPage(); await out.goto(s.base); await out.getByText("Telegram arqalı ashıń").waitFor(); await out.close();

  log("haydovchi ro'yxatdan o'tadi");
  const d = await phone(11, { name: "Azamat" });
  await d.btn("Latınsha").waitFor(); await d.shot("01-alifbo"); await d.btn("Latınsha").click();
  await d.page.getByText("Aydawshı", { exact: true }).waitFor(); await d.shot("02-rol"); await d.page.getByText("Aydawshı", { exact: true }).click();
  await d.btn("Nomerdi jiberiw").waitFor(); await d.shot("03-telefon"); await d.btn("Nomerdi jiberiw").click();
  await d.page.locator("select").waitFor(); await d.page.locator("select").selectOption("Cobalt");
  await d.btn("Aq").click(); await d.page.getByPlaceholder("95 A 123 BC").fill("95 a 123 bc"); await d.shot("04-mashina"); await d.btn("Saqlaw").click();
  await d.page.getByRole("tab", { name: "Jolawshılar" }).waitFor();

  log("yo'lovchi ro'yxatdan o'tadi (qorong'i mavzu, kichik ekran)");
  const p = await phone(22, { dark: true, width: 320, name: "Gulnara" });
  await p.btn("Latınsha").click(); await p.page.getByText("Jolawshı", { exact: true }).click(); await p.btn("Nomerdi jiberiw").click();
  await p.page.getByText("Házirshe taksi joq").waitFor(); await p.shot("05-bosh-royxat");

  log("haydovchi e'lon beradi");
  await d.page.getByRole("button", { name: "Daǵazam" }).click(); await d.btn("Daǵaza beriw").click();
  await pickPlace(d, "Qay jerden", "Nókis", "Oraylıq bazar"); await pickPlace(d, "Qay jerge", "Kegeyli", "Kegeyli orayı");
  await d.page.getByRole("radio", { name: "Summa" }).click(); await d.page.getByPlaceholder("Mısalı: 20 000").fill("20000"); await d.shot("06-elon-formasi");
  await d.btn("Kórip shıǵıw").click(); await d.btn("Daǵazanı shıǵarıw").waitFor(); await d.shot("07-korib-chiqish");
  await d.btn("Daǵazanı shıǵarıw").click(); await d.btn("+1 Otırdı").or(d.page.getByRole("button", { name: /\+1/ })).first().waitFor(); await d.shot("08-mening-elonim");

  log("yo'lovchida darhol chiqadi");
  await p.page.getByText("4 orın bos").waitFor({ timeout: 3000 }); await p.shot("09-taksi-kartasi");
  assert.ok(await p.page.getByText("20 000 sum").isVisible());

  log("+1 → boshqa telefonda 2 soniya ichida");
  let t0 = Date.now(); await d.page.getByRole("button", { name: /^\+1/ }).click(); await p.page.getByText("3 orın bos").waitFor({ timeout: 2000 }); console.log(`  ilovadan: ${Date.now() - t0} ms`);
  for (let i = 0; i < 40 && !s.calls.some((c) => c.method === "sendMessage" && c.body.text.includes("🚕") && c.body.chat_id === 11); i++) await sleep(100);
  const id = (await s.api(11, "GET", "/boot")).data.mine[0];
  t0 = Date.now(); await s.press(11, `take:${id.id}:${id.rev}`); await p.page.getByText("2 orın bos").waitFor({ timeout: 2000 }); console.log(`  bot chatidan: ${Date.now() - t0} ms`);
  await d.page.locator("text=/^2$/").first().waitFor({ timeout: 2000 });

  log("qo'ng'iroq oynasi");
  await p.btn("Qońıraw etiw").click(); await p.page.getByText("+998 90 000 00 11").waitFor(); assert.equal(await p.page.locator("a[href^='tel:']").getAttribute("href"), "tel:+998900000011"); await p.shot("10-qongiroq");
  await p.page.getByRole("button", { name: "Jabıw" }).click();

  log("to'ldi → ro'yxatdan tushadi, −1 → qaytadi");
  await sleep(300); // ilova 250 ms ichidagi ikkinchi tegishni hisoblamaydi, oldingi +1 dan uzoqlashamiz
  for (let i = 0; i < 2; i++) { await d.page.getByRole("button", { name: /^\+1/ }).click(); await sleep(300); }
  await d.page.getByText("Toldı", { exact: true }).waitFor(); await d.shot("11-toldi"); await p.page.getByText("Házirshe taksi joq").waitFor({ timeout: 2000 });
  await d.page.getByRole("button", { name: /^−1/ }).click(); await p.page.getByText("1 orın bos").waitFor({ timeout: 2000 });

  log("aloqa uzilsa son ortga qaytadi va yozuv chiqadi");
  await d.ctx.setOffline(true); await d.page.getByRole("button", { name: /^\+1/ }).click(); await d.page.getByText("Baylanıs joq. Qayta urınıń.").waitFor({ timeout: 8000 });
  await d.page.locator("text=/^1$/").first().waitFor(); await d.ctx.setOffline(false);

  log("qayta ochish: tezlik va so'rovlar soni");
  const p2 = await p.ctx.newPage(); let api = 0;
  await p2.route("https://telegram.org/**", (r) => setTimeout(() => r.abort(), 3000)); // Telegram skripti sekin ham bo'lsin
  t0 = Date.now(); await p2.goto(p.url, { waitUntil: "commit" }); await p2.getByText("1 orın bos").waitFor(); const seen = Date.now() - t0; console.log(`  saqlangan ro'yxat: ${seen} ms`); assert.ok(seen < 1000); await p2.close();
  p.page.on("request", (r) => { if (r.url().includes("/api/")) api++; }); p.page.on("websocket", () => api++);
  await p.page.reload(); await p.page.getByText("1 orın bos").waitFor(); await sleep(1500); console.log(`  server so'rovlari: ${api}`); assert.ok(api <= 5);

  log("yo'lovchi e'loni, kirill, haydovchida ko'rinishi");
  await p.page.getByRole("button", { name: "Profil" }).click(); await p.page.getByRole("radio", { name: "Кириллше" }).click(); await p.page.getByRole("button", { name: "Дағазам" }).click(); await p.btn("Маған такси керек").click();
  await pickPlace(p, "Қай жерден", "Нөкис", "Автовокзал"); await pickPlace(p, "Қай жерге", "Кегейли", "Кегейли базары");
  await p.page.getByRole("radio", { name: "Режелестириў" }).click(); await p.page.getByLabel("Саат").selectOption("06"); await p.page.getByLabel("Минут").selectOption("45"); await p.page.getByRole("button", { name: /\+1$/ }).click(); await p.page.getByPlaceholder("Мысалы: жүгим бар").fill("Eki sumka bar"); await p.shot("12-yolovchi-formasi");
  await p.btn("Көрип шығыў").click(); await p.btn("Дағазаны шығарыў").click(); await p.btn("Такси таптым").waitFor(); await p.shot("13-yolovchi-eloni");
  await d.page.getByRole("button", { name: "Dizim" }).click(); await d.page.getByRole("tab", { name: "Jolawshılar" }).click(); await d.page.getByText("Erteń 06:45").waitFor({ timeout: 3000 }); await d.shot("14-yolovchilar");

  log("jo'nadi, qaytaman");
  await d.page.getByRole("button", { name: "Daǵazam" }).click(); await d.btn("Kettim").click(); await d.btn("Qaytaman").waitFor(); await d.shot("15-jonadi"); await d.btn("Qaytaman").click();
  await d.page.getByRole("button", { name: /^Qay jerden.*Kegeyli orayı/ }).waitFor();

  log("bot havolasi e'lonni ochadi");
  const me = (await s.api(22, "GET", "/boot")).data.mine[0];
  const l = await phone(11, { path: `/?go=p-${me.id}` }); await l.page.getByRole("dialog").getByText("Eki sumka bar").waitFor(); await l.shot("16-havola");
  const l2 = await phone(11, { path: `/?go=repeat-${id.id}` }); await l2.page.getByRole("button", { name: /^Qay jerden.*Oraylıq bazar/ }).waitFor();

  log("admin bo'limi");
  await s.api(ADMIN, "PATCH", "/me", { alphabet: "lat", role: "passenger" }); await s.contact(ADMIN);
  const a = await phone(ADMIN); await a.page.getByRole("button", { name: "Profil" }).click(); await a.shot("17-profil"); await a.btn("Admin bólimi").click(); await a.page.getByText("Búgingi daǵazalar").waitFor(); await a.shot("18-admin");
  await a.page.getByRole("tab", { name: "Orınlar" }).click(); await a.page.getByRole("button", { name: /^Nókis \/ Нөкис/ }).click(); await a.shot("19-orinlar");
  await a.page.getByRole("button", { name: "Bándirgi qosıw" }).click(); await a.page.getByLabel("Latınsha").fill("Aeroport"); assert.equal(await a.page.getByLabel("Kirillshe").inputValue(), "Аеропорт"); await a.btn("Saqlaw").click(); await a.page.getByText("Aeroport / Аеропорт").waitFor();
  await p.page.getByRole("button", { name: "Дизим" }).click(); await p.page.getByRole("button", { name: /^Қай жерден/ }).click(); await p.page.getByRole("dialog").getByRole("button", { name: "Нөкис", exact: true }).click(); await p.page.getByText("Аеропорт").waitFor({ timeout: 3000 }); await p.shot("20-filtr");
  for (const k of ["Daǵazalar", "Shaǵımlar", "Paydalanıwshılar", "Toparlar", "Sazlawlar", "Jurnal"]) { await a.page.getByRole("tab", { name: k }).click(); await sleep(200); }

  log("gorizontal siljish yo'q");
  for (const [n, x] of Object.entries({ d, p, a })) assert.ok(await x.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), n);
  assert.deepEqual(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|WebSocket/.test(e)), []);
  console.log("\nHammasi o'tdi");
} catch (e) {
  console.error(`\nXATO: "${step}"\n`, e, "\nBrauzer:", errors, "\n", s.log().slice(-2500));
  if (shots) for (const [i, c] of browser.contexts().entries()) for (const [j, pg] of c.pages().entries()) await pg.screenshot({ path: `${shots}/xato-${i}-${j}.png` }).catch(() => {});
  process.exitCode = 1;
} finally { await browser.close(); await s.stop(); }
