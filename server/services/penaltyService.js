const crypto = require('crypto');
const { notifyUsers } = require('../realtime/emitter');
const mongoose = require('mongoose');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const Settings = require('../models/Settings');
const MatchQueue = require('../models/MatchQueue');
const Friendship = require('../models/Friendship');
const PenaltyChallenge = require('../models/PenaltyChallenge');
const { isOnline } = require('./friendService');
const { mediaUrl } = require('./mediaService');
const PenaltyMatch = require('../models/PenaltyMatch');
const ratingService = require('./ratingService');
const { AppError } = require('../errors');
const { penaltyOrder, isOutOfPosition, positionPenalty, positionCodes } = require('./formationLayout');
const { computePositionRatings, familiarityFor } = require('../utils/efhubEngine');
const { lineupIsValid, MIN_LINEUP } = require('./clubService');

const ABORT = Symbol('abort');
// Asosiy penaltilardan keyin tenglik davom etsa, qo'shimcha raundlar soni (har tomon). Oshsa — qur'a.
// Ikkala futbolchi ham javob bermasa match cheksiz cho'zilib ketmasligi uchun.
const MAX_EXTRA_ROUNDS = 10;
const isDupKey = (err) => err && (err.code === 11000 || /E11000/.test(err.message || ''));

// Holat (mood) reytingga ta'siri: Great +2 … Terrible −2
const MOOD_BONUS = { Great: 2, Good: 1, Normal: 0, Poor: -1, Terrible: -2 };
const effRating = (p) => (p.rating || 0) + (MOOD_BONUS[p.mood] || 0);
const q = (query, session) => (session ? query.session(session) : query);

// Zarba yo'nalishini tanlash vaqti (ms). Tanlanmasa zarba qiyshiq ketadi.
const SHOT_CHOICE_MS = 15000;
const DIR_OF = { left: -1, center: 0, right: 1 };
const DIR_TEXT = { left: 'chap', center: "o'rta", right: "o'ng" };

