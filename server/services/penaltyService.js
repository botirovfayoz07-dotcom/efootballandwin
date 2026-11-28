const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const Settings = require('../models/Settings');
const MatchQueue = require('../models/MatchQueue');
const PenaltyMatch = require('../models/PenaltyMatch');
const { AppError } = require('../errors');
const { penaltyOrder, isOutOfPosition, OUT_OF_POSITION_PENALTY } = require('./formationLayout');
const { lineupIsValid, MIN_LINEUP } = require('./clubService');

const ABORT = Symbol('abort');

// Holat (mood) reytingga ta'siri: Great +2 … Terrible −2
const MOOD_BONUS = { Great: 2, Good: 1, Normal: 0, Poor: -1, Terrible: -2 };
const effRating = (p) => (p.rating || 0) + (MOOD_BONUS[p.mood] || 0);
const q = (query, session) => (session ? query.session(session) : query);

/* ---------- Sozlamalar (admin paneldan) ---------- */
const DEFAULTS = {
  base: 50, // SAVE CHANCE = base + FARQ × multiplier
  multiplier: 2,
  minSave: 10,
  maxSave: 90,
  missChance: 5, // zarba ramkadan tashqariga ketish ehtimoli (%)
  regularKicks: 5, // har bir jamoaning asosiy penaltilari
  kickDurationMs: 5500, // bitta penalti vaqt oralig'i
  countdownMs: 3000, // boshlanishdan oldingi sanoq
  lobbyMs: 60000, // tayyorgarlik vaqti
  winRankingPoints: 3, // g'alaba uchun reyting ballari
  lossRankingPoints: 0, // mag'lubiyat uchun reyting ballari
  animationsEnabled: true,
};

