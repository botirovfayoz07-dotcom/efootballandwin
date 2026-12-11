const mongoose = require('mongoose');
const Settings = require('../models/Settings');
const User = require('../models/User');
const { AppError } = require('../errors');

// Qolgan modellar va xizmatlar kerak bo'lganda ulanadi (test va yengil yuklash uchun)
const getPackModel = () => require('../models/Pack');
const getPlayerModel = () => require('../models/Player');
const getOwnedPlayerModel = () => require('../models/OwnedPlayer');
const getRunIdempotent = () => require('./idempotency').runIdempotent;
const getNotifyUser = () => require('./notifyService').notifyUser;

// Online Match reytingi: har bir foydalanuvchi uchun birinchi N ta tasodifiy (navbat) Online Matchi reytingga yoziladi.
// 0 = cheklovsiz. Limit faqat resetRating() (reytingni 0 dan boshlash) bilan qayta boshlanadi.
const KEY = 'rating';
const MAX_LIMIT = 10000;
const RANKS = ['first', 'second', 'third'];
const RANK_TITLES = { first: "1-o'rin", second: "2-o'rin", third: "3-o'rin" };
const fmt = (n) => Number(n).toLocaleString('en-US').replace(/,/g, ' ');
const escHtml = (s = '') => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

const DEFAULTS = {
  matchLimit: 0,
  winRankingPoints: 3,
  drawRankingPoints: 1,
  lossRankingPoints: 0,
};

function emptyPrize() {
  return { coins: 0, gold: 0, packId: '', packCount: 0, playerId: '' };
}

function normalizePrizeSafe(raw = {}) {
  if (!raw || typeof raw !== 'object') return emptyPrize();
  const coins = Number(raw.coins);
  const gold = Number(raw.gold);
  const packId = raw.packId ? String(raw.packId).trim() : '';
  let packCount = Number(raw.packCount);
  const playerId = raw.playerId ? String(raw.playerId).trim() : '';
  const safeCoins = Number.isFinite(coins) && coins > 0 ? Math.min(1e9, Math.floor(coins)) : 0;
  const safeGold = Number.isFinite(gold) && gold > 0 ? Math.min(1e9, Math.floor(gold)) : 0;
  packCount = Number.isFinite(packCount) && packCount > 0 ? Math.min(100, Math.floor(packCount)) : (packId ? 1 : 0);
  if (!packId) packCount = 0;
  return {
    coins: safeCoins,
    gold: safeGold,
    packId: mongoose.isValidObjectId(packId) ? packId : '',
    packCount,
    playerId: mongoose.isValidObjectId(playerId) ? playerId : '',
  };
}

function normalizePrizesSafe(raw = {}) {
  return {
    first: normalizePrizeSafe(raw?.first),
    second: normalizePrizeSafe(raw?.second),
    third: normalizePrizeSafe(raw?.third),
  };
}

function validatePrizeInput(raw = {}, label = '') {
  if (!raw || typeof raw !== 'object') return emptyPrize();
  const coins = Number(raw.coins || 0);
  const gold = Number(raw.gold || 0);
  if (!Number.isFinite(coins) || coins < 0 || coins > 1e9) {
    throw new AppError(400, `${label}: coin miqdori noto'g'ri`);
  }
  if (!Number.isFinite(gold) || gold < 0 || gold > 1e9) {
    throw new AppError(400, `${label}: oltin coin miqdori noto'g'ri`);
  }
  const packId = raw.packId ? String(raw.packId).trim() : '';
  if (packId && !mongoose.isValidObjectId(packId)) {
    throw new AppError(400, `${label}: pack ID noto'g'ri`);
  }
  let packCount = Number(raw.packCount ?? (packId ? 1 : 0));
  if (!Number.isFinite(packCount) || packCount < 0 || packCount > 100) {
    throw new AppError(400, `${label}: pack soni 0–100 oralig'ida bo'lsin`);
  }
  packCount = Math.floor(packCount);
  if (packId && packCount === 0) packCount = 1;
  if (!packId) packCount = 0;

  const playerId = raw.playerId ? String(raw.playerId).trim() : '';
  if (playerId && !mongoose.isValidObjectId(playerId)) {
    throw new AppError(400, `${label}: o'yinchi ID noto'g'ri`);
  }
  return {
    coins: Math.floor(coins),
    gold: Math.floor(gold),
    packId,
    packCount,
    playerId,
  };
}

