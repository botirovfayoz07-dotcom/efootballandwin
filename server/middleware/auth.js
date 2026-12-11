const mongoose = require('mongoose');
const User = require('../models/User');
const { getStartValues, startBonusPacks } = require('../services/generalSettings');
const { verifyInitData } = require('../utils/telegramAuth');
const { asyncHandler } = require('../utils/asyncHandler');
const { withUpsertRetry } = require('../utils/upsertRetry');
const subscriptionService = require('../services/subscriptionService');
const { extractReferrerTg, attachPendingReferrerIfEligible, applyReferralAndNotify } = require('../services/referralService');

// Taklif mukofoti kutilayotgan bo'lsa (user kanal obunasidan o'tgach), sinxron qulf bilan hisoblaydi
async function applyPendingReferral(user, tg) {
  let pending = !!user?.pendingReferrerTg;
  if (!pending && tg?.start_param && !user?.referredBy) {
    pending = await attachPendingReferrerIfEligible(tg.id, tg.start_param);
  }
  if (!pending) return;
  try {
    await applyReferralAndNotify(tg.id, subscriptionService.getTelegram());
  } catch (err) {
    console.error('Taklif mukofotini hisoblashda xato:', err.message);
  }
}

// Majburiy kanal obunasi: obuna bo'lmagan foydalanuvchiga ilova ochilmaydi (adminlar bundan mustasno)
async function subscriptionBlock(tg, role, res) {
  if (role === 'admin') return false;
  if (await subscriptionService.isSubscribed(tg.id)) return false;
  const s = await subscriptionService.getSettings();
  res.status(403).json({
    error: "Ilovadan foydalanish uchun kanalimizga obuna bo'ling",
    code: 'SUBSCRIPTION_REQUIRED',
    link: s.link,
  });
  return true;
}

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
  let actor = null;
  if (!due) {
    const existing = await User.findOne({ telegramId: tg.id });
    if (existing) {
      existing.role = role; // faqat xotirada; env o'zgarishi darhol ta'sir qiladi
      if (existing.suspended && role !== 'admin') return res.status(403).json({ error: BLOCKED_MSG });
      if (await subscriptionBlock(tg, role, res)) return;
      await applyPendingReferral(existing, tg);
      actor = existing;
    }
  }

  if (!actor) {
    lastWrite.set(tg.id, now);
    const refTg = extractReferrerTg(tg.start_param, tg.id);
    const setOnInsert = { telegramId: tg.id, coins: start.startCoins, goldCoins: start.startGoldCoins, bonusPacks: startBonusPacks(start) };
    if (refTg) setOnInsert.pendingReferrerTg = refTg;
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
        $setOnInsert: setOnInsert,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ));

    if (user.suspended && role !== 'admin') return res.status(403).json({ error: BLOCKED_MSG });
    if (await subscriptionBlock(tg, role, res)) return;
    await applyPendingReferral(user, tg);
    actor = user;
  }

  req.actor = actor;
  req.actorRole = role;
  req.actingAsBot = false;

  // Faqat admin uchun: x-act-as sarlavhasi orqali bot klub profili nomidan ishlash
  const actAsId = req.get('x-act-as');
  if (role === 'admin' && actAsId && mongoose.isValidObjectId(actAsId)) {
    const botUser = await User.findOne({ _id: actAsId, isBot: true });
    if (botUser) {
      botUser.role = 'user';
      req.user = botUser;
      req.actingAsBot = true;
      return next();
    }
  }

  req.user = actor;
  next();
});

function requireAdmin(req, res, next) {
  if ((req.actorRole || req.user?.role) !== 'admin') return res.status(403).json({ error: "Faqat adminlar uchun" });
  next();
}

function idempotencyKey(req) {
  return req.get('idempotency-key');
}

module.exports = { requireAuth, requireAdmin, idempotencyKey };