const NUM_RULES = {
  base: [0, 100], multiplier: [0, 10], minSave: [0, 100], maxSave: [0, 100],
  missChance: [0, 50], regularKicks: [1, 11],
  kickDurationMs: [2000, 15000], countdownMs: [0, 10000], lobbyMs: [10000, 300000],
  winRankingPoints: [0, 1000], lossRankingPoints: [0, 1000],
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

// SAVE CHANCE = 50% + (GK reytingi − futbolchi reytingi) × 2%, chegarada
function saveChance(gkRating, playerRating, s) {
  const farq = (gkRating || 0) - (playerRating || 0);
  return clamp(s.base + farq * s.multiplier, s.minSave, s.maxSave);
}

// 0.00 – 99.99 oralig'ida kriptografik tasodifiy son
const roll = () => crypto.randomInt(0, 10000) / 100;

/**
 * Penalti seriyasi (server tomonida, match boshlanganda).
 * sides[i] = { kickers: [penalti tartibida, darvozabon oxirida], gk }
 * Har bir futbolchi bir marta tepadi. Tepadigan futbolchi qolmasa, jamoa avtomatik mag'lub.
 */
function simulateShootout(sides, s) {
  const kicks = [];
  const score = [0, 0];
  const saves = [0, 0];
  const cursor = [0, 0];
  let forfeitSide = null;

  const shoot = (side, idx) => {
    const shooter = sides[side].kickers[idx];
    const keeper = sides[1 - side].gk;
    const chance = saveChance(effRating(keeper), effRating(shooter), s);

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

  // Navbatdagi futbolchi; yo'q bo'lsa jamoa mag'lub
  const turn = (side) => {
    if (cursor[side] >= sides[side].kickers.length) {
      forfeitSide = side;
      return false;
    }
    shoot(side, cursor[side]++);
    return true;
  };

  for (let i = 0; i < s.regularKicks && forfeitSide === null; i++) {
    if (!turn(0)) break;
    if (!turn(1)) break;
  }

  while (forfeitSide === null && score[0] === score[1]) {
    if (!turn(0)) break;
    if (!turn(1)) break;
  }

  const winnerSide = forfeitSide !== null ? 1 - forfeitSide : score[0] > score[1] ? 0 : 1;
  return { kicks, score, saves, winnerSide, forfeit: forfeitSide !== null };
}

/* ---------- Tomon ma'lumoti ---------- */
const playerSnap = (p) => ({
  name: p.name, code: p.code, position: p.position, rating: p.rating, mood: p.mood || 'Normal', photoUrl: p.photoUrl,
  outOfPosition: !!p.outOfPosition,
});

async function buildSide(userId, session) {
  const user = await q(User.findById(userId), session).lean();
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  if (!lineupIsValid(user.lineup)) {
    throw new AppError(400, `Match uchun asosiy tarkibda kamida ${MIN_LINEUP} ta o'yinchi va darvozabon o'rni bo'lishi kerak`);
  }

  const owned = await q(
    OwnedPlayer.find({ _id: { $in: user.lineup.map((l) => l.owned) }, owner: userId }).populate('player'),
    session
  ).lean();
  // Kuchaytirgich reytingi qo'shilgan holda (penalti hisobi uchun)
  const byId = new Map(owned.filter((o) => o.player).map((o) => [String(o._id), { ...o.player, rating: o.player.rating + (o.ratingBonus || 0) }]));
  const formation = user.formation || '4-3-3';
  const entries = user.lineup.map((l) => {
    const p = byId.get(String(l.owned));
    if (!p) return { slot: l.slot, player: null };
    // Pozitsiyasi o'ringa mos kelmasa, match reytingi −2 (pozitsiya cheklovi yo'q)
    const outOfPosition = isOutOfPosition(p.position, formation, l.slot);
    const penalty = outOfPosition ? OUT_OF_POSITION_PENALTY : 0;
    return { slot: l.slot, player: { ...p, rating: Math.max(0, p.rating - penalty), outOfPosition } };
  });
  if (entries.some((e) => !e.player)) throw new AppError(400, "Lineupda sizga tegishli bo'lmagan o'yinchi bor");

  const gkIdx = entries.findIndex((e) => e.slot === 0);
  if (gkIdx === -1) throw new AppError(400, "Darvozabon (GK) o'rni to'ldirilmagan");

  const order = penaltyOrder(formation, entries.map((e) => e.slot));
  return {
    user: user._id,
    username: user.username,
    firstName: user.firstName,
    clubName: user.club?.name || 'Klub',
    kickers: order.map((i) => playerSnap(entries[i].player)),
    gk: playerSnap(entries[gkIdx].player),
  };
}

async function isBusy(userId, session) {
  return !!(await q(PenaltyMatch.exists({ userIds: userId, endAt: { $gt: new Date() } }), session));
}

async function bumpStats(userId, result, rankingPoints, session) {
  const inc = { 'matchStats.played': 1, points: rankingPoints, matchPoints: rankingPoints };
  if (result === 'win') inc['matchStats.wins'] = 1;
  else inc['matchStats.losses'] = 1;
  await User.updateOne({ _id: userId }, { $inc: inc }, { session });
}

/* ---------- Tayyorgarlik (lobby) ---------- */
/**
 * Match boshlanadi: ikkalasi Tayyorman bosgan bo'lsa yoki tayyorgarlik vaqti tugasa.
 * Natija shu paytda hisoblanadi va bitta tranzaksiyada saqlanadi (ikki marta yozilmaydi).
 */
async function maybeStart(matchId) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const m = await PenaltyMatch.findById(matchId).session(session).lean();
      if (!m || m.status !== 'lobby') return;

      const allReady = m.ready.length === 2 && m.ready.every(Boolean);
      if (!allReady && Date.now() < new Date(m.lobbyEndsAt).getTime()) return;

      const s = await getSettings();
      const sim = simulateShootout(m.sides, s);
      const startAt = new Date(Date.now() + s.countdownMs);
      const endAt = new Date(startAt.getTime() + sim.kicks.length * s.kickDurationMs);
      const sides = m.sides.map((side, i) => ({ ...side, goals: sim.score[i], saves: sim.saves[i] }));

      const res = await PenaltyMatch.updateOne(
        { _id: matchId, status: 'lobby' },
        {
          $set: {
            status: 'live',
            sides,
            kicks: sim.kicks,
            winnerSide: sim.winnerSide,
            forfeit: sim.forfeit,
            startAt,
            endAt,
            kickDurationMs: s.kickDurationMs,
          },
        },
        { session }
      );
      if (!res.modifiedCount) return;

      await bumpStats(m.sides[sim.winnerSide].user, 'win', s.winRankingPoints, session);
      await bumpStats(m.sides[1 - sim.winnerSide].user, 'loss', s.lossRankingPoints, session);
    });
  } finally {
    await session.endSession();
  }
}

