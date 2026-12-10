const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');
const { spend, credit } = require('./currency');
const { recalcUsers } = require('./pointsService');
const { POSITIONS } = require('../utils/positions');
const { canon, computePositionRatings, mergePlayerExtraPositions } = require('../utils/efhubEngine');

const POSITION_TRAINER_PRICE = 1500;

const DAILY_REWARDS = [
  { day: 1, coins: 1000, goldCoins: 0, trainers: 0, label: '1 000 Coin' },
  { day: 2, coins: 1500, goldCoins: 0, trainers: 0, label: '1 500 Coin' },
  { day: 3, coins: 2000, goldCoins: 20, trainers: 0, label: '2 000 Coin + 20 Gold' },
  { day: 4, coins: 2500, goldCoins: 0, trainers: 1, label: '2 500 Coin + 1 Poz. Token' },
  { day: 5, coins: 3500, goldCoins: 40, trainers: 0, label: '3 500 Coin + 40 Gold' },
  { day: 6, coins: 5000, goldCoins: 0, trainers: 1, label: '5 000 Coin + 1 Poz. Token' },
  { day: 7, coins: 8000, goldCoins: 100, trainers: 2, label: '8 000 Coin + 100 Gold + 2 Poz. Token' },
];

const QUEST_DEFS = [
  { id: 'match_1', title: "1 ta Online Match o'yna", field: 'matchesPlayed', target: 1, coins: 1200, goldCoins: 10, trainers: 0 },
  { id: 'goals_3', title: 'Online Matchda 3 ta gol ur', field: 'goalsScored', target: 3, coins: 1500, goldCoins: 15, trainers: 0 },
  { id: 'pack_1', title: '1 ta Pack och', field: 'packsOpened', target: 1, coins: 800, goldCoins: 0, trainers: 1 },
];

