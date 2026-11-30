const News = require('../models/News');
const User = require('../models/User');
const NewsDelivery = require('../models/NewsDelivery');
const { getBot } = require('../bot');

// Telegram limiti: sekundiga ~30 ta xabar. Xavfsiz tomonda ~25 ta/sek (har API chaqiruvdan keyin pauza).
const DELAY_MS = 40;
const MAX_ATTEMPTS = 5;
const LEASE_MS = 60 * 1000; // ishchi har aylanishda ijarani yangilaydi; yiqilsa, boshqasi 60 s dan keyin davom ettiradi
const STALE_SENDING_MS = 2 * 60 * 1000; // "sending" da qolib ketgan yozuvlar qayta navbatga qaytariladi
const SEED_BATCH = 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const running = new Set(); // shu jarayonda ishlayotgan yangiliklar

const escHtml = (s = '') => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function openAppKeyboard() {
  return { inline_keyboard: [[{ text: '🏟 Ilovaga kirish', web_app: { url: process.env.WEBAPP_URL } }]] };
}

// Telegram xatosini turlarga ajratadi: retry (429 / 5xx / tarmoq), blocked (403 / chat yo'q), fatal (boshqa 4xx)
function classify(err) {
  const code = err.response?.error_code || err.code;
  const desc = String(err.response?.description || err.message || '');
  if (code === 429) return { kind: 'rate', retryAfter: (err.response?.parameters?.retry_after || 5) * 1000, desc };
  if (code === 403 || /chat not found|user is deactivated|bot was blocked|PEER_ID_INVALID/i.test(desc)) return { kind: 'blocked', desc };
  if (typeof code === 'number' && code >= 400 && code < 500) return { kind: 'fatal', desc };
  return { kind: 'retry', desc };
}

// Bitta foydalanuvchiga yuborish. Rasm muvaffaqiyatli ketgach photoSent belgilanadi — qayta urinishda takrorlanmaydi.
async function sendToUser(bot, delivery, item) {
  const chatId = delivery.telegramId;
  const title = `📰 <b>${escHtml(item.title).slice(0, 300)}</b>`;
  const body = escHtml((item.body || '').slice(0, 3500));

  if (item.imageUrl && !delivery.photoSent) {
    let photoOk = false;
    try {
      await bot.telegram.sendPhoto(chatId, item.imageUrl, { caption: title, parse_mode: 'HTML' });
      photoOk = true;
    } catch (err) {
      const c = classify(err);
      if (c.kind === 'rate' || c.kind === 'blocked') throw err;
      // Rasm yaroqsiz — matn bilan davom etamiz
    }
    if (photoOk) {
      await NewsDelivery.updateOne({ _id: delivery._id }, { $set: { photoSent: true } });
      if (body) {
        await sleep(DELAY_MS);
        await bot.telegram.sendMessage(chatId, body, { parse_mode: 'HTML', reply_markup: openAppKeyboard() });
      }
      return;
    }
  } else if (item.imageUrl && delivery.photoSent) {
    // Rasm allaqachon ketgan: faqat matnni yuboramiz
    if (body) await bot.telegram.sendMessage(chatId, body, { parse_mode: 'HTML', reply_markup: openAppKeyboard() });
    return;
  }

  const text = body ? `${title}\n\n${body}` : title;
  await bot.telegram.sendMessage(chatId, text, {
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: openAppKeyboard(),
  });
}

// Qabul qiluvchilar ro'yxatini bir marta yaratadi. Qayta chaqirilsa (restart) dublikatlar unique indeks bilan o'tkazib yuboriladi.
async function seedDeliveries(newsId) {
  let batch = [];
  let total = 0;
  const flush = async () => {
    if (!batch.length) return;
    try {
      await NewsDelivery.insertMany(batch, { ordered: false });
    } catch (err) {
      if (err.code !== 11000 && !err.writeErrors?.every((w) => w.code === 11000)) throw err;
    }
    batch = [];
  };
  for await (const u of User.find({ suspended: { $ne: true } }, { telegramId: 1 }).lean().cursor()) {
    batch.push({ news: newsId, telegramId: u.telegramId });
    total++;
    if (batch.length >= SEED_BATCH) await flush();
  }
  await flush();
  const count = await NewsDelivery.countDocuments({ news: newsId });
  await News.updateOne({ _id: newsId }, { $set: { 'broadcast.seeded': true, 'broadcast.total': Math.max(count, total) } });
}

// Ijarani oladi/yangilaydi: bir vaqtda faqat bitta jarayon shu yangilikni yuboradi
async function holdLease(newsId) {
  const now = new Date();
  const got = await News.findOneAndUpdate(
    { _id: newsId, $or: [{ 'broadcast.leaseUntil': null }, { 'broadcast.leaseUntil': { $lt: now } }, { 'broadcast.leaseUntil': { $exists: false } }] },
    { $set: { 'broadcast.leaseUntil': new Date(now.getTime() + LEASE_MS) } }
  ).select('_id').lean();
  return !!got;
}
const renewLease = (newsId) =>
  News.updateOne({ _id: newsId }, { $set: { 'broadcast.leaseUntil': new Date(Date.now() + LEASE_MS) } });