async function startDueLobbies(userId) {
  const lobbies = await PenaltyMatch.find({ userIds: userId, status: 'lobby' }).select('_id').lean();
  for (const l of lobbies) await maybeStart(l._id);
}

// Tayyorman: ikkala tomon ham tayyor bo'lsa, match darhol boshlanadi
async function setReady(userId, matchId) {
  const m = await PenaltyMatch.findById(matchId).select('userIds status').lean();
  if (!m || !m.userIds.some((id) => String(id) === String(userId))) throw new AppError(404, 'Match topilmadi');
  if (m.status !== 'lobby') throw new AppError(400, 'Tayyorgarlik bosqichi tugagan');

  const idx = m.userIds.findIndex((id) => String(id) === String(userId));
  await PenaltyMatch.updateOne({ _id: matchId, status: 'lobby' }, { $set: { [`ready.${idx}`]: true } });
  await maybeStart(matchId);
  return matchView(userId, matchId);
}

/**
 * Zarba tartibini o'zgartirish (faqat tayyorgarlikda). GK (oxirgi o'rin) ko'chmaydi.
 * O'zgarishdan keyin ikkala tomonning tayyorligi qayta so'raladi.
 */
async function reorderKickers(userId, matchId, from, to) {
  const m = await PenaltyMatch.findById(matchId).select('userIds status sides').lean();
  if (!m || !m.userIds.some((id) => String(id) === String(userId))) throw new AppError(404, 'Match topilmadi');
  if (m.status !== 'lobby') throw new AppError(400, "Tartibni faqat tayyorgarlik paytida o'zgartirish mumkin");

  const side = m.userIds.findIndex((id) => String(id) === String(userId));
  const kickers = m.sides[side].kickers.map((k) => k);
  const last = kickers.length - 2; // GK dan oldingi oxirgi o'rin
  const ok = (x) => Number.isInteger(x) && x >= 0 && x <= last;
  if (!ok(from) || !ok(to)) throw new AppError(400, "Bu futbolchini ko'chirib bo'lmaydi (darvozabon oxirida qoladi)");
  if (from === to) return matchView(userId, matchId);

  [kickers[from], kickers[to]] = [kickers[to], kickers[from]];
  await PenaltyMatch.updateOne(
    { _id: matchId, status: 'lobby' },
    { $set: { [`sides.${side}.kickers`]: kickers, ready: [false, false] } }
  );
  return matchView(userId, matchId);
}

// Har bir penalti juftligi: kim kimga qarshi (tahlil uchun, foizsiz)
function buildPairings(sides, s) {
  const out = [];
  for (let i = 0; i < s.regularKicks; i++) {
    for (const side of [0, 1]) {
      const sh = sides[side].kickers[i];
      if (!sh) continue;
      const gk = sides[1 - side].gk;
      out.push({
        n: i * 2 + side + 1,
        shooter: sh.name,
        shooterRating: effRating(sh),
        gk: gk.name,
        gkRating: effRating(gk),
      });
    }
  }
  return out;
}