/* ---------- Sozlamalar (admin paneldan) ---------- */
const DEFAULTS = {
  base: 50, // SAVE CHANCE = base + FARQ × multiplier
  multiplier: 2,
  minSave: 10,
  maxSave: 90,
  missChance: 5, // zarba ramkadan tashqariga ketish ehtimoli (%)
  regularKicks: 5, // har bir jamoaning asosiy penaltilari
  kickDurationMs: 5500, // zarbalar orasidagi pauza (animatsiya uchun)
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
 * Bitta zarba natijasi. dir — futbolchi tanlagan yo'nalish (-1/0/1), yoki null (vaqt tugadi → qiyshiq).
 * Qaytarish ehtimoli eski foizli tizimda hisoblanadi; yo'nalish faqat animatsiya uchun.
 */
function shootResult(shooter, keeper, dir, s) {
  const chance = saveChance(effRating(keeper), effRating(shooter), s);
  const timeout = dir === null;
  const missed = timeout || roll() < s.missChance; // qiyshiq ketish (5% standart)
  const saved = !missed && roll() < chance;
  const result = missed ? 'missed' : saved ? 'saved' : 'goal';

  const shotDir = timeout ? crypto.randomInt(3) - 1 : dir;
  let gkDir;
  if (saved) gkDir = shotDir;
  else if (result === 'goal') gkDir = shotDir === 0 ? (crypto.randomInt(2) ? 1 : -1) : -shotDir;
  else gkDir = crypto.randomInt(3) - 1;

  return { result, dir: shotDir, gkDir, high: result === 'missed', saveChance: Number(chance.toFixed(2)) };
}

const countGoals = (kicks, side) => kicks.filter((k) => k.side === side && k.result === 'goal').length;
const countSaves = (kicks, side) => kicks.filter((k) => k.side !== side && k.result === 'saved').length;

// Keyingi zarba kimniki. Tepadigan futbolchi umuman bo'lmasa — forfeit; qo'shimcha penaltilarda tartib aylanadi.
function nextTurn(kicks, sides) {
  const side = kicks.length % 2; // tomonlar navbat bilan: 0, 1, 0, 1 …
  const taken = kicks.filter((k) => k.side === side).length;
  const pool = sides[side].kickers.length;
  if (!pool) return { forfeit: true, winnerSide: 1 - side };
  // Hamma futbolchi zarba berib bo'lgach (qo'shimcha penaltilar) tartib boshidan takrorlanadi
  return { side, shooter: taken % pool };
}

// G'olib: asosiy penaltilar tugagach (juft sonli zarbadan keyin) gollar teng bo'lmasa
function decideWinner(kicks, s) {
  const n = kicks.length;
  if (n < 2 * s.regularKicks || n % 2 !== 0) return null;
  const g0 = countGoals(kicks, 0);
  const g1 = countGoals(kicks, 1);
  if (g0 === g1) return null;
  return g0 > g1 ? 0 : 1;
}

/* ---------- Tomon ma'lumoti ---------- */
const playerSnap = (p) => ({
  name: p.name, code: p.code, position: p.position, rating: p.rating, mood: p.mood || 'Normal', photoUrl: mediaUrl('player', p._id, p.photoUrl),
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
  // Kuchaytirgich reytingi qo'shilgan holda
  const byId = new Map(owned.filter((o) => o.player).map((o) => [String(o._id), { ...o.player, ratingBonus: o.ratingBonus || 0, rating: o.player.rating + (o.ratingBonus || 0) }]));

  const formation = user.formation || '4-3-3';
  const slotCodes = positionCodes(formation);
  const entries = user.lineup.map((l) => {
    const p = byId.get(String(l.owned));
    if (!p) return { slot: l.slot, player: null };
    const slotCode = slotCodes[l.slot] || p.position;
    const fam = familiarityFor(p, slotCode);
    const outOfPosition = isOutOfPosition(p.position, formation, l.slot, null, p.additionalPositions);
    const penalty = positionPenalty(p.position, formation, l.slot, null, p.additionalPositions);
    let slotRating = Math.max(0, p.rating - penalty);
    if (fam === 'high' || fam === 'low') {
      const pr = computePositionRatings({ ...p, rating: p.rating - (p.ratingBonus || 0) }, p.ratingBonus || 0);
      slotRating = pr[slotCode] ?? slotRating;
    }
    return { slot: l.slot, player: { ...p, rating: slotRating, outOfPosition } };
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
  return !!(await q(
    PenaltyMatch.exists({ userIds: userId, $or: [{ active: true }, { endAt: { $gt: new Date() } }] }),
    session
  ));
}

// Reytingga yozish: limit (0 = cheksiz) to'lmagan bo'lsa, o'yin ball va statistikaga kiradi.
// Limit to'lgan bo'lsa hech narsa yozilmaydi (o'yin tarixda qoladi, lekin reytingga kirmaydi).
async function bumpStats(userId, result, rankingPoints, session, limit) {
  const filter = { _id: userId };
  if (limit > 0) filter.rankedMatchCount = { $not: { $gte: limit } };
  const inc = { 'matchStats.played': 1, points: rankingPoints, matchPoints: rankingPoints, rankedMatchCount: 1 };
  if (result === 'win') inc['matchStats.wins'] = 1;
  else inc['matchStats.losses'] = 1;
  await User.updateOne(filter, { $inc: inc }, { session });
}

/* ---------- Tayyorgarlik (lobby) ---------- */
/**
 * Match boshlanadi: ikkalasi Tayyorman bosgan bo'lsa yoki tayyorgarlik vaqti tugasa.
 * Zarbalar endi oldindan hisoblanmaydi — ular advance() orqali navbatma-navbat ochiladi.
 */
async function maybeStart(matchId) {
  const m = await PenaltyMatch.findById(matchId).lean();
  if (!m || m.status !== 'lobby') return;

  const allReady = m.ready.length === 2 && m.ready.every(Boolean);
  if (!allReady && Date.now() < new Date(m.lobbyEndsAt).getTime()) return;

  const s = await getSettings();
  const startAt = new Date(Date.now() + s.countdownMs);
  await PenaltyMatch.updateOne(
    { _id: matchId, status: 'lobby' },
    {
      $set: {
        status: 'live',
        startAt,
        kickDurationMs: s.kickDurationMs,
        endAt: new Date(startAt.getTime() + SHOT_CHOICE_MS + s.kickDurationMs),
      },
    }
  );
}

// Foydalanuvchining tugallanmagan matchlarini vaqt bo'yicha oldinga siljitadi (lobby boshlash, vaqti o'tgan zarbalar, yakun).
// Server o'chib turgan paytda to'xtab qolgan matchlar shu orqali (va sweepMatches orqali) yopiladi.
async function startDueLobbies(userId) {
  const open = await PenaltyMatch.find({
    userIds: userId,
    decided: { $ne: true },
    winnerSide: null,
    playedAt: { $gt: new Date(Date.now() - 24 * 3600 * 1000) },
  }).select('_id').lean();
  for (const m of open) await advance(m._id);
}

// Tayyorman: ikkala tomon ham tayyor bo'lsa, match darhol boshlanadi
async function setReady(userId, matchId) {
  const m = await PenaltyMatch.findById(matchId).select('userIds status').lean();
  if (!m || !m.userIds.some((id) => String(id) === String(userId))) throw new AppError(404, 'Match topilmadi');
  if (m.status !== 'lobby') throw new AppError(400, 'Tayyorgarlik bosqichi tugagan');

  const idx = m.userIds.findIndex((id) => String(id) === String(userId));
  await PenaltyMatch.updateOne({ _id: matchId, status: 'lobby' }, { $set: { [`ready.${idx}`]: true } });
  await maybeStart(matchId);
  await notifyMatch(matchId);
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

/* ---------- Navbat va match tuzish ---------- */
// Ikki o'yinchi o'rtasida penalti matchi yaratadi (lobby). Chaqiruvchi band emasligini tekshiradi.
async function createMatch(session, aId, bId, opts = {}) {
  const s = await getSettings();
  const a = await buildSide(aId, session);
  const b = await buildSide(bId, session);

  const lobbyEndsAt = new Date(Date.now() + s.lobbyMs);
  const startAt = new Date(lobbyEndsAt.getTime() + s.countdownMs);
  // Vaqtinchalik tugash vaqti (band bo'lishni tekshirish uchun); boshlanganda yangilanadi
  const endAt = new Date(startAt.getTime() + SHOT_CHOICE_MS + s.kickDurationMs);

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
      active: true, // partial unique indeks: bir foydalanuvchi bir vaqtda faqat bitta faol matchda
      userIds: [a.user, b.user],
      winnerSide: null,
      decided: false,
      pending: null,
      status: 'lobby',
      lobbyEndsAt,
      ready: [false, false],
      startAt,
      endAt,
      kickDurationMs: s.kickDurationMs,
      playedAt: new Date(),
      rated: opts.rated !== false,
    }],
    { session }
  );
  return match._id;
}

// Navbatdan raqib topadi. Topilsa match yaratadi, topilmasa null.
async function tryMatch(userId) {
  const session = await mongoose.startSession();
  let matchId = null;
  let staleOpponent = null;
  try {
    await session.withTransaction(async () => {
      matchId = null;
      staleOpponent = null;

      const opponent = await MatchQueue.findOneAndDelete(
        { userId: { $ne: userId } },
        { sort: { createdAt: 1 }, session }
      );
      if (!opponent) return;

      const mine = await MatchQueue.findOneAndDelete({ userId }, { session });
      if (!mine) throw ABORT;
      if (await isBusy(opponent.userId, session)) {
        staleOpponent = opponent.userId; // boshqa matchda band — navbatda qolib, boshqalarni to'sib qo'ymasin
        throw ABORT;
      }
      if (await isBusy(userId, session)) throw ABORT;

      matchId = await createMatch(session, userId, opponent.userId);
    });
  } catch (err) {
    if (err === ABORT || isDupKey(err)) {
      if (staleOpponent) await MatchQueue.deleteOne({ userId: staleOpponent }).catch(() => {});
      return null;
    }
    throw err;
  } finally {
    await session.endSession();
  }
  if (matchId) await notifyMatch(matchId);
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
    $or: [{ active: true }, { endAt: { $gt: new Date() } }],
  }).sort({ playedAt: -1 }).select('_id').lean();
  return m ? { status: 'active', matchId: String(m._id) } : { status: 'none' };
}


