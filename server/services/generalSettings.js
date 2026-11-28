const Settings = require('../models/Settings');
const { AppError } = require('../errors');

const DEFAULTS = { startCoins: 5000, startGoldCoins: 0 };
const RANGE = [0, 1000000000];
const TTL_MS = 30000; // so'rovlar uchun qisqa kesh

let cache = null;
let cacheAt = 0;

const num = (x, d) => (Number.isFinite(Number(x)) && x !== null && x !== '' ? Number(x) : d);

// Yangi userga beriladigan boshlang'ich balanslar
async function getStartValues() {
  if (cache && Date.now() - cacheAt < TTL_MS) return cache;
  const doc = await Settings.findOne({ key: 'general' }).lean();
  const v = doc?.values || {};
  cache = {
    startCoins: num(v.startCoins, DEFAULTS.startCoins),
    startGoldCoins: num(v.startGoldCoins, DEFAULTS.startGoldCoins),
  };
  cacheAt = Date.now();
  return cache;
}

async function getGeneralSettings() {
  return getStartValues();
}

async function saveGeneralSettings(body) {
  const cur = await getStartValues();
  const next = {};
  for (const k of ['startCoins', 'startGoldCoins']) {
    if (body?.[k] === undefined) {
      next[k] = cur[k];
      continue;
    }
    const n = Number(body[k]);
    if (!Number.isInteger(n) || n < RANGE[0] || n > RANGE[1]) {
      throw new AppError(400, `${k}: ${RANGE[0]}–${RANGE[1]} oralig'ida butun son bo'lsin`);
    }
    next[k] = n;
  }
  await Settings.updateOne(
    { key: 'general' },
    { $set: { key: 'general', 'values.startCoins': next.startCoins, 'values.startGoldCoins': next.startGoldCoins } },
    { upsert: true }
  );
  cache = next;
  cacheAt = Date.now();
  return next;
}

module.exports = { getStartValues, getGeneralSettings, saveGeneralSettings };
