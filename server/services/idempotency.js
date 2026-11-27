const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const { AppError } = require('../errors');

/**
 * Barcha pul/ball/o'yinchi amallari shu funksiya orqali bajariladi.
 * run(session) quyidagini qaytarishi kerak:
 *   { result, coinsDelta?, pointsDelta?, meta? }
 * Tranzaksiya va yozuv bitta session ichida saqlanadi — yarim holat qolmaydi.
 */
async function runIdempotent({ key, type, userId, run }) {
  if (!key || typeof key !== 'string' || key.length > 128) {
    throw new AppError(400, 'Idempotency-Key sarlavhasi kerak');
  }

  const previous = await Transaction.findOne({ idempotencyKey: key }).lean();
  if (previous) return previous.result;

  const session = await mongoose.startSession();
  try {
    let output;
    await session.withTransaction(async () => {
      const { result, coinsDelta = 0, pointsDelta = 0, meta = {} } = await run(session);
      await Transaction.create(
        [{ idempotencyKey: key, user: userId, type, coinsDelta, pointsDelta, meta, result }],
        { session }
      );
      output = result;
    });
    return output;
  } catch (err) {
    // Bir vaqtda ikki so'rov kelganda unique indeks ishlaydi
    if (err.code === 11000) {
      const again = await Transaction.findOne({ idempotencyKey: key }).lean();
      if (again) return again.result;
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

module.exports = { runIdempotent };
