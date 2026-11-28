# Futbol Mini App — arxitektura

## Qatlamlar
- Telegram bot (Telegraf): /start, "Ilovaga kirish" tugmasi (WebApp).
- Mini app (frontend, public/): Profil, Klub, Sotuv, Reyting, Admin (faqat adminlar).
- API (Express): /api/* — har so'rovda Telegram initData HMAC tekshiriladi.
- Servislar (server/services): barcha pul, coin va o'yinchi o'zgarishlari shu yerda, serverda.
- MongoDB (Mongoose): tranzaksiyalar uchun replica set kerak (Atlas'da bor).

## Asosiy qoidalar
- Narx, ball, ehtimollik, rating frontenddan qabul qilinmaydi — faqat bazadan o'qiladi.
- Pack ochish, market xaridi, admin amallari MongoDB session transaction ichida bajariladi.
- Idempotency-Key sarlavhasi majburiy: bir xil kalit bilan qayta yuborilgan so'rov yangi tranzaksiya yaratmaydi, oldingi natijani qaytaradi.
- Har bir o'yinchi nusxasi (OwnedPlayer) o'zining noyob _id'iga ega; bir nusxa bir vaqtda faqat bitta userga tegishli.
- Admin: ADMIN_TELEGRAM_IDS env ro'yxatidagi Telegram ID lar. Admin ham oddiy o'yinchi sifatida foydalana oladi.

## Ma'lumotlar bazasi (kolleksiyalar)
- users: telegramId, username, role, coins, points, club, lineup (11 ta OwnedPlayer _id), bonusPacks
- players (katalog): code (#1, #2...), name, photoUrl, club, country, position, rating, price, points, mood, category (box | icon), isActive
- packs: name, category, price, entries [{player, weight}] (6–20 o'yinchi), isActive
- ownedplayers: owner, player, source (pack | bonus | market | admin), sourceRef
- marketlistings: player, price, status (active | sold | cancelled), buyer, listedBy
- transactions: idempotencyKey (unique), user, type, coinsDelta, pointsDelta, meta, result
- news: title, body, imageUrl, isPublished, publishedAt

## Ehtimollik (drop) tizimi
Har bir entry uchun weight admin tomonidan beriladi. Berilmasa, server rating va pointsdan hisoblaydi:
weight = max(1, round(10000 / rating²) − floor(points / 500)). Yuqori reytingli o'yinchi kamroq tushadi.

## Bosqichlar
1. Backend yadro: modellar, auth, pack ochish, klub lineup, market, reyting, admin API (shu bosqich)
2. Frontend: Profil (Box, Icon Players), Pack ochish animatsiyasi, Klub (11 talik lineup), Sotuv, Reyting
3. Admin panel UI
4. Bo'lim sozlamalari, yangiliklar, bonus/promo, testlar

## Rasmlar (photos/ papkasi)
- Admin paneldan yuklangan o'yinchi rasmlari → `photos/players/`, davlat bayroqlari → `photos/flags/`, boshqalar (boost, taktika, murabbiy) → `photos/other/`.
- Bazada faqat yo'l saqlanadi: `/photos/<papka>/<fayl>`. Server shu papkani `/photos` manzilida beradi, bot yangilik yuborishda rasmni shu yerdan o'qiydi.
- Yuklash: `POST /api/admin/upload` ({ image: dataURL, folder }). Kod: `server/services/photoStorage.js`.
- Papka joyi: sukut bo'yicha loyiha ildizidagi `photos/`; `.env` da `PHOTOS_DIR` bilan o'zgartirish mumkin (hostingdagi doimiy disk uchun).
- Eski base64 rasmlarni ko'chirish: `node scripts/migrate-photos.js`.