/* ---------- Ko'rinish ---------- */
const countGoals = (kicks, side) => kicks.filter((k) => k.side === side && k.result === 'goal').length;
const countSaves = (kicks, side) => kicks.filter((k) => k.side !== side && k.result === 'saved').length;

// Natijalar vaqt bo'yicha ochiladi: klient oldindan natijani ko'ra olmaydi
async function matchView(userId, matchId) {
  let m = await PenaltyMatch.findById(matchId).lean();
  if (!m || !m.userIds.some((id) => String(id) === String(userId))) throw new AppError(404, 'Match topilmadi');
  await maybeStart(matchId);
  m = await PenaltyMatch.findById(matchId).lean();

  const s = await getSettings();
  const now = Date.now();
  const lobby = m.status === 'lobby';
  const total = m.kicks.length;
  const finished = !lobby && now >= m.endAt.getTime();
  const revealed = lobby
    ? 0
    : finished
      ? total
      : Math.max(0, Math.min(total, Math.floor((now - m.startAt.getTime()) / m.kickDurationMs) + 1));
  const kicks = m.kicks.slice(0, revealed);

  return {
    id: String(m._id),
    serverTime: now,
    status: lobby ? 'lobby' : 'live',
    lobbyEndsAt: m.lobbyEndsAt || null,
    ready: m.ready && m.ready.length === 2 ? m.ready : [false, false],
    myIndex: m.userIds.findIndex((id) => String(id) === String(userId)),
    startAt: m.startAt,
    endAt: m.endAt,
    kickDurationMs: m.kickDurationMs,
    totalKicks: total,
    animationsEnabled: s.animationsEnabled,
    finished,
    forfeit: finished ? !!m.forfeit : false,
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
    pairings: buildPairings(m.sides, s),
    winnerSide: finished ? m.winnerSide : null,
    playedAt: m.playedAt,
  };
}

/* ---------- Navbat va match tuzish ---------- */
// Match faqat tarkiblarni yig'adi (natija hali hisoblanmaydi)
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
      if (!mine) throw ABORT;
      if ((await isBusy(opponent.userId, session)) || (await isBusy(userId, session))) throw ABORT;

      const s = await getSettings();
      const a = await buildSide(userId, session);
      const b = await buildSide(opponent.userId, session);

      const lobbyEndsAt = new Date(Date.now() + s.lobbyMs);
      const startAt = new Date(lobbyEndsAt.getTime() + s.countdownMs);
      // Oldindan (eng ko'p) tugash vaqti: busy tekshiruvi uchun
      const endAt = new Date(startAt.getTime() + 2 * (MIN_LINEUP + 5) * s.kickDurationMs);

      const sides = [a, b].map((side) => ({
        user: side.user,
        username: side.username,
        firstName: side.firstName,
        clubName: side.clubName,
        kickers: side.kickers,
        gk: side.gk,
        goals: 0,
        saves: 0,
      }));

      const [match] = await PenaltyMatch.create(
        [{
          sides,
          kicks: [],
          userIds: [a.user, b.user],
          winnerSide: null,
          status: 'lobby',
          lobbyEndsAt,
          ready: [false, false],
          startAt,
          endAt,
          kickDurationMs: s.kickDurationMs,
          playedAt: new Date(),
        }],
        { session }
      );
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
  await startDueLobbies(userId);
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

async function activeMatch(userId) {
  await startDueLobbies(userId);
  const m = await PenaltyMatch.findOne({
    userIds: userId,
    endAt: { $gt: new Date() },
  }).sort({ playedAt: -1 }).select('_id').lean();
  return m ? { status: 'active', matchId: String(m._id) } : { status: 'none' };
}

async function summary(userId) {
  const user = await User.findById(userId).select('matchStats').lean();
  const list = await PenaltyMatch.find({ userIds: userId, status: 'live' })
    .sort({ playedAt: -1 }).limit(30).lean();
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
  joinQueue, leaveQueue, queueStatus, activeMatch, matchView, setReady, reorderKickers, summary, tryMatch,
};
