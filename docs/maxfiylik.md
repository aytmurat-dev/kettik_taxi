# Maxfiylik: QORALAMA

> **Bu hujjat tasdiqlanmagan va foydalanuvchilar uchun emas.** Unda faqat kod hozir nima qilishi yozilgan. Yurist ko'rmagan, ilovadan havola qilinmagan. `[TO'LDIRISH: ...]` joylarini egasi yoki yurist to'ldiradi. Kod o'zgarsa, jadvallar qayta tekshirilsin.

## To'ldirilishi kerak

- `[TO'LDIRISH: operator — kim javobgar, rasmiy nomi va manzili]`
- `[TO'LDIRISH: murojaat uchun aloqa va javob muddati]`
- `[TO'LDIRISH: ma'lumotni qayta ishlashning huquqiy asosi, rozilik matni yetarlimi]`
- `[TO'LDIRISH: ma'lumot chet eldagi serverda saqlanishi mumkinmi, ro'yxatdan o'tkazish yoki lokalizatsiya talabi bormi]`
- `[TO'LDIRISH: telefonli, lekin uzoq vaqt kirmagan hisob qancha saqlanadi]`
- `[TO'LDIRISH: yosh chegarasi]`
- `[TO'LDIRISH: foydalanish shartlari — xizmat haydovchini tekshirmasligi va safar uchun javobgarlik]`
- `[TO'LDIRISH: kuchga kirgan sana; qoraqalpoq, o'zbek va rus tilidagi yakuniy matn]`

## Nima yig'iladi

| Ma'lumot | Qachon | Nega |
| --- | --- | --- |
| Telegram ID va ism | Ilova birinchi ochilganda, ro'yxatdan o'tishdan oldin | Odamni tanish |
| Telefon raqami | «Nomerdi jiberiw» bosilib, Telegram oynasida tasdiqlanganda | Ikkinchi tomon qo'ng'iroq qilishi |
| Rol, alifbo, oxirgi yo'nalish | Tanlanganda | Ilova ko'rinishi |
| Mashina: turi, markasi, rangi, davlat raqami, o'rinlar | Haydovchi kiritganda | Yo'lovchi mashinani tanishi |
| E'lon: yo'nalish, vaqt, narx, odamlar soni, izoh | E'lon berilganda | Ro'yxat |
| E'londagi amallar (+1, −1, yopish) va vaqti | Har bosishda | Takror bosishni sanamaslik, nizoni tekshirish |
| Kim qaysi e'lonning raqamini ochgani | Raqam ochilganda | Raqam yig'uvchilarni cheklash |
| Shikoyat: kim, qaysi e'lon, sababi | Yuborilganda | Admin ko'rib chiqishi |

Joylashuv (GPS), to'lov ma'lumoti, kontaktlar ro'yxati va xabarlar mazmuni bazaga yozilmaydi. Botga yozilgan boshqa xabarlar saqlanmaydi. Reklama yoki tahlil xizmati ulanmagan.

## Kim ko'radi

| Kim | Nimani |
| --- | --- |
| Ro'yxatdan o'tganlar (raqamini tasdiqlagan har kim) | Ochiq e'lon: ism, yo'nalish, vaqt, narx, izoh, mashina va davlat raqami. Telefon raqami ro'yxatda yo'q |
| Haydovchilar | Yo'lovchining raqami, uning ochiq e'loni bo'yicha so'raganda |
| Yo'lovchilar va boshqa haydovchilar | Haydovchining raqami, uning ochiq e'loni bo'yicha so'raganda |
| Adminlar | Ism, telefon, davlat raqami, e'lonlar, shikoyatlar va kim shikoyat qilgani. Qidiruvlari jurnalga yoziladi |
| Telegram | Bot orqali o'tgan xabarlar va ulashilgan kontakt |
| Cloudflare | Server va baza shu yerda. Hudud: Sharqiy Yevropa (`eeur`) tanlangan |

## Qancha saqlanadi

| Ma'lumot | Muddat |
| --- | --- |
| Hisob (raqami bor) | Egasi o'chirguncha, muddatsiz |
| Raqam bermagan va e'loni yo'q hisob | 90 kundan keyin o'chadi |
| Yopilgan e'lon, undagi amallar va shikoyatlar | E'lon berilganidan 90 kun |
| Raqam ochish yozuvlari | 1–2 kun |
| Bot xabarlari navbati | 2–3 kun |
| Adminlar jurnali (kim haqida: Telegram ID) | 1 yil |
| Blok: Telegram ID | Admin yechguncha, muddatsiz |
| Blok: telefon raqami | 180 kun |
| Bazaning avtomatik zaxirasi (Cloudflare Time Travel) | 7 kun (bepul tarif) |
| Qo'lda olingan nusxa | `[TO'LDIRISH: olinadimi, qancha saqlanadi]` |
| Server jurnallari | Cloudflare tarifiga qarab. Kod telefon raqami va kirish ma'lumotini yozmaydi, xato matnida Telegram ID uchrashi mumkin |

Tozalash oz-ozdan bajariladi, shuning uchun amalda bir necha soatdan bir necha kungacha kechikishi mumkin.

## Hisob o'chirilganda

Profil → «Akkauntti óshiriw»: ism, raqam, mashina, oxirgi yo'nalish va e'lon izohlari darhol o'chadi, ochiq e'lonlar yopiladi. Bir kundan keyin hisob va uning e'lonlari butunlay o'chadi. **Qoladiganlari:**

- Ko'rilmagan shikoyati bo'lsa, raqam va shikoyat admin ko'rguncha, ko'pi bilan 30 kun.
- Bloklangan bo'lsa, Telegram ID va raqam yuqoridagi muddatgacha.
- Adminlar jurnalidagi Telegram ID, 1 yilgacha.
- Bazaning 7 kunlik zaxirasi.
- Botning Telegram chatidagi eski xabarlari: ularni odamning o'zi o'chiradi.

Bloklangan odam hisobini ilovadan o'chira olmaydi: admin qo'lda bajaradi (README, «Hisobni qo'lda o'chirish»).

## Odamning telefonida

Oxirgi ro'yxat, profil (raqam bilan) va filtr Telegram ichidagi brauzer xotirasida saqlanadi: ilova tez ochilishi uchun.

## Ishga tushirishdan oldin

1. Bo'sh joylarni to'ldirish va yurist xulosasi.
2. Yakuniy matnni alohida sahifa qilish, ilovada (ro'yxatdan o'tish va profil) havola qo'yish.
3. BotFather → Edit Bot → Privacy Policy da shu sahifani ko'rsatish.
