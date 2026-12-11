const mongoose = require('mongoose');
const MiniMatch = require('../models/MiniMatch');
const MiniQueue = require('../models/MiniMatchQueue');
const TournamentMatch = require('../models/TournamentMatch');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const Formation = require('../models/Formation');
const Manager = require('../models/Manager');
const Friendship = require('../models/Friendship');
const Settings = require('../models/Settings');
const { AppError } = require('../errors');
const { notifyUser } = require('./notifyService');
const { notifyUsers, broadcast } = require('../realtime/emitter');
const presence = require('../realtime/presence');
const { runIdempotent } = require('./idempotency');
const ratingService = require('./ratingService');
const { recalcUsers } = require('./pointsService');
const { effectiveStats, resolveSlotRating } = require('./playerStats');
const { mergePlayerExtraPositions } = require('../utils/efhubEngine');
const rewardsService = require('./rewardsService');
const { positionPenalty, positionCodes } = require('./formationLayout');
const { normalizePlayerName, MIN_LINEUP } = require('./clubService');
const { mediaUrl } = require('./mediaService');
const {
  defaultSettings,
  validateSettings,
  computeTiming,
  createInitialState,
  applySubstitution,
  simulateMinute,
  emitHalftime,
  emitFulltime,
  resolveTiebreaker,
  computeStatsView,
  finalizeResult,
  teamsSnapshot,
} = require('./matchEngine');

