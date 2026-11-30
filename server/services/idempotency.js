const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const { AppError } = require('../errors');

const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * Takroriy so'rovga avvalgi natijani qaytaradi. Kalit foydalanuvchiga va amal turiga bog'langan:
 * boshqa foydalanuvchining kaliti ko'rinmaydi, boshqa amal uchun ishlatilgan kalit 409 beradi.
 */
function replay(previous, type) {
  if (previous.type !== type) {
    throw new AppError(409, "Bu Idempotency-Key boshqa amal uchun ishlatilgan");
  }
  return previous.result;
}

/**
 * Barcha pul/ball/o'yinchi amallari shu funksiya orqali bajariladi.
 * run(session) quyidagini qaytarishi kerak:
 *   { result, coinsDelta?, pointsDelta?, meta? }
 *
 * Tartib: avval kalit yozuvi (unique {user, idempotencyKey}) yaratiladi, keyin amal bajariladi.
 * Parallel ikki so'rovdan biri unique/WriteConflict xatosiga uchrab, qayta urinishda tayyor natijani
 * ko'radi — amal ikki marta bajarilmaydi. Hammasi bitta MongoDB tranzaksiyasida.
 */
async function runIdempotent({ key, type, userId, run }) {
  if (typeof key !== 'string' || !KEY_RE.test(key)) {
    throw new AppError(400, 'Idempotency-Key sarlavhasi kerak (8–128 belgi: harf, raqam, . _ : -)');
  }

  const filter = { user: userId, idempotencyKey: key };
  const previous = await Transaction.findOne(filter).lean();
  if (previous) return replay(previous, type);

  const session = await mongoose.startSession();
  try {
    let output;
    await session.withTransaction(async () => {
      const seen = await Transaction.findOne(filter).session(session).lean();
      if (seen) {
        output = replay(seen, type);
        return;
      }
      const [record] = await Transaction.create(
        [{ idempotencyKey: key, user: userId, type, state: 'pending' }],
        { session }
      );
      const { result, coinsDelta = 0, pointsDelta = 0, meta = {} } = await run(session);
      await Transaction.updateOne(
        { _id: record._id },
        { $set: { coinsDelta, pointsDelta, meta, result, state: 'done' } },
        { session }
      );
      output = result;
    });
    return output;
  } catch (err) {
    // Parallel so'rov oldin yozib ulgurgan bo'lsa (unique indeks) — uning natijasini qaytaramiz.
    // Boshqa unique xatolari (masalan, User.create) o'zgarishsiz yuqoriga uzatiladi.
    if (err.code === 11000) {
      const again = await Transaction.findOne(filter).lean();
      if (again) return replay(again, type);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

module.exports = { runIdempotent };