// O'zbekiston vaqti (UTC+5) bo'yicha YYYY-MM-DD kalit
function dayKey(date = new Date()) {
  return new Date(new Date(date).getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function prevDayKey(day) {
  const ts = Date.parse(`${day}T00:00:00Z`) - 24 * 3600 * 1000;
  return new Date(ts).toISOString().slice(0, 10);
}

function releasePriceFor(player, ratingBonus = 0) {
  const rating = (Number(player?.rating) || 70) + (Number(ratingBonus) || 0);
  const cat = String(player?.category || 'box').toLowerCase();
  const base = Math.max(250, Math.round((rating - 58) * 60));
  const mult = cat === 'icon' ? 2.2 : (cat === 'selection' || cat === 'potw') ? 1.5 : 1;
  return Math.round(base * mult);
}

function computeStatusSnapshot(user, today = dayKey()) {
  const yesterday = prevDayKey(today);
  const lastClaim = user?.dailyStreak?.lastClaimDay || '';
  const claimedToday = lastClaim === today;
  const rawCount = Number(user?.dailyStreak?.count) || 0;
  const activeCount = claimedToday ? rawCount : (lastClaim === yesterday ? rawCount : 0);
  const nextDay = claimedToday ? (((activeCount - 1) % 7) + 1) : ((activeCount % 7) + 1);

  const qRaw = user?.dailyQuests?.day === today ? user.dailyQuests : {};
  const claimedSet = new Set(Array.isArray(qRaw.claimed) ? qRaw.claimed : []);
  const quests = QUEST_DEFS.map((q) => {
    const progress = Math.min(q.target, Number(qRaw[q.field]) || 0);
    return {
      id: q.id,
      title: q.title,
      target: q.target,
      progress,
      done: progress >= q.target,
      claimed: claimedSet.has(q.id),
      coins: q.coins,
      goldCoins: q.goldCoins,
      trainers: q.trainers,
    };
  });

  return {
    today,
    daily: {
      claimedToday,
      streakCount: activeCount,
      nextDay,
      days: DAILY_REWARDS,
    },
    quests,
    claimableCount: (claimedToday ? 0 : 1) + quests.filter((q) => q.done && !q.claimed).length,
    positionTrainers: Number(user?.positionTrainers) || 0,
    positionTrainerPrice: POSITION_TRAINER_PRICE,
  };
}

async function getStatus(userId) {
  const user = await User.findById(userId).select('dailyStreak dailyQuests positionTrainers').lean();
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  return computeStatusSnapshot(user);
}

async function claimDaily({ userId, idempotencyKey }) {
  const today = dayKey();
  return runIdempotent({
    key: idempotencyKey,
    type: 'daily_claim',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      if (user.dailyStreak?.lastClaimDay === today) {
        throw new AppError(409, 'Bugungi kunlik bonus allaqachon olingan');
      }
      const yesterday = prevDayKey(today);
      const prevCount = user.dailyStreak?.lastClaimDay === yesterday ? (Number(user.dailyStreak.count) || 0) : 0;
      const nextCount = prevCount + 1;
      const reward = DAILY_REWARDS[(nextCount - 1) % DAILY_REWARDS.length];

      user.dailyStreak = { count: nextCount, lastClaimDay: today };
      if (reward.coins) credit(user, 'coin', reward.coins);
      if (reward.goldCoins) credit(user, 'gold', reward.goldCoins);
      if (reward.trainers) user.positionTrainers = (user.positionTrainers || 0) + reward.trainers;
      await user.save({ session });

      return {
        coinsDelta: reward.coins || 0,
        meta: { day: today, streak: nextCount, reward },
        result: {
          reward,
          streakCount: nextCount,
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
          positionTrainers: user.positionTrainers || 0,
        },
      };
    },
  });
}

async function claimQuest({ userId, questId, idempotencyKey }) {
  const def = QUEST_DEFS.find((q) => q.id === questId);
  if (!def) throw new AppError(404, 'Topshiriq topilmadi');
  const today = dayKey();

  return runIdempotent({
    key: idempotencyKey,
    type: 'quest_claim',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      const dq = user.dailyQuests || {};
      if (dq.day !== today) throw new AppError(400, 'Bugungi topshiriq hali bajarilmagan');
      const progress = Number(dq[def.field]) || 0;
      if (progress < def.target) throw new AppError(400, `Topshiriq hali tugamagan (${progress}/${def.target})`);
      const claimed = Array.isArray(dq.claimed) ? dq.claimed : [];
      if (claimed.includes(def.id)) throw new AppError(409, 'Bu topshiriq mukofoti allaqachon olingan');

      user.dailyQuests.claimed = [...claimed, def.id];
      if (def.coins) credit(user, 'coin', def.coins);
      if (def.goldCoins) credit(user, 'gold', def.goldCoins);
      if (def.trainers) user.positionTrainers = (user.positionTrainers || 0) + def.trainers;
      await user.save({ session });

      return {
        coinsDelta: def.coins || 0,
        meta: { day: today, questId: def.id },
        result: {
          questId: def.id,
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
          positionTrainers: user.positionTrainers || 0,
        },
      };
    },
  });
}

async function buyPositionTrainer({ userId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'position_trainer_buy',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      spend(user, 'coin', POSITION_TRAINER_PRICE);
      user.positionTrainers = (user.positionTrainers || 0) + 1;
      await user.save({ session });
      return {
        coinsDelta: -POSITION_TRAINER_PRICE,
        meta: { price: POSITION_TRAINER_PRICE },
        result: {
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
          positionTrainers: user.positionTrainers,
        },
      };
    },
  });
}

