# Kettik

Tumanlararo taksilarning bitta jonli ro'yxati, Telegram mini app. Bepul va notijorat.

- Reja va bajarilgan ishlar: [docs/REJA.md](docs/REJA.md)
- Barcha matnlar ikki alifboda: [docs/matnlar.md](docs/matnlar.md)
- Haydovchi va yo'lovchi uchun qo'llanma matni: [docs/qollanma.md](docs/qollanma.md)

## Papkalar

| Papka | Nima bor |
| --- | --- |
| `shared/` | Umumiy turlar, qoidalar, vaqt (GMT+5), barcha matnlar (`texts.ts`) |
| `worker/` | Server: `api.ts`, `bot.ts`, `hub.ts` (jonli ro'yxat), `sender.ts` (xabar navbati), `cron.ts`, `admin.ts`, `usage.ts` |
| `app/` | Mini app (Preact) |
| `migrations/` | D1 baza jadvallari. Yangisi: `npx wrangler d1 migrations create DB <nom>`. Kompozit kalitli jadval `WITHOUT ROWID` bilan yaratiladi (yozish limiti uchun) |
| `test/`, `scripts/` | Testlar, brauzer va yuklama sinovi, QR kod |

## Kompyuterda ishlatish

Node.js 22 kerak.

```sh
npm ci
npm run check    # turlar, yig'ish, 60 KB chegarasi, testlar
npm run e2e      # ikki "telefon"da asosiy yo'l (birinchi marta: npx playwright install chromium)
npm run load     # 200 ta jonli ulanish
```

`e2e` va `load` soxta Telegram bilan, faqat kompyuterning o'zida ishlaydi va hech qanday limitni sarflamaydi.

## Ishga tushirish

Avval sinov (`staging`), keyin xuddi shu qadamlar asosiy muhit (`production`) uchun.

1. **BotFather.** Ikkita bot oching. Har birida Bot Settings → Configure Mini App bo'limida Main Mini App'ni yoqing va 3-qadamdagi `APP_URL` manzilini yozing. Usiz QR kod ilovani ochmaydi. Bot Settings → Allow Groups? ni o'chiring: bot guruhlar bilan ishlamaydi.
2. **Cloudflare.** Yangi hisob oching (bepul tarif, ikki bosqichli himoya), keyin:
   ```sh
   npx wrangler login
   npx wrangler d1 create kettik-staging --location eeur
   npx wrangler d1 create kettik --location eeur
   ```
3. **`wrangler.jsonc`.** `STAGING_...`, `PRODUCTION_...` va `SUBDOMAIN` so'zlarini haqiqiysiga almashtiring: `database_id`, `BOT_USERNAME` (@ belgisisiz), `APP_URL`. Admin ID'larini bu faylga yozmang: repo ochiq.
4. **Joylash.** `npm run deploy:staging`
5. **Maxfiy kalitlar.** Ularni chatga ham, faylga ham yozmang, buyruq o'zi so'raydi:
   ```sh
   npx wrangler secret put BOT_TOKEN --env staging
   npx wrangler secret put WEBHOOK_SECRET --env staging   # openssl rand -hex 32
   npx wrangler secret put ADMIN_IDS --env staging        # adminlarning Telegram ID'lari, vergul bilan
   npx wrangler secret put SETUP_KEY --env staging        # ixtiyoriy, faqat 6-qadam uchun: openssl rand -hex 32
   ```
   `ADMIN_IDS` ilgari `wrangler.jsonc` da oddiy o'zgaruvchi edi. O'sha versiya joylangan muhitda shu nomli maxfiy kalitni qo'yib bo'lmaydi («binding name already in use»): avval 4-qadam bilan yangi versiyani joylang (eski o'zgaruvchi o'chadi), keyin kalitni kiriting. Oraliqda ilova hamma uchun ishlaydi, faqat admin bo'limi va adminga xabarlar o'chiq turadi. 6-qadam esa `ADMIN_IDS` kiritilgandan keyin bajariladi: usiz sozlash rad etiladi va webhook'ga tegilmaydi.
6. **Botni ulash** (webhook, menyu tugmasi). Avval 5-qadamdagi `BOT_TOKEN`, `WEBHOOK_SECRET` va `ADMIN_IDS` kiritilgan bo'lsin; biror sozlama xato bo'lsa, javobda sababi yoziladi:
   ```sh
   read -rs KEY   # SETUP_KEY, u kiritilmagan bo'lsa WEBHOOK_SECRET; ekranda ko'rinmaydi
   printf 'x-setup-key: %s' "$KEY" | curl -X POST <APP_URL>/bot/setup -H @-; unset KEY
   ```
   Shunda kalit buyruqlar tarixida ham, jarayonlar ro'yxatida ham qolmaydi.
7. **Bekatlar.** Botni oching, ro'yxatdan o'ting: Profil → Admin bólimi → Rayonlar hám bándirgiler. Tumanlar bazada tayyor, bekatlar bo'sh.
8. **Limit nazorati.** Cloudflare'da Account Analytics: Read ruxsatli token oching va `CF_API_TOKEN`, `CF_ACCOUNT_ID` nomlari bilan 5-qadamdagidek qo'shing. Usiz 70% va 90% ogohlantirishlari ishlamaydi.

### GitHub orqali avtomatik joylash

Repozitoriy sozlamalarida `CLOUDFLARE_API_TOKEN` va `CLOUDFLARE_ACCOUNT_ID` sirlarini hamda `DEPLOY_STAGING` = `true` o'zgaruvchisini qo'shing. Shundan keyin `main`ga tushgan kod testlardan o'tsa, sinov muhitiga o'zi joylanadi. Asosiy muhit faqat qo'lda: Actions → «Asosiy muhitga joylash».

### Hududni tanlash

Nukusdan turib admin hisobi bilan `/api/admin/latency` so'rovi baza (`d1`) va jonli obyekt (`hub`) javob vaqtini millisekundda beradi. Baza hududi yaratilganda tanlanadi (`--location weur`, `eeur`, `apac`), obyektniki `DO_HINT` bilan. Ikkalasi bir joyda bo'lsin. Obyekt hududi birinchi ishga tushganda belgilanadi va keyin o'zgarmaydi, shuning uchun sinovni birinchi foydalanuvchidan oldin o'tkazing.

## Muammo chiqsa

| Holat | Nima qilinadi |
| --- | --- |
| Yangi versiya buzuq | `npx wrangler rollback --env production`. Baza o'zgarmaydi, shuning uchun migratsiyalar eski kodni buzmaydigan bo'lsin. |
| Bazani orqaga qaytarish | `npx wrangler d1 time-travel info kettik --env production`, keyin `npx wrangler d1 time-travel restore kettik --timestamp=<vaqt> --env production`. Bepul tarifda 7 kun. Oldin sinov bazasida mashq qiling. |
| Xatolarni ko'rish | `npx wrangler tail --env production`. Adminlarga ham Telegram orqali keladi. |
| Bot javob bermayapti | 6-qadamni qaytaring. |

## Muhim qarorlar

- **Limitlar** (`shared/rules.ts`): bitta odamga kuniga 500 ta o'zgarish (+1/−1, profil), 100 ta raqam va 10 ta shikoyat. E'lonni yopish hech qachon cheklanmaydi. Hisob 05:00 da yangilanadi, raqam va shikoyatniki oxirgi 24 soat bo'yicha.
- **Yangi haydovchi** mashina kiritgan birinchi sutkada soatiga 10 ta yo'lovchi raqamini ochadi (keyin 30). Bitta davlat raqami ikki hisobda bo'lsa, adminga xabar boradi.
- **Raqam** 90 kunda bir marta, yoki bitta e'londa ikki kishi «Nadurıs nomer» desa, keyingi e'londan oldin qayta tasdiqlanadi.
- **Blok:** Telegram ID muddatsiz, telefon raqami 180 kunga (SIM boshqaga o'tishi mumkin). Har birini admin bo'limidagi «Bloklanǵanlar»dan alohida yechish mumkin.
- **Hisob o'chirilsa,** ma'lumotlar bir kunda yo'qoladi. Ko'rilmagan shikoyati bo'lsa, raqam va shikoyat admin ko'rguncha, ko'pi bilan 30 kun saqlanadi.
- **Admin bo'limi** ilova ochilganidan 2 soat keyin qayta kirishni so'raydi. Kimning raqami qidirilgani jurnalga yoziladi.
- **Muddatni sinash:** admin sozlamalarida 3 va 1 daqiqa qo'yib ko'rish mumkin.
- **Xabar takrorlanmasligi:** xabar yuborilishidan oldin «yuborildi» deb belgilanadi. Server aynan shu lahzada o'chib qolsa, bitta xabar yo'qolishi mumkin, lekin ikki marta bormaydi.
- **Raqam boshqa hisobga o'tsa:** Telegram tasdiqlagan yangi egasi oladi, eski hisobdagi e'lon yopiladi.
- **Rol almashsa:** eski roldagi ochiq e'lonlar yopiladi.
- **Kirill matnlar** lotindan avtomatik olinadi (`shared/translit.ts`), alohida tarjima qilinmaydi.