/* ---------- Onlayn holat va do'stlarga penalti taklifi ---------- */
const CHALLENGE_TTL_MS = 60000; // taklif 60 soniya davom etadi

// Hozir penalti o'ynayotganlar va qidirayotganlar soni
async function onlineStats() {
  const liveMatches = await PenaltyMatch.countDocuments({ endAt: { $gt: new Date() }, winnerSide: null });
  const searching = await MatchQueue.countDocuments({});
  // Online: oxirgi 2 daqiqada so'rov yuborgan foydalanuvchilar (lastSeenAt)
  const online = await User.countDocuments({ lastSeenAt: { $gt: new Date(Date.now() - 2 * 60 * 1000) } });
  return { online, playing: liveMatches * 2, searching };
}

async function expireChallenges() {
  await PenaltyChallenge.updateMany(
    { status: 'pending', expiresAt: { $lte: new Date() } },
    { $set: { status: 'expired' } }
  );
}

async function sendChallenge(userId, targetId) {
  if (String(userId) === String(targetId)) throw new AppError(400, "O'zingizni taklif qila olmaysiz");
  const friends = await Friendship.exists({
    status: 'accepted',
    $or: [{ requester: userId, addressee: targetId }, { requester: targetId, addressee: userId }],
  });
  if (!friends) throw new AppError(403, "Faqat do'stlaringizni penaltiga taklif qilishingiz mumkin");

  const target = await User.findById(targetId).select('lastSeenAt').lean();
  if (!target) throw new AppError(404, 'Foydalanuvchi topilmadi');
  if (!isOnline(target)) throw new AppError(409, "Do'stingiz hozir onlayn emas");
  if (await isBusy(targetId)) throw new AppError(409, "Do'stingiz hozir penalti o'ynayapti");
  if (await isBusy(userId)) throw new AppError(409, 'Sizda hozir faol penalti match bor');
  if (await MatchQueue.exists({ userId })) throw new AppError(409, "Avval raqib qidirishni bekor qiling");

  await expireChallenges();
  const dup = await PenaltyChallenge.exists({
    status: 'pending',
    $or: [{ from: userId, to: targetId }, { from: targetId, to: userId }],
  });
  if (dup) throw new AppError(409, 'Taklif allaqachon yuborilgan');

  try {
    const ch = await PenaltyChallenge.create({
      from: userId,
      to: targetId,
      pairKey: [String(userId), String(targetId)].sort().join(':'), // juftlik uchun bitta pending (unique indeks)
      status: 'pending',
      expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
    });
    return { id: String(ch._id) };
  } catch (err) {
    if (isDupKey(err)) throw new AppError(409, 'Taklif allaqachon yuborilgan');
    throw err;
  }
}

