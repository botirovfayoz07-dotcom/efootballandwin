# O'zgarishlar (v1.4.0)

## Tuzatildi
- `compression` paketi `package.json` da yo'q edi, shuning uchun siqish jim o'chirilgan edi. Qo'shildi.
- `engines` Node.js >= 20 ga o'zgartirildi (Railway'da 20.x ishlatiladi).
- Pack o'yinchilar soni spetsifikatsiyaga moslandi: 6–30 (oldin 6–20).
- `User` sxemasida `formation` maydoni ikki marta e'lon qilingan edi, bittasi olib tashlandi.
- Telegram initData tekshiruvida kalitlar Telegram talab qilgan tartibda (ASCII) saralanadi; oldin `localeCompare` ishlatilgan edi.
- Polling ishga tushmasa (noto'g'ri BOT_TOKEN), jarayon jim qulamaydi, xato logga yoziladi.
- `/start` endi foydalanuvchini bazada yaratadi (spetsifikatsiyaning 1-bandi). Referral mantig'i saqlanib qoldi: mavjud user uchun mukofot berilmaydi.

## v1.2.0: Socket.IO
- `server/realtime/index.js`: Socket.IO serveri. Ulanish `auth.initData` orqali Telegram HMAC bilan tekshiriladi.
- Reconnect: ulanishda faol match qayta yuboriladi (`match:update`).
- Do'stlarga xos online holat: `presence:friends` faqat qabul qilingan do'stlar orasidan qaytaradi.
- Umumiy statistika `stats:update` (online soni, o'ynayotganlar, qidiruvdagilar), 10 soniyada bir marta. Foydalanuvchi identifikatorlari yo'q.
- Penalti holat o'zgarganda (`match:update`, faqat matchId va status): tayyor bo'lish, zarba, yakun, match yaratish, do'st taklifini qabul qilish. Natija socketda yuborilmaydi, u `GET /api/match/:id` orqali olinadi.
- Klient: `public/realtime.js`. Polling fallback sifatida qoladi.

## v1.3.0: spetsifikatsiyadagi yetishmayotgan qismlar
- **Hisobni bloklash:** `User.suspended`. Bloklangan foydalanuvchi API va Socket.IO ga kira olmaydi, qidiruvdan chiqariladi. `POST /api/admin/users/:id/suspend` va `/reactivate`. Adminni bloklab bo'lmaydi. Admin UI da 🚫/✅ tugmasi.
- **Audit log:** `AdminLog` kolleksiyasi. `/api/admin/*` ga kelgan har bir POST/PUT/PATCH/DELETE yoziladi (katta qiymatlar qisqartiriladi). `GET /api/admin/logs?page&limit`, admin panelda "Audit log" bo'limi.
- **Yangiliklar o'qilgan holati:** `NewsRead` kolleksiyasi (har foydalanuvchi uchun alohida, unique indeks). `GET /api/news` da `read` bayrog'i, `GET /api/news/unread-count`, `POST /api/news/:id/read`. Yangilik tabida qizil belgi, yangilikni ochganda belgi yo'qoladi. Admin yangilik chop etganda Socket.IO `news:new` orqali belgi darhol chiqadi.
- **Do'st qidirish:** `GET /api/friends/search?q=` (ism, @username, klub nomi). Online holat qaytarilmaydi (faqat do'stlar ro'yxatida ko'rinadi).
- **Taklif chegarasi:** admin sozlamasida `maxPerUser` (0 = cheksiz). Chegaradan oshgan takliflar kuzatiladi, lekin mukofot berilmaydi.
- **Admin foydalanuvchilar:** qidiruv matni RegExp uchun xavfsiz qilindi (oldin to'g'ridan-to'g'ri `new RegExp(q)` edi), `page`/`limit` qo'shildi, `GET /api/admin/users/:id/stats` (match va taklif statistikasi).
- **Xavfsizlik:** `helmet` (Telegram Web iframe ishlashi uchun `frameguard` va CSP o'chirilgan) va `express-rate-limit`: tasdiqlangan foydalanuvchi bo'yicha 300/daq, tasdiqlanmaganlar IP bo'yicha 60/daq. `/api/media` bundan mustasno (rasmlar sarlavhasiz keladi).
- **Indekslar:** `User.referredBy`, `User.username`.
- Brauzer keshini yangilash uchun `?v=36`.

## v1.4.0: navigatsiya va ekranlar yuborilgan tavsifga moslandi
- **4 ta tab:** Draw, Game Plan, Match, Shop (+ admin uchun 5-tab Admin). Oldingi 6 ta tab (Profil, Klub, Match, Sotuv, Reyting, Yangilik) qayta tuzildi.
- **Draw:** tepada coin, gold coin, o'yinchilar soni, taklif qilganlar soni. Pastda 3 bo'lim: Standard Players Pack (coin), Special Players Pack (gold coin: Icon, POTW, Selection), Training (training token bilan reyting oshirish).
- **Game Plan:** tepada Telegram profil rasmi va @username (bosilsa Telegram profiliga o'tadi), klub nomi yonida Saqlash tugmasi, stadion, taktika, zaxira. Burchakda 📰 News tugmasi qizil belgi bilan. Yangiliklar endi alohida tab emas.
- **Match:** tepada online / o'ynayotgan / qidirayotganlar soni (Socket.IO bilan jonli yangilanadi). Pastda Raqib izlash, keyin statistika (matchlar, g'alaba, mag'lubiyat, %), keyin tarix. Burchakda 🏆 Reyting tugmasi (do'stlar ham shu yerda).
- **Shop:** O'yinchilar / Coin sotib olish / Training token.
- **Admin menyusi:** Database (O'yinchilar, Klublar, Davlatlar), Packlar, Foydalanuvchilar, Shop, News, Taktics, Penalties, Kayfiyat, Bonuslar (+ Audit log). Har bir bo'lim ichida kichik bo'limlar.
- **Kayfiyat:** admin panelda Excellent (+2), Good (+1), Normal (0), Poor (-1), Bad (-2) nomlari va "kayfiyat bilan" reyting ko'rsatiladi. Bazadagi qiymatlar o'zgarmadi (Great/Terrible).
- **Online soni:** `GET /api/match/live` endi `online` (oxirgi 2 daqiqada faol foydalanuvchilar) ham qaytaradi.

## Tekshirilmagan / ochiq qolgan
- Yangi ekranlar brauzerda ochib ko'rilmadi (bu muhitda brauzer yo'q); faqat sintaksis, pastki menyu va admin menyusi mantig'i sinovdan o'tdi.
- Kartalarda ko'rsatiladigan reyting asosiy reyting; kayfiyat ta'siri faqat match hisobida va admin ro'yxatida ko'rinadi.
- Taktika koordinatalari formatsiya nomidan avtomatik hisoblanadi (admin har bir o'yinchi koordinatasini qo'lda sozlamaydi).

## Mavjud tizimlar spetsifikatsiyadagi nimaga to'g'ri keladi (qayta yozilmadi)
- Training Tokens va "+1 Rating = 100 coin" paketlari: mavjud **Boost** tizimi (`/api/boost/*`, admin `adminBoost`). Paket coin bilan sotib olinadi, zaxiraga tushadi, o'yinchiga qo'llanganda `ratingBonus` oshadi (99 dan oshmaydi).
- Kolleksiya nomlari: `ownedplayers` (userCollections), `penaltymatches` (matches + matchShots, zarbalar `kicks` ichida), `friendships` (friends + friendRequests, `status` bilan), `settings` (bonusSettings, penaltySettings, moodSettings), `transactions`.

## Hali bajarilmagan (spetsifikatsiya bo'yicha)
- Socket.IO hodisalari uchun alohida rate limit yo'q. Ko'p instansiya uchun Redis adapter kerak.
- Frontend React'da emas (vanilla JS). Spetsifikatsiya React talab qiladi: bu to'liq qayta yozish.
- Bloklangan foydalanuvchining davom etayotgan matchi avtomatik tugatilmaydi.
- Avtomatik testlar (integratsiya) yozilmagan; faqat sof funksiyalar tekshirildi.
- `public/penalty.js` (zarba ekrani) `match:update` ni hali tinglamaydi, faqat `match.js` ning `refreshLive` funksiyasi chaqiriladi.
- Pack ehtimolliklari: admin og'irlik (weight) kiritadi, foiz sifatida yig'indi 100 ga tekshirilmaydi.
- Frontend tahlili: public/ papkasidagi UI spetsifikatsiyaning har bir bandiga qarshi alohida tekshirilmagan.

## Xavfsizlik
- `.env` fayli arxivdan chiqarildi. Unda BOT_TOKEN va MongoDB parol bo'lgan. Ularni BotFather va MongoDB Atlas'da almashtiring (rotate), eski qiymatlar ochiq hisoblanadi.