async function trainPosition({ userId, ownedId, targetPosition, idempotencyKey }) {
  const target = canon(targetPosition);
  if (!POSITIONS.includes(target)) throw new AppError(400, "Pozitsiya noto'g'ri");

  return runIdempotent({
    key: idempotencyKey,
    type: 'position_train',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      if ((user.positionTrainers || 0) < 1) {
        throw new AppError(400, "Pozitsiya tokeni yetarli emas. Shop yoki kunlik bonusdan oling");
      }

      const owned = await OwnedPlayer.findOne({ _id: ownedId, owner: userId }).session(session).populate('player');
      if (!owned || !owned.player) throw new AppError(404, "O'yinchi topilmadi");

      const primary = canon(owned.player.position);
      if (target === primary) throw new AppError(409, "Bu o'yinchining asosiy pozitsiyasi");
      if ((primary === 'GK') !== (target === 'GK')) {
        throw new AppError(400, "Darvozabon va maydon o'yinchisi pozitsiyasini almashtirib bo'lmaydi");
      }

      const merged = mergePlayerExtraPositions(owned.player.toObject ? owned.player.toObject() : owned.player, owned.extraPositions);
      const existing = (merged.additionalPositions || []).find((a) => canon(a.position) === target);
      if (existing && Number(existing.familiarity) >= 2) {
        throw new AppError(409, `${target} pozitsiyasi allaqachon to'liq ochilgan`);
      }

      user.positionTrainers -= 1;
      const nextExtras = Array.isArray(owned.extraPositions) ? [...owned.extraPositions] : [];
      const exIdx = nextExtras.findIndex((e) => canon(e.position) === target);
      if (exIdx >= 0) nextExtras[exIdx] = { position: target, familiarity: 2 };
      else nextExtras.push({ position: target, familiarity: 2 });
      owned.extraPositions = nextExtras;

      await user.save({ session });
      await owned.save({ session });

      const finalMerged = mergePlayerExtraPositions(owned.player.toObject ? owned.player.toObject() : owned.player, owned.extraPositions);
      return {
        meta: { ownedId: String(owned._id), targetPosition: target },
        result: {
          ownedId: String(owned._id),
          targetPosition: target,
          positionTrainers: user.positionTrainers,
          additionalPositions: finalMerged.additionalPositions,
          positionRatings: computePositionRatings(finalMerged, owned.ratingBonus || 0),
        },
      };
    },
  });
}

async function releasePlayer({ userId, ownedId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'player_release',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      const owned = await OwnedPlayer.findOne({ _id: ownedId, owner: userId }).session(session).populate('player');
      if (!owned || !owned.player) throw new AppError(404, "O'yinchi topilmadi");

      const inLineup = (user.lineup || []).some((l) => String(l.owned) === String(owned._id));
      if (inLineup) throw new AppError(409, "Asosiy tarkibdagi o'yinchini chiqarib bo'lmaydi. Avval zaxiraga oling");

      const price = releasePriceFor(owned.player, owned.ratingBonus || 0);
      await OwnedPlayer.deleteOne({ _id: owned._id }, { session });
      credit(user, 'coin', price);
      await user.save({ session });
      await recalcUsers([user._id], session);

      return {
        coinsDelta: price,
        meta: { ownedId: String(owned._id), playerName: owned.player.name, earnedCoins: price },
        result: {
          releasedId: String(owned._id),
          earnedCoins: price,
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
        },
      };
    },
  });
}

async function ensureQuestDay(userId, today) {
  if (typeof User?.updateOne !== 'function') return;
  await User.updateOne(
    { _id: userId, 'dailyQuests.day': { $ne: today } },
    {
      $set: {
        dailyQuests: { day: today, matchesPlayed: 0, goalsScored: 0, packsOpened: 0, claimed: [] },
      },
    }
  );
}

async function recordPackOpen(userId, count = 1) {
  if (!userId || typeof User?.updateOne !== 'function') return;
  const today = dayKey();
  await ensureQuestDay(userId, today);
  await User.updateOne(
    { _id: userId, 'dailyQuests.day': today },
    { $inc: { 'dailyQuests.packsOpened': Math.max(1, Number(count) || 1) } }
  );
}

async function recordMatchProgress(userId, { played = 1, goals = 0 } = {}) {
  if (!userId || typeof User?.updateOne !== 'function') return;
  const today = dayKey();
  await ensureQuestDay(userId, today);
  const inc = {};
  if (played > 0) inc['dailyQuests.matchesPlayed'] = played;
  if (goals > 0) inc['dailyQuests.goalsScored'] = goals;
  if (Object.keys(inc).length) {
    await User.updateOne({ _id: userId, 'dailyQuests.day': today }, { $inc: inc });
  }
}

module.exports = {
  POSITION_TRAINER_PRICE,
  DAILY_REWARDS,
  QUEST_DEFS,
  dayKey,
  prevDayKey,
  releasePriceFor,
  computeStatusSnapshot,
  getStatus,
  claimDaily,
  claimQuest,
  buyPositionTrainer,
  trainPosition,
  releasePlayer,
  recordPackOpen,
  recordMatchProgress,
};
