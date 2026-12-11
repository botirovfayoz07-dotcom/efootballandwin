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

async function getAdminTelegramIds() {
  const ids = new Set(
    String(process.env.ADMIN_TG_IDS || '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0)
  );
  if (typeof User?.find === 'function') {
    const admins = await User.find({ role: 'admin', isBot: { $ne: true }, telegramId: { $gt: 0 } })
      .select('telegramId')
      .lean();
    for (const a of admins) {
      if (a?.telegramId > 0) ids.add(Number(a.telegramId));
    }
  }
  return [...ids];
}

// Coin/Gold sotib olishda chek rasmi va miqdorini adminlarga bot orqali yuborish
async function notifyAdminPaymentProof({ requestId, userId, coins = 0, currency = 'coin', amount = 0, packageTitle = '', imageDataUrl = '' }) {
  try {
    const bot = getBot();
    if (!bot) return 0;
    const [adminIds, buyer] = await Promise.all([
      getAdminTelegramIds(),
      User.findById(userId).select('firstName lastName username telegramId').lean(),
    ]);
    if (!adminIds.length) return 0;

    const fullName = [buyer?.firstName, buyer?.lastName].filter(Boolean).join(' ').trim() || 'Foydalanuvchi';
    const curLabel = currency === 'gold' ? 'Oltin coin 🥇' : 'Coin 🪙';
    const caption = [
      `💳 <b>Yangi to'lov cheki!</b>`,
      `👤 User: <b>${escHtml(fullName)}</b>${buyer?.username ? ` (@${escHtml(buyer.username)})` : ''} · ID: <code>${buyer?.telegramId || '-'}</code>`,
      `💰 Miqdor: <b>${fmt(coins)} ${curLabel}</b>`,
      `💵 Summa: <b>${fmt(amount)} so'm</b>`,
      packageTitle ? `📦 Paket: <b>${escHtml(packageTitle)}</b>` : '',
      `🆔 So'rov: <code>${escHtml(String(requestId || ''))}</code>`,
    ].filter(Boolean).join('\n');

    const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(imageDataUrl || ''));
    const buf = m ? Buffer.from(m[2], 'base64') : null;
    const ext = m?.[1] === 'png' ? 'png' : m?.[1] === 'webp' ? 'webp' : 'jpg';
    const kb = requestId
      ? {
          inline_keyboard: [[
            { text: '✅ Tasdiqlash', callback_data: `pay_ok:${requestId}` },
            { text: '❌ Rad etish', callback_data: `pay_no:${requestId}` },
          ]],
        }
      : undefined;

    let sent = 0;
    for (const tgId of adminIds) {
      try {
        if (buf) {
          await bot.telegram.sendPhoto(tgId, { source: buf, filename: `chek.${ext}` }, {
            caption,
            parse_mode: 'HTML',
            reply_markup: kb,
          });
        } else {
          await bot.telegram.sendMessage(tgId, caption, { parse_mode: 'HTML', reply_markup: kb });
        }
        sent += 1;
      } catch (err) {
        console.error('Admin to‘lov xabari yuborilmadi:', err.message);
      }
    }
    return sent;
  } catch (err) {
    console.error('notifyAdminPaymentProof:', err.message);
    return 0;
  }
}

function notifyPaymentResult(userId, { approved, coins = 0, currency = 'coin' }) {
  const curLabel = currency === 'gold' ? 'oltin coin 🥇' : 'coin 🪙';
  if (approved) {
    return notifyUser(userId, `✅ To'lovingiz tasdiqlandi! Balansingizga <b>${fmt(coins)} ${curLabel}</b> qo'shildi.`);
  }
  return notifyUser(userId, `❌ To'lov so'rovingiz (${fmt(coins)} ${curLabel}) admin tomonidan rad etildi.`);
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
  getAdminTelegramIds,
  notifyAdminPaymentProof,
  notifyPaymentResult,
};
