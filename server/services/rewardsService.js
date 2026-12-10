const User = require('../models/User');
const Player = require('../models/Player');
const OwnedPlayer = require('../models/OwnedPlayer');
const Settings = require('../models/Settings');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');
const { spend, credit } = require('./currency');
const { recalcUsers } = require('./pointsService');
const { POSITIONS } = require('../utils/positions');
const { canon, computePositionRatings, mergePlayerExtraPositions } = require('../utils/efhubEngine');

const SETTINGS_KEY = 'daily_rewards';
const TTL_MS = 30000;
let cfgCache = null;
let cfgCacheAt = 0;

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

function buildRewardLabel({ coins = 0, goldCoins = 0, trainers = 0 }) {
  const parts = [];
  if (coins > 0) parts.push(`${Number(coins).toLocaleString('ru-RU')} Coin`);
  if (goldCoins > 0) parts.push(`${Number(goldCoins).toLocaleString('ru-RU')} Gold`);
  if (trainers > 0) parts.push(`${trainers} Poz. Token`);
  return parts.join(' + ') || '0 Coin';
}

function defaultConfig() {
  return {
    enabled: true,
    questsEnabled: true,
    positionTrainerPrice: POSITION_TRAINER_PRICE,
    days: DAILY_REWARDS.map((d) => ({ ...d })),
    quests: QUEST_DEFS.map((q) => ({ ...q })),
  };
}

function normalizeConfig(raw = {}) {
  const def = defaultConfig();
  const enabled = raw.enabled !== undefined ? !!raw.enabled : def.enabled;
  const questsEnabled = raw.questsEnabled !== undefined ? !!raw.questsEnabled : def.questsEnabled;
  const clampInt = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
  };
  const positionTrainerPrice = clampInt(raw.positionTrainerPrice, 0, 1000000, def.positionTrainerPrice);

  const rawDays = Array.isArray(raw.days) ? raw.days : [];
  const days = def.days.map((d, idx) => {
    const hit = rawDays.find((x) => Number(x?.day) === d.day) || rawDays[idx] || {};
    const coins = clampInt(hit.coins, 0, 1000000, d.coins);
    const goldCoins = clampInt(hit.goldCoins, 0, 100000, d.goldCoins);
    const trainers = clampInt(hit.trainers, 0, 50, d.trainers);
    const playerId = typeof hit.playerId === 'string' ? hit.playerId.trim() : '';
    return {
      day: d.day,
      coins,
      goldCoins,
      trainers,
      playerId,
      label: buildRewardLabel({ coins, goldCoins, trainers }),
    };
  });

  const rawQuests = Array.isArray(raw.quests) ? raw.quests : [];
  const quests = def.quests.map((q) => {
    const hit = rawQuests.find((x) => x?.id === q.id) || {};
    const title = typeof hit.title === 'string' && hit.title.trim() ? hit.title.trim().slice(0, 80) : q.title;
    const target = clampInt(hit.target, 1, 100, q.target);
    const coins = clampInt(hit.coins, 0, 1000000, q.coins);
    const goldCoins = clampInt(hit.goldCoins, 0, 100000, q.goldCoins);
    const trainers = clampInt(hit.trainers, 0, 50, q.trainers);
    const playerId = typeof hit.playerId === 'string' ? hit.playerId.trim() : '';
    return { ...q, title, target, coins, goldCoins, trainers, playerId };
  });

  return { enabled, questsEnabled, positionTrainerPrice, days, quests };
}

async function getConfig() {
  if (cfgCache && Date.now() - cfgCacheAt < TTL_MS) return cfgCache;
  try {
    if (typeof Settings?.findOne !== 'function') return defaultConfig();
    const doc = await Settings.findOne({ key: SETTINGS_KEY }).lean();
    cfgCache = normalizeConfig(doc?.values || {});
    cfgCacheAt = Date.now();
    return cfgCache;
  } catch (_) {
    return defaultConfig();
  }
}

async function saveConfig(body = {}) {
  const next = normalizeConfig(body);
  await Settings.updateOne(
    { key: SETTINGS_KEY },
    { $set: { key: SETTINGS_KEY, values: next } },
    { upsert: true }
  );
  cfgCache = next;
  cfgCacheAt = Date.now();
  return next;
}