// Kiruvchi (pending) va chiquvchi takliflar. Qabul qilingan chiquvchi taklif bir marta qaytariladi (matchId bilan).
async function listChallenges(userId) {
  await expireChallenges();
  const [incoming, outgoing] = await Promise.all([
    PenaltyChallenge.find({ to: userId, status: 'pending' }).populate('from', 'username firstName club.name').lean(),
    PenaltyChallenge.find({ from: userId, status: { $in: ['pending', 'accepted'] } })
      .populate('to', 'username firstName club.name').lean(),
  ]);

  const nameOf = (u) => u?.club?.name || u?.firstName || '—';
  const outList = outgoing.map((c) => ({
    id: String(c._id),
    status: c.status,
    toName: nameOf(c.to),
    matchId: c.matchId ? String(c.matchId) : null,
    expiresAt: c.expiresAt,
  }));

  // Qabul qilingan takliflar — chiquvchi tomonga bir marta yetkaziladi
  // Atomik: parallel so'rovlarda har bir qabul qilingan taklif faqat bittasiga yetkaziladi
  const accepted = [];
  for (const c of outList.filter((x) => x.status === 'accepted')) {
    const claimed = await PenaltyChallenge.findOneAndUpdate(
      { _id: c.id, status: 'accepted' },
      { $set: { status: 'done' } }
    ).select('_id').lean();
    if (claimed) accepted.push(c);
  }

  return {
    incoming: incoming.map((c) => ({ id: String(c._id), fromName: nameOf(c.from), expiresAt: c.expiresAt })),
    outgoing: outList.filter((c) => c.status === 'pending'),
    accepted: accepted.map((c) => ({ id: c.id, matchId: c.matchId })),
  };
}

