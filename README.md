# Kettik

Tumanlararo taksilarning bitta jonli ro'yxati, Telegram mini app. Foydalanuvchilar uchun bepul, notijorat.

Kod litsenziyasi hali tanlanmagan (`LICENSE` fayli yo'q): u qo'shilmaguncha hamma huquq muallifda, koddan foydalanish uchun ruxsat so'rang.

- Reja va bajarilgan ishlar: [docs/REJA.md](docs/REJA.md)
- Barcha matnlar ikki alifboda: [docs/matnlar.md](docs/matnlar.md)
- Haydovchi va yo'lovchi uchun qo'llanma matni: [docs/qollanma.md](docs/qollanma.md)
- Qanday ma'lumot qancha saqlanadi (maxfiylik siyosati uchun qoralama, tasdiqlanmagan): [docs/maxfiylik.md](docs/maxfiylik.md)

## Papkalar

| Papka | Nima bor |
| --- | --- |
| `shared/` | Umumiy turlar, qoidalar, vaqt (GMT+5), barcha matnlar (`texts.ts`) |
| `worker/` | Server: `api.ts`, `bot.ts`, `hub.ts` (jonli ro'yxat), `sender.ts` (xabar navbati), `cron.ts`, `admin.ts`, `usage.ts` |
| `app/` | Mini app (Preact) |
| `migrations/` | D1 baza jadvallari. Yangisi: `npx wrangler d1 migrations create DB <nom>`. Kompozit kalitli jadval `WITHOUT ROWID` bilan yaratiladi (yozish limiti uchun) |
| `test/`, `scripts/` | Testlar, brauzer va yuklama sinovi, joylash tekshiruvi (`release.mjs`), QR kod |

## Kompyuterda ishlatish

Node.js 22 kerak.

```sh
npm ci
npm run check    # turlar, lint, yig'ish, 60 KB chegarasi, testlar
npm run e2e      # ikki "telefon"da asosiy yo'l (birinchi marta: npx playwright install chromium)
npm run load     # 200 ta jonli ulanish
```

`e2e` va `load` soxta Telegram bilan, faqat kompyuterning o'zida ishlaydi va hech qanday limitni sarflamaydi. Port har safar bo'shlaridan tanlanadi. `npm run e2e -- shots` har qadamning rasmini `shots/` ga saqlaydi.

Serverni qo'lda ochib ko'rish:

```sh
cp .dev.vars.example .dev.vars   # sinov qiymatlari, haqiqiy token kerak emas
npm run db:local                 # jadvallar: birinchi marta va yangi migratsiyadan keyin
npm run dev                      # http://localhost:8787
```

Brauzerda faqat «Telegram arqalı ashıń» sahifasi chiqadi, bu xato emas: kirish uchun Telegram imzosi kerak. Ekranlarni kompyuterda `e2e` rasmlaridan, haqiqiy botda esa sinov muhitidan ko'ring.

Paketni yangilash: `npm install <paket>@<versiya>`, keyin `npm run check` va `npm run e2e`. (`npm update` npm 10 da «edgesOut» xatosi bilan to'xtashi mumkin.)

## Ishga tushirish

Avval sinov (`staging`), keyin xuddi shu qadamlar asosiy muhit (`production`) uchun.

1. **BotFather.** Ikkita bot oching. Har birida Bot Settings → Configure Mini App bo'limida Main Mini App'ni yoqing va 3-qadamdagi `APP_URL` manzilini yozing. Usiz QR kod ilovani ochmaydi. Bot Settings → Allow Groups? ni o'chiring: bot guruhlar bilan ishlamaydi.
2. **Cloudflare.** Yangi hisob oching (bepul tarif, ikki bosqichli himoya), keyin:
   ```sh
   npx wrangler login
   npx wrangler d1 create kettik-staging --location eeur --update-config=false
   npx wrangler d1 create kettik --location eeur --update-config=false
   ```
3. **`wrangler.jsonc`.** Fayldagi sinov muhiti qiymatlari (bot, baza, manzil) shu loyiha muallifiniki, o'z hisobingizda ular ishlamaydi. `env.staging` va `env.production` ichida uchtadan qiymatni almashtiring:

   | Maydon | Qayerdan olinadi |
   | --- | --- |
   | `database_id` | 2-qadamdagi `d1 create` javobi. Har muhitniki o'z bazasi |
   | `BOT_USERNAME` | BotFather, @ belgisisiz |
   | `APP_URL` | `https://<name>.<subdomen>.workers.dev`, oxirida / yo'q. `name` faylda tayyor, subdomen: Cloudflare → Workers & Pages. BotFather'dagi manzil ham shu |

   `APP_URL` o'zgarsa, `app/public/_headers` dagi `connect-src` da ham o'sha muhit manzilini almashtiring (`https://` o'rniga `wss://`): mos kelmasa, test yiqiladi va GitHub joylamaydi.

   Ixtiyoriy: `vars` ga `"SUPPORT": "https://t.me/<admin yoki guruh>"` qo'shilsa, bloklangan odam ekranida «Adminge jazıw» tugmasi chiqadi.

   Yana biri, `ADMIN_IDS`, maxfiy kalit bo'lib kiritiladi (5-qadam), bu faylga yozmang: repo ochiq. To'ldirilmagan yoki xato qiymat bo'lsa, joylash bazaga tegmasdan to'xtaydi.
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
   Shunda kalit buyruqlar tarixida ham, jarayonlar ro'yxatida ham qolmaydi. Oxirida tekshiring: `npm run health:staging`. U baza va kalitlar joyidaligini ko'radi, 5-qadamgacha «XATO» deyishi tabiiy.
7. **Bekatlar.** Botni oching, ro'yxatdan o'ting: Profil → Admin bólimi → Rayonlar hám bándirgiler. Tumanlar bazada tayyor, bekatlar bo'sh.
8. **Limit nazorati.** Cloudflare'da Account Analytics: Read ruxsatli token oching va `CF_API_TOKEN`, `CF_ACCOUNT_ID` nomlari bilan 5-qadamdagidek qo'shing. Usiz 70% va 90% ogohlantirishlari ishlamaydi.

### GitHub orqali avtomatik joylash

Settings → Environments bo'limida ikkita muhit oching va kalitlarni repo darajasida emas, har birining o'zida saqlang: `CLOUDFLARE_API_TOKEN` va `CLOUDFLARE_ACCOUNT_ID`.

| Muhit | Qo'shimcha himoya |
| --- | --- |
| `staging` | Deployment branches: faqat `main` |
| `production` | Deployment branches: faqat `main`; Required reviewers: kamida bir kishi |

Ikki muhitga **alohida** token oching (My Profile → API Tokens: Workers Scripts Edit, D1 Edit; IP yoki muddat chegarasi bilan). Bitta Cloudflare hisobidagi token hisobning hamma Worker'i va bazasiga yetadi, to'liq ajratish uchun production alohida hisobda bo'lsin: shunda kunlik limit ham alohida. Repo darajasidagi eski kalitlar ham ishlayveradi, lekin ularni istalgan branch'dagi workflow o'qiy oladi: muhitlarga ko'chirgach o'chiring.

Keyin Settings → Secrets and variables → Actions → Variables (repo darajasida) da `DEPLOY_STAGING` = `true`. Shundan keyin `main`ga tushgan kod testlardan va brauzer sinovidan o'tsa, sinov muhitiga o'zi joylanadi va `/api/health` tekshiriladi. Asosiy muhit faqat qo'lda: Actions → «Asosiy muhitga joylash»; undan oldin ham xuddi shu sinovlar qaytadan o'tadi.

`main` himoyasi: Settings → Rules da `check` va `e2e` ni majburiy qiling. Settings → Code security da secret scanning va push protection'ni yoqing.

### Kuzatuv

Xatolar va limit haqida bot adminlarga o'zi yozadi. Lekin bot, cron yoki bazaning o'zi to'xtasa, xabar beradigan narsa qolmaydi, shuning uchun tashqi tekshiruv kerak:

- `GET /api/health`: 200 `{"ok":true}` yoki 503 `{"ok":false}`. Baza va kalitlarni tekshiradi.
- `GET /api/health?full`: yana cron oxirgi 2,5 soatda ishlagani, webhook joyidaligi va admin kiritilgani. Joylagandan keyin birinchi 5-daqiqagacha (masalan, 14:05) 503 berishi mumkin.

`MONITOR_URL` repo o'zgaruvchisiga production `APP_URL` ni yozsangiz, `monitor.yml` buni yarim soatda bir tekshiradi va yiqilsa GitHub email yuboradi. GitHub jadvali kechikishi mumkin, repo 60 kun jim tursa to'xtaydi. Tezroq xabar kerak bo'lsa, istalgan bepul monitorda `<APP_URL>/api/health?full` ni 5 daqiqada bir tekshirtiring (kuniga 288 so'rov). Cloudflare → Notifications da Workers va D1 ogohlantirishlarini ham email'ga yoqing.

Loglarda so'rov yozuvlari o'chirilgan (`invocation_logs: false`), faqat xatolar qoladi. Birinchi joylashdan keyin bir marta tekshiring: ilovani oching, keyin Cloudflare → Workers & Pages → `kettik-staging` → Observability da `sec-websocket-protocol` ni qidiring. Hech narsa topilmasligi kerak.

### Hududni tanlash

Baza hududi yaratilganda tanlanadi (`--location weur`, `eeur`, `apac`), jonli obyektniki `DO_HINT` bilan. Ikkalasi bir joyda bo'lsin. Obyekt hududi birinchi ishga tushganda belgilanadi va keyin o'zgarmaydi, shuning uchun hududni **sinov muhitida** o'lchab tanlang, asosiy muhitni undan keyin joylang.

Nukusdagi internetda ilovani admin hisobi bilan oching: Profil → Admin bólimi → «Tezlikti ólshew». 3–5 marta bosing.

Javobda so'rov tushgan Cloudflare nuqtasi, `DO_HINT`, baza va jonli obyekt vaqti (millisekund) chiqadi. Biri ikkinchisidan ancha katta bo'lsa, hududlar mos emas:

- **Boshqa hududni sinash:** `npx wrangler delete --env staging` (jonli obyekt va maxfiy kalitlar ham o'chadi), `DO_HINT` ni o'zgartiring va yangi `--location` bilan 2–7-qadamlarni qaytaring. Yaxshi chiqqan qiymatlarni `env.production` ga ham yozing.
- **Muhitda foydalanuvchilar bor:** `DO_HINT` ni almashtirish endi ta'sir qilmaydi. Faqat bazani obyekt yoniga ko'chirish mumkin: yangi `--location` va pastdagi «7 kundan uzoq nusxa» tartibi.

### O'z domeni va so'rovlar chegarasi

`workers.dev` manzili oldiga so'rovlar chegarasini qo'yib bo'lmaydi, kunlik limit esa hisobdagi hamma so'rovni sanaydi. O'z domenida Cloudflare ortiqcha so'rovni Worker'gacha to'xtatadi. Buni foydalanuvchilar kelishidan oldin qiling: eski bot xabarlaridagi tugmalar eski manzilni ochadi.

1. Domenni Cloudflare hisobiga ulang (Add a domain).
2. `wrangler.jsonc`, `env.production` ichiga: `"workers_dev": false, "preview_urls": false, "routes": [{ "pattern": "<domen>", "custom_domain": true }]`. `APP_URL` = `https://<domen>`.
3. `app/public/_headers`: `connect-src` da `wss://<domen>`, `/*` ostiga `Strict-Transport-Security: max-age=31536000` qatori.
4. Joylang, BotFather'dagi manzilni almashtiring, 6-qadamni qaytaring. `MONITOR_URL` bo'lsa, uni ham.
5. Cloudflare → domen → Security → Rate limiting rules: `starts_with(http.request.uri.path, "/api/")`, IP bo'yicha. `/bot/webhook` ni qo'shmang: Telegram hamma xabarni bir necha IP'dan yuboradi. Mobil operatorda ko'p odam bitta IP'dan chiqadi, shuning uchun chegarani kengroq oling (masalan, 10 soniyada 100 ta) va birinchi kunlari Security → Events da oddiy odamlar to'silmayotganini ko'ring.

Bu bitta manbadan kelgan oqimni sekinlashtiradi, lekin to'liq kafolat emas: 100 000 so'rov kuniga sekundiga 1,2 ta degani. Kunlik chegara faqat pullik Workers tarifida yo'q. Domen ham, tarif ham olinmasa, limit tugagan kuni xizmat 05:00 gacha to'xtashi mumkin. Sinov muhitini alohida Cloudflare hisobida ochsangiz, u asosiy muhitning limitini yemaydi.

### Migratsiya yozish

Migratsiya koddan **oldin** yuradi, `wrangler rollback` esa uni qaytarmaydi. Demak, har migratsiyadan keyin eski kod ham ishlashi kerak:

1. Ustun yoki jadval **qo'shiladi** va yangi kod joylanadi.
2. O'chirish yoki qayta nomlash faqat **keyingi** versiyada, joylangan kod uni ishlatmay qo'ygach. Test (`test/coverage.test.ts`) `DROP` va `RENAME` bor yangi faylni to'xtatadi: tartibga amal qilinganini tekshirib, fayl nomini ro'yxatga qo'shing.

## Muammo chiqsa

Buyruqlar asosiy muhit uchun; sinovda `production` o'rniga `staging`, `kettik` o'rniga `kettik-staging`.

| Holat | Nima qilinadi |
| --- | --- |
| Yangi versiya buzuq | `npx wrangler rollback --env production`, keyin `npm run health:production`. Baza o'zgarmaydi (yuqorida, «Migratsiya yozish»). Bitta istisno: `0005` dan oldingi versiyalarga qaytib bo'lmaydi. |
| Joylash yarmida yiqildi | Migratsiya o'tib, kod joylanmagan bo'lsa, eski kod yangi bazada ishlayveradi. Sababini tuzatib, joylashni qaytaring: o'tgan migratsiya ikkinchi marta yurmaydi. Migratsiyaning o'zi yiqilsa, o'sha fayl to'liq bekor bo'ladi. |
| Bazani orqaga qaytarish | Pastdagi «Bazani tiklash». |
| Xatolarni ko'rish | `npx wrangler tail --env production`. Adminlarga ham Telegram orqali keladi. `tail` chiqishini hech kimga yubormang: so'rov sarlavhalarida kirish ma'lumoti bo'lishi mumkin. |
| Bot javob bermayapti | `npm run health:production`, keyin 6-qadamni qaytaring. |
| Kunlik limit tugadi | Xizmat 05:00 da o'zi tiklanadi, ilova saqlangan ro'yxatni ko'rsatib turadi. Keyin admin bo'limida (yoki Cloudflare panelida) qaysi ko'rsatkich o'sganini ko'ring. Bir odamdan kelsa, bloklang; oddiy o'sish bo'lsa, pullik tarif kerak. |
| Baza (D1) uzildi | Kod tuzatmaydi: cloudflarestatus.com ni ko'ring. Avval yozilgani yo'qolmaydi, navbatdagi xabarlar tiklangach ketadi. Kuting, qayta joylamang. |
| Bot tokeni oshkor bo'ldi | BotFather → `/revoke`, `npx wrangler secret put BOT_TOKEN --env production`, 6-qadam. Hamma foydalanuvchi ilovani qayta ochishi kerak bo'ladi. |
| `WEBHOOK_SECRET` oshkor bo'ldi | Yangisini `secret put` bilan kiriting va **darhol** 6-qadamni bajaring: oraliqda Telegram xabarlari rad etiladi, keyin Telegram ularni qayta yuboradi. |
| Cloudflare tokeni oshkor bo'ldi | Cloudflare → API Tokens → Roll, yangisini GitHub muhitiga yozing. `npx wrangler deployments list --env production` da begona joylash yo'qligini ko'ring. |
| Admin qo'shish yoki olib tashlash | `npx wrangler secret put ADMIN_IDS --env production`: **to'liq** ro'yxat, eskisining o'rniga yoziladi. Yangi admin botga `/start` bossin, aks holda ogohlantirishlar unga bormaydi. |
| Soxta e'lonlar, qo'pollik | Admin bólimi → Shaǵımlar yoki Paydalanıwshılar → Bloklaw. Xato bloklangan bo'lsa: Bloklanǵanlar. |
| Bloklangan odam ma'lumotini o'chirishni so'radi | Ilova unga ochilmaydi, shuning uchun qo'lda: pastdagi «Hisobni qo'lda o'chirish». Blokdagi Telegram ID va raqam qoladi. |

### Bazani tiklash

Bepul tarifda oxirgi 7 kunning istalgan daqiqasiga qaytish mumkin. **Tiklangan vaqtdan keyingi hamma yozuv yo'qoladi**, shuning uchun avval bitta e'lon yoki bekatni qo'lda tuzatib bo'lmasligiga ishonch hosil qiling. Birinchi marta sinov muhitida mashq qiling: bu tartib haqiqiy bazada hali sinalmagan.

1. Hozirgi holatni yozib oling, xato bo'lsa shunga qaytiladi: `npx wrangler d1 time-travel info kettik --env production`
2. Kim bloklangani va hozir qaysi hisoblar borligini saqlab qo'ying: tiklash oraliqdagi bloklarni bekor qiladi, o'chirilgan hisoblarni esa qaytaradi:
   ```sh
   npx wrangler d1 execute DB --env production --remote --command "SELECT value FROM blocks; SELECT id FROM users WHERE deleted_at IS NULL"
   ```
3. `npx wrangler d1 time-travel restore kettik --timestamp=<vaqt, masalan 2026-12-25T09:30:00Z> --env production`
4. Eski xabarlar ikkinchi marta ketmasin va ilovalar bekatlarni qayta yuklasin:
   ```sh
   npx wrangler d1 execute DB --env production --remote --command "UPDATE outbox SET status = 'dropped' WHERE status = 'pending'; UPDATE settings SET value = CAST(value AS INTEGER) + 1000 WHERE key = 'places_v'"
   ```
5. Joylashni qaytaring (`npm run deploy:production`): undan keyingi migratsiyalar ham qayta yuradi. Jonli ro'yxat ko'pi bilan 10 daqiqada bazaga tenglashadi.
6. 2-qadamdagi bloklarni admin bo'limidan qayta qo'ying. Bazada bor, lekin 2-qadam ro'yxatida yo'q hisoblarni egalari o'chirgan edi: ularni qo'lda o'chiring.

### Hisobni qo'lda o'chirish

`<ID>` o'rniga Telegram ID (bir nechta bo'lsa, vergul bilan). Ma'lumot darhol tozalanadi, qatorning o'zi bir kundan keyin yo'qoladi:

```sh
npx wrangler d1 execute DB --env production --remote --command "UPDATE posts SET status = 'closed', rev = rev + 1, note = '' WHERE owner_id IN (<ID>); DELETE FROM vehicles WHERE user_id IN (<ID>); UPDATE users SET name = '', phone = NULL, phone_kept = NULL, role = NULL, alphabet = NULL, last_from = NULL, last_to = NULL, deleted_at = unixepoch() WHERE id IN (<ID>)"
```

### 7 kundan uzoq nusxa

Haftada bir marta, tunda (nusxa olinayotganda baza so'rovlarga javob bermay turishi mumkin):

```sh
mkdir -p backup
npx wrangler d1 export DB --env production --remote --no-data --output backup/1-jadvallar.sql
npx wrangler d1 export DB --env production --remote --no-schema --output backup/2-malumot.sql
tar c -C backup 1-jadvallar.sql 2-malumot.sql | gpg -c -o "backup/kettik-$(date +%F).tar.gpg" && rm backup/*.sql
```

Ikki fayl, chunki bitta to'liq fayl qaytadan yuklanmaydi: jadvallar alifbo tartibida yoziladi va `vehicles`, `posts` bog'langan `users` dan oldin keladi. Ichida telefon raqamlari bor: repoga, chatga va GitHub artifact'iga qo'ymang (`backup/` git'ga tushmaydi), parolni alohida saqlang, 90 kundan eskisini o'chiring.

Tiklash: `gpg -d <fayl> | tar x -C backup`, `d1 create` bilan yangi baza, `database_id` ni almashtirish, keyin **joylashdan oldin** tartib bilan `npx wrangler d1 execute DB --env production --remote --file backup/1-jadvallar.sql`, so'ng `2-malumot.sql`, oxirida «Bazani tiklash»ning 4–6-qadamlari.

## Muhim qarorlar

- **Limitlar** (`shared/rules.ts`): bitta odamga kuniga 500 ta o'zgarish (+1/−1, profil), 100 ta raqam va 10 ta shikoyat. E'lonni yopish hech qachon cheklanmaydi. Hisob 05:00 da yangilanadi, raqam va shikoyatniki oxirgi 24 soat bo'yicha.
- **Yangi haydovchi** mashina kiritgan birinchi sutkada soatiga 10 ta yo'lovchi raqamini ochadi (keyin 30). Bitta davlat raqami ikki hisobda bo'lsa, adminga xabar boradi.
- **Raqam** 90 kunda bir marta, yoki bitta e'londa ikki kishi «Nadurıs nomer» desa, keyingi e'londan oldin qayta tasdiqlanadi.
- **Blok:** Telegram ID muddatsiz, telefon raqami 180 kunga (SIM boshqaga o'tishi mumkin). Har birini admin bo'limidagi «Bloklanǵanlar»dan alohida yechish mumkin.
- **Hisob o'chirilsa,** ma'lumotlar bir kunda yo'qoladi. Ko'rilmagan shikoyati bo'lsa, raqam va shikoyat admin ko'rguncha, ko'pi bilan 30 kun saqlanadi.
- **Admin bo'limi** ilova ochilganidan 2 soat keyin qayta kirishni so'raydi. Kimning raqami qidirilgani jurnalga yoziladi.
- **Muddatni sinash:** admin ekranida eng kami 30 va 5 daqiqa. Sinov muhitida 3 va 1 daqiqa SQL bilan qo'yiladi, tugagach xuddi shu buyruq bilan `90` va `15` qaytariladi:
  ```sh
  npx wrangler d1 execute DB --env staging --remote --command "UPDATE settings SET value = '3' WHERE key = 'duration'; UPDATE settings SET value = '1' WHERE key = 'warn'"
  ```
- **Xabar takrorlanmasligi:** xabar yuborilishidan oldin «yuborildi» deb belgilanadi. Server aynan shu lahzada o'chib qolsa, bitta xabar yo'qolishi mumkin, lekin ikki marta bormaydi.
- **Raqam boshqa hisobga o'tsa:** Telegram tasdiqlagan yangi egasi oladi, eski hisobdagi e'lon yopiladi.
- **Rol almashsa:** eski roldagi ochiq e'lonlar yopiladi.
- **Kirill matnlar** lotindan avtomatik olinadi (`shared/translit.ts`), alohida tarjima qilinmaydi.
