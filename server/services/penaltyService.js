const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const Settings = require('../models/Settings');
const MatchQueue = require('../models/MatchQueue');
const PenaltyMatch = require('../models/PenaltyMatch');
const { AppError } = require('../errors');
const { penaltyOrder } = require('./formationLayout');

const LINEUP_SIZE = 11;
const ABORT = Symbol('abort');
const q = (query, session) => (session ? query.session(session) : query);

/* ---------- Sozlamalar (admin paneldan) ---------- */
const DEFAULTS = {
  base: 50, // SAVE CHANCE = base + FARQ × multiplier
  multiplier: 2,
  minSave: 10, // qaytarish ehtimoli pastki chegarasi
  maxSave: 90, // yuqori chegarasi
  missChance: 5, // zarba ramkadan tashqariga ketish ehtimoli (%)
  regularKicks: 11, // har bir jamoaning asosiy penaltilari
  maxRounds: 50, // qo'shimcha penaltilar chegarasi
  kickDurationMs: 5500, // bitta penalti vaqt oralig'i
  countdownMs: 3000, // boshlanishdan oldingi sanoq
  winRankingPoints: 10, // g'olib reytingiga qo'shiladigan ball
  animationsEnabled: true,
};

const NUM_RULES = {
  base: [0, 100], multiplier: [0, 10], minSave: [0, 100], maxSave: [0, 100],
  missChance: [0, 50], regularKicks: [1, 11], maxRounds: [1, 100],
  kickDurationMs: [2000, 15000], countdownMs: [0, 10000], winRankingPoints: [0, 1000],
};

async function getSettings() {
  const doc = await Settings.findOne({ key: 'penalty' }).lean();
  return { ...DEFAULTS, ...(doc?.values || {}) };
}

async function saveSettings(body) {
  const values = {};
  for (const [k, [min, max]] of Object.entries(NUM_RULES)) {
    const v = Number(body[k]);
    if (!Number.isFinite(v) || v < min || v > max) throw new AppError(400, `${k}: ${min}–${max} oralig'ida bo'lsin`);
    values[k] = v;
  }
  if (values.minSave > values.maxSave) throw new AppError(400, "Minimal qaytarish maksimaldan katta bo'lmasin");
  values.animationsEnabled = !!body.animationsEnabled;
  await Settings.updateOne({ key: 'penalty' }, { $set: { key: 'penalty', values } }, { upsert: true });
  return values;
}

/* ---------- Hisoblash ---------- */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// SAVE CHANCE = 50% + (GK rating − Player rating) × 2%, 10–90% oralig'ida
function saveChance(gkRating, playerRating, s) {
  const farq = (gkRating || 0) - (playerRating || 0);
  return clamp(s.base + farq * s.multiplier, s.minSave, s.maxSave);
}

// 0.00 – 99.99 oralig'ida kriptografik tasodifiy son
const roll = () => crypto.randomInt(0, 10000) / 100;

/**
 * Penalti seriyasini server tomonida hisoblaydi.
 * sides[i] = { kickers: [11 ta, penalti tartibida], gk }
 */
function simulateShootout(sides, s) {
  const kicks = [];
  const score = [0, 0];
  const saves = [0, 0];

  const shoot = (side, idx) => {
    const shooter = sides[side].kickers[idx];
    const keeper = sides[1 - side].gk;
    const chance = saveChance(keeper.rating, shooter.rating, s);

    const missed = roll() < s.missChance;
    const saved = !missed && roll() < chance;
    const result = missed ? 'missed' : saved ? 'saved' : 'goal';

    const dir = crypto.randomInt(3) - 1;
    let gkDir;
    if (saved) gkDir = dir;
    else if (result === 'goal') gkDir = dir === 0 ? (crypto.randomInt(2) ? 1 : -1) : -dir;
    else gkDir = crypto.randomInt(3) - 1;

    if (result === 'goal') score[side]++;
    if (saved) saves[1 - side]++;

    kicks.push({
      n: kicks.length + 1,
      side,
      shooter: idx,
      shooterName: shooter.name,
      gkName: keeper.name,
      result,
      dir,
      gkDir,
      high: result === 'missed',
      saveChance: Number(chance.toFixed(2)),
    });
  };

  // Asosiy seriya: har bir futbolchi bir marta, darvozabon oxirida
  for (let i = 0; i < s.regularKicks; i++) {
    shoot(0, i);
    shoot(1, i);
  }

  // Teng bo'lsa: qo'shimcha penaltilar, ketma-ketlik takrorlanadi
  let r = 0;
  while (score[0] === score[1] && r < s.maxRounds) {
    const idx = r % LINEUP_SIZE;
    shoot(0, idx);
    shoot(1, idx);
    r++;
  }

  // Juda kam holat: hamon teng bo'lsa, tasodifiy g'olib
  const winnerSide = score[0] === score[1] ? crypto.randomInt(2) : score[0] > score[1] ? 0 : 1;
  return { kicks, score, saves, winnerSide };
}

