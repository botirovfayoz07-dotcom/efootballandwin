const User = require('../models/User');
const { getStartValues, startBonusPacks } = require('../services/generalSettings');
const { verifyInitData } = require('../utils/telegramAuth');
const { asyncHandler } = require('../utils/asyncHandler');

function adminTelegramIds() {
  return (process.env.ADMIN_TELEGRAM_IDS || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter(Boolean);
}

// Telegram initData tekshiradi, userni topadi/yaratadi, rolni env ro'yxatidan belgilaydi
const requireAuth = asyncHandler(async (req, res, next) => {
  const tg = verifyInitData(req.get('x-init-data'), process.env.BOT_TOKEN);
  if (!tg) return res.status(401).json({ error: "Ruxsat yo'q" });

  const role = adminTelegramIds().includes(tg.id) ? 'admin' : 'user';

  const start = await getStartValues();
  const user = await User.findOneAndUpdate(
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
  );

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