const esc = (s = '') => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Telegram ichida ilovani ?mm=ID bilan ochadigan tugma (WEBAPP_URL https bo'lsa)
function matchButton(matchId) {
  const base = process.env.WEBAPP_URL || '';
  if (!/^https:\/\//.test(base)) return {};
  const url = `${base}${base.includes('?') ? '&' : '?'}mm=${matchId}`;
  return { reply_markup: { inline_keyboard: [[{ text: '⚽ Ilovada ochish', web_app: { url } }]] } };
}

async function nameOf(userId) {
  const u = await User.findById(userId).select('firstName username club').lean();
  return u?.club?.name || u?.firstName || "Do'stingiz";
}

const KEY = 'mini_match';
const BENCH_SIZE = 7;
const LINEUP_SIZE = 11;
const SEARCH_WINDOW_MS = 5 * 60 * 1000;

// Faol matchlar uchun in-memory taymer va qulf (MongoDB ga ortiqcha so'rov yubormaslik uchun)
const activeMatches = new Map(); // matchId -> { homeUser, awayUser, timing, lastSimulatedMinute, lastPhase }
const matchLocks = new Map();
let ticker = null;

function withMatchLock(matchId, fn) {
  const id = String(matchId);
  const prev = matchLocks.get(id) || Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.then(
    () => { if (matchLocks.get(id) === tail) matchLocks.delete(id); },
    () => { if (matchLocks.get(id) === tail) matchLocks.delete(id); }
  );
  matchLocks.set(id, tail);
  return next;
}

function ensureTicker() {
  if (ticker || activeMatches.size === 0) return;
  ticker = setInterval(() => {
    tickAllActive().catch((e) => console.error('onlineMatch ticker:', e.message));
  }, 1000);
  if (typeof ticker.unref === 'function') ticker.unref();
}

function stopTicker() {
  if (ticker) {
    clearInterval(ticker);
    ticker = null;
  }
  activeMatches.clear();
}

function registerActive(doc) {
  if (!doc || doc.status !== 'live' || !doc.timing?.startedAt) return;
  const id = String(doc._id);
  const clock = computeClock(doc, Date.now());
  activeMatches.set(id, {
    homeUser: String(doc.homeUser),
    awayUser: String(doc.awayUser),
    timing: doc.timing,
    lastSimulatedMinute: doc.simulatedMinute || 0,
    lastPhase: clock.phase,
  });
  presence.setPlaying(doc.homeUser, true);
  presence.setPlaying(doc.awayUser, true);
  ensureTicker();
}

function unregisterActive(matchId) {
  const id = String(matchId);
  const meta = activeMatches.get(id);
  activeMatches.delete(id);
  if (meta) {
    presence.setPlaying(meta.homeUser, false);
    presence.setPlaying(meta.awayUser, false);
  }
  if (activeMatches.size === 0 && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

async function getSettings() {
  const d = await Settings.findOne({ key: KEY }).lean();
  return defaultSettings(d?.values || {});
}

async function saveSettings(body = {}) {
  const s = validateSettings(body);
  await Settings.updateOne({ key: KEY }, { $set: { key: KEY, values: s } }, { upsert: true });
  return s;
}

async function areFriends(a, b) {
  const f = await Friendship.findOne({
    status: 'accepted',
    $or: [{ requester: a, addressee: b }, { requester: b, addressee: a }],
  }).lean();
  return !!f;
}

// Jamoa tarkibi: boshlang'ich (lineup, slot tartibida) + zaxira (qolgan o'yinchilar)
async function buildSide(userId, minLineup = LINEUP_SIZE) {
  const user = await User.findById(userId).select('lineup formation club isBot manager').lean();
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  const lineup = [...(user.lineup || [])].sort((a, b) => a.slot - b.slot);
  const effectiveMin = user.isBot ? Math.min(minLineup, MIN_LINEUP) : minLineup;
  if (lineup.length < effectiveMin) {
    throw new AppError(400, `Avval Game Plan bo'limida kamida ${effectiveMin} ta o'yinchili tarkib tuzing (hozir ${lineup.length} ta)`);
  }
  const formation = user.formation || '4-3-3';
  const lineupIds = lineup.map((e) => e.owned);
  const [starterDocs, rawBenchDocs, formationDoc, mgrDoc] = await Promise.all([
    OwnedPlayer.find({ _id: { $in: lineupIds }, owner: userId }).populate('player').lean(),
    OwnedPlayer.find({ owner: userId, _id: { $nin: lineupIds } }).sort({ createdAt: -1 }).limit(BENCH_SIZE * 3).populate('player').lean(),
    typeof Formation?.findOne === 'function'
      ? Formation.findOne({ key: formation }).select('slots').lean()
      : Promise.resolve(null),
    user.manager && typeof Manager?.findById === 'function'
      ? Manager.findById(user.manager).select('specialBonus isActive').lean()
      : Promise.resolve(null),
  ]);
  const mgrBoost = mgrDoc && mgrDoc.isActive !== false
    ? Math.max(0, Math.min(10, Number(mgrDoc.specialBonus) || 0))
    : 0;
  const customSlots = Array.isArray(formationDoc?.slots) && formationDoc.slots.length === LINEUP_SIZE ? formationDoc.slots : null;
  const byId = new Map(starterDocs.filter((o) => o.player).map((o) => [String(o._id), o]));
  const slotCodes = positionCodes(formation, customSlots);
  const toPlayer = (o, slot = null) => {
    const bonus = o.ratingBonus || 0;
    const pl = mergePlayerExtraPositions(o.player, o.extraPositions);
    const slotCode = slot !== null ? (slotCodes[slot] || pl?.position || 'CMF') : (pl?.position || 'CMF');
    const pen = slot !== null ? positionPenalty(pl?.position || 'CM', formation, slot, customSlots, pl?.additionalPositions) : 0;
    const effRating = resolveSlotRating(pl, slotCode, bonus, pen, mgrBoost);
    const stats = effectiveStats(pl, bonus, pen, mgrBoost);
    return {
      id: String(o._id),
      catalogPlayerId: pl?._id ? String(pl._id) : '',
      photoUrl: pl?._id ? mediaUrl('player', pl._id, pl.photoUrl) : '',
      name: pl?.name || '?',
      position: pl?.position || 'CM',
      mood: pl?.mood || 'Normal',
      rating: effRating,
      stats,
      slot,
    };
  };
  const usedNames = new Set();
  const STARTER_NUMS = [1, 2, 4, 5, 3, 6, 8, 10, 7, 11, 9];
  const starters = lineup.map((e, idx) => {
    const o = byId.get(String(e.owned));
    if (!o) throw new AppError(400, "Tarkibda noma'lum o'yinchi bor, tarkibni qayta saqlang");
    const nKey = normalizePlayerName(o.player?.name);
    if (nKey) {
      if (usedNames.has(nKey)) throw new AppError(400, "Tarkibda ismi bir xil futbolchilar bor, Game Plan ni qayta saqlang");
      usedNames.add(nKey);
    }
    const tp = toPlayer(o, e.slot);
    tp.number = STARTER_NUMS[e.slot] || (idx + 1);
    return tp;
  });
  const bench = [];
  for (const o of rawBenchDocs) {
    if (!o.player) continue;
    const nKey = normalizePlayerName(o.player.name);
    if (nKey && usedNames.has(nKey)) continue;
    if (nKey) usedNames.add(nKey);
    const bp = toPlayer(o, null);
    bp.number = 12 + bench.length;
    bench.push(bp);
    if (bench.length >= BENCH_SIZE) break;
  }
  return {
    userId: String(userId),
    name: user.club?.name || 'Klub',
    formation,
    customSlots,
    players: [...starters, ...bench],
    starters: starters.map((p) => p.id),
  };
}

function computeClock(doc, now = Date.now()) {
  if (doc.status === 'finished') {
    return { minute: 90, phase: 'finished', halftimeLeftSec: 0 };
  }
  if (!doc.timing || !doc.timing.startedAt) {
    return { minute: 1, phase: 'invited', halftimeLeftSec: 0 };
  }
  const { startedAt, halfPlayMs, halftimeMs, totalMs } = doc.timing;
  const elapsed = Math.max(0, now - new Date(startedAt).getTime());
  if (elapsed < halfPlayMs) {
    const minute = Math.min(45, Math.max(1, Math.floor((elapsed / halfPlayMs) * 45) + 1));
    return { minute, phase: 'first_half', halftimeLeftSec: 0 };
  }
  if (elapsed < halfPlayMs + halftimeMs) {
    const halftimeLeftSec = Math.max(0, Math.ceil((halfPlayMs + halftimeMs - elapsed) / 1000));
    return { minute: 45, phase: 'halftime', halftimeLeftSec };
  }
  if (elapsed < totalMs) {
    const elapsed2 = elapsed - halfPlayMs - halftimeMs;
    const minute = Math.min(90, Math.max(46, 45 + Math.floor((elapsed2 / halfPlayMs) * 45) + 1));
    return { minute, phase: 'second_half', halftimeLeftSec: 0 };
  }
  return { minute: 90, phase: 'finished', halftimeLeftSec: 0 };
}

function sideOf(doc, userId) {
  const homeId = doc.homeUser?._id || doc.homeUser;
  const awayId = doc.awayUser?._id || doc.awayUser;
  if (String(homeId) === String(userId)) return 0;
  if (String(awayId) === String(userId)) return 1;
  return -1;
}

function fallbackTeamsView(docTeams) {
  if (!Array.isArray(docTeams)) return null;
  const STARTER_NUMS = [1, 2, 4, 5, 3, 6, 8, 10, 7, 11, 9];
  return docTeams.map((t) => {
    const startIds = new Set((t.starters || []).map(String));
    const all = Array.isArray(t.players) ? t.players : [];
    const starters = all.filter((p) => !startIds.size || startIds.has(String(p.id))).slice(0, 11);
    const bench = all.filter((p) => startIds.size && !startIds.has(String(p.id)));
    return {
      userId: t.userId ? String(t.userId) : '',
      name: t.name || 'Klub',
      formation: t.formation || '4-3-3',
      customSlots: t.customSlots || null,
      subsMade: 0,
      onField: starters.map((p, idx) => ({
        id: String(p.id),
        name: p.name,
        position: p.position,
        rating: p.rating,
        slot: Number.isFinite(p.slot) ? p.slot : idx,
        number: p.number || STARTER_NUMS[idx] || (idx + 1),
        isGk: (p.slot ?? idx) === 0,
        energy: 100,
        yellowCards: 0,
      })),
      bench: bench.map((p, idx) => ({
        id: String(p.id),
        name: p.name,
        position: p.position,
        rating: p.rating,
        number: p.number || (12 + idx),
      })),
      sentOff: [],
      used: [],
    };
  });
}

function view(doc, userId, spectator = false) {
  const side = sideOf(doc, userId);
  const isSpectator = side < 0;
  if (isSpectator && !spectator) throw new AppError(403, "Bu o'yin sizniki emas");
  const viewSide = isSpectator ? 0 : side;
  const now = Date.now();
  const clock = computeClock(doc, now);
  const st = doc.liveState;
  const res = doc.result;
  const events = doc.status === 'finished' ? (res?.events || []) : (st?.events || []);
  let stats = doc.status === 'finished' ? res?.stats : (st ? computeStatsView(st) : null);
  if (stats && !Array.isArray(stats.offsides)) {
    const offsides = [0, 0];
    for (const ev of events) {
      if (ev.type === 'offside' && (ev.team === 0 || ev.team === 1)) offsides[ev.team] += 1;
    }
    stats = { ...stats, offsides };
  }
  // Eski liveState bilan tugagan o'yinlarda st ichida formation bo'lmagan bo'lishi mumkin — doc.teams bilan boyitamiz
  const rawTeams = st ? teamsSnapshot(st) : (res?.teams || fallbackTeamsView(doc.teams));
  const teams = Array.isArray(rawTeams)
    ? rawTeams.map((t, idx) => ({
        ...t,
        formation: t.formation || doc.teams?.[idx]?.formation || '4-3-3',
        customSlots: t.customSlots || doc.teams?.[idx]?.customSlots || null,
      }))
    : null;
  return {
    id: String(doc._id),
    status: doc.status,
    mySide: viewSide,
    spectator: isSpectator,
    teamNames: (doc.teams || []).map((t) => t.name),
    teamUserIds: [String(doc.homeUser), String(doc.awayUser)],
    settings: doc.settings,
    timing: doc.timing,
    serverTime: now,
    clock,
    score: doc.status === 'finished' ? (res?.score || [0, 0]) : (st?.score || [0, 0]),
    stats,
    events,
    teams,
    result: doc.status === 'finished' ? res : null,
  };
}

function emitMatchUpdate(doc) {
  if (!doc) return;
  notifyUsers([doc.homeUser], 'mm:update', view(doc, doc.homeUser));
  notifyUsers([doc.awayUser], 'mm:update', view(doc, doc.awayUser));
}

// O'yin tugaganda g'olibga admin belgilagan mukofot. Ikki qavat himoya: rewardGranted atomik bayrog'i + runIdempotent.
async function grantWinReward(matchId, doc) {
  const result = doc?.result;
  if (!result || result.winner === null || result.winner === undefined) return null;
  const s = doc.settings || {};
  const coins = Number(s.rewardWinCoins) || 0;
  const gold = Number(s.rewardWinGold) || 0;
  if (!coins && !gold) return null;

  const locked = await MiniMatch.findOneAndUpdate(
    { _id: matchId, status: 'finished', rewardGranted: { $ne: true } },
    { $set: { rewardGranted: true } },
    { new: true }
  ).lean();
  if (!locked) return doc.result?.reward || null;

  const winnerUserId = doc.teams[result.winner].userId;
  const winnerDoc = await User.findById(winnerUserId).select('isBot').lean();
  if (winnerDoc?.isBot) return null;
  const reward = await runIdempotent({
    key: `mini_match:${matchId}`,
    type: 'mini_match_win',
    userId: winnerUserId,
    run: async (session) => {
      await User.updateOne({ _id: winnerUserId }, { $inc: { coins, goldCoins: gold } }, { session });
      return { result: { coins, gold }, coinsDelta: coins, meta: { matchId: String(matchId), gold } };
    },
  });
  await MiniMatch.updateOne({ _id: matchId }, { $set: { 'result.reward': reward } });
  const parts = [];
  if (coins) parts.push(`${coins} coin`);
  if (gold) parts.push(`${gold} gold`);
  notifyUser(winnerUserId, `🏆 Online Matchda g‘alaba! Mukofot: ${parts.join(' va ')}.`, matchButton(String(matchId)));
  return reward;
}

// Tasodifiy (navbat) Online Match tugaganda reyting ballari va limitini atomik qo'llash
async function applyMatchRanking(doc) {
  if (!doc || doc.status !== 'finished' || !doc.isRanked || doc.tournamentMatch) return null;
  const claimed = await MiniMatch.findOneAndUpdate(
    { _id: doc._id, status: 'finished', isRanked: true, rankingApplied: { $ne: true } },
    { $set: { rankingApplied: true } },
    { new: true }
  ).lean();
  if (!claimed) return null;

  await ratingService.processExpiredSeason().catch((e) => console.error('processExpiredSeason:', e.message));
  const rs = await ratingService.getSettings();
  const limit = rs.matchLimit || 0;
  const winner = doc.result?.winner;
  const sides = [
    { userId: doc.homeUser, side: 0 },
    { userId: doc.awayUser, side: 1 },
  ];

  const humanIds = [];
  for (const { userId, side } of sides) {
    const outcome = winner === null || winner === undefined ? 'draw' : winner === side ? 'win' : 'loss';
    const statField = outcome === 'win' ? 'matchStats.wins' : outcome === 'draw' ? 'matchStats.draws' : 'matchStats.losses';
    const sideUser = await User.findById(userId).select('isBot').lean();
    if (sideUser?.isBot) {
      await User.updateOne(
        { _id: userId },
        { $inc: { 'matchStats.played': 1, [statField]: 1 } }
      );
      continue;
    }
    const pts = outcome === 'win' ? rs.winRankingPoints : outcome === 'draw' ? rs.drawRankingPoints : rs.lossRankingPoints;
    const filter = { _id: userId };
    if (limit > 0) filter.rankedMatchCount = { $not: { $gte: limit } };
    await User.updateOne(filter, {
      $inc: {
        matchPoints: pts,
        rankedMatchCount: 1,
        'matchStats.played': 1,
        [statField]: 1,
      },
    });
    humanIds.push(userId);
  }
  if (humanIds.length) await recalcUsers(humanIds);
  try {
    const rankingsRoute = require('../routes/rankings');
    if (typeof rankingsRoute.invalidateCache === 'function') rankingsRoute.invalidateCache();
  } catch {}
  return true;
}

async function onOnlineMatchFinished(doc) {
  if (!doc) return;
  const reward = await grantWinReward(doc._id, doc);
  if (reward && doc.result) doc.result.reward = reward;
  await applyMatchRanking(doc).catch((e) => console.error('applyMatchRanking:', e.message));
  const sc = doc.result?.score || [0, 0];
  rewardsService.recordMatchProgress(doc.homeUser, { played: 1, goals: Number(sc[0]) || 0 }).catch(() => {});
  rewardsService.recordMatchProgress(doc.awayUser, { played: 1, goals: Number(sc[1]) || 0 }).catch(() => {});
  if (doc.tournamentMatch) {
    require('./tournamentService').onMatchFinished(doc).catch((e) => console.error('tournament onMatchFinished:', e.message));
  }
}

// Vaqt bo'yicha state ni sinxronlash (advanceMatchDoc va substitute uchun umumiy yordamchi)
function syncStateToClock(state, clock, seed, matchRules = null) {
  let changed = false;
  const targetMinute =
    clock.phase === 'first_half' ? Math.min(45, clock.minute)
    : clock.phase === 'halftime' ? 45
    : clock.phase === 'second_half' ? Math.min(90, clock.minute)
    : 90;

  const firstLimit = Math.min(45, targetMinute);
  while (state.simulatedMinute < firstLimit) {
    simulateMinute(state, state.simulatedMinute + 1, seed);
    changed = true;
  }

  if ((clock.phase === 'halftime' || clock.phase === 'second_half' || clock.phase === 'finished') && state.simulatedMinute >= 45 && !state.halftimeEmitted) {
    emitHalftime(state);
    changed = true;
  }

  if (targetMinute > 45) {
    while (state.simulatedMinute < targetMinute) {
      simulateMinute(state, state.simulatedMinute + 1, seed);
      changed = true;
    }
  }

  let finalResult = null;
  if (clock.phase === 'finished') {
    if (!state.halftimeEmitted) {
      emitHalftime(state);
      changed = true;
    }
    while (state.simulatedMinute < 90) {
      simulateMinute(state, state.simulatedMinute + 1, seed);
      changed = true;
    }
    if (matchRules && matchRules.allowDraw === false) {
      resolveTiebreaker(state, seed, matchRules);
    }
    if (!state.fulltimeEmitted) {
      emitFulltime(state, state.simulatedMinute > 90 ? state.simulatedMinute : 90);
      changed = true;
    }
    finalResult = finalizeResult(state);
    changed = true;
  }

  return { changed, finalResult };
}

// Vaqt bo'yicha matchni oldinga siljitish (faqat yangi daqiqalar simulyatsiya qilinadi)
async function advanceMatchDoc(matchId) {
  return withMatchLock(matchId, async () => {
    const doc = await MiniMatch.findById(matchId).lean();
    if (!doc) {
      unregisterActive(matchId);
      return null;
    }
    if (doc.status !== 'live') {
      unregisterActive(matchId);
      return doc;
    }

    const now = Date.now();
    const clock = computeClock(doc, now);
    const state = doc.liveState;
    if (!state) return doc;

    const { changed, finalResult } = syncStateToClock(state, clock, doc.seed, doc.matchRules);

    if (!changed) {
      const meta = activeMatches.get(String(matchId));
      if (meta) {
        meta.lastSimulatedMinute = state.simulatedMinute;
        meta.lastPhase = clock.phase;
      }
      return doc;
    }

    const nextStatus = clock.phase === 'finished' ? 'finished' : 'live';
    const setFields = {
      simulatedMinute: state.simulatedMinute,
      halftimeEmitted: !!state.halftimeEmitted,
      fulltimeEmitted: !!state.fulltimeEmitted,
      liveState: state,
    };
    if (nextStatus === 'finished') {
      setFields.status = 'finished';
      setFields.result = finalResult;
    }

    const updated = await MiniMatch.findOneAndUpdate(
      { _id: doc._id, version: doc.version, status: 'live' },
      { $set: setFields, $inc: { version: 1 } },
      { new: true }
    ).lean();

    if (!updated) {
      return MiniMatch.findById(matchId).lean();
    }

    if (nextStatus === 'finished') {
      unregisterActive(matchId);
      await onOnlineMatchFinished(updated);
    } else {
      const meta = activeMatches.get(String(matchId));
      if (meta) {
        meta.lastSimulatedMinute = updated.simulatedMinute;
        meta.lastPhase = clock.phase;
      }
    }

    emitMatchUpdate(updated);
    return updated;
  });
}

async function tickAllActive() {
  if (activeMatches.size === 0) return;
  const now = Date.now();
  const entries = [...activeMatches.entries()];
  for (const [matchId, meta] of entries) {
    const clock = computeClock({ status: 'live', timing: meta.timing }, now);
    const targetMin =
      clock.phase === 'first_half' ? Math.min(45, clock.minute)
      : clock.phase === 'halftime' ? 45
      : clock.phase === 'second_half' ? Math.min(90, clock.minute)
      : 90;

    if (targetMin > meta.lastSimulatedMinute || clock.phase !== meta.lastPhase) {
      advanceMatchDoc(matchId).catch((e) => console.error(`advanceMatch(${matchId}):`, e.message));
    } else {
      // Daqiqa o'zgarmagan bo'lsa ham ikkala mijozda vaqt va tanaffus hisoblagichini sinxron ushlab turish
      notifyUsers([meta.homeUser, meta.awayUser], 'mm:tick', {
        id: matchId,
        minute: clock.minute,
        phase: clock.phase,
        halftimeLeftSec: clock.halftimeLeftSec,
        serverTime: now,
      });
    }
  }
}

// Aktiv Bot klublarni real-time qidiruv holatiga sinxronlash
async function syncActiveBots() {
  if (typeof User?.find !== 'function') return [];
  const rows = await User.find({ isBot: true, botActive: true }).select('_id isBot botActive lineup').lean();
  const validIds = rows
    .filter((b) => b.isBot === true && b.botActive === true && Array.isArray(b.lineup) && b.lineup.length >= MIN_LINEUP && b.lineup.some((l) => l.slot === 0))
    .map((b) => String(b._id));
  if (typeof presence.syncBots === 'function') {
    presence.syncBots(validIds);
    broadcast('stats:update', presence.counts());
  }
  return validIds;
}

// Server qayta ishga tushganda barcha faol matchlarni tiklash
async function recoverActiveMatches() {
  await syncActiveBots().catch(() => {});
  const liveDocs = await MiniMatch.find({ status: 'live' }).select('_id').lean();
  for (const d of liveDocs) {
    try {
      const updated = await advanceMatchDoc(d._id);
      if (updated && updated.status === 'live') {
        registerActive(updated);
      }
    } catch (err) {
      console.error(`recoverActiveMatches(${d._id}):`, err.message);
    }
  }
  if (liveDocs.length) {
    console.log(`Online Match tiklandi: ${activeMatches.size} ta faol match`);
  }
}

// Do'stga o'yin taklif qilish
async function createChallenge({ homeUserId, awayUserId }) {
  if (String(homeUserId) === String(awayUserId)) throw new AppError(400, "O'zingiz bilan o'ynab bo'lmaydi");
  if (!(await areFriends(homeUserId, awayUserId))) throw new AppError(403, "Faqat do'stingiz bilan o'ynash mumkin");
  const doc = await MiniMatch.create({ homeUser: homeUserId, awayUser: awayUserId, status: 'invited' });
  const from = await nameOf(homeUserId);
  notifyUser(awayUserId, `⚽ <b>${esc(from)}</b> sizni Online Matchga taklif qildi. Qabul qilish uchun ilovani oching.`, matchButton(String(doc._id)));
  notifyUsers([awayUserId], 'mm:challenge', { matchId: String(doc._id), from: String(homeUserId) });
  return view(doc.toObject(), homeUserId);
}

// Tugagan Online Match raqibiga qayta o'ynash (Revanj) taklif qilish (bot bo'lsa darhol boshlanadi)
async function createRematch(matchId, userId) {
  const prev = await MiniMatch.findById(matchId).lean();
  if (!prev) throw new AppError(404, "O'yin topilmadi");
  const side = sideOf(prev, userId);
  if (side < 0) throw new AppError(403, "Bu o'yin sizniki emas");
  if (prev.status !== 'finished') throw new AppError(400, "Faqat tugagan o'yin uchun revanj mumkin");
  const opponentId = side === 0 ? prev.awayUser : prev.homeUser;
  if (String(opponentId) === String(userId)) throw new AppError(400, "O'zingiz bilan o'ynab bo'lmaydi");

  const opp = await User.findById(opponentId).select('isBot').lean();
  const doc = await MiniMatch.create({
    homeUser: userId,
    awayUser: opponentId,
    status: 'invited',
    isRanked: !!prev.isRanked,
  });

  if (opp?.isBot) {
    const newId = await beginMatch(doc.toObject());
    return getMatch(newId, userId);
  }

  const from = await nameOf(userId);
  notifyUser(opponentId, `🔁 <b>${esc(from)}</b> sizga revanj (qayta o'yin) taklif qildi!`, matchButton(String(doc._id)));
  notifyUsers([opponentId], 'mm:challenge', { matchId: String(doc._id), from: String(userId) });
  return view(doc.toObject(), userId);
}

// Matchni shu paytdagi tarkib va joriy admin sozlamasi bilan boshlash
async function beginMatch(doc) {
  const settings = await getSettings();
  const [home, away] = await Promise.all([buildSide(doc.homeUser), buildSide(doc.awayUser)]);
  const seed = Math.floor(Math.random() * 1e9) + 1;
  const timing = computeTiming(settings.durationMinutes, new Date());
  const state = createInitialState({ teams: [home, away], settings, seed });

  // 1-daqiqadan boshlanadi
  simulateMinute(state, 1, seed);

  const updated = await MiniMatch.findOneAndUpdate(
    { _id: doc._id, status: 'invited' },
    {
      $set: {
        status: 'live',
        teams: [home, away],
        settings,
        timing,
        seed,
        plan: { subs: [] },
        subKeys: [],
        simulatedMinute: state.simulatedMinute,
        halftimeEmitted: false,
        fulltimeEmitted: false,
        liveState: state,
        result: null,
        rewardGranted: false,
      },
      $inc: { version: 1 },
    },
    { new: true }
  ).lean();

  if (!updated) throw new AppError(409, "Holat o'zgargan");
  registerActive(updated);
  emitMatchUpdate(updated);
  return updated._id;
}

async function acceptChallenge(matchId, userId) {
  const doc = await MiniMatch.findById(matchId).lean();
  if (!doc) throw new AppError(404, "O'yin topilmadi");
  if (String(doc.awayUser) !== String(userId)) throw new AppError(403, 'Bu taklif sizga emas');
  if (doc.status !== 'invited') throw new AppError(400, 'Taklif allaqachon javob berilgan');
  await beginMatch(doc);
  const who = await nameOf(userId);
  notifyUser(doc.homeUser, `✅ <b>${esc(who)}</b> taklifingizni qabul qildi. Online Match boshlandi!`, matchButton(String(doc._id)));
  return getMatch(matchId, userId);
}

async function declineChallenge(matchId, userId) {
  const doc = await MiniMatch.findById(matchId).lean();
  if (!doc) throw new AppError(404, "O'yin topilmadi");
  if (String(doc.awayUser) !== String(userId)) throw new AppError(403, 'Bu taklif sizga emas');
  if (doc.status !== 'invited') throw new AppError(400, 'Taklif allaqachon javob berilgan');
  const updated = await MiniMatch.findOneAndUpdate(
    { _id: doc._id, status: 'invited' },
    { $set: { status: 'declined' }, $inc: { version: 1 } },
    { new: true }
  ).lean();
  if (updated) notifyUsers([doc.homeUser], 'mm:update', view(updated, doc.homeUser));
  return { id: String(doc._id), status: 'declined' };
}

/* ---------- Online qidiruv va faol matchni tiklash ---------- */
async function lineupOk(userId) {
  const u = await User.findById(userId).select('lineup').lean();
  return (u?.lineup || []).length === LINEUP_SIZE;
}

async function getActiveMatch(userId) {
  const doc = await MiniMatch.findOne({
    status: 'live',
    $or: [{ homeUser: userId }, { awayUser: userId }],
  }).sort({ updatedAt: -1 }).lean();
  if (!doc) return { status: 'none' };
  const advanced = await advanceMatchDoc(doc._id);
  if (!advanced || advanced.status !== 'live') return { status: 'none' };
  return { status: 'active', matchId: String(advanced._id) };
}

async function onlineStatus(userId) {
  const active = await getActiveMatch(userId);
  if (active.status === 'active') {
    await MiniQueue.deleteOne({ userId }).catch(() => {});
    return { status: 'matched', matchId: active.matchId };
  }

  const q = await MiniQueue.findOne({ userId }).lean();
  if (q && q.matchId) {
    await MiniQueue.deleteOne({ _id: q._id });
    return { status: 'matched', matchId: String(q.matchId) };
  }
  if (q) return { status: 'searching' };
  return { status: 'idle', lineupReady: await lineupOk(userId) };
}

async function onlineJoin(userId) {
  const current = await onlineStatus(userId);
  if (current.status !== 'idle') return current;
  if (!current.lineupReady) {
    throw new AppError(400, `Avval Game Plan bo'limida ${LINEUP_SIZE} ta o'yinchili tarkib tuzing`);
  }

  const since = new Date(Date.now() - SEARCH_WINDOW_MS);
  const candidates = await MiniQueue.find({ userId: { $ne: userId }, matchId: null, createdAt: { $gte: since } })
    .sort({ createdAt: 1 }).limit(20).lean();
  let opponentEntry = null;
  for (const c of candidates) {
    const oppBusy = await MiniMatch.exists({ status: 'live', $or: [{ homeUser: c.userId }, { awayUser: c.userId }] });
    if (oppBusy) continue;
    if (await lineupOk(c.userId)) {
      opponentEntry = c;
      break;
    }
  }
  if (!opponentEntry) {
    // Navbatda haqiqiy o'yinchi bo'lmasa — aktiv Bot klub bilan darhol match boshlash
    const rawBots = typeof User?.find === 'function'
      ? await User.find({ isBot: true, botActive: true, _id: { $ne: userId } }).select('_id isBot botActive lineup').lean()
      : [];
    const validBots = rawBots.filter(
      (b) => b.isBot === true && b.botActive === true && String(b._id) !== String(userId)
        && Array.isArray(b.lineup) && b.lineup.length >= MIN_LINEUP && b.lineup.some((l) => l.slot === 0)
    );
    if (validBots.length > 0) {
      const botIds = validBots.map((b) => b._id);
      const liveBotMatches = await MiniMatch.find({
        status: 'live',
        $or: [{ homeUser: { $in: botIds } }, { awayUser: { $in: botIds } }],
      }).select('homeUser awayUser').lean();
      const busyIds = new Set();
      for (const lm of liveBotMatches) {
        busyIds.add(String(lm.homeUser));
        busyIds.add(String(lm.awayUser));
      }
      const idleBots = validBots.filter((b) => !busyIds.has(String(b._id)));
      const pool = idleBots.length ? idleBots : validBots;
      const chosen = pool[Math.floor(Math.random() * pool.length)];

      let botDoc = null;
      try {
        botDoc = await MiniMatch.create({ homeUser: chosen._id, awayUser: userId, status: 'invited', isRanked: true });
        const matchId = await beginMatch(botDoc.toObject());
        presence.setSearching(userId, false);
        return { status: 'matched', matchId: String(matchId) };
      } catch (err) {
        if (botDoc) await MiniMatch.deleteOne({ _id: botDoc._id }).catch(() => {});
        throw err;
      }
    }

    try {
      await MiniQueue.create({ userId });
      presence.setSearching(userId, true);
      return { status: 'searching' };
    } catch (err) {
      if (err && err.code === 11000) return onlineStatus(userId);
      throw err;
    }
  }

  const taken = await MiniQueue.deleteOne({ _id: opponentEntry._id, matchId: null });
  if (!taken.deletedCount) return onlineJoin(userId);

  let doc = null;
  try {
    doc = await MiniMatch.create({ homeUser: opponentEntry.userId, awayUser: userId, status: 'invited', isRanked: true });
    const matchId = await beginMatch(doc.toObject());
    await MiniQueue.create({ userId: opponentEntry.userId, matchId });
    presence.setSearching(opponentEntry.userId, false);
    presence.setSearching(userId, false);
    notifyUsers([opponentEntry.userId], 'mm:matched', { matchId: String(matchId) });
    return { status: 'matched', matchId: String(matchId) };
  } catch (err) {
    if (doc) await MiniMatch.deleteOne({ _id: doc._id }).catch(() => {});
    await MiniQueue.create({ userId: opponentEntry.userId }).catch(() => {});
    throw err;
  }
}

async function onlineLeave(userId) {
  await MiniQueue.deleteOne({ userId, matchId: null });
  presence.setSearching(userId, false);
  return { status: 'idle' };
}

async function pendingChallenges(userId) {
  const rows = await MiniMatch.find({ awayUser: userId, status: 'invited' })
    .sort({ createdAt: -1 })
    .limit(20)
    .populate('homeUser', 'firstName username club')
    .lean();
  return rows.map((d) => ({
    id: String(d._id),
    from: String(d.homeUser?._id || d.homeUser),
    fromName: d.homeUser?.club?.name || d.homeUser?.firstName || 'Raqib',
    createdAt: d.createdAt,
  }));
}

async function markTournamentEnteredIfNeeded(doc, userId) {
  if (!doc?.tournamentMatch || sideOf(doc, userId) < 0) return;
  if (typeof TournamentMatch?.findByIdAndUpdate === 'function') {
    const updated = await TournamentMatch.findByIdAndUpdate(
      doc.tournamentMatch,
      { $addToSet: { enteredUsers: userId } },
      { new: true }
    ).select('tournament status').lean().catch(() => null);
    if (updated?.tournament && updated.status === 'finished') {
      broadcast('tournament:update', { tournamentId: String(updated.tournament) });
    }
  } else if (typeof TournamentMatch?.updateOne === 'function') {
    await TournamentMatch.updateOne({ _id: doc.tournamentMatch }, { $addToSet: { enteredUsers: userId } }).catch(() => {});
  }
}

async function hiddenTournamentMatchSetFor(userId, docs = []) {
  const tmIds = docs.map((d) => d.tournamentMatch).filter(Boolean);
  if (!tmIds.length || typeof TournamentMatch?.find !== 'function') return new Set();
  const uid = String(userId);
  const tms = await TournamentMatch.find({ _id: { $in: tmIds }, hideUnenteredScore: true })
    .select('_id enteredUsers')
    .lean();
  const hidden = new Set();
  for (const tm of tms) {
    const ent = Array.isArray(tm.enteredUsers) ? tm.enteredUsers.map(String) : [];
    if (!ent.includes(uid)) hidden.add(String(tm._id));
  }
  return hidden;
}

async function getMatch(matchId, userId) {
  let doc = await MiniMatch.findById(matchId).lean();
  if (!doc) throw new AppError(404, "O'yin topilmadi");
  const isParticipant = sideOf(doc, userId) >= 0;
  const canSpectate = !isParticipant && !!doc.tournamentMatch;
  if (!isParticipant && !canSpectate) throw new AppError(403, "Bu o'yin sizniki emas");
  await markTournamentEnteredIfNeeded(doc, userId);
  if (doc.status === 'live') {
    doc = (await advanceMatchDoc(matchId)) || doc;
  }
  return view(doc, userId, canSpectate);
}

// O'yin davomida yoki tanaffusda zamena qilish (parallel so'rovlardan himoyalangan)
async function substitute(matchId, userId, body = {}, idempotencyKey = '') {
  return withMatchLock(matchId, async () => {
    let doc = await MiniMatch.findById(matchId).lean();
    if (!doc) throw new AppError(404, "O'yin topilmadi");
    const side = sideOf(doc, userId);
    if (side < 0) throw new AppError(403, "Bu o'yin sizniki emas");

    if (idempotencyKey && Array.isArray(doc.subKeys) && doc.subKeys.includes(idempotencyKey)) {
      return view(doc, userId);
    }

    if (doc.status !== 'live') {
      throw new AppError(400, "Zamena faqat davom etayotgan o'yinda mumkin");
    }

    // Avval joriy vaqtgacha siljitamiz
    const clock = computeClock(doc, Date.now());
    const state = doc.liveState;
    if (!state) throw new AppError(400, "O'yin holati topilmadi");

    if (clock.phase === 'finished') {
      const { finalResult } = syncStateToClock(state, clock, doc.seed, doc.matchRules);
      const finished = await MiniMatch.findOneAndUpdate(
        { _id: doc._id, version: doc.version, status: 'live' },
        {
          $set: {
            status: 'finished',
            simulatedMinute: state.simulatedMinute,
            halftimeEmitted: !!state.halftimeEmitted,
            fulltimeEmitted: !!state.fulltimeEmitted,
            liveState: state,
            result: finalResult,
          },
          $inc: { version: 1 },
        },
        { new: true }
      ).lean();
      if (finished) {
        unregisterActive(matchId);
        await onOnlineMatchFinished(finished);
        emitMatchUpdate(finished);
      }
      throw new AppError(400, "O'yin yakunlanmoqda, zamena mumkin emas");
    }

    syncStateToClock(state, clock, doc.seed, doc.matchRules);

    const outId = String(body.outId || '');
    const inId = String(body.inId || '');
    if (!outId || !inId) throw new AppError(400, "Chiqadigan va tushadigan o'yinchini tanlang");

    const subMinute = clock.phase === 'halftime' ? 45 : clock.minute;
    applySubstitution(state, { team: side, minute: subMinute, outId, inId }, doc.settings.maxSubs);

    const plan = {
      subs: [
        ...(doc.plan?.subs || []),
        { team: side, minute: subMinute, outId, inId, phase: clock.phase },
      ],
    };
    const subKeys = idempotencyKey ? [...(doc.subKeys || []).slice(-29), idempotencyKey] : (doc.subKeys || []);

    const updated = await MiniMatch.findOneAndUpdate(
      { _id: doc._id, version: doc.version, status: 'live' },
      {
        $set: {
          simulatedMinute: state.simulatedMinute,
          halftimeEmitted: !!state.halftimeEmitted,
          fulltimeEmitted: !!state.fulltimeEmitted,
          liveState: state,
          plan,
          subKeys,
        },
        $inc: { version: 1 },
      },
      { new: true }
    ).lean();

    if (!updated) throw new AppError(409, "Holat o'zgargan, qayta urinib ko'ring");

    emitMatchUpdate(updated);
    return view(updated, userId);
  });
}

async function setTactic(matchId, userId, tactic = 'balanced') {
  const mode = ['attacking', 'balanced', 'defensive'].includes(tactic) ? tactic : null;
  if (!mode) throw new AppError(400, "Taktika noto'g'ri");

  return withMatchLock(matchId, async () => {
    const doc = await MiniMatch.findById(matchId).lean();
    if (!doc) throw new AppError(404, "O'yin topilmadi");
    const side = sideOf(doc, userId);
    if (side < 0) throw new AppError(403, "Bu o'yin sizniki emas");
    if (doc.status !== 'live') throw new AppError(400, "Taktika faqat jonli o'yinda o'zgartiriladi");

    const clock = computeClock(doc, Date.now());
    const state = doc.liveState;
    if (!state) throw new AppError(400, "O'yin holati topilmadi");
    if (clock.phase === 'finished') throw new AppError(400, "O'yin yakunlanmoqda");

    syncStateToClock(state, clock, doc.seed, doc.matchRules);
    state.teams[side].tactic = mode;

    const updated = await MiniMatch.findOneAndUpdate(
      { _id: doc._id, version: doc.version, status: 'live' },
      {
        $set: {
          simulatedMinute: state.simulatedMinute,
          halftimeEmitted: !!state.halftimeEmitted,
          fulltimeEmitted: !!state.fulltimeEmitted,
          liveState: state,
        },
        $inc: { version: 1 },
      },
      { new: true }
    ).lean();
    if (!updated) throw new AppError(409, "Holat o'zgargan, qayta urinib ko'ring");

    emitMatchUpdate(updated);
    return view(updated, userId);
  });
}

const ALLOWED_EMOTES = ['⚽', '👏', '🔥', '😅', '🤝', '😤'];
const emoteCooldowns = new Map();

async function sendEmote(matchId, userId, emoji) {
  const em = String(emoji || '').trim();
  if (!ALLOWED_EMOTES.includes(em)) throw new AppError(400, "Noto'g'ri reaksiya");

  const doc = await MiniMatch.findById(matchId).select('homeUser awayUser status teams updatedAt').lean();
  if (!doc) throw new AppError(404, "O'yin topilmadi");
  const side = sideOf(doc, userId);
  if (side < 0) throw new AppError(403, "Bu o'yinda faqat ishtirokchilar reaksiya yuboradi");
  if (!['live', 'finished'].includes(doc.status)) {
    throw new AppError(400, "Reaksiya faqat o'yin paytida yuboriladi");
  }

  const cdKey = `${matchId}:${userId}`;
  const now = Date.now();
  const prev = emoteCooldowns.get(cdKey) || 0;
  if (now - prev < 1500) throw new AppError(429, 'Biroz kuting');
  emoteCooldowns.set(cdKey, now);
  if (emoteCooldowns.size > 5000) {
    for (const [k, t] of emoteCooldowns) {
      if (now - t > 60000) emoteCooldowns.delete(k);
    }
  }

  const senderName = doc.teams?.[side]?.name || (side === 0 ? 'Mezbon' : 'Mehmon');
  const payload = { id: String(doc._id), side, senderName, emoji: em, ts: now };
  notifyUsers([doc.homeUser, doc.awayUser], 'mm:emote', payload);
  return payload;
}

// Foydalanuvchining tugagan o'yinlari (eng yangilari birinchi, raqib nomi va to'liq statistika bilan)
async function history(userId) {
  const rows = await MiniMatch.find({
    status: 'finished',
    $or: [{ homeUser: userId }, { awayUser: userId }],
  })
    .sort({ updatedAt: -1 })
    .limit(30)
    .populate('homeUser', 'username firstName club isBot')
    .populate('awayUser', 'username firstName club isBot')
    .lean();

  const hiddenTm = await hiddenTournamentMatchSetFor(userId, rows);
  const visibleRows = hiddenTm.size
    ? rows.filter((d) => !d.tournamentMatch || !hiddenTm.has(String(d.tournamentMatch)))
    : rows;

  return visibleRows.map((d) => {
    const mySide = sideOf(d, userId);
    const oppDoc = mySide === 0 ? d.awayUser : d.homeUser;
    const oppName = oppDoc?.isBot
      ? `${oppDoc.club?.name || oppDoc.firstName || 'Bot klub'} (Bot)`
      : (oppDoc?.username ? `@${oppDoc.username}` : (oppDoc?.firstName || 'Raqib'));
    const r = d.result || {};
    const score = r.score || [0, 0];
    const outcome = r.winner === null || r.winner === undefined ? 'draw' : r.winner === mySide ? 'win' : 'loss';
    return {
      id: String(d._id),
      mySide,
      opponentName: oppName,
      teamNames: (d.teams || []).map((t) => t.name),
      score,
      penaltyScore: r.penaltyScore || null,
      decidedBy: r.decidedBy || 'regulation',
      outcome,
      stats: r.stats || null,
      mvp: r.mvp || null,
      scorers: r.scorers || [],
      durationMinutes: d.settings?.durationMinutes || 5,
      reward: r.reward || null,
      playedAt: d.updatedAt,
    };
  });
}

// Match bo'limi profili: barcha yakunlangan matchlardan avtomatik statistika + real-time holat + tarix
async function profileSummary(userId) {
  presence.touch(userId);
  await ratingService.processExpiredSeason().catch((e) => console.error('processExpiredSeason:', e.message));
  const [finishedDocs, hist, inQueue, inLive, ratingSeason] = await Promise.all([
    MiniMatch.find({
      status: 'finished',
      $or: [{ homeUser: userId }, { awayUser: userId }],
    })
      .select('homeUser awayUser tournamentMatch result.score result.winner')
      .lean(),
    history(userId),
    MiniQueue.exists({ userId, matchId: null }),
    MiniMatch.exists({ status: 'live', $or: [{ homeUser: userId }, { awayUser: userId }] }),
    typeof ratingService.getPublicSeasonView === 'function'
      ? ratingService.getPublicSeasonView().catch(() => null)
      : null,
  ]);

  const hiddenSumTm = await hiddenTournamentMatchSetFor(userId, finishedDocs);

  let played = 0;
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let goalsFor = 0;
  let goalsAgainst = 0;

  for (const d of finishedDocs) {
    if (d.tournamentMatch && hiddenSumTm.has(String(d.tournamentMatch))) continue;
    const mySide = sideOf(d, userId);
    if (mySide < 0) continue;
    const r = d.result || {};
    const score = Array.isArray(r.score) ? r.score : [0, 0];
    played += 1;
    goalsFor += Number(score[mySide]) || 0;
    goalsAgainst += Number(score[1 - mySide]) || 0;
    if (r.winner === null || r.winner === undefined) draws += 1;
    else if (r.winner === mySide) wins += 1;
    else losses += 1;
  }

  // DB holati bilan sinxronlash
  if (inLive) presence.setPlaying(userId, true);
  else if (inQueue) presence.setSearching(userId, true);

  const winRate = played ? Math.round((wins / played) * 100) : 0;
  return {
    stats: { played, wins, losses, draws, goalsFor, goalsAgainst, winRate },
    status: presence.statusOf(userId),
    counts: presence.counts(),
    history: hist,
    ratingSeason: ratingSeason || { active: false, prizes: [] },
  };
}

async function heartbeat(userId) {
  presence.touch(userId);
  return { status: presence.statusOf(userId), counts: presence.counts() };
}

// Admin: so'nggi o'yinlar
async function adminList(limit = 100) {
  const rows = await MiniMatch.find({}).sort({ updatedAt: -1 }).limit(Math.min(Number(limit) || 100, 200)).lean();
  return rows.map((d) => {
    const score = d.status === 'finished' ? d.result?.score : d.liveState?.score;
    const clock = d.status === 'live' ? computeClock(d, Date.now()) : null;
    return {
      id: String(d._id),
      status: d.status,
      teamNames: (d.teams || []).map((t) => t.name),
      homeUser: String(d.homeUser),
      awayUser: String(d.awayUser),
      score,
      durationMinutes: d.settings?.durationMinutes || 5,
      minute: clock ? clock.minute : (d.status === 'finished' ? 90 : 0),
      decidedBy: d.result?.decidedBy || null,
      version: d.version,
      updatedAt: d.updatedAt,
    };
  });
}

// Admin: tanlangan yoki barcha Online Matchlarni tozalash
async function adminDeleteMatches({ ids = [], all = false } = {}) {
  if (all) {
    for (const id of [...activeMatches.keys()]) unregisterActive(id);
    const [res] = await Promise.all([
      MiniMatch.deleteMany({}),
      MiniQueue.deleteMany({ matchId: { $ne: null } }),
    ]);
    return { deleted: res.deletedCount || 0 };
  }
  const validIds = (Array.isArray(ids) ? ids : [])
    .map(String)
    .filter((id) => mongoose.isValidObjectId(id));
  if (!validIds.length) {
    throw new AppError(400, "O'chiriladigan matchlarni tanlang");
  }
  for (const id of validIds) unregisterActive(id);
  const [res] = await Promise.all([
    MiniMatch.deleteMany({ _id: { $in: validIds } }),
    MiniQueue.deleteMany({ matchId: { $in: validIds } }),
  ]);
  return { deleted: res.deletedCount || 0 };
}

// Turnir matchini real-time rejimda boshlash (MiniMatch yaratadi va ishga tushiradi)
async function startTournamentMatch({ homeUserId, awayUserId, tournamentMatchId, matchRules }) {
  const [home, away] = await Promise.all([buildSide(homeUserId, 6), buildSide(awayUserId, 6)]);
  const seed = Math.floor(Math.random() * 1e9) + 1;
  const durationMinutes = Math.max(1, Math.min(15, Math.floor(Number(matchRules?.durationMinutes) || 3)));
  const maxSubs = Math.max(0, Math.min(11, Math.floor(Number(matchRules?.maxSubs ?? 3))));
  const settings = { durationMinutes, maxSubs, rewardWinCoins: 0, rewardWinGold: 0 };
  const timing = computeTiming(durationMinutes, new Date());
  const state = createInitialState({ teams: [home, away], settings, seed });
  simulateMinute(state, 1, seed);

  const created = await MiniMatch.create({
    homeUser: homeUserId,
    awayUser: awayUserId,
    status: 'live',
    teams: [home, away],
    settings,
    timing,
    seed,
    plan: { subs: [] },
    subKeys: [],
    simulatedMinute: state.simulatedMinute,
    halftimeEmitted: false,
    fulltimeEmitted: false,
    liveState: state,
    result: null,
    rewardGranted: false,
    tournamentMatch: tournamentMatchId,
    matchRules: matchRules || null,
  });

  const doc = created.toObject();
  registerActive(doc);
  emitMatchUpdate(doc);
  notifyUsers([homeUserId, awayUserId], 'mm:matched', { matchId: String(doc._id), tournamentMatchId: String(tournamentMatchId) });
  return doc;
}

// Admin tomonidan turnir matchini darhol simulyatsiya qilish (bir xil matchEngine bilan)
async function simulateInstantTournamentMatch({ homeUserId, awayUserId, tournamentMatchId, matchRules }) {
  const [home, away] = await Promise.all([buildSide(homeUserId, 6), buildSide(awayUserId, 6)]);
  const seed = Math.floor(Math.random() * 1e9) + 1;
  const durationMinutes = Math.max(1, Math.min(15, Math.floor(Number(matchRules?.durationMinutes) || 3)));
  const maxSubs = Math.max(0, Math.min(11, Math.floor(Number(matchRules?.maxSubs ?? 3))));
  const settings = { durationMinutes, maxSubs, rewardWinCoins: 0, rewardWinGold: 0 };
  const result = require('./matchEngine').simulate({
    teams: [home, away],
    settings,
    seed,
    rules: matchRules || null,
  });
  const now = new Date();
  const created = await MiniMatch.create({
    homeUser: homeUserId,
    awayUser: awayUserId,
    status: 'finished',
    teams: [home, away],
    settings,
    timing: { startedAt: now, halfPlayMs: 0, halftimeMs: 0, totalMs: 0, endsAt: now },
    seed,
    plan: { subs: [] },
    simulatedMinute: 90,
    halftimeEmitted: true,
    fulltimeEmitted: true,
    liveState: null,
    result,
    rewardGranted: true,
    tournamentMatch: tournamentMatchId,
    matchRules: matchRules || null,
  });
  return created.toObject();
}

module.exports = {
  history,
  profileSummary,
  heartbeat,
  adminList,
  adminDeleteMatches,
  getSettings,
  saveSettings,
  createChallenge,
  createRematch,
  acceptChallenge,
  declineChallenge,
  pendingChallenges,
  getMatch,
  getActiveMatch,
  substitute,
  setTactic,
  sendEmote,
  areFriends,
  onlineJoin,
  onlineStatus,
  onlineLeave,
  syncActiveBots,
  recoverActiveMatches,
  stopTicker,
  startTournamentMatch,
  simulateInstantTournamentMatch,
};
