# Taksi mini app: to’liq ish rejasi

Dec 23, 2026 · @Aytmurat

Telegram mini app tumanlararo taksilarni bitta jonli ro’yxatga yig’adi: kim hozir qaysi yo’nalishda yuryapti va nechta joyi qolgan. Ish 7 ta fazadan iborat (0–6), keyingi faza oldingisi “Tugadi, agar” shartidan o’tgach boshlanadi.

> **Holat, 2026-12-23.** `[x]` kod yozilgan va mahalliy testdan o’tgan. `[ ]` hisob, odam yoki haqiqiy telefon kerak.
> Qisman tayyor: matnlar ikki alifboda yig’ilgan, o’qib chiqish qoldi (docs/matnlar.md). Avtomatik joylash yozilgan, Cloudflare kalitlari kerak.
> Limit statistikasi soxta javob bilan sinalgan, haqiqiy hisobda tekshirilmagan. Sekin internet va aloqa uzilishi brauzerda sinalgan, telefonda emas.
> QR kod (`npm run qr`) va video matni (docs/qollanma.md) tayyor.

## Qoidalar

Loyiha notijorat: hamma uchun bepul, maqsadi odamlarga qulaylik. Ilova faqat Telegram ichida ishlaydi. To’lov, xarita, ichki chat va reyting yo’q: odamlar telefonda kelishadi, pulni o’zlari to’laydi.

| Mavzu | Qoida |
| --- | --- |
| Rollar | Yo’lovchi, haydovchi, admin. Bir odam yo’lovchi va haydovchi rolini profildan almashtira oladi. |
| Telefon | Ikkala rol uchun majburiy, faqat Telegram’ning “Raqamni ulashish” oynasi orqali olinadi. |
| Haydovchi ma’lumoti | Mashina turi, markasi, rangi, davlat raqami, yo’lovchi o’rinlari soni. Admin tasdig’i kerak emas. |
| Yo’nalish | Faqat admin qo’shgan bekatlardan tanlanadi: tuman → bekat. Boshida Nókis va Kegeyli, keyin faqat kerakli tumanlar birma-bir yoqiladi. |
| Narx | Haydovchi summani yozadi yoki “Kelishiladi”ni tanlaydi. |
| Jo’nash vaqti | “Hozir, to’lsa ketaman” yoki rejalashtirilgan: bugun/ertaga aniq soat, masalan ertaga 07:30. Vaqt faqat Toshkent bo’yicha (GMT+5). |
| Faol e’lon | Haydovchida bir vaqtda bitta “Hozir” va bitta rejalashtirilgan e’lon. Yo’lovchida bitta e’lon. |
| O’rin hisobi | +1 = odam o’tirdi, bo’sh joy bittaga kamayadi. −1 = odam tushib qoldi, joy bittaga ko’payadi. |
| Muddat | To’lmagan e’lonni egasi o’zi yopadi, yopmasa 1,5 soatda avtomatik yopiladi. Aniq soatli e’londa hisob jo’nash vaqtidan boshlanadi. |
| Uzaytirish | Yopilishiga 15 daqiqa qolganda bot so’raydi. “Uzaytirish” yana 1,5 soat beradi. |
| Yo’lovchi raqami | Faqat haydovchi bo’lib ro’yxatdan o’tganlarga ko’rinadi. Yo’lovchi uni butunlay yashirishi mumkin. |
| Til | Qoraqalpoq tili, Latin va Kirill grafikasida. |

## E’lon hayoti

*Diagram: Ro'yxatda faqat faol e'lon ko'rinadi (E'lon holatlari)*

+ E'lon berildi
+ Faol
+ To'ldi
+ Yopildi
+ E'lon berildi → Faol
+ Faol → To'ldi: +1, 0 joy qoldi
+ To'ldi → Faol: −1, joy bo'shadi
+ Faol → Yopildi: muddat o'tdi yoki egasi yopdi
+ To'ldi → Yopildi: jo'nadi yoki muddat o'tdi
+ Yopildi → E'lon berildi: qayta e'lon berish
+ Faol → Faol: Uzaytirish: yana 1,5 soat