// Qabul qilish: match darhol yaratiladi (ikkala tomon ham lobbyga o'tadi)
async function acceptChallenge(userId, challengeId) {
  const ch = await PenaltyChallenge.findById(challengeId).lean();
  if (!ch || String(ch.to) !== String(userId)) throw new AppError(404, 'Taklif topilmadi');
  if (ch.status !== 'pending' || new Date(ch.expiresAt).getTime() < Date.now()) {
    throw new AppError(409, 'Taklif muddati tugagan');
  }
  if (await isBusy(userId)) throw new AppError(409, 'Sizda hozir faol penalti match bor');
  if (await isBusy(ch.from)) throw new AppError(409, "Taklif yuborgan do'stingiz hozir boshqa matchda");

  const session = await mongoose.startSession();
  let matchId = null;
  try {
    await session.withTransaction(async () => {
      matchId = null;
      // Atomik: faqat pending va muddati o'tmagan taklif bir marta qabul qilinadi
      const moved = await PenaltyChallenge.updateOne(
        { _id: challengeId, to: userId, status: 'pending', expiresAt: { $gt: new Date() } },
        { $set: { status: 'accepted' } },
        { session }
      );
      if (!moved.modifiedCount) throw new AppError(409, 'Taklif allaqachon javob olgan yoki muddati tugagan');

      if ((await isBusy(userId, session)) || (await isBusy(ch.from, session))) {
        throw new AppError(409, 'Siz yoki do\'stingiz hozir boshqa matchda');
      }
      // Ikkala tomon navbatdan chiqariladi
      await MatchQueue.deleteMany({ userId: { $in: [ch.from, userId] } }, { session });
      // Do'st bilan o'yin — reytingga kirmaydi
      matchId = await createMatch(session, ch.from, userId, { rated: false });
      await PenaltyChallenge.updateOne({ _id: challengeId }, { $set: { matchId } }, { session });
    });
  } catch (err) {
    if (isDupKey(err)) throw new AppError(409, 'Siz yoki do\'stingiz hozir boshqa matchda');
    throw err;
  } finally {
    await session.endSession();
  }
  await notifyMatch(matchId);
  return { matchId: String(matchId) };
}

// Rad etish (kiruvchi) yoki bekor qilish (chiquvchi)
async function declineChallenge(userId, challengeId) {
  const ch = await PenaltyChallenge.findById(challengeId).lean();
  if (!ch) throw new AppError(404, 'Taklif topilmadi');
  const mine = String(ch.from) === String(userId) || String(ch.to) === String(userId);
  if (!mine) throw new AppError(403, "Ruxsat yo'q");
  await PenaltyChallenge.updateOne({ _id: challengeId, status: 'pending' }, { $set: { status: 'declined' } });
  return { declined: true };
}

/* ---------- Navbat boshqaruvi: zarbalar va natija ---------- */

// Yangi zarbani ochish: oldingi zarbadan keyin pauza, keyin tanlash oynasi (SHOT_CHOICE_MS)
async function openKick(m, turn, s) {
  const last = m.kicks.length ? new Date(m.kicks[m.kicks.length - 1].at).getTime() : null;
  const openAt = last !== null ? last + m.kickDurationMs : new Date(m.startAt).getTime();
  const deadline = openAt + SHOT_CHOICE_MS;
  const pending = {
    n: m.kicks.length + 1,
    side: turn.side,
    shooter: turn.shooter,
    openAt: new Date(openAt),
    deadline: new Date(deadline),
  };
  await PenaltyMatch.updateOne(
    { _id: m._id, status: 'live', decided: { $ne: true }, pending: null },
    { $set: { pending, endAt: new Date(deadline + m.kickDurationMs) } }
  );
}

