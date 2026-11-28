const News = require('../models/News');
const User = require('../models/User');
const { getBot } = require('../bot');
const { telegramPhotoInput } = require('./photoStorage');

// Telegram limiti: sekundiga ~30 ta xabar. Xavfsiz tomonda 25 ta/sek.
const DELAY_MS = 40;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const escHtml = (s = '') => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function openAppKeyboard() {
  return { inline_keyboard: [[{ text: '🏟 Ilovaga kirish', web_app: { url: process.env.WEBAPP_URL } }]] };
}

async function sendToUser(bot, chatId, item) {
  const title = `📰 <b>${escHtml(item.title).slice(0, 300)}</b>`;
  const body = escHtml((item.body || '').slice(0, 3500));

  if (item.imageUrl) {
    try {
      await bot.telegram.sendPhoto(chatId, telegramPhotoInput(item.imageUrl), { caption: title, parse_mode: 'HTML' });
      if (body) {
        await bot.telegram.sendMessage(chatId, body, { parse_mode: 'HTML', reply_markup: openAppKeyboard() });
      }
      return;
    } catch {
      // Rasm yuborilmasa, matn bilan davom etamiz
    }
  }

  const text = body ? `${title}\n\n${body}` : title;
  await bot.telegram.sendMessage(chatId, text, {
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: openAppKeyboard(),
  });
}

// Fon rejimida barcha foydalanuvchilarga yuborish
async function runBroadcast(newsId) {
  const bot = getBot();
  if (!bot) return;

  const item = await News.findById(newsId).lean();
  if (!item) return;

  const users = await User.find({}, { telegramId: 1 }).lean();
  let sent = 0;
  let failed = 0;

  for (const u of users) {
    try {
      await sendToUser(bot, u.telegramId, item);
      sent++;
    } catch {
      // Bot bloklangan yoki user /start bosmagan
      failed++;
    }
    await sleep(DELAY_MS);
  }

  console.log(`Yangilik "${item.title}" yuborildi: ${sent} ta muvaffaqiyatli, ${failed} ta xato`);
}

/**
 * Yangilikni yuborishni navbatga qo'yadi.
 * broadcastedAt atomik belgilanadi — bir yangilik faqat bir marta yuboriladi.
 */
async function queue(newsId) {
  const claimed = await News.findOneAndUpdate(
    { _id: newsId, broadcastedAt: null },
    { $set: { broadcastedAt: new Date() } },
    { new: true }
  );
  if (!claimed) return false;

  runBroadcast(claimed._id).catch((err) => console.error('Yangilik yuborishda xato:', err));
  return true;
}

module.exports = { queue };