/* ---------- Tomon ma'lumoti ---------- */
const playerSnap = (p) => ({
  name: p.name, code: p.code, position: p.position, rating: p.rating, points: p.points, photoUrl: p.photoUrl,
});

async function buildSide(userId, session) {
  const user = await q(User.findById(userId), session).lean();
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  if (user.lineup.length !== LINEUP_SIZE) {
    throw new AppError(400, "Match uchun klubingizda aniq 11 ta o'yinchi bo'lishi kerak");
  }

  const owned = await q(OwnedPlayer.find({ _id: { $in: user.lineup }, owner: userId }).populate('player'), session).lean();
  if (owned.length !== LINEUP_SIZE || owned.some((o) => !o.player)) {
    throw new AppError(400, "Lineupda sizga tegishli bo'lmagan o'yinchi bor");
  }

  const byId = new Map(owned.map((o) => [String(o._id), o.player]));
  const lineup = user.lineup.map((id) => byId.get(String(id))); // o'rin tartibida, lineup[0] — GK

  const gkCount = lineup.filter((p) => p.position === 'GK').length;
  if (gkCount !== 1 || lineup[0].position !== 'GK') {
    throw new AppError(400, "Asosiy tarkibda aynan bitta darvozabon (GK) bo'lishi kerak");
  }

  const order = penaltyOrder(user.formation || '4-3-3', LINEUP_SIZE);
  return {
    user: user._id,
    username: user.username,
    firstName: user.firstName,
    clubName: user.club?.name || 'Klub',
    kickers: order.map((i) => playerSnap(lineup[i])),
    gk: playerSnap(lineup[0]),
  };
}

async function isBusy(userId, session) {
  return !!(await q(PenaltyMatch.exists({ userIds: userId, endAt: { $gt: new Date() } }), session));
}

async function bumpStats(userId, result, rankingPoints, session) {
  const inc = { 'matchStats.played': 1 };
  if (result === 'win') {
    inc['matchStats.wins'] = 1;
    inc.points = rankingPoints;
    inc.bonusPoints = rankingPoints;
  } else {
    inc['matchStats.losses'] = 1;
  }
  await User.updateOne({ _id: userId }, { $inc: inc }, { session });
}

/* ---------- Navbat va match tuzish ---------- */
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
      if ((await isBusy(opponent.userId, session)) || (await isBusy(userId, session))) throw ABORT;

      const s = await getSettings();
      const a = await buildSide(userId, session);
      const b = await buildSide(opponent.userId, session);

      const sim = simulateShootout([a, b], s);
      const startAt = new Date(Date.now() + s.countdownMs);
      const endAt = new Date(startAt.getTime() + sim.kicks.length * s.kickDurationMs);

      const sides = [a, b].map((side, i) => ({
        user: side.user,
        username: side.username,
        firstName: side.firstName,
        clubName: side.clubName,
        kickers: side.kickers,
        gk: side.gk,
        goals: sim.score[i],
        saves: sim.saves[i],
      }));

      const [match] = await PenaltyMatch.create(
        [{
          sides,
          kicks: sim.kicks,
          userIds: [a.user, b.user],
          winnerSide: sim.winnerSide,
          startAt,
          endAt,
          kickDurationMs: s.kickDurationMs,
          playedAt: new Date(),
        }],
        { session }
      );

      await bumpStats(sides[sim.winnerSide].user, 'win', s.winRankingPoints, session);
      await bumpStats(sides[1 - sim.winnerSide].user, 'loss', 0, session);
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
  if (await isBusy(userId)) throw new AppError(409, 'Sizda hozir faol penalti match bor');
  await buildSide(userId);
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

