const User = require('../models/User');
const Settings = require('../models/Settings');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');
const { getStartValues, startBonusPacks } = require('./generalSettings');

const DEFAULT_REWARD = 100; // standart: har bir taklif qilingan yangi user uchun oltin coin
const REWARD_RANGE = [0, 10000000];

async function getReferralReward() {
  const doc = await Settings.findOne({ key: 'referral' }).lean();
  const v = Number(doc?.values?.reward);
  return Number.isFinite(v) ? v : DEFAULT_REWARD;
}

// Bitta foydalanuvchi mukofot oladigan takliflar soni chegarasi (0 = cheksiz)
async function getReferralMax() {
  const doc = await Settings.findOne({ key: 'referral' }).lean();
  const v = Number(doc?.values?.maxPerUser);
  return Number.isInteger(v) && v >= 0 ? v : 0;
}

async function getReferralSettings() {
  return { reward: await getReferralReward(), maxPerUser: await getReferralMax() };
}

async function saveReferralSettings(body) {
  const reward = Number(body?.reward);
  if (!Number.isInteger(reward) || reward < REWARD_RANGE[0] || reward > REWARD_RANGE[1]) {
    throw new AppError(400, `Taklif bonusi ${REWARD_RANGE[0]}–${REWARD_RANGE[1]} oralig'ida butun son bo'lsin`);
  }
  const maxPerUser = body?.maxPerUser === undefined ? await getReferralMax() : Number(body.maxPerUser);
  if (!Number.isInteger(maxPerUser) || maxPerUser < 0 || maxPerUser > 1000000) {
    throw new AppError(400, "Takliflar chegarasi 0 dan 1 000 000 gacha butun son bo'lsin (0 = cheksiz)");
  }
  await Settings.updateOne({ key: 'referral' }, { $set: { key: 'referral', 'values.reward': reward, 'values.maxPerUser': maxPerUser } }, { upsert: true });
  return { reward, maxPerUser };
}

const inFlight = new Map();
const inFlightNotify = new Map();
const RECENT_JOIN_MS = 10 * 60 * 1000;

function lockKeyOf(inviteeTg) {
  const n = Number(inviteeTg);
  return Number.isSafeInteger(n) && n > 0 ? n : String(inviteeTg);
}

function extractReferrerTg(rawPayload, selfTgId) {
  const m = String(rawPayload || '').trim().match(/^ref_(\d+)$/i);
  if (!m) return null;
  const id = Number(m[1]);
  return Number.isSafeInteger(id) && id > 0 && id !== Number(selfTgId) ? id : null;
}

// Yangi kirgan (yoki hali taklif bog'lanmagan 10 daqiqalik) userga pendingReferrerTg biriktiradi
async function attachPendingReferrerIfEligible(inviteeTg, rawPayload) {
  const referrerTg = extractReferrerTg(rawPayload, inviteeTg);
  if (!referrerTg) return false;
  const cutoff = new Date(Date.now() - RECENT_JOIN_MS);
  const res = await User.updateOne(
    {
      telegramId: inviteeTg,
      referredBy: null,
      $or: [{ pendingReferrerTg: null }, { pendingReferrerTg: { $exists: false } }],
      createdAt: { $gte: cutoff },
    },
    { $set: { pendingReferrerTg: referrerTg } }
  ).catch(() => null);
  return !!(res && res.modifiedCount > 0);
}

/**
 * Taklif mukofotini yakunlaydi. Invitee /start (yoki startapp=ref_...) bosganda yangi user sifatida pendingReferrerTg bilan saqlanadi.
 * Mukofot faqat invitee majburiy kanalga obuna bo'lgandan keyin (yoki kanal o'chiq bo'lsa darhol) beriladi.
 * Obuna bo'lmagan invitee taklif sifatida hisoblanmaydi. Har bir invitee uchun bir marta.
 */
async function finalizeReferral(inviteeTg) {
  const lockKey = lockKeyOf(inviteeTg);
  if (inFlight.has(lockKey)) return inFlight.get(lockKey);
  const p = finalizeReferralImpl(lockKey).finally(() => inFlight.delete(lockKey));
  inFlight.set(lockKey, p);
  return p;
}

async function finalizeReferralImpl(inviteeTg) {
  const invitee = await User.findOne({ telegramId: inviteeTg, pendingReferrerTg: { $ne: null } })
    .select('_id pendingReferrerTg referredBy')
    .lean();
  if (!invitee || invitee.referredBy) return null;

  const referrerTg = Number(invitee.pendingReferrerTg);
  const referrer = Number.isSafeInteger(referrerTg) && referrerTg > 0 && referrerTg !== Number(inviteeTg)
    ? await User.findOne({ telegramId: referrerTg }).lean()
    : null;
  if (!referrer) {
    await User.updateOne({ _id: invitee._id }, { $set: { pendingReferrerTg: null } });
    return null;
  }

  const reward = await getReferralReward();
  const maxPerUser = await getReferralMax();

  return runIdempotent({
    key: `referral:${inviteeTg}`,
    type: 'referral_reward',
    userId: referrer._id,
    run: async (session) => {
      const moved = await User.updateOne(
        { _id: invitee._id, referredBy: null },
        { $set: { referredBy: referrer._id, pendingReferrerTg: null } },
        { session }
      );
      if (!moved.modifiedCount) {
        return {
          coinsDelta: 0,
          meta: { inviteeTg, referrerTg, currency: 'gold', amount: 0 },
          result: { rewarded: false, referrerTg, referrerId: String(referrer._id), amount: 0 },
        };
      }
      // Chegaradan oshgan takliflar kuzatiladi (referredBy), lekin mukofot berilmaydi
      const invitedCount = await User.countDocuments({ referredBy: referrer._id }).session(session);
      const giveReward = reward > 0 && (maxPerUser === 0 || invitedCount - 1 < maxPerUser);
      if (giveReward) {
        await User.updateOne({ _id: referrer._id }, { $inc: { goldCoins: reward } }, { session });
      }
      return {
        coinsDelta: 0,
        meta: { inviteeTg, referrerTg, currency: 'gold', amount: giveReward ? reward : 0 },
        result: { rewarded: giveReward, referrerTg, referrerId: String(referrer._id), amount: giveReward ? reward : 0 },
      };
    },
  });
}

// Mukofotni yakunlaydi va taklif qilgan do'stga bir marta xabar yuboradi (telegram bo'lsa)
async function applyReferralAndNotify(inviteeTg, telegram = null) {
  const lockKey = lockKeyOf(inviteeTg);
  if (inFlightNotify.has(lockKey)) return inFlightNotify.get(lockKey);
  const p = (async () => {
    const r = await finalizeReferral(lockKey);
    if (r?.rewarded) {
      let tgApi = telegram;
      if (!tgApi) {
        try { tgApi = require('../bot').getBot()?.telegram; } catch (_) {}
      }
      if (tgApi) {
        await tgApi
          .sendMessage(r.referrerTg, `🎉 Do'stingiz klubga qo'shildi! Sizga ${r.amount} oltin coin berildi.`)
          .catch(() => {});
      }
    }
    return r;
  })().finally(() => inFlightNotify.delete(lockKey));
  inFlightNotify.set(lockKey, p);
  return p;
}

module.exports = {
  extractReferrerTg,
  attachPendingReferrerIfEligible,
  finalizeReferral,
  applyReferralAndNotify,
  getReferralReward,
  getReferralSettings,
  saveReferralSettings,
};