function hasPrizeContent(p) {
  return !!(p && (p.coins > 0 || p.gold > 0 || (p.packId && p.packCount > 0) || p.playerId));
}

function formatSettingsDoc(doc) {
  const v = doc?.values || {};
  const rawLimit = Number(v.matchLimit ?? v.penaltyMatchLimit);
  const matchLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(MAX_LIMIT, Math.floor(rawLimit)) : 0;
  const win = Number(v.winRankingPoints);
  const draw = Number(v.drawRankingPoints);
  const loss = Number(v.lossRankingPoints);
  const d = v.deadlineAt ? new Date(v.deadlineAt) : null;
  const deadlineAt = d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
  const dist = v.distributedAt ? new Date(v.distributedAt) : null;
  return {
    matchLimit,
    penaltyMatchLimit: matchLimit, // eski klientlar bilan moslik
    winRankingPoints: Number.isFinite(win) ? Math.floor(win) : DEFAULTS.winRankingPoints,
    drawRankingPoints: Number.isFinite(draw) ? Math.floor(draw) : DEFAULTS.drawRankingPoints,
    lossRankingPoints: Number.isFinite(loss) ? Math.floor(loss) : DEFAULTS.lossRankingPoints,
    deadlineAt,
    seasonId: v.seasonId || null,
    rewardsGranted: !!v.rewardsGranted,
    distributedAt: dist && !Number.isNaN(dist.getTime()) ? dist.toISOString() : null,
    winners: Array.isArray(v.winners) ? v.winners : [],
    prizes: normalizePrizesSafe(v.prizes),
  };
}

async function getSettings() {
  const doc = await Settings.findOne({ key: KEY }).lean();
  return formatSettingsDoc(doc);
}

