# O'zgarishlar (v1.1.0)

## Tuzatildi
- `compression` paketi `package.json` da yo'q edi, shuning uchun siqish jim o'chirilgan edi. Qo'shildi.
- `engines` Node.js >= 20 ga o'zgartirildi (Railway'da 20.x ishlatiladi).
- Pack o'yinchilar soni spetsifikatsiyaga moslandi: 6–30 (oldin 6–20).
- `User` sxemasida `formation` maydoni ikki marta e'lon qilingan edi, bittasi olib tashlandi.
- Telegram initData tekshiruvida kalitlar Telegram talab qilgan tartibda (ASCII) saralanadi; oldin `localeCompare` ishlatilgan edi.
- Polling ishga tushmasa (noto'g'ri BOT_TOKEN), jarayon jim qulamaydi, xato logga yoziladi.
- `/start` endi foydalanuvchini bazada yaratadi (spetsifikatsiyaning 1-bandi). Referral mantig'i saqlanib qoldi: mavjud user uchun mukofot berilmaydi.

## Hali bajarilmagan (spetsifikatsiya bo'yicha)
- Socket.IO: hozir penalti va onlayn holat polling orqali ishlaydi. Spetsifikatsiya Socket.IO ni talab qiladi, bu alohida katta ish.
- Pack ehtimolliklari: admin og'irlik (weight) kiritadi, foiz sifatida yig'indi 100 ga tekshirilmaydi.
- Frontend tahlili: public/ papkasidagi UI spetsifikatsiyaning har bir bandiga qarshi alohida tekshirilmagan.

## Xavfsizlik
- `.env` fayli arxivdan chiqarildi. Unda BOT_TOKEN va MongoDB parol bo'lgan. Ularni BotFather va MongoDB Atlas'da almashtiring (rotate), eski qiymatlar ochiq hisoblanadi.
