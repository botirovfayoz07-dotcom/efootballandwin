const mongoose = require('mongoose');
const News = require('../models/News');
const Settings = require('../models/Settings');
const { broadcast } = require('../realtime/emitter');

// "Ushlash" (market sotib olish yoki pack ochish orqali o'yinchi olish) xabarlari.
// Admin "Yangiliklar" bo'limida sozlaydi: umumiy matn + har bir o'yinchi uchun alohida matn.
// Xabar yangilik sifatida yaratiladi va hammaga (ilova yangiliklari + bot) yuboriladi.

const KEY = 'catch_news';
const DEFAULT_TEXT = '⚽ {user} {player} ({position}, {rating}) ni ushladi!';
const MAX_TEXT = 500;

// Matndagi o'zgaruvchilar: {user} {player} {position} {rating} {club}
const VARS = ['user', 'player', 'position', 'rating', 'club'];

const trimText = (v, max = MAX_TEXT) => String(v ?? '').trim().slice(0, max);

async function getSettings() {
  const doc = await Settings.findOne({ key: KEY }).lean();
  const values = doc?.values || {};
  return {
    defaultText: trimText(values.defaultText) || DEFAULT_TEXT,
    byPlayer: values.byPlayer && typeof values.byPlayer === 'object' ? values.byPlayer : {},
  };
}

// Admin kiritgan sozlamalarni tozalaydi va saqlaydi
async function saveSettings(input = {}) {
  const defaultText = trimText(input.defaultText) || DEFAULT_TEXT;
  const byPlayer = {};
  const src = input.byPlayer && typeof input.byPlayer === 'object' ? input.byPlayer : {};
  for (const [playerId, text] of Object.entries(src)) {
    if (!mongoose.isValidObjectId(playerId)) continue;
    // Admin belgilagan o'yinchi saqlanadi; matn bo'sh bo'lsa umumiy matn ishlatiladi
    byPlayer[playerId] = trimText(text);
  }
  await Settings.updateOne(
    { key: KEY },
    { $set: { key: KEY, values: { defaultText, byPlayer } } },
    { upsert: true }
  );
  return { defaultText, byPlayer };
}

function render(template, vars) {
  return template.replace(/\{(\w+)\}/g, (m, k) => (VARS.includes(k) ? String(vars[k] ?? '') : m));
}

function displayName(user) {
  if (user?.username) return `@${user.username}`;
  return user?.firstName || 'Foydalanuvchi';
}

/**
 * Tranzaksiya ichida (session bilan) admin belgilagan o'yinchilar ushlanganda yangilik yaratadi.
 * Belgilanmagan o'yinchilar uchun hech narsa yuborilmaydi.
 * Qaytaradi: yaratilgan yangiliklarning id'lari. Yuborish publish() orqali tranzaksiya tugagach boshlanadi.
 */
async function createForCatches({ session, user, players = [] }) {
  if (!players.length) return [];
  const settings = await getSettings();
  const ids = [];
  for (const player of players) {
    if (!player) continue;
    // Faqat admin belgilagan o'yinchilar uchun yangilik yaratiladi
    const id = String(player._id);
    if (!Object.prototype.hasOwnProperty.call(settings.byPlayer, id)) continue;
    const template = settings.byPlayer[id] || settings.defaultText;
    const vars = {
      user: displayName(user),
      player: player.name,
      position: player.position,
      rating: player.rating,
      club: player.club,
    };
    const body = render(template, vars).slice(0, 5000);
    const title = `⚽ ${player.name} ushlandi`.slice(0, 120);
    const [item] = await News.create(
      [{ title, body, isPublished: true, publishedAt: new Date() }],
      { session }
    );
    ids.push(String(item._id));
  }
  return ids;
}

/**
 * Tranzaksiya muvaffaqiyatli tugagach chaqiriladi: yangiliklarni hammaga yuborishni navbatga qo'yadi
 * va ilovadagi foydalanuvchilarga darhol xabar beradi. Qayta chaqirilsa (idempotent replay) xavfsiz.
 */
function publish(newsIds = []) {
  const newsBroadcast = require('./newsBroadcastService'); // sikl bog'lanishning oldini olish uchun
  for (const id of newsIds) {
    newsBroadcast.queue(id).catch((err) => console.error('Ushlash yangiligini yuborishda xato:', err.message));
    broadcast('news:new', { id });
  }
}

module.exports = { getSettings, saveSettings, createForCatches, publish, render, DEFAULT_TEXT };
