const Settings = require('../models/Settings');
const User = require('../models/User');
const { recalcUsers } = require('./pointsService');
const { AppError } = require('../errors');

// Online Match reytingi: har bir foydalanuvchi uchun birinchi N ta tasodifiy (navbat) Online Matchi reytingga yoziladi.
// 0 = cheklovsiz. Limit faqat resetRating() (reytingni 0 dan boshlash) bilan qayta boshlanadi.
const KEY = 'rating';
const MAX_LIMIT = 10000;

const DEFAULTS = {
  matchLimit: 0,
  winRankingPoints: 3,
  drawRankingPoints: 1,
  lossRankingPoints: 0,
};

async function getSettings() {
  const doc = await Settings.findOne({ key: KEY }).lean();
  const v = doc?.values || {};
  const rawLimit = Number(v.matchLimit ?? v.penaltyMatchLimit);
  const matchLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(MAX_LIMIT, Math.floor(rawLimit)) : 0;
  const win = Number(v.winRankingPoints);
  const draw = Number(v.drawRankingPoints);
  const loss = Number(v.lossRankingPoints);
  return {
    matchLimit,
    penaltyMatchLimit: matchLimit, // eski klientlar bilan moslik
    winRankingPoints: Number.isFinite(win) ? Math.floor(win) : DEFAULTS.winRankingPoints,
    drawRankingPoints: Number.isFinite(draw) ? Math.floor(draw) : DEFAULTS.drawRankingPoints,
    lossRankingPoints: Number.isFinite(loss) ? Math.floor(loss) : DEFAULTS.lossRankingPoints,
  };
}

async function saveSettings(body = {}) {
  const rawLimit = Number(body.matchLimit ?? body.penaltyMatchLimit ?? 0);
  if (!Number.isFinite(rawLimit) || rawLimit < 0 || rawLimit > MAX_LIMIT) {
    throw new AppError(400, `Limit 0–${MAX_LIMIT} oralig'ida bo'lsin (0 = cheksiz)`);
  }
  const win = Number(body.winRankingPoints ?? DEFAULTS.winRankingPoints);
  const draw = Number(body.drawRankingPoints ?? DEFAULTS.drawRankingPoints);
  const loss = Number(body.lossRankingPoints ?? DEFAULTS.lossRankingPoints);
  if (!Number.isFinite(win) || win < 0 || win > 1000) {
    throw new AppError(400, "G'alaba ballari 0–1000 oralig'ida bo'lsin");
  }
  if (!Number.isFinite(draw) || draw < 0 || draw > 1000) {
    throw new AppError(400, "Durang ballari 0–1000 oralig'ida bo'lsin");
  }
  if (!Number.isFinite(loss) || loss < -100 || loss > 1000) {
    throw new AppError(400, "Mag'lubiyat ballari -100–1000 oralig'ida bo'lsin");
  }

  const values = {
    matchLimit: Math.floor(rawLimit),
    penaltyMatchLimit: Math.floor(rawLimit),
    winRankingPoints: Math.floor(win),
    drawRankingPoints: Math.floor(draw),
    lossRankingPoints: Math.floor(loss),
  };
  await Settings.updateOne({ key: KEY }, { $set: { key: KEY, values } }, { upsert: true });
  return values;
}

async function getLimit() {
  const s = await getSettings();
  return s.matchLimit;
}

async function saveLimit(body = {}) {
  return saveSettings(body);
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

module.exports = { getSettings, saveSettings, getLimit, saveLimit, resetRating };
