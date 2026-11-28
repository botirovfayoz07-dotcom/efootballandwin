const Settings = require('../models/Settings');
const { AppError } = require('../errors');

const DEFAULT_START_COINS = 5000;
const RANGE = [0, 1000000000];
const TTL_MS = 30000; // so'rovlar uchun qisqa kesh (admin o'zgartirsa 30 soniyada yangilanadi)

let cache = null;
let cacheAt = 0;

async function getStartCoins() {
  if (cache !== null && Date.now() - cacheAt < TTL_MS) return cache;
  const doc = await Settings.findOne({ key: 'general' }).lean();
  const v = Number(doc?.values?.startCoins);
  cache = Number.isFinite(v) ? v : DEFAULT_START_COINS;
  cacheAt = Date.now();
  return cache;
}

async function getGeneralSettings() {
  return { startCoins: await getStartCoins() };
}

async function saveGeneralSettings(body) {
  const startCoins = Number(body?.startCoins);
  if (!Number.isInteger(startCoins) || startCoins < RANGE[0] || startCoins > RANGE[1]) {
    throw new AppError(400, `Boshlang'ich coin ${RANGE[0]}–${RANGE[1]} oralig'ida butun son bo'lsin`);
  }
  await Settings.updateOne({ key: 'general' }, { $set: { key: 'general', 'values.startCoins': startCoins } }, { upsert: true });
  cache = startCoins;
  cacheAt = Date.now();
  return { startCoins };
}

module.exports = { getStartCoins, getGeneralSettings, saveGeneralSettings, DEFAULT_START_COINS };
