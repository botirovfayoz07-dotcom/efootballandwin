const User = require('../models/User');
const { getBot } = require('../bot');

const escHtml = (s = '') => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const fmt = (n) => Number(n).toLocaleString('en-US').replace(/,/g, ' ');

// Foydalanuvchiga botdan xabar. Xato bo'lsa ham admin amali buzilmaydi.
async function notifyUser(userId, text, extra = {}) {
  try {
    const bot = getBot();
    if (!bot) return;
    const u = await User.findById(userId).select('telegramId isBot').lean();
    if (!u?.telegramId || u.telegramId <= 0 || u.isBot) return;
    await bot.telegram.sendMessage(u.telegramId, text, { parse_mode: 'HTML', ...extra });
  } catch (err) {
    // foydalanuvchi botni bloklagan bo'lishi mumkin
    console.error('Xabar yuborilmadi:', err.message);
  }
}

// Admin balansga coin/oltin coin qo'shdi
function notifyCoinGift(userId, { coins = 0, gold = 0 }) {
  const parts = [];
  if (coins > 0) parts.push(`<b>${fmt(coins)} coin</b>`);
  if (gold > 0) parts.push(`<b>${fmt(gold)} oltin coin</b>`);
  if (!parts.length) return;
  return notifyUser(userId, `🎁 Sizga admin tomonidan ${parts.join(' va ')} berildi!`);
}

// Admin o'yinchi sovg'a qildi
function notifyPlayerGift(userId, playerName) {
  return notifyUser(userId, `🎁 Sizga admin tomonidan o'yinchi sovg'a qilindi: <b>${escHtml(playerName)}</b>`);
}

// Admin bepul pack ochish berdi
function notifyPackGift(userId, packName, quantity) {
  return notifyUser(userId, `🎁 Sizga admin tomonidan <b>${escHtml(packName)}</b> packidan <b>${quantity} ta</b> bepul ochish berildi!`);
}

// Ko'p foydalanuvchiga Telegram limitini oshirmasdan fonda bir xil xabar yuborish
function notifyMany(telegramIds = [], text) {
  const bot = getBot();
  if (!bot || !Array.isArray(telegramIds) || !telegramIds.length || !text) return;
  (async () => {
    for (let i = 0; i < telegramIds.length; i++) {
      const tgId = telegramIds[i];
      if (!tgId || tgId <= 0) continue;
      await bot.telegram.sendMessage(tgId, text, { parse_mode: 'HTML' }).catch(() => {});
      if ((i + 1) % 25 === 0) await new Promise((r) => setTimeout(r, 1100));
    }
  })().catch(() => {});
}

// Hammaga bonus pack berilganda fonda xabar yuborish
function notifyPackGiftAll(telegramIds = [], packName, quantity) {
  notifyMany(
    telegramIds,
    `🎁 Sizga admin tomonidan <b>${escHtml(packName)}</b> packidan <b>${quantity} ta</b> bepul ochish berildi!`
  );
}

// Hammaga coin / oltin coin berilganda fonda xabar yuborish
function notifyCoinGiftAll(telegramIds = [], { coins = 0, gold = 0 }) {
  const parts = [];
  if (coins > 0) parts.push(`<b>${fmt(coins)} coin</b>`);
  if (gold > 0) parts.push(`<b>${fmt(gold)} oltin coin</b>`);
  if (!parts.length) return;
  notifyMany(telegramIds, `🎁 Sizga admin tomonidan ${parts.join(' va ')} berildi!`);
}

// Hammaga o'yinchi sovg'a qilinganda fonda xabar yuborish
function notifyPlayerGiftAll(telegramIds = [], playerName) {
  if (!playerName) return;
  notifyMany(telegramIds, `🎁 Sizga admin tomonidan o'yinchi sovg'a qilindi: <b>${escHtml(playerName)}</b>`);
}

module.exports = {
  notifyUser,
  notifyMany,
  notifyCoinGift,
  notifyPlayerGift,
  notifyPackGift,
  notifyPackGiftAll,
  notifyCoinGiftAll,
  notifyPlayerGiftAll,
};
