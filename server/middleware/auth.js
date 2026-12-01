const User = require('../models/User');
const { getStartValues, startBonusPacks } = require('../services/generalSettings');
const { verifyInitData } = require('../utils/telegramAuth');
const { asyncHandler } = require('../utils/asyncHandler');
const { withUpsertRetry } = require('../utils/upsertRetry');

const BLOCKED_MSG = "Hisobingiz bloklangan. Administrator bilan bog'laning.";

function adminTelegramIds() {
  return (process.env.ADMIN_TELEGRAM_IDS || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter(Boolean);
}

// Telegram initData tekshiradi, userni topadi/yaratadi, rolni env ro'yxatidan belgilaydi
// Har foydalanuvchi uchun oxirgi yozuv vaqti (xotirada). Har so'rovda bazaga yozmaslik uchun.
const lastWrite = new Map();
const WRITE_EVERY_MS = 60 * 1000;
// Xotira o'sib ketmasligi uchun eski yozuvlarni davriy tozalaymiz
setInterval(() => {
  const cutoff = Date.now() - 10 * WRITE_EVERY_MS;
  for (const [id, t] of lastWrite) if (t < cutoff) lastWrite.delete(id);
}, 5 * WRITE_EVERY_MS).unref();

const requireAuth = asyncHandler(async (req, res, next) => {
  // index.js allaqachon tekshirgan bo'lsa, qayta hisoblamaymiz
  const tg = req.tgUser !== undefined ? req.tgUser : verifyInitData(req.get('x-init-data'), process.env.BOT_TOKEN);
  if (!tg) return res.status(401).json({ error: "Ruxsat yo'q" });

  const role = adminTelegramIds().includes(tg.id) ? 'admin' : 'user';

  const start = await getStartValues();
  const now = Date.now();
  const due = !lastWrite.has(tg.id) || now - lastWrite.get(tg.id) > WRITE_EVERY_MS;

  // Yozish kerak bo'lmasa — faqat o'qiymiz (bitta so'rov kamayadi)
  if (!due) {
    const existing = await User.findOne({ telegramId: tg.id });
    if (existing) {
      existing.role = role; // faqat xotirada; env o'zgarishi darhol ta'sir qiladi
      if (existing.suspended && role !== 'admin') return res.status(403).json({ error: BLOCKED_MSG });
      req.user = existing;
      return next();
    }
  }

  lastWrite.set(tg.id, now);
  const user = await withUpsertRetry(() => User.findOneAndUpdate(
    { telegramId: tg.id },
    {
      $set: {
        username: tg.username || '',
        lastSeenAt: new Date(),
        firstName: tg.first_name || '',
        lastName: tg.last_name || '',
        role,
      },
      $setOnInsert: { telegramId: tg.id, coins: start.startCoins, goldCoins: start.startGoldCoins, bonusPacks: startBonusPacks(start) },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ));

  if (user.suspended && role !== 'admin') return res.status(403).json({ error: BLOCKED_MSG });
  req.user = user;
  next();
});

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: "Faqat adminlar uchun" });
  next();
}

function idempotencyKey(req) {
  return req.get('idempotency-key');
}

module.exports = { requireAuth, requireAdmin, idempotencyKey };