async function resetConfig() {
  const def = defaultConfig();
  await Settings.updateOne(
    { key: SETTINGS_KEY },
    { $set: { key: SETTINGS_KEY, values: def } },
    { upsert: true }
  );
  cfgCache = def;
  cfgCacheAt = Date.now();
  return def;
}

// O'zbekiston vaqti (UTC+5) bo'yicha YYYY-MM-DD kalit
function dayKey(date = new Date()) {
  return new Date(new Date(date).getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function prevDayKey(day) {
  const ts = Date.parse(`${day}T00:00:00Z`) - 24 * 3600 * 1000;
  return new Date(ts).toISOString().slice(0, 10);
}

const RELEASE_CAT_MULT = {
  big_time: 2.6,
  epic: 2.4,
  legend: 2.2,
  icon: 2.2,
  selection: 1.5,
  potw: 1.5,
};

function releasePriceFor(player, ratingBonus = 0) {
  const rating = (Number(player?.rating) || 70) + (Number(ratingBonus) || 0);
  const cat = String(player?.category || 'box').toLowerCase();
  const base = Math.max(250, Math.round((rating - 58) * 60));
  const mult = RELEASE_CAT_MULT[cat] || 1;
  return Math.round(base * mult);
}

function computeStatusSnapshot(user, today = dayKey(), cfg = defaultConfig()) {
  const conf = normalizeConfig(cfg);
  const yesterday = prevDayKey(today);
  const lastClaim = user?.dailyStreak?.lastClaimDay || '';
  const claimedToday = lastClaim === today;
  const rawCount = Number(user?.dailyStreak?.count) || 0;
  const activeCount = claimedToday ? rawCount : (lastClaim === yesterday ? rawCount : 0);
  const nextDay = claimedToday ? (((activeCount - 1) % 7) + 1) : ((activeCount % 7) + 1);

  const qRaw = user?.dailyQuests?.day === today ? user.dailyQuests : {};
  const claimedSet = new Set(Array.isArray(qRaw.claimed) ? qRaw.claimed : []);
  const quests = conf.quests.map((q) => {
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
      playerId: q.playerId || '',
    };
  });

  const dailyReady = conf.enabled && !claimedToday ? 1 : 0;
  const questsReady = conf.questsEnabled ? quests.filter((q) => q.done && !q.claimed).length : 0;

  return {
    today,
    questsEnabled: conf.questsEnabled,
    daily: {
      enabled: conf.enabled,
      claimedToday,
      streakCount: activeCount,
      nextDay,
      days: conf.days,
    },
    quests,
    claimableCount: dailyReady + questsReady,
    positionTrainers: Number(user?.positionTrainers) || 0,
    positionTrainerPrice: conf.positionTrainerPrice,
  };
}

async function loadRewardPlayersMap(cfg) {
  const ids = [
    ...(cfg.days || []).map((d) => d.playerId),
    ...(cfg.quests || []).map((q) => q.playerId),
  ].filter(Boolean);
  if (!ids.length || typeof Player?.find !== 'function') return new Map();
  try {
    const docs = await Player.find({ _id: { $in: ids }, isActive: true }).select('name rating position category').lean();
    return new Map(docs.map((p) => [String(p._id), { id: String(p._id), name: p.name, rating: p.rating, position: p.position }]));
  } catch (_) {
    return new Map();
  }
}

async function grantRewardPlayer(session, user, playerId) {
  if (!playerId || typeof Player?.findById !== 'function') return { grantedPlayer: null, duplicateCoins: 0 };
  const player = await Player.findById(playerId).session(session);
  if (!player || !player.isActive) return { grantedPlayer: null, duplicateCoins: 0 };

  const already = typeof OwnedPlayer?.findOne === 'function'
    ? await OwnedPlayer.findOne({ owner: user._id, player: player._id }).select('_id').session(session).lean()
    : null;
  if (already) {
    const dupCoins = releasePriceFor(player, 0);
    credit(user, 'coin', dupCoins);
    return { grantedPlayer: null, duplicateCoins: dupCoins };
  }

  await OwnedPlayer.create(
    [{ owner: user._id, player: player._id, source: 'bonus', sourceRef: 'daily_reward' }],
    { session }
  );
  await recalcUsers([user._id], session);
  return {
    grantedPlayer: { id: String(player._id), name: player.name, rating: player.rating, position: player.position },
    duplicateCoins: 0,
  };
}

async function getStatus(userId) {
  const [user, cfg] = await Promise.all([
    User.findById(userId).select('dailyStreak dailyQuests positionTrainers').lean(),
    getConfig(),
  ]);
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  const snap = computeStatusSnapshot(user, dayKey(), cfg);
  const pMap = await loadRewardPlayersMap(cfg);
  snap.daily.days = snap.daily.days.map((d) => ({ ...d, player: d.playerId ? (pMap.get(d.playerId) || null) : null }));
  snap.quests = snap.quests.map((q) => ({ ...q, player: q.playerId ? (pMap.get(q.playerId) || null) : null }));
  return snap;
}

async function claimDaily({ userId, idempotencyKey }) {
  const today = dayKey();
  const cfg = await getConfig();
  if (!cfg.enabled) throw new AppError(403, "Kunlik bonus hozircha o'chirilgan");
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
      const reward = cfg.days[(nextCount - 1) % cfg.days.length];

      user.dailyStreak = { count: nextCount, lastClaimDay: today };
      if (reward.coins) credit(user, 'coin', reward.coins);
      if (reward.goldCoins) credit(user, 'gold', reward.goldCoins);
      if (reward.trainers) user.positionTrainers = (user.positionTrainers || 0) + reward.trainers;

      const { grantedPlayer, duplicateCoins } = await grantRewardPlayer(session, user, reward.playerId);
      await user.save({ session });

      return {
        coinsDelta: (reward.coins || 0) + duplicateCoins,
        meta: { day: today, streak: nextCount, reward, grantedPlayerId: grantedPlayer?.id || null, duplicateCoins },
        result: {
          reward,
          grantedPlayer,
          duplicateCoins,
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
  const cfg = await getConfig();
  if (!cfg.questsEnabled) throw new AppError(403, "Kunlik topshiriqlar hozircha o'chirilgan");
  const def = cfg.quests.find((q) => q.id === questId);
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

      const { grantedPlayer, duplicateCoins } = await grantRewardPlayer(session, user, def.playerId);
      await user.save({ session });

      return {
        coinsDelta: (def.coins || 0) + duplicateCoins,
        meta: { day: today, questId: def.id, grantedPlayerId: grantedPlayer?.id || null, duplicateCoins },
        result: {
          questId: def.id,
          grantedPlayer,
          duplicateCoins,
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
          positionTrainers: user.positionTrainers || 0,
        },
      };
    },
  });
}

