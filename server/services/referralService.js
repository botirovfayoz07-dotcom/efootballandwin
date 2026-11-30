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

/**
 * Yangi user taklif havolasi orqali botga /start bosganda chaqiriladi.
 * Faqat yangi userlar uchun ishlaydi: mavjud user qayta taklif bilan coin bermaydi.
 * Har bir invitee uchun bir marta (idempotency kaliti telegramId bo'yicha).
 */
async function handleReferral({ inviteeTg, referrerTg }) {
  if (!referrerTg || inviteeTg === referrerTg) return null;

  const alreadyKnown = await User.exists({ telegramId: inviteeTg });
  if (alreadyKnown) return null;

  const referrer = await User.findOne({ telegramId: referrerTg }).lean();
  if (!referrer) return null;

  const reward = await getReferralReward();
  const maxPerUser = await getReferralMax();

  return runIdempotent({
    key: `referral:${inviteeTg}`,
    type: 'referral_reward',
    userId: referrer._id,
    run: async (session) => {
      const start = await getStartValues();
      await User.create(
        [{ telegramId: inviteeTg, referredBy: referrer._id, coins: start.startCoins, goldCoins: start.startGoldCoins, bonusPacks: startBonusPacks(start) }],
        { session }
      );
      // Chegaradan oshgan takliflar kuzatiladi (referredBy), lekin mukofot berilmaydi
      const invitedIncludingThis = await User.countDocuments({ referredBy: referrer._id }).session(session);
      const giveReward = reward > 0 && (maxPerUser === 0 || invitedIncludingThis - 1 < maxPerUser);
      if (giveReward) {
        await User.updateOne({ _id: referrer._id }, { $inc: { goldCoins: reward } }, { session });
      }

      return {
        coinsDelta: 0,
        meta: { inviteeTg, referrerTg, currency: 'gold', amount: giveReward ? reward : 0 },
        result: { rewarded: giveReward, referrerId: String(referrer._id), amount: giveReward ? reward : 0 },
      };
    },
  });
}

module.exports = { handleReferral, getReferralReward, getReferralSettings, saveReferralSettings };
