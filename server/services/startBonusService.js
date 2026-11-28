const User = require('../models/User');
const { runIdempotent } = require('./idempotency');
const { getStartCoins } = require('./generalSettings');

const START_BONUS = 300000; // botga birinchi marta /start bosgan userga coin

/**
 * Botga birinchi marta kirganda (/start) bir marta 300000 coin beriladi.
 * Mavjud userlar scripts/mark-existing-start-bonus.js orqali belgilanadi (ularga berilmaydi).
 * Ikki marta berilmasligi: startBonusGiven bayrog'i + idempotency kaliti.
 */
async function grantStartBonus(from) {
  const telegramId = from.id;

  let user = await User.findOne({ telegramId }).select('_id startBonusGiven').lean();
  if (!user) {
    try {
      const created = await User.create({
        telegramId,
        username: from.username || '',
        firstName: from.first_name || '',
        lastName: from.last_name || '',
        coins: await getStartCoins(),
      });
      user = { _id: created._id, startBonusGiven: false };
    } catch (err) {
      if (err.code !== 11000) throw err; // bir vaqtda boshqa so'rov yaratib qo'ygan
      user = await User.findOne({ telegramId }).select('_id startBonusGiven').lean();
    }
  }
  if (user.startBonusGiven) return { granted: false };

  return runIdempotent({
    key: `start_bonus:${telegramId}`,
    type: 'start_bonus',
    userId: user._id,
    run: async (session) => {
      const res = await User.updateOne(
        { _id: user._id, startBonusGiven: { $ne: true } },
        { $set: { startBonusGiven: true }, $inc: { coins: START_BONUS } },
        { session }
      );
      if (!res.modifiedCount) return { result: { granted: false } };
      return {
        coinsDelta: START_BONUS,
        meta: { telegramId },
        result: { granted: true, amount: START_BONUS },
      };
    },
  });
}

module.exports = { grantStartBonus, START_BONUS };