async function buyPositionTrainer({ userId, idempotencyKey }) {
  const cfg = await getConfig();
  const price = cfg.positionTrainerPrice;
  return runIdempotent({
    key: idempotencyKey,
    type: 'position_trainer_buy',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      spend(user, 'coin', price);
      user.positionTrainers = (user.positionTrainers || 0) + 1;
      await user.save({ session });
      return {
        coinsDelta: -price,
        meta: { price },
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

// Zaxiradagi past reytingli (masalan <80) o'yinchilarni bitta bosishda Coin ga chiqarish
async function releaseBulk({ userId, maxRating = 79, idempotencyKey }) {
  const cap = Math.max(50, Math.min(85, Number(maxRating) || 79));
  return runIdempotent({
    key: idempotencyKey,
    type: 'player_release_bulk',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      const lineupSet = new Set((user.lineup || []).map((l) => String(l.owned)));
      const allOwned = await OwnedPlayer.find({ owner: userId }).session(session).populate('player');

      const targets = [];
      let earnedCoins = 0;
      for (const o of allOwned) {
        if (!o.player || lineupSet.has(String(o._id))) continue;
        const tot = (Number(o.player.rating) || 70) + (Number(o.ratingBonus) || 0);
        if (tot <= cap) {
          targets.push(o._id);
          earnedCoins += releasePriceFor(o.player, o.ratingBonus || 0);
        }
      }
      if (!targets.length) throw new AppError(400, `Zaxirada ${cap} va undan past reytingli o'yinchi yo'q`);

      await OwnedPlayer.deleteMany({ _id: { $in: targets } }, { session });
      credit(user, 'coin', earnedCoins);
      await user.save({ session });
      await recalcUsers([user._id], session);

      return {
        coinsDelta: earnedCoins,
        meta: { count: targets.length, maxRating: cap, earnedCoins },
        result: {
          releasedCount: targets.length,
          earnedCoins,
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
  defaultConfig,
  normalizeConfig,
  getConfig,
  saveConfig,
  resetConfig,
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
  releaseBulk,
  recordPackOpen,
  recordMatchProgress,
};