async function queueStatus(userId, since) {
  if (await MatchQueue.exists({ userId })) {
    const matchId = await tryMatch(userId);
    return matchId ? { status: 'matched', matchId: String(matchId) } : { status: 'waiting' };
  }
  if (!since) return { status: 'idle' };
  const recent = await PenaltyMatch.findOne({ userIds: userId, playedAt: { $gte: new Date(since) } })
    .sort({ playedAt: -1 }).select('_id').lean();
  return recent ? { status: 'matched', matchId: String(recent._id) } : { status: 'idle' };
}

// Hozir davom etayotgan (yoki tugab ulgurmagan) match — uzilib qolganda tiklash uchun
async function activeMatch(userId) {
  const m = await PenaltyMatch.findOne({
    userIds: userId,
    endAt: { $gt: new Date(Date.now() - 120000) },
  }).sort({ playedAt: -1 }).select('_id').lean();
  return m ? { status: 'active', matchId: String(m._id) } : { status: 'none' };
}

/* ---------- Ko'rinish ---------- */
const countGoals = (kicks, side) => kicks.filter((k) => k.side === side && k.result === 'goal').length;
const countSaves = (kicks, side) => kicks.filter((k) => k.side !== side && k.result === 'saved').length;

/**
 * Match ma'lumoti. Natijalar vaqt bo'yicha ochiladi: server vaqtiga qarab faqat
 * hozirgacha bo'lgan zarbalar yuboriladi — klient oldindan natijani ko'ra olmaydi.
 */
async function matchView(userId, matchId) {
  const m = await PenaltyMatch.findById(matchId).lean();
  if (!m || !m.userIds.some((id) => String(id) === String(userId))) throw new AppError(404, 'Match topilmadi');

  const s = await getSettings();
  const now = Date.now();
  const total = m.kicks.length;
  const finished = now >= m.endAt.getTime();
  const revealed = finished
    ? total
    : Math.max(0, Math.min(total, Math.floor((now - m.startAt.getTime()) / m.kickDurationMs) + 1));
  const kicks = m.kicks.slice(0, revealed);

  return {
    id: String(m._id),
    serverTime: now,
    startAt: m.startAt,
    endAt: m.endAt,
    kickDurationMs: m.kickDurationMs,
    totalKicks: total,
    animationsEnabled: s.animationsEnabled,
    finished,
    sides: m.sides.map((side, i) => ({
      user: String(side.user),
      username: side.username,
      firstName: side.firstName,
      clubName: side.clubName,
      kickers: side.kickers,
      gk: side.gk,
      goals: countGoals(kicks, i),
      saves: countSaves(kicks, i),
    })),
    kicks,
    winnerSide: finished ? m.winnerSide : null,
    playedAt: m.playedAt,
  };
}

async function summary(userId) {
  const user = await User.findById(userId).select('matchStats').lean();
  const list = await PenaltyMatch.find({ userIds: userId }).sort({ playedAt: -1 }).limit(30).lean();
  const st = user?.matchStats || {};

  return {
    stats: { played: st.played || 0, wins: st.wins || 0, draws: 0, losses: st.losses || 0 },
    history: list.map((m) => {
      const mine = m.userIds.findIndex((id) => String(id) === String(userId));
      const opp = 1 - mine;
      return {
        id: String(m._id),
        playedAt: m.playedAt,
        result: m.winnerSide === mine ? 'win' : 'loss',
        myScore: countGoals(m.kicks, mine),
        oppScore: countGoals(m.kicks, opp),
        opponent: {
          username: m.sides[opp].username,
          firstName: m.sides[opp].firstName,
          clubName: m.sides[opp].clubName,
        },
      };
    }),
  };
}

module.exports = {
  getSettings, saveSettings, simulateShootout, saveChance,
  joinQueue, leaveQueue, queueStatus, activeMatch, matchView, summary, tryMatch,
};
