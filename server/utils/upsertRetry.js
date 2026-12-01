// Upsert poygasi: bir vaqtda ikki so'rov (masalan, bot /start va mini app birinchi so'rovi) yangi foydalanuvchini
// bir vaqtda yaratmoqchi bo'lsa, MongoDB unique indeksi bilan biri E11000 oladi. Bu xato emas — yozuv allaqachon
// yaratilgan, shuning uchun amalni qayta bajaramiz (endi u oddiy update bo'ladi).
const MAX_TRIES = 3;

async function withUpsertRetry(fn) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (err.code !== 11000 || i >= MAX_TRIES) throw err;
    }
  }
}

module.exports = { withUpsertRetry };