// Navbatdagi yuborilishi kerak yozuvni atomik band qiladi
function claimNext(newsId) {
  return NewsDelivery.findOneAndUpdate(
    { news: newsId, status: 'pending', nextAttemptAt: { $lte: new Date() } },
    { $set: { status: 'sending', lockedAt: new Date() }, $inc: { attempts: 1 } },
    { sort: { nextAttemptAt: 1 }, new: true }
  ).lean();
}

// Fon rejimida barcha foydalanuvchilarga yuborish (qolgan joyidan davom etadi)
async function runBroadcast(newsId) {
  const key = String(newsId);
  if (running.has(key)) return;
  running.add(key);
  try {
    const bot = getBot();
    if (!bot) return;
    if (!(await holdLease(newsId))) return; // boshqa jarayon yuboryapti

    const item = await News.findById(newsId).lean();
    if (!item) return;
    if (!item.broadcast?.seeded) await seedDeliveries(newsId);

    // Oldingi jarayon "sending" holatda yiqilgan bo'lsa, qayta navbatga qaytaramiz
    await NewsDelivery.updateMany(
      { news: newsId, status: 'sending', lockedAt: { $lt: new Date(Date.now() - STALE_SENDING_MS) } },
      { $set: { status: 'pending' } }
    );

    let lastLease = Date.now();
    for (;;) {
      if (Date.now() - lastLease > LEASE_MS / 3) { await renewLease(newsId); lastLease = Date.now(); }

      const d = await claimNext(newsId);
      if (!d) {
        // Hozir yuboriladigani yo'q: kutilayotgan (backoff) yozuvlar bormi?
        const waiting = await NewsDelivery.findOne({ news: newsId, status: { $in: ['pending', 'sending'] } })
          .sort({ nextAttemptAt: 1 }).select('nextAttemptAt status').lean();
        if (!waiting) break;
        await sleep(Math.min(5000, Math.max(250, new Date(waiting.nextAttemptAt).getTime() - Date.now())));
        continue;
      }

      try {
        await sendToUser(bot, d, item);
        await NewsDelivery.updateOne({ _id: d._id }, { $set: { status: 'sent', lockedAt: null, lastError: '' } });
        await News.updateOne({ _id: newsId }, { $inc: { 'broadcast.sent': 1 } });
      } catch (err) {
        const c = classify(err);
        if (c.kind === 'rate') {
          // Telegram "retry_after" bergan: shuncha kutib, yozuvni urinishlarni sarflamay qaytaramiz
          await NewsDelivery.updateOne({ _id: d._id }, { $set: { status: 'pending', lockedAt: null, lastError: c.desc }, $inc: { attempts: -1 } });
          console.warn(`Telegram rate limit: ${c.retryAfter / 1000} s kutamiz`);
          await sleep(c.retryAfter);
        } else if (c.kind === 'blocked') {
          await NewsDelivery.updateOne({ _id: d._id }, { $set: { status: 'blocked', lockedAt: null, lastError: c.desc } });
          await News.updateOne({ _id: newsId }, { $inc: { 'broadcast.blocked': 1 } });
        } else if (c.kind === 'fatal' || d.attempts >= MAX_ATTEMPTS) {
          await NewsDelivery.updateOne({ _id: d._id }, { $set: { status: 'failed', lockedAt: null, lastError: c.desc } });
          await News.updateOne({ _id: newsId }, { $inc: { 'broadcast.failed': 1 } });
        } else {
          // Vaqtinchalik xato: eksponensial kutish bilan qayta urinish (2, 4, 8, 16 s)
          const backoff = 2000 * 2 ** (d.attempts - 1);
          await NewsDelivery.updateOne(
            { _id: d._id },
            { $set: { status: 'pending', lockedAt: null, lastError: c.desc, nextAttemptAt: new Date(Date.now() + backoff) } }
          );
        }
      }
      await sleep(DELAY_MS);
    }

    await News.updateOne({ _id: newsId }, { $set: { 'broadcast.status': 'done', 'broadcast.finishedAt': new Date(), 'broadcast.leaseUntil': null } });
    const done = await News.findById(newsId).select('title broadcast').lean();
    console.log(`Yangilik "${done.title}" yuborildi: ${done.broadcast.sent} ta muvaffaqiyatli, ${done.broadcast.blocked} ta bloklangan, ${done.broadcast.failed} ta xato`);
  } finally {
    running.delete(key);
  }
}

/**
 * Yangilikni yuborishni navbatga qo'yadi.
 * broadcastedAt atomik belgilanadi — bir yangilik faqat bir marta boshlanadi.
 */
async function queue(newsId) {
  const claimed = await News.findOneAndUpdate(
    { _id: newsId, broadcastedAt: null },
    { $set: { broadcastedAt: new Date(), 'broadcast.status': 'running' } },
    { new: true }
  );
  if (!claimed) return false;

  runBroadcast(claimed._id).catch((err) => console.error('Yangilik yuborishda xato:', err));
  return true;
}

/**
 * Server ishga tushganda (va davriy) to'xtab qolgan yuborishlarni davom ettiradi.
 */
async function resumePending() {
  const list = await News.find({ 'broadcast.status': 'running' }).select('_id').lean();
  for (const n of list) {
    runBroadcast(n._id).catch((err) => console.error('Yuborishni davom ettirishda xato:', err));
  }
  return list.length;
}

// Admin uchun: yuborish holati
async function status(newsId) {
  const n = await News.findById(newsId).select('broadcast').lean();
  return n?.broadcast || null;
}

module.exports = { queue, resumePending, status };
