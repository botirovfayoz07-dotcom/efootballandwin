const User = require('../models/User');
const { runIdempotent } = require('./idempotency');

const REFERRAL_REWARD = 100; // har bir taklif qilingan yangi user uchun coin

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

  return runIdempotent({
    key: `referral:${inviteeTg}`,
    type: 'referral_reward',
    userId: referrer._id,
    run: async (session) => {
      await User.create(
        [{ telegramId: inviteeTg, referredBy: referrer._id }],
        { session }
      );
      await User.updateOne({ _id: referrer._id }, { $inc: { coins: REFERRAL_REWARD } }, { session });

      return {
        coinsDelta: REFERRAL_REWARD,
        meta: { inviteeTg, referrerTg },
        result: { rewarded: true, referrerId: String(referrer._id), amount: REFERRAL_REWARD },
      };
    },
  });
}

module.exports = { handleReferral, REFERRAL_REWARD };
