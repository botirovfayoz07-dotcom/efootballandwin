# O'zgarishlar (v1.2.0)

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

## Hali bajarilmagan (spetsifikatsiya bo'yicha)
- Socket.IO hodisalari uchun rate limit yo'q. Ko'p instansiya uchun Redis adapter kerak.
- `public/penalty.js` (zarba ekrani) `match:update` ni hali tinglamaydi, faqat `match.js` ning `refreshLive` funksiyasi chaqiriladi.
- Pack ehtimolliklari: admin og'irlik (weight) kiritadi, foiz sifatida yig'indi 100 ga tekshirilmaydi.
- Frontend tahlili: public/ papkasidagi UI spetsifikatsiyaning har bir bandiga qarshi alohida tekshirilmagan.

## Xavfsizlik
- `.env` fayli arxivdan chiqarildi. Unda BOT_TOKEN va MongoDB parol bo'lgan. Ularni BotFather va MongoDB Atlas'da almashtiring (rotate), eski qiymatlar ochiq hisoblanadi.