// Kutilayotgan zarbani hal qilish. choice — 'left'|'center'|'right' yoki null (vaqt tugadi).
// Bir martalik: pending.n mos kelmasa, boshqa so'rov allaqachon hal qilgan.
async function resolveKick(m, choice, s) {
  const p = m.pending;
  const now = Date.now();
  const timely = choice !== null && now >= new Date(p.openAt).getTime() && now < new Date(p.deadline).getTime();
  const dir = timely ? DIR_OF[choice] : null;

  const shooter = m.sides[p.side].kickers[p.shooter];
  const keeper = m.sides[1 - p.side].gk;
  const shot = shootResult(shooter, keeper, dir, s);

  const kick = {
    n: p.n,
    side: p.side,
    shooter: p.shooter,
    shooterName: shooter.name,
    gkName: keeper.name,
    result: shot.result,
    dir: shot.dir,
    gkDir: shot.gkDir,
    high: shot.high,
    saveChance: shot.saveChance,
    choice: timely ? choice : null,
    at: new Date(now),
  };
  const res = await PenaltyMatch.updateOne(
    { _id: m._id, status: 'live', decided: { $ne: true }, 'pending.n': p.n },
    { $push: { kicks: kick }, $set: { pending: null } }
  );
  return res.modifiedCount === 1;
}

// Natijani yakunlash (bir marta): g'olib, statistika
async function finishMatch(m, winnerSide, forfeit, s) {
  const session = await mongoose.startSession();
  const limit = await ratingService.getLimit();
  const rated = m.rated !== false;
  try {
    await session.withTransaction(async () => {
      const res = await PenaltyMatch.updateOne(
        { _id: m._id, status: 'live', decided: { $ne: true } },
        { $set: { decided: true, active: false, winnerSide, forfeit, pending: null, endAt: new Date() } },
        { session }
      );
      if (!res.modifiedCount) return;
      // Reyting endi Online Matchga bog'langan; penalti reyting ballariga ta'sir qilmaydi
    });
  } finally {
    await session.endSession();
  }
  await notifyMatch(m._id);
}

/**
 * Matchni vaqt bo'yicha oldinga siljitadi: tanlash vaqti tugagan zarbalarni qiyshiq deb hal qiladi,
 * keyingi zarbani ochadi yoki g'olibni aniqlaydi. Har qanday so'rov (view/shot) chaqiradi.
 */
async function advance(matchId) {
  const head = await PenaltyMatch.findById(matchId).select('status').lean();
  if (!head) return;
  if (head.status === 'lobby') return maybeStart(matchId);

  for (let guard = 0; guard < 100; guard++) {
    const m = await PenaltyMatch.findById(matchId).lean();
    // winnerSide allaqachon bor eski (oldindan hisoblangan) matchlar qayta ishlanmaydi
    if (!m || m.status !== 'live' || m.decided || m.winnerSide != null) return;
    const s = await getSettings();

    if (m.pending) {
      if (Date.now() < new Date(m.pending.deadline).getTime()) return;
      await resolveKick(m, null, s); // vaqt tugadi: zarba qiyshiq
      continue;
    }

    let winner = decideWinner(m.kicks, s);
    // Qo'shimcha raundlar chegarasi: hamon durang bo'lsa — qur'a (match cheksiz cho'zilmasin)
    if (winner === null && m.kicks.length >= 2 * (s.regularKicks + MAX_EXTRA_ROUNDS)) winner = crypto.randomInt(2);
    if (winner !== null) return finishMatch(m, winner, false, s);

    const turn = nextTurn(m.kicks, m.sides);
    if (turn.forfeit) return finishMatch(m, turn.winnerSide, true, s);

    return openKick(m, turn, s);
  }
}

/**
 * Futbolchi zarba yo'nalishini tanlaydi (faqat o'z navbatida, tanlash oynasi ichida).
 * Natija eski foizli tizim bilan hisoblanadi.
 */
