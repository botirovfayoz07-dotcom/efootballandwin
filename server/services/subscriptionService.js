const Settings = require('../models/Settings');
const { AppError } = require('../errors');

// Majburiy kanal obunasi. Bot kanalda ADMIN bo'lishi kerak (getChatMember uchun).
// Obuna tekshiruvi: faqat muvaffaqiyatli "a'zo" natijasi 30 soniya keshlanadi;
// a'zo bo'lmagan natija keshlanmaydi — foydalanuvchi obuna bo'lishi bilan darhol ruxsat oladi.
const KEY = 'subscription';
const SETTINGS_TTL_MS = 30 * 1000;
const POSITIVE_TTL_MS = 30 * 1000;
const MEMBER_STATUSES = ['creator', 'administrator', 'member'];

let telegram = null;
let settingsCache = null;
let settingsAt = 0;
const positive = new Map(); // tgId -> vaqt

function attachTelegram(tg) {
  telegram = tg;
}

async function getSettings() {
  if (settingsCache && Date.now() - settingsAt < SETTINGS_TTL_MS) return settingsCache;
  const doc = await Settings.findOne({ key: KEY }).lean();
  const v = doc?.values || {};
  settingsCache = { enabled: !!v.enabled, chatId: String(v.chatId || ''), link: String(v.link || '') };
  settingsAt = Date.now();
  return settingsCache;
}

async function saveSettings(body = {}) {
  const enabled = !!body.enabled;
  const chatId = String(body.chatId || '').trim();
  const link = String(body.link || '').trim();
  if (enabled) {
    if (!chatId) throw new AppError(400, "Kanal @username yoki ID kiriting");
    if (!/^https:\/\/t\.me\//.test(link)) throw new AppError(400, "Kanal havolasi https://t.me/ bilan boshlansin");
  }
  const values = { enabled, chatId, link };
  await Settings.updateOne({ key: KEY }, { $set: { key: KEY, values } }, { upsert: true });
  settingsCache = null;
  positive.clear();
  return values;
}

// Foydalanuvchi kanal a'zosimi. Kanal yoqilmagan bo'lsa — har doim true.
// Telegram tekshiruvi xato bersa (masalan, bot kanalda admin emas) — ruxsat beriladi va xato logga yoziladi.
async function isSubscribed(tgId) {
  const s = await getSettings();
  if (!s.enabled) return true;
  const at = positive.get(tgId);
  if (at && Date.now() - at < POSITIVE_TTL_MS) return true;
  if (!telegram) return true;
  try {
    const m = await telegram.getChatMember(s.chatId, tgId);
    const ok = MEMBER_STATUSES.includes(m.status) || (m.status === 'restricted' && !!m.is_member);
    if (ok) positive.set(tgId, Date.now());
    return ok;
  } catch (err) {
    console.error('Kanal obunasini tekshirishda xato (bot kanalda admin ekanini tekshiring):', err.message);
    return true;
  }
}

function getTelegram() {
  return telegram;
}

module.exports = { attachTelegram, getTelegram, getSettings, saveSettings, isSubscribed };