To’lgan e’lon ro’yxatdan darhol tushadi, lekin haydovchi −1 bossa, muddati tugamagan bo’lsa qaytadi. Yo’lovchi e’loni ham shu yo’ldan yuradi, faqat unda o’rin hisobi yo’q.

## Texnik tuzilma

*Diagram: Hamma so'rov bitta Worker orqali o'tadi (Tizim qismlari)*

+ Cloudflare
  + Worker · imzoni tekshiradi · o'rin hisobini yuritadi · bot xabarlarini yuboradi · mini app fayllarini beradi
  + Durable Object · jonli yangilanish
  + D1 baza · asosiy ma'lumotlar
  + Cron · har daqiqa: muddatlar
+ Mini app · ro'yxat, e'lon, admin
+ Bot chati · +1/−1, xabarnomalar
+ Taksi guruhlari · yangilanib turuvchi post
+ Mini app ↔ Worker: API, jonli
+ Bot chati ↔ Worker: webhook
+ Worker → Taksi guruhlari: post, tahrir
+ Worker ↔ Durable Object
+ Worker ↔ D1 baza
+ Cron → Worker

D1 yagona haqiqat manbai. Durable Object faol ro’yxatning nusxasini xotirada ushlaydi va o’zgarishlarni ochiq ekranlarga tarqatadi. U o’chib yonsa, ro’yxatni D1 dan qayta oladi, ma’lumot yo’qolmaydi.

**Kod:** TypeScript, Hono (API), grammY (bot), Preact va Vite (mini app), Tailwind CSS (dizayn), D1 baza oddiy SQL bilan.

Bepul tarif sinov uchun yetadi. Quyidagi chegaralar kodda hisobga olinadi:

| Chegara | Bepul tarif | Rejadagi yechim |
| --- | --- | --- |
| Worker so’rovlari | [kuniga 100 000](https://developers.cloudflare.com/workers/platform/limits/) | Ro’yxat qayta-qayta so’ralmaydi, jonli ulanish ishlatiladi |
| Worker protsessor vaqti | [so’roviga 10 ms](https://developers.cloudflare.com/workers/platform/limits/) | Og’ir hisob yo’q, faqat baza so’rovlari |
| Tashqi so’rovlar | [bir ishga 50 ta](https://developers.cloudflare.com/workers/platform/limits/) | Bot xabarlari 20 tadan bo’lib yuboriladi |
| D1 hajmi | [500 MB](https://developers.cloudflare.com/d1/platform/limits/) | Eski e’lonlar 90 kundan keyin tozalanadi |
| Durable Object so’rovlari | [kuniga 100 000](https://developers.cloudflare.com/durable-objects/platform/pricing/) | WebSocket Hibernation: bo’sh turgan ulanish vaqt sarflamaydi |

D1 bepul tarifda [kuniga 5 million qator o’qish va 100 000 qator yozish](https://developers.cloudflare.com/d1/platform/pricing/) beradi. Limitlar har kuni Toshkent vaqti bilan 05:00 da yangilanadi.

**Maqsad: butunlay bepul tarifda ishlash.** Taxminiy sig’im kuniga 10 000 marta ochilish, ya’ni 2 500 ga yaqin kunlik foydalanuvchi. Hisob: bitta ochilishga 5 ta so’rov va 300 qator o’qish, bir odam kuniga 4 marta ochadi. Haqiqiy sarf yopiq sinovda o’lchanadi.

**Yozish byudjeti (taxminiy, kuniga 100 000 qatordan):**

| Amal | Kunlik soni | Bittasiga qator | Jami |
| --- | --- | --- | --- |
| Yangi e’lon | 500 | 15 | 7 500 |
| +1, −1, yopish, uzaytirish | 2 000 | 7 | 14 000 |
| Bot xabari | 5 000 | 4 | 20 000 |
| Jami |  |  | 41 500 |

**Tejash qoidalari:**

- Bitta ochilishga ko’pi bilan 5 ta Worker so’rovi
- Faol ro’yxat Durable Object xotirasida turadi, har ochilishda bazadan o’qilmaydi
- Yangilanishlar jonli ulanishdan keladi, ilova serverdan qayta-qayta so’ramaydi
- Mini app fayllari Worker’ni ishga tushirmaydi, ular [bepul va cheklovsiz](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- Kunlik sarf 70% ga yetsa, adminga Telegram orqali ogohlantirish boradi
- 90% da xabarnomalar vaqtincha to’xtaydi, e’lon va ro’yxat ishlashda davom etadi

## Ma’lumotlar bazasi

| Jadval | Nima saqlaydi | Muhim cheklov |
| --- | --- | --- |
| users | Telegram ID, ism, telefon, rol, alifbo, oxirgi yo’nalish, blok holati | Telegram ID va telefon takrorlanmaydi |
| vehicles | Turi, markasi, rangi, davlat raqami, o’rinlar soni | Bir haydovchiga bitta mashina |
| districts | Tuman nomi (Latin, Kirill), tartibi, yoqilgan/o’chirilgan | O’chirilmaydi, faqat yashiriladi |
| stops | Bekat nomi (Latin, Kirill), tumani, tartibi | O’chirilmaydi, faqat yashiriladi |
| posts | E’lon turi, qayerdan, qayerga, narx, vaqt, jami va bo’sh o’rin, necha kishi, holat, tugash vaqti | Haydovchida 1 ta “Hozir” va 1 ta rejalashtirilgan, yo’lovchida 1 ta ochiq e’lon |
| post\_events | Kim, qachon, nima qildi (+1, −1, uzaytirdi, yopdi) | Har amal kaliti takrorlanmaydi |
| groups | Ulangan guruhlar va ularning yo’nalishlari | Faqat admin yoqadi |
| group\_messages | Qaysi e’lon qaysi guruhda qaysi xabar | Postni tahrirlash uchun |
| reports | Shikoyatlar | Bir odam bir e’longa bir marta |
| outbox | Yuborilishi kerak bo’lgan bot xabarlari | Xato bo’lsa qayta uriniladi |
| settings | Muddat (90 daqiqa), ogohlantirish (15 daqiqa) va boshqalar | Faqat admin o’zgartiradi |

**Uchta qat’iy qoida:**

- Bo’sh o’rin bazaning o’zida bitta amal bilan o’zgaradi, 0 dan past yoki jami o’rindan yuqori bo’la olmaydi.
- Tugma ikki marta bosilsa, ikkinchisi hisobga olinmaydi: har amalning o’z kaliti bor.
- Butun tizim Toshkent vaqti (GMT+5) bilan ishlaydi. Telefonning o’z soat mintaqasi hisobga olinmaydi.

## Faza 0. Tayyorgarlik

### Stage 0.1. Hisoblar (Aytmurat)

- [ ] Bot nomi va foydalanuvchi nomini tanlash
- [ ] BotFather’da ikkita bot ochish: sinov uchun va asosiy
- [ ] Faqat Kettik uchun yangi Cloudflare hisobi ochish (bepul tarif, ikki bosqichli himoya yoqilgan), GitHub hisobini tayyorlash
- [ ] Bot tokenini chatga yozmaslik, faqat Cloudflare’ning maxfiy sozlamasiga kiritish
- [ ] Adminlarning Telegram ID raqamlarini aniqlash

### Stage 0.2. Ma’lumotlar (Aytmurat)

- [ ] Birinchi yo’nalish bekatlari: Nókis va Kegeyli, har birida 3–4 ta joy
- [ ] Bekat nomlarini Latin va Kirillda yozish
- [x] Ko’p uchraydigan mashina markalari va ranglari ro’yxati
- [ ] Botni qo’shish mumkin bo’lgan 1–2 ta guruh admini bilan kelishish

### Stage 0.3. Ekranlar

- [x] Asosiy ekranlarni chizish: ro’yxatdan o’tish, taksilar, yo’lovchilar, e’lon berish, mening e’lonim, admin
- [ ] Ekranlarni 2–3 haydovchi va yo’lovchiga ko’rsatib, tushunarsiz joyini tuzatish
- [ ] Barcha matnlarni ikki alifboda bitta faylga yig’ish va o’qib chiqish

**Tugadi, agar:** ekranlar tasdiqlangan, bekatlar ro’yxati tayyor, ikkala bot ochilgan bo’lsa.

## Faza 1. Poydevor

### Stage 1.1. Loyiha skeleti

- [x] Bitta repozitoriy: Worker, mini app va umumiy turlar
- [x] Sinov va asosiy muhitni ajratish: alohida bot, alohida baza
- [x] D1 jadvallarini migratsiya fayllari bilan yaratish
- [ ] GitHub’ga yuborilganda testlar o’tib, sinov muhitiga avtomatik joylanishi

### Stage 1.2. Bot va xavfsiz kirish

- [x] Webhook’ni [maxfiy kalit](https://core.telegram.org/bots/api) bilan ulash, kalitsiz so’rovni rad etish
- [x] /start buyrug’i va “Ilovani ochish” tugmasi
- [x] Mini app yuborgan [initData imzosini](https://core.telegram.org/bots/webapps) serverda tekshirish, eskirganini rad etish
- [x] Foydalanuvchini faqat tekshirilgan Telegram ID bo’yicha tanish
- [x] Telegram tashqarisida ochilsa, “Telegram orqali oching” sahifasini ko’rsatish

### Stage 1.3. Ro’yxatdan o’tish

- [x] 1-qadam: alifbo (Latın yoki Кирилл)
- [x] 2-qadam: “Siz kimsiz?” (Jolawshı yoki Aydawshı)
- [x] 3-qadam: raqamni ulashish. Ilova faqat “ulashildi” javobini oladi, raqamning o’zi botga keladi
- [x] Kelgan kontakt aynan shu odamniki ekanini Telegram ID orqali tekshirish, birovning kontaktini rad etish
- [x] Raqam kelguncha “Kutilmoqda” holati, kelmasa “Qayta urinish” tugmasi
- [x] 4-qadam, faqat haydovchiga: turi, markasi, rangi, davlat raqami, o’rinlar soni
- [x] Davlat raqami formatini tekshirish, bosh harfga o’tkazish
- [x] Botga xabar yuborish ruxsatini so’rash, aks holda xabarnomalar yetib bormaydi
- [x] Rozilik matni: raqam kimga ko’rinishi oddiy tilda yoziladi

### Stage 1.4. Profil

- [x] Ism, mashina va alifboni o’zgartirish
- [x] Rolni almashtirish; haydovchiga o’tganda mashina ma’lumoti so’raladi
- [x] Raqamni yangilash va hisobni o’chirish

### Stage 1.5. Admin: joylar

- [x] Admin bo’limi faqat ruxsat berilgan Telegram ID’larga ochiladi, tekshiruv serverda
- [x] Nókis shahri va 16 ta tuman bazaga oldindan kiritiladi: Amudaryo, Beruniy, Bo’zatov, Chimboy, Ellikqal’a, Kegeyli, Mo’ynoq, Nukus tumani, Qanliko’l, Qorao’zak, Qo’ng’irot, Shumanay, Taxiatosh, Taxtako’pir, To’rtko’l, Xo’jayli. Admin ularni yoqadi, yashiradi, tahrirlaydi va tartiblaydi; boshida faqat Nókis va Kegeyli yoqilgan
- [x] Bekat qo’shish, tahrirlash, yashirish, tartiblash
- [x] Ochiq e’loni bor bekat yashirilsa, ogohlantirish chiqadi

### Stage 1.6. Tezlik va tejash asosi

- [ ] Baza va Durable Object uchun Nukusga eng tez javob beradigan hududni sinab tanlash
- [x] Yo’nalish, holat va tugash vaqti bo’yicha indekslar; ortiqcha indeks qo’shmaslik, chunki har biri yozish limitini yeydi
- [x] Ilova ochilganda bitta so’rov: profil, sozlamalar va bekatlar birga keladi
- [x] Tuman va bekatlar telefonda saqlanadi, faqat admin o’zgartirsa qayta yuklanadi
- [x] Har o’zgarishda avtomatik tekshiruv: mini app kodi siqilgan holda 60 KB dan oshmasin

**Tugadi, agar:** yangi odam ikkala rolda ro’yxatdan o’tsa, birovning kontakti va soxta imzo rad etilsa, admin qo’shgan bekat ilovada chiqsa.

## Faza 2. E’lonlar

### Stage 2.1. Haydovchi e’loni

- [x] Qayerdan va qayerga: tuman, keyin bekat
- [x] Bir xil bekatni ikki tomonga tanlashni taqiqlash
- [x] Vaqt: “Hozir” yoki “Rejalashtirish”: bugun/ertaga va soat (masalan 07:30), o’tgan vaqt qabul qilinmaydi
- [x] Bo’sh o’rin: mashinadagi o’rinlar sonidan oshmaydi
- [x] Narx: summa yoki “Kelishiladi”
- [x] E’londan oldin ko’rib chiqish ekrani
- [x] Shu turdagi ochiq e’lon bo’lsa (“Hozir” yoki rejalashtirilgan), yangisi o’rniga o’shani ochish

### Stage 2.2. O’rinlarni boshqarish

- [x] “Mening e’lonim” ekranida katta +1 va −1 tugmalari
- [x] Xuddi shu tugmalar bot chatida: haydovchi ilovani ochmaydi
- [x] Ikkala joyda son bir xil turadi, chat xabari ham yangilanadi
- [x] 0 joy qolsa “To’ldi”, −1 bosilsa yana faol
- [x] “Jo’nadim” va “E’lonni yopish” tugmalari
- [x] “Qaytaman”: teskari yo’nalishda tayyor e’lon
- [x] “Qayta e’lon berish”: yopilgan e’lon ma’lumotlari bilan

### Stage 2.3. Yo’lovchi e’loni

- [x] Qayerdan, qayerga, vaqt, necha kishi, qisqa izoh
- [x] “Raqamimni yashirish” belgisi: haydovchi ko’radi, lekin qo’ng’iroq qila olmaydi
- [x] “Taksi topdim” tugmasi e’lonni yopadi

**Tugadi, agar:** ikki telefondan bir vaqtda +1 bosilganda son to’g’ri chiqsa, o’rin 0 dan pastga tushmasa va chat bilan ilova bir xil sonni ko’rsatsa.

## Faza 3. Jonli ro’yxat va filtr

### Stage 3.1. Ro’yxat ekranlari

- [x] Ikki bo’lim: “Taksilar” va “Yo’lovchilar”
- [x] Taksi kartasi: yo’nalish, vaqt, bo’sh joy, narx, marka, rang, davlat raqami
- [x] Yo’lovchi kartasi: yo’nalish, vaqt, necha kishi, izoh
- [x] Taksilar ikki guruhda: “Hozir” (eng yangi yangilangani tepada) va “Rejalashtirilgan” (jo’nash soati bo’yicha, “Ertaga 07:30” ko’rinishida)
- [x] Bo’sh ro’yxatda “Menga taksi kerak” e’lonini berish taklifi

### Stage 3.2. Filtr

- [x] Tepada “Qayerdan”, “Qayerga” va ularni almashtirish tugmasi
- [x] Tuman bo’yicha yoki aniq bekat bo’yicha
- [x] Necha kishi: yetarli joyi bor taksilargina chiqadi
- [x] Oxirgi yo’nalish eslab qolinadi va ilova ochilganda tanlangan turadi

### Stage 3.3. Jonli yangilanish

- [x] Durable Object va WebSocket Hibernation orqali ulanish
- [x] Yangi e’lon, o’rin o’zgarishi va yopilish ekranda o’zi yangilanadi
- [x] Jonli xabarda telefon raqami yuborilmaydi
- [x] Internet uzilsa o’zi qayta ulanadi va ro’yxatni to’liq yangilaydi
- [x] Ulanish yo’q paytda “Yangilanmayapti” yozuvi chiqadi

### Stage 3.4. Qo’ng’iroq

- [x] “Qo’ng’iroq qilish” bosilganda server ruxsatni tekshirib, raqamni beradi
- [x] Raqam ochilishini cheklash: bir odam bir soatda ko’pi bilan 30 ta
- [x] Raqam yonida “Nusxa olish” tugmasi: ayrim telefonlarda Telegram ichidan qo’ng’iroq ochilmasligi mumkin
- [ ] Android va iPhone’da alohida sinash

### Stage 3.5. Tez ochilish

- [x] Oxirgi ko’rilgan ro’yxat darhol chiqadi, “Yangilanmoqda” belgisi bilan, keyin jonli ma’lumot almashtiradi
- [x] Birinchi ro’yxat jonli ulanishning o’zidan keladi, alohida so’rov yo’q
- [x] Foydalanuvchiga faqat tanlagan yo’nalishidagi o’zgarishlar yuboriladi
- [x] Ilova 1 daqiqa yopiq tursa ulanish uziladi, qaytganda tiklanadi
- [x] +1 bosilganda son ekranda darhol o’zgaradi, server rad etsa ortga qaytadi
- [x] Admin bo’limi alohida yuklanadi, oddiy foydalanuvchi uni yuklamaydi
- [x] Telefonning o’z shrifti ishlatiladi, og’ir rasm va animatsiya yo’q

**Tugadi, agar:** bir telefonda +1 bosilganda boshqasida son 2 soniya ichida o’zgarsa, qayta ochilganda ro’yxat 1 soniyada ko’rinsa, bitta ochilish 5 tadan ortiq server so’rovi ishlatmasa, sekin internetda ham ro’yxat ochilsa, qo’ng’iroq yoki nusxa olish ikkala telefon turida ishlasa.

## Faza 4. Avtomatika va xabarnomalar

### Stage 4.1. Muddat

- [x] Tugash vaqti e’lon berilganda hisoblanadi: 1,5 soat yoki jo’nash vaqti + 1,5 soat
- [x] Har daqiqada tekshiruv: 15 daqiqa qolganlarga “Hali joy bormi?” so’rovi
- [x] Javob tugmalari: “Uzaytirish”, “To’ldi”, “Yopish”
- [x] Har muddat uchun so’rov faqat bir marta boradi
- [x] Javob bo’lmasa e’lon yopiladi va egasiga “Qayta e’lon berish” tugmasi keladi
- [x] Tekshiruv kechiksa ham muddati o’tgan e’lon ro’yxatda ko’rinmaydi: filtr tugash vaqtiga ham qaraydi

### Stage 4.2. Xabar yuborish navbati

- [x] Barcha bot xabarlari avval outbox jadvaliga yoziladi
- [x] 20 tadan bo’lib yuboriladi, [sekundiga 30 ta](https://core.telegram.org/bots/faq) chegarasidan oshmaydi
- [x] Telegram “kuting” desa, aytilgan vaqtdan keyin qayta uriniladi
- [x] Botni bloklagan odamga xabar to’xtatiladi

### Stage 4.3. Mos e’lonlar

**2026-12-25: olib tashlandi.** Bot mos e’lon haqida yozmaydi, e’lonlar ilovada jonli ko’rinadi. Quyidagi bandlar va 4.5 dagi mos e’lon qoidalari endi amal qilmaydi.

- [x] Yangi taksi chiqsa, shu yo’nalishda ochiq e’loni bor va joyi yetadigan yo’lovchilarga xabar
- [x] Yangi yo’lovchi chiqsa, shu yo’nalishdagi faol haydovchilarga xabar
- [x] Moslik tuman bo’yicha, aniq bekat xabarda ko’rsatiladi
- [x] Xabarnomani profildan o’chirish mumkin

### Stage 4.4. Talab hisobi

**2026-12-25: olib tashlandi.** Yangi dizaynda bu son yo’q, haydovchi yo’lovchilar ro’yxatining o’zini ko’radi.

- [x] Haydovchiga “Kegeyliga hozir 6 kishi kutyapti” ko’rinishida
- [x] E’lonlar soni emas, odamlar soni qo’shiladi

### Stage 4.5. Xabarnoma byudjeti

- [x] Bir odamga 10 daqiqada ko’pi bilan bitta mos e’lon xabari, bir nechta taksi bitta xabarga jamlanadi
- [x] Ilovasi ochiq odamga xabar yuborilmaydi, u o’zgarishni ekranda ko’rib turibdi
- [x] Kuniga ko’pi bilan 5 000 ta bot xabari
- [x] Muhimlik tartibi: avval “Hali joy bormi?” so’rovi, keyin mos e’lonlar

**Tugadi, agar:** sinovda 90 daqiqa o’rniga 3 daqiqa qo’yilganda so’rov, uzaytirish va yopilish to’g’ri ishlasa, hech kimga bir xil xabar ikki marta bormasa.

## Faza 5. Guruhlar va himoya

### Stage 5.1. Guruhga post

- [x] Bot guruhga qo’shilganda admin panelida “Tasdiqlash kutilmoqda” bo’lib chiqadi
- [x] Admin guruhni yoqadi va unga yo’nalishlarni biriktiradi
- [x] Haydovchi e’loni guruhga “Ochish” tugmasi bilan tushadi, tugma ilovada aynan shu e’lonni ochadi
- [x] O’rin o’zgarsa post tahrirlanadi: “2 ta joy qoldi”, “TO’LDI”, “Yopildi”
- [x] Guruhda [daqiqasiga 20 ta xabar](https://core.telegram.org/bots/faq) chegarasi bor: tez o’zgarishlar birlashtirilib, faqat oxirgi holat yuboriladi
- [x] Post o’chirilgan yoki bot chiqarilgan bo’lsa, xato tizimni to’xtatmaydi

### Stage 5.2. Shikoyat va bloklash

- [x] Har e’londa “Shikoyat”: soxta e’lon, noto’g’ri raqam, qo’pollik, boshqa
- [x] Admin odamni bloklaydi yoki blokdan chiqaradi; bloklangan odamning ochiq e’loni ham yopiladi
- [x] Blok Telegram ID va telefon raqamiga birga qo’yiladi
- [x] E’lon berishga chegara: bir odam bir soatda ko’pi bilan 5 ta

### Stage 5.3. Admin paneli

- [x] Foydalanuvchini telefon yoki davlat raqami bo’yicha topish
- [x] Ochiq e’lonlar va shikoyatlar ro’yxati
- [x] Muddat va ogohlantirish vaqtini o’zgartirish
- [x] Asosiy sonlar: bugungi e’lonlar, to’lgan taksilar, faol haydovchilar
- [x] Admin amallari jurnali

### Stage 5.4. Limit nazorati

- [x] Admin panelida kunlik sarf foizi: server so’rovlari, bazadan o’qish, bazaga yozish
- [ ] Sarf Cloudflare statistikasidan soatiga bir marta olinadi, uning o’zi limitni yemaydi
- [ ] 70%: adminga ogohlantirish
- [x] 90%: adminga qizil ogohlantirish, e’lon berish, +1/−1 va muddat ishlayveradi
- [x] Limit tugasa: “Xizmat 05:00 da tiklanadi” sahifasi va oxirgi saqlangan ro’yxat
- [x] Yangi tuman yoqilayotganda sarf 50% dan yuqori bo’lsa, ogohlantirish chiqadi

**Tugadi, agar:** guruhdagi post o’rin sonini to’g’ri ko’rsatib tursa, bloklangan odam boshqa akkauntda o’sha raqam bilan ro’yxatdan o’ta olmasa.

## Faza 6. Sinov va ishga tushirish

### Stage 6.1. To’liq sinov

- [x] Asosiy yo’l boshidan oxirigacha: ro’yxatdan o’tish → e’lon → qo’ng’iroq → +1 → to’ldi → jo’nadi
- [ ] Android, iPhone va Telegram Desktop’da ochib ko’rish
- [x] Yorug’ va qorong’i mavzu, katta shrift, kichik ekran
- [ ] Latin va Kirill matnlarni birma-bir o’qib chiqish; telefon boshqa soat mintaqasida turganda ham Toshkent vaqti chiqishini tekshirish
- [ ] Sekin internet va aloqa uzilishi
- [x] Ruxsatlar: yo’lovchi boshqa yo’lovchi raqamini, oddiy odam admin bo’limini ocholmasligi
- [x] 200 ta bir vaqtdagi ulanish bilan yuklama sinovi, ishga tushirishdan oldin: sinov va asosiy muhit bitta hisobning kunlik limitini bo’lishadi

### Stage 6.2. Asosiy muhit

- [ ] Asosiy bot, baza va maxfiy kalitlarni sozlash
- [x] Xatolar haqida adminga Telegram orqali ogohlantirish
- [ ] Bazani tiklashni bir marta amalda sinash: bepul tarifda [7 kun](https://developers.cloudflare.com/d1/platform/limits/) orqaga qaytarish mumkin
- [x] Oldingi versiyaga qaytish tartibini yozib qo’yish

### Stage 6.3. Yopiq sinov

- [ ] Faqat Nókis–Kegeyli yo’nalishi
- [ ] 5–10 ta haydovchini shaxsan ulab, +1/−1 ni ko’rsatish
- [ ] Har kuni savol: nima tushunarsiz, nima ortiqcha
- [ ] Topilgan xatolarni tuzatish

### Stage 6.4. Ochiq ishga tushirish

- [ ] 1–2 ta guruhga ulash
- [ ] Taksi turadigan joylar va mashinalarga QR kod
- [ ] Haydovchi va yo’lovchi uchun qisqa video qo’llanma
- [ ] Nókis–Kegeyli barqaror ishlagach, faqat kerakli tumanlarni birma-bir yoqish. Shart: bekatlar va haydovchilar tayyor, kunlik limit sarfi 50% dan past

**Muvaffaqiyat belgisi:** ish vaqtida ro’yxatda doim kamida 3 ta faol taksi turishi va haydovchilarning ko’pi e’lonni o’zi “To’ldi” yoki “Jo’nadim” bilan yopishi.

**Keyingi versiyaga:** yo’l ustidagi tumanlar, pochta tashish belgisi, safar ma’lumotini yaqinlarga yuborish.

## Xatarlar

| Xatar | Oldini olish |
| --- | --- |
| Haydovchi o’rin sonini yangilamaydi | Tugmalar bot chatida, 15 daqiqa qolganda so’rov, 1,5 soatda o’zi yopiladi |
| Boshida ro’yxat bo’sh | Bitta yo’nalish, avval haydovchilar, guruhlarga post |
| Soxta haydovchi (tasdiq yo’q) | Telegram tasdiqlagan raqam, shikoyat, blok |
| Yo’lovchi raqami begonaga tushadi | Raqam faqat haydovchiga, so’ralganda va cheklov bilan; yashirish imkoni |
| Guruh admini botni chiqarib yuboradi | Oldindan kelishuv; ilova guruhsiz ham ishlaydi |
| Bepul tarif chegarasi tugaydi | Sarfni kuzatish, xabarnomalarni kamaytirish, yangi tuman yoqmaslik |
| Yo’lovchi tashish va shaxsiy ma’lumot bo’yicha qonun talablari | Ochiq ishga tushirishdan oldin yurist bilan tekshirish |

## Hal qilinadigan savollar

- [ ] Bot nomi: Kettik (Кеттик). Username bo’shligi BotFather’da tekshiriladi.
- [ ] Nókis va Kegeylidagi aniq bekatlar qaysilar?
- [ ] Admin kimlar bo’ladi?
- [ ] Qaysi guruhlarga bot qo’shiladi?
- [x] Yo’lovchi raqami faqat haydovchilarga ko’rinishi ma’qulmi? Ha, tasdiqlandi (2026-12-23).
- [x] Aniq soatli e’londa 1,5 soat jo’nash vaqtidan hisoblanishi ma’qulmi? Ha, tasdiqlandi (2026-12-23).

## Manbalar

- [Telegram Mini Apps](https://core.telegram.org/bots/webapps)
- [Telegram Bot API](https://core.telegram.org/bots/api)
- [Telegram botlar: xabar chegaralari](https://core.telegram.org/bots/faq)
- [Cloudflare Workers chegaralari](https://developers.cloudflare.com/workers/platform/limits/)
- [Cloudflare D1 chegaralari](https://developers.cloudflare.com/d1/platform/limits/)
- [Durable Objects narxlari](https://developers.cloudflare.com/durable-objects/platform/pricing/)
