const mongoose = require('mongoose');
const User = require('../models/User');
const Player = require('../models/Player');
const OwnedPlayer = require('../models/OwnedPlayer');
const Formation = require('../models/Formation');
const GameStyle = require('../models/GameStyle');
const Manager = require('../models/Manager');
const Match = require('../models/Match');
const MatchQueue = require('../models/MatchQueue');
const { AppError } = require('../errors');
const { sideBreakdown, decideOutcome } = require('./scoringService');

const LINEUP_SIZE = 11;
const ABORT = Symbol('abort'); // navbatdan chiqarilgan bo'lsa, tranzaksiyani bekor qilish

const q = (query, session) => (session ? query.session(session) : query);

/**
 * Foydalanuvchining hozirgi tarkibi, taktikasi, uslubi va murabbiyidan match "tomoni" yasaydi.
 * Hamma qiymatlar bazadan olinadi — frontenddan hech narsa qabul qilinmaydi.
 */
async function buildSide(userId, session) {
  const user = await q(User.findById(userId), session).lean();
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  if (user.lineup.length !== LINEUP_SIZE) {
    throw new AppError(400, "Match uchun klubingizda aniq 11 ta o'yinchi bo'lishi kerak");
  }

  const formation = await q(Formation.findOne({ key: user.formation, isActive: true }), session).lean();
  if (!formation) throw new AppError(400, 'Formatsiya faol emas');

  const owned = await q(OwnedPlayer.find({ _id: { $in: user.lineup }, owner: userId }), session).lean();
  if (owned.length !== LINEUP_SIZE) throw new AppError(400, "Lineupda sizga tegishli bo'lmagan o'yinchi bor");

  const players = await q(Player.find({ _id: { $in: owned.map((o) => o.player) } }), session).lean();
  if (players.length !== LINEUP_SIZE) throw new AppError(400, "Lineupdagi o'yinchilardan biri topilmadi");

  const style = user.gameStyle
    ? await q(GameStyle.findOne({ _id: user.gameStyle, isActive: true }), session).lean()
    : null;
  const manager = user.manager
    ? await q(Manager.findOne({ _id: user.manager, isActive: true }), session).lean()
    : null;

  const breakdown = sideBreakdown({ formation, players, style, manager });

  return {
    user: user._id,
    username: user.username,
    firstName: user.firstName,
    clubName: user.club?.name || 'Klub',
    lineup: players.map((p) => ({
      name: p.name, code: p.code, position: p.position, rating: p.rating, points: p.points, photoUrl: p.photoUrl,
    })),
    formation: { key: formation.key, name: formation.name, points: formation.points },
    gameStyle: style ? { id: style._id, name: style.name, rating: style.rating } : null,
    manager: manager ? { id: manager._id, name: manager.name, power: manager.power } : null,
    breakdown,
    total: breakdown.total,
  };
}

function resultFor(side, outcome, which) {
  if (outcome === 'draw') return 'draw';
  return outcome === which ? 'win' : 'loss';
}

async function bumpStats(userId, result, session) {
  const inc = { 'matchStats.played': 1 };
  if (result === 'win') inc['matchStats.wins'] = 1;
  else if (result === 'loss') inc['matchStats.losses'] = 1;
  else inc['matchStats.draws'] = 1;
  await User.updateOne({ _id: userId }, { $inc: inc }, { session });
}

/**
 * Navbatda kutayotgan boshqa foydalanuvchi bilan match tuzadi.
 * Ikkala navbat yozuvi va match yozuvi bitta tranzaksiyada — natija ikki marta yozilmaydi.
 * Match yaratilsa match id, aks holda null qaytaradi.
 */