async function chooseDirection(userId, matchId, choice) {
  if (!Object.prototype.hasOwnProperty.call(DIR_OF, choice)) throw new AppError(400, "Yo'nalish noto'g'ri");
  await advance(matchId);

  const m = await PenaltyMatch.findById(matchId).lean();
  if (!m || !m.userIds.some((id) => String(id) === String(userId))) throw new AppError(404, 'Match topilmadi');
  if (m.status !== 'live' || m.decided || !m.pending) throw new AppError(409, 'Hozir zarba tanlash vaqti emas');

  const side = m.userIds.findIndex((id) => String(id) === String(userId));
  if (side !== m.pending.side) throw new AppError(403, 'Hozir raqibning zarbasi');

  const now = Date.now();
  if (now < new Date(m.pending.openAt).getTime()) throw new AppError(409, 'Zarba hali boshlanmagan');
  if (now >= new Date(m.pending.deadline).getTime()) throw new AppError(409, 'Vaqt tugadi, zarba qiyshiq ketdi');

  const s = await getSettings();
  // Atomik: shu zarba allaqachon hisoblangan bo'lsa (parallel so'rov / vaqt tugashi) ikkinchi marta hisoblanmaydi
  if (!(await resolveKick(m, choice, s))) throw new AppError(409, 'Bu zarba allaqachon hisoblangan');
  await advance(matchId); // keyingi zarba yoki yakun
  await notifyMatch(matchId);
  return matchView(userId, matchId);
}

// Natijalar vaqt bo'yicha ochiladi: klient kelajakdagi zarbani ko'ra olmaydi
async function matchView(userId, matchId) {
  await advance(matchId);
  const m = await PenaltyMatch.findById(matchId).lean();
  if (!m || !m.userIds.some((id) => String(id) === String(userId))) throw new AppError(404, 'Match topilmadi');

  const s = await getSettings();
  const now = Date.now();
  const lobby = m.status === 'lobby';
  const kicks = m.kicks || [];
  const finished = !lobby && (!!m.decided || m.winnerSide != null);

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
    choiceMs: SHOT_CHOICE_MS,
    totalKicks: kicks.length,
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
    pending: !lobby && !finished && m.pending
      ? { n: m.pending.n, side: m.pending.side, shooter: m.pending.shooter, openAt: m.pending.openAt, deadline: m.pending.deadline }
      : null,
    pairings: buildPairings(m.sides, s),
    winnerSide: finished ? m.winnerSide : null,
    playedAt: m.playedAt,
  };
}

async function summary(userId) {
  const user = await User.findById(userId).select('matchStats').lean();
  const list = await PenaltyMatch.find({ userIds: userId, winnerSide: { $ne: null } })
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

/**
 * Fon tekshiruvi: hech kim so'rov yubormasa ham vaqti o'tgan lobbilar boshlanadi, tanlash vaqti tugagan
 * zarbalar hisoblanadi va matchlar yakunlanadi. Server qayta ishga tushgandan keyin ham matchlar shu orqali davom etadi.
 * Ko'p nusxada (replica) ishlasa ham xavfsiz: barcha o'zgarishlar atomik shartli yozuvlar.
 */
let sweeping = false;
async function sweepMatches() {
  if (sweeping) return 0;
  sweeping = true;
  try {
    const now = new Date();
    const due = await PenaltyMatch.find({
      active: true,
      decided: { $ne: true },
      $or: [
        { status: 'lobby', lobbyEndsAt: { $lte: now } },
        { status: 'live', pending: null },
        { status: 'live', 'pending.deadline': { $lte: now } },
      ],
    }).select('_id').limit(50).lean();
    for (const m of due) {
      try {
        await advance(m._id);
        await notifyMatch(m._id);
      } catch (err) {
        console.error('Match sweep xatosi:', m._id, err.message);
      }
    }
    return due.length;
  } finally {
    sweeping = false;
  }
}

// Clients get only the match id and status. Scores and shots are fetched through the
// authorized GET /api/match/:id endpoint, so nothing sensitive travels over the socket.
async function notifyMatch(matchId) {
  const m = await PenaltyMatch.findById(matchId).select('userIds status').lean();
  if (!m) return;
  notifyUsers(m.userIds, 'match:update', { matchId: String(matchId), status: m.status });
}

module.exports = {
  notifyMatch,
  getSettings, saveSettings, shootResult, saveChance,
  joinQueue, leaveQueue, queueStatus, activeMatch, matchView, setReady, reorderKickers, summary, tryMatch,
  advance, chooseDirection, sweepMatches, SHOT_CHOICE_MS,
  onlineStats, sendChallenge, listChallenges, acceptChallenge, declineChallenge,
};
