const Settings = require('../models/Settings');
const User = require('../models/User');
const { recalcUsers } = require('./pointsService');
const { AppError } = require('../errors');

// Penalti reytingi: har bir foydalanuvchi uchun faqat birinchi N ta tasodifiy (navbat) o'yini reytingga yoziladi.
// 0 = cheklovsiz. Limit faqat resetRating() (reytingni 0 dan boshlash) bilan qayta boshlanadi.
const KEY = 'rating';
const MAX_LIMIT = 10000;

async function getLimit() {
  const doc = await Settings.findOne({ key: KEY }).lean();
  const v = Number(doc?.values?.penaltyMatchLimit);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

async function saveLimit(body = {}) {
  const v = Number(body.penaltyMatchLimit);
  if (!Number.isFinite(v) || v < 0 || v > MAX_LIMIT) {
    throw new AppError(400, `Limit 0–${MAX_LIMIT} oralig'ida bo'lsin (0 = cheksiz)`);
  }
  const limit = Math.floor(v);
  await Settings.updateOne({ key: KEY }, { $set: { key: KEY, values: { penaltyMatchLimit: limit } } }, { upsert: true });
  return { penaltyMatchLimit: limit };
}

// Reytingni 0 dan boshlash: match ballari, statistika va reytingdagi o'yinlar soni nolga tushadi.
async function resetRating({ confirm, keepBonus = false } = {}) {
  if (confirm !== 'RESET') throw new AppError(400, "Tasdiqlash so'zi noto'g'ri");
  const set = {
    matchPoints: 0,
    rankedMatchCount: 0,
    'matchStats.played': 0,
    'matchStats.wins': 0,
    'matchStats.draws': 0,
    'matchStats.losses': 0,
  };
  if (!keepBonus) set.bonusPoints = 0;
  await User.updateMany({}, { $set: set });
  const ids = (await User.find({}).select('_id').lean()).map((u) => String(u._id));
  await recalcUsers(ids);
  return { users: ids.length };
}

module.exports = { getLimit, saveLimit, resetRating };