async function saveSettings(body = {}) {
  const rawLimit = Number(body.matchLimit ?? body.penaltyMatchLimit ?? 0);
  if (!Number.isFinite(rawLimit) || rawLimit < 0 || rawLimit > MAX_LIMIT) {
    throw new AppError(400, `Limit 0–${MAX_LIMIT} oralig'ida bo'lsin (0 = cheksiz)`);
  }
  const win = Number(body.winRankingPoints ?? DEFAULTS.winRankingPoints);
  const draw = Number(body.drawRankingPoints ?? DEFAULTS.drawRankingPoints);
  const loss = Number(body.lossRankingPoints ?? DEFAULTS.lossRankingPoints);
  if (!Number.isFinite(win) || win < 0 || win > 1000) {
    throw new AppError(400, "G'alaba ballari 0–1000 oralig'ida bo'lsin");
  }
  if (!Number.isFinite(draw) || draw < 0 || draw > 1000) {
    throw new AppError(400, "Durang ballari 0–1000 oralig'ida bo'lsin");
  }
  if (!Number.isFinite(loss) || loss < -100 || loss > 1000) {
    throw new AppError(400, "Mag'lubiyat ballari -100–1000 oralig'ida bo'lsin");
  }

  let deadlineAt = null;
  if (body.deadlineAt !== undefined && body.deadlineAt !== null && String(body.deadlineAt).trim() !== '') {
    const parsed = new Date(body.deadlineAt);
    if (Number.isNaN(parsed.getTime())) {
      throw new AppError(400, "Dedlayn vaqti noto'g'ri");
    }
    deadlineAt = parsed;
  }

  const rawPrizes = body.prizes || {};
  const prizes = {
    first: validatePrizeInput(rawPrizes.first, RANK_TITLES.first),
    second: validatePrizeInput(rawPrizes.second, RANK_TITLES.second),
    third: validatePrizeInput(rawPrizes.third, RANK_TITLES.third),
  };

  const packIds = [...new Set(RANKS.map((r) => prizes[r].packId).filter(Boolean))];
  const playerIds = [...new Set(RANKS.map((r) => prizes[r].playerId).filter(Boolean))];
  if (packIds.length) {
    const foundPacks = await getPackModel().find({ _id: { $in: packIds } }).select('_id').lean();
    if (foundPacks.length !== packIds.length) throw new AppError(400, 'Tanlangan pack topilmadi');
  }
  if (playerIds.length) {
    const foundPlayers = await getPlayerModel().find({ _id: { $in: playerIds } }).select('_id').lean();
    if (foundPlayers.length !== playerIds.length) throw new AppError(400, "Tanlangan o'yinchi topilmadi");
  }

  const prevDoc = await Settings.findOne({ key: KEY }).lean();
  const prev = prevDoc?.values || {};
  const prevDeadlineMs = prev.deadlineAt ? new Date(prev.deadlineAt).getTime() : null;
  const newDeadlineMs = deadlineAt ? deadlineAt.getTime() : null;

  let seasonId = prev.seasonId || null;
  let rewardsGranted = !!prev.rewardsGranted;
  let distributedAt = prev.distributedAt || null;
  let winners = Array.isArray(prev.winners) ? prev.winners : [];

  if (!deadlineAt) {
    seasonId = null;
    rewardsGranted = false;
    distributedAt = null;
    winners = [];
  } else if (newDeadlineMs > Date.now() && (newDeadlineMs !== prevDeadlineMs || body.rearm === true)) {
    seasonId = `s_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    rewardsGranted = false;
    distributedAt = null;
    winners = [];
  } else if (!seasonId) {
    seasonId = `s_${newDeadlineMs}_${Math.random().toString(36).slice(2, 6)}`;
  }

  const values = {
    matchLimit: Math.floor(rawLimit),
    penaltyMatchLimit: Math.floor(rawLimit),
    winRankingPoints: Math.floor(win),
    drawRankingPoints: Math.floor(draw),
    lossRankingPoints: Math.floor(loss),
    deadlineAt: deadlineAt ? deadlineAt.toISOString() : null,
    seasonId,
    rewardsGranted,
    distributedAt,
    winners,
    prizes,
  };
  await Settings.updateOne({ key: KEY }, { $set: { key: KEY, values } }, { upsert: true });
  return formatSettingsDoc({ values });
}

async function resolvePrizeMeta(prizes) {
  const packIds = [...new Set(RANKS.map((r) => prizes[r]?.packId).filter(Boolean))];
  const playerIds = [...new Set(RANKS.map((r) => prizes[r]?.playerId).filter(Boolean))];
  const [packs, players] = await Promise.all([
    packIds.length ? getPackModel().find({ _id: { $in: packIds } }).select('name').lean() : [],
    playerIds.length ? getPlayerModel().find({ _id: { $in: playerIds } }).select('name position rating').lean() : [],
  ]);
  const packMap = new Map(packs.map((p) => [String(p._id), p]));
  const playerMap = new Map(players.map((p) => [String(p._id), p]));
  return { packMap, playerMap };
}

function buildPublicPrizes(prizes, { packMap, playerMap }) {
  return RANKS.map((key, idx) => {
    const p = normalizePrizeSafe(prizes[key]);
    const pack = p.packId ? packMap.get(p.packId) : null;
    const player = p.playerId ? playerMap.get(p.playerId) : null;
    return {
      rank: idx + 1,
      coins: p.coins,
      gold: p.gold,
      packId: p.packId || '',
      packName: pack?.name || '',
      packCount: p.packCount || 0,
      playerId: p.playerId || '',
      playerName: player?.name || '',
      playerPosition: player?.position || '',
      playerRating: player?.rating || 0,
    };
  });
}

async function getPublicSeasonView() {
  const s = await getSettings();
  const deadlineMs = s.deadlineAt ? new Date(s.deadlineAt).getTime() : null;
  const active = Boolean(deadlineMs && deadlineMs > Date.now() && !s.rewardsGranted);
  if (!active) {
    return {
      active: false,
      deadlineAt: s.deadlineAt,
      rewardsGranted: s.rewardsGranted,
      matchLimit: s.matchLimit || 0,
      prizes: [],
    };
  }
  const meta = await resolvePrizeMeta(s.prizes);
  return {
    active: true,
    deadlineAt: s.deadlineAt,
    rewardsGranted: false,
    matchLimit: s.matchLimit || 0,
    prizes: buildPublicPrizes(s.prizes, meta),
  };
}

let sweepingSeason = false;

// Dedlayn tugaganda Top 3 foydalanuvchilarga sovg'alarni atomik va idempotent tarzda tarqatadi
async function processExpiredSeason() {
  if (sweepingSeason) return null;
  sweepingSeason = true;
  try {
    const doc = await Settings.findOne({ key: KEY }).lean();
    const v = doc?.values || {};
    if (!v.deadlineAt || v.rewardsGranted === true) return null;
    const deadlineMs = new Date(v.deadlineAt).getTime();
    if (!Number.isFinite(deadlineMs) || Date.now() < deadlineMs) return null;

    const seasonId = v.seasonId || `s_${deadlineMs}`;
    const nowDate = new Date();
    let claimed = null;
    if (typeof Settings.findOneAndUpdate === 'function') {
      claimed = await Settings.findOneAndUpdate(
        { key: KEY, 'values.rewardsGranted': { $ne: true } },
        {
          $set: {
            'values.rewardsGranted': true,
            'values.distributedAt': nowDate,
            'values.seasonId': seasonId,
          },
        },
        { new: true }
      ).lean();
    } else {
      await Settings.updateOne(
        { key: KEY },
        {
          $set: {
            'values.rewardsGranted': true,
            'values.distributedAt': nowDate,
            'values.seasonId': seasonId,
          },
        }
      );
      claimed = await Settings.findOne({ key: KEY }).lean();
    }
    if (!claimed) return null;

    const prizes = normalizePrizesSafe(claimed.values?.prizes);
    const { packMap, playerMap } = await resolvePrizeMeta(prizes);
    const topUsers = await User.find({ isBot: { $ne: true } })
      .sort({ points: -1, createdAt: 1 })
      .limit(3)
      .select('_id telegramId username firstName club.name points')
      .lean();

    const winners = [];
    for (let i = 0; i < topUsers.length; i++) {
      const rank = i + 1;
      const slotKey = RANKS[i];
      const prize = prizes[slotKey];
      const u = topUsers[i];
      const pack = prize.packId ? packMap.get(prize.packId) : null;
      const player = prize.playerId ? playerMap.get(prize.playerId) : null;

      let awarded = {
        coins: 0,
        gold: 0,
        packName: '',
        packCount: 0,
        playerName: '',
        playerSkipped: false,
      };

      if (hasPrizeContent(prize)) {
        const runIdempotent = getRunIdempotent();
        const OwnedPlayer = getOwnedPlayerModel();
        awarded = await runIdempotent({
          key: `rating_season:${seasonId}:rank:${rank}`,
          type: 'rating_season_prize',
          userId: u._id,
          run: async (session) => {
            if (prize.coins > 0 || prize.gold > 0) {
              const inc = {};
              if (prize.coins > 0) inc.coins = prize.coins;
              if (prize.gold > 0) inc.goldCoins = prize.gold;
              await User.updateOne({ _id: u._id }, { $inc: inc }, { session });
            }

            let packGranted = 0;
            if (pack && prize.packCount > 0) {
              const userDoc = await User.findById(u._id).session(session);
              if (userDoc) {
                const bonus = userDoc.bonusPacks.find((b) => String(b.pack) === String(pack._id));
                if (bonus) bonus.quantity += prize.packCount;
                else userDoc.bonusPacks.push({ pack: pack._id, quantity: prize.packCount });
                await userDoc.save({ session });
                packGranted = prize.packCount;
              }
            }

            let playerGrantedName = '';
            let playerSkipped = false;
            if (player) {
              const exists = await OwnedPlayer.exists({ owner: u._id, player: player._id }).session(session);
              if (exists) {
                playerSkipped = true;
              } else {
                await OwnedPlayer.create(
                  [{ owner: u._id, player: player._id, source: 'bonus', sourceRef: `rating:${seasonId}:${rank}` }],
                  { session }
                );
                playerGrantedName = player.name;
              }
            }

            return {
              coinsDelta: prize.coins,
              meta: {
                seasonId,
                rank,
                gold: prize.gold,
                packId: prize.packId,
                packCount: packGranted,
                playerId: prize.playerId,
                playerSkipped,
              },
              result: {
                coins: prize.coins,
                gold: prize.gold,
                packName: packGranted > 0 ? pack.name : '',
                packCount: packGranted,
                playerName: playerGrantedName || (playerSkipped ? player.name : ''),
                playerSkipped,
              },
            };
          },
        });

        const msgParts = [];
        if (awarded.coins > 0) msgParts.push(`<b>${fmt(awarded.coins)} coin</b>`);
        if (awarded.gold > 0) msgParts.push(`<b>${fmt(awarded.gold)} oltin coin</b>`);
        if (awarded.packCount > 0 && awarded.packName) {
          msgParts.push(`<b>${escHtml(awarded.packName)}</b> (${awarded.packCount}x bepul pack)`);
        }
        if (awarded.playerName && !awarded.playerSkipped) {
          msgParts.push(`<b>${escHtml(awarded.playerName)}</b> (o'yinchi)`);
        }
        if (msgParts.length) {
          getNotifyUser()(
            u._id,
            `🏆 Tabriklaymiz! Online Match Reyting mavsumida <b>${RANK_TITLES[slotKey]}</b>ni egalladingiz!\n🎁 Sovg'angiz: ${msgParts.join(', ')}`
          );
        }
      }

      winners.push({
        rank,
        userId: String(u._id),
        name: u.club?.name || u.firstName || u.username || "O'yinchi",
        username: u.username || '',
        points: u.points || 0,
        granted: awarded,
      });

      if (typeof User?.updateOne === 'function') {
        const tKey = `season:${seasonId}:rank:${rank}`;
        const tIcon = rank === 1 ? '🥇' : rank === 2 ? '🥈' : '🥉';
        await User.updateOne(
          { _id: u._id, isBot: { $ne: true }, 'trophies.key': { $ne: tKey } },
          {
            $push: {
              trophies: {
                key: tKey,
                icon: tIcon,
                title: `Reyting mavsumi — ${RANK_TITLES[slotKey]}`,
                subtitle: `${u.points || 0} ball bilan yakunlandi`,
                earnedAt: nowDate,
              },
            },
          }
        ).catch(() => {});
      }
    }

    await Settings.updateOne({ key: KEY }, { $set: { 'values.winners': winners } });
    return { seasonId, distributedAt: nowDate.toISOString(), winners };
  } finally {
    sweepingSeason = false;
  }
}

async function getLimit() {
  const s = await getSettings();
  return s.matchLimit;
}

async function saveLimit(body = {}) {
  return saveSettings(body);
}

// Reytingni 0 dan boshlash: match ballari, statistika va reytingdagi o'yinlar soni nolga tushadi.
async function resetRating({ confirm, keepBonus = false } = {}) {
  const { recalcUsers } = require('./pointsService');
  if (confirm !== 'RESET') throw new AppError(400, "Tasdiqlash so'zi noto'g'ri");
  const set = {
    matchPoints: 0,
    rankedMatchCount: 0,
    'matchStats.played': 0,
    'matchStats.wins': 0,
    'matchStats.draws': 0,
    'matchStats.losses': 0,
  };
  if (!keepBonus) set.bonusPoints = 0;
  await User.updateMany({}, { $set: set });
  const ids = (await User.find({}).select('_id').lean()).map((u) => String(u._id));
  await recalcUsers(ids);
  return { users: ids.length };
}

module.exports = {
  getSettings,
  saveSettings,
  getPublicSeasonView,
  processExpiredSeason,
  getLimit,
  saveLimit,
  resetRating,
};
