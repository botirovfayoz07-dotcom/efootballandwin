// Foydalanuvchi kiritgan matnni RegExp ichida xavfsiz ishlatish uchun (ReDoS va injection oldini oladi).
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
module.exports = { escapeRegex };