async function tryMatch(userId) {
  const session = await mongoose.startSession();
  let matchId = null;
  try {
    await session.withTransaction(async () => {
      matchId = null;

      const opponent = await MatchQueue.findOneAndDelete(
        { userId: { $ne: userId } },
        { sort: { createdAt: 1 }, session }
      );
      if (!opponent) return;

      const mine = await MatchQueue.findOneAndDelete({ userId }, { session });
      if (!mine) throw ABORT; // men allaqachon boshqa match tomonidan olingan edim

      const a = await buildSide(userId, session);
      const b = await buildSide(opponent.userId, session);
      const outcome = decideOutcome(a.total, b.total);
      const winnerId = outcome === 'a' ? a.user : outcome === 'b' ? b.user : null;

      const [match] = await Match.create(
        [{
          sides: [
            { ...a, result: resultFor(a, outcome, 'a') },
            { ...b, result: resultFor(b, outcome, 'b') },
          ],
          userIds: [a.user, b.user],
          winner: winnerId,
          outcome: winnerId ? 'win' : 'draw',
          playedAt: new Date(),
        }],
        { session }
      );

      await bumpStats(a.user, resultFor(a, outcome, 'a'), session);
      await bumpStats(b.user, resultFor(b, outcome, 'b'), session);
      matchId = match._id;
    });
  } catch (err) {
    if (err === ABORT) return null;
    throw err;
  } finally {
    await session.endSession();
  }
  return matchId;
}

async function joinQueue(userId) {
  await buildSide(userId); // tarkib va taktika tayyorligini tekshirish
  try {
    await MatchQueue.create({ userId });
  } catch (err) {
    if (err.code === 11000) throw new AppError(409, 'Siz allaqachon Match qidiruvidasiz');
    throw err;
  }
  const matchId = await tryMatch(userId);
  return { status: matchId ? 'matched' : 'waiting', matchId: matchId ? String(matchId) : null };
}

async function leaveQueue(userId) {
  await MatchQueue.deleteOne({ userId });
  return { left: true };
}

// Klient har bir necha soniyada so'raydi: navbatda bo'lsa match tuzishga urinadi
async function queueStatus(userId, since) {
  if (await MatchQueue.exists({ userId })) {
    const matchId = await tryMatch(userId);
    return matchId ? { status: 'matched', matchId: String(matchId) } : { status: 'waiting' };
  }
  if (!since) return { status: 'idle' };
  const filter = { userIds: userId };
  if (since) filter.playedAt = { $gte: new Date(since) };
  const recent = await Match.findOne(filter).sort({ playedAt: -1 }).select('_id').lean();
  return recent ? { status: 'matched', matchId: String(recent._id) } : { status: 'idle' };
}

function toHistoryItem(m, userId) {
  const mine = m.sides.find((s) => String(s.user) === String(userId));
  const opp = m.sides.find((s) => String(s.user) !== String(userId));
  return {
    id: String(m._id),
    playedAt: m.playedAt,
    result: mine.result,
    myTotal: mine.total,
    oppTotal: opp.total,
    myFormation: mine.formation?.key,
    myGameStyle: mine.gameStyle?.name || null,
    myManager: mine.manager?.name || null,
    opponent: { username: opp.username, firstName: opp.firstName, clubName: opp.clubName },
  };
}

async function summary(userId) {
  const user = await User.findById(userId).select('matchStats').lean();
  const list = await Match.find({ userIds: userId }).sort({ playedAt: -1 }).limit(30).lean();
  const s = user?.matchStats || {};
  return {
    stats: { played: s.played || 0, wins: s.wins || 0, draws: s.draws || 0, losses: s.losses || 0 },
    history: list.map((m) => toHistoryItem(m, userId)),
  };
}

// Match tafsiloti: faqat ishtirokchilar ko'ra oladi
async function matchDetail(userId, matchId) {
  const m = await Match.findById(matchId).lean();
  if (!m || !m.userIds.some((id) => String(id) === String(userId))) throw new AppError(404, 'Match topilmadi');
  return {
    id: String(m._id),
    playedAt: m.playedAt,
    outcome: m.outcome,
    winner: m.winner ? String(m.winner) : null,
    sides: m.sides,
  };
}

module.exports = { joinQueue, leaveQueue, queueStatus, summary, matchDetail, tryMatch };
