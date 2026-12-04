const MiniMatch = require('../models/MiniMatch');
const MiniQueue = require('../models/MiniMatchQueue');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const Friendship = require('../models/Friendship');
const Settings = require('../models/Settings');
const { AppError } = require('../errors');
const { notifyUser } = require('./notifyService');
const { runIdempotent } = require('./idempotency');
const { effectiveStats } = require('./playerStats');

const esc = (s = '') => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Telegram ichida ilovani ?mm=ID bilan ochadigan tugma (WEBAPP_URL https bo'lsa)
function matchButton(matchId) {
  const base = process.env.WEBAPP_URL || '';
  if (!/^https:\/\//.test(base)) return {};
  const url = `${base}${base.includes('?') ? '&' : '?'}mm=${matchId}`;
  return { reply_markup: { inline_keyboard: [[{ text: '⚽ Ilovada ochish', web_app: { url } }]] } };
}

async function nameOf(userId) {
  const User = require('../models/User');
  const u = await User.findById(userId).select('firstName username club').lean();
  return u?.club?.name || u?.firstName || 'Do‘stingiz';
}
const { simulate, defaultSettings, TACTICS } = require('./matchEngine');

const KEY = 'mini_match';
const BENCH_SIZE = 7;
const MAX_SUBS_PER_STOP = 3;

async function getSettings() {
  const d = await Settings.findOne({ key: KEY }).lean();
  return defaultSettings(d?.values || {});
}

async function saveSettings(body = {}) {
  const s = defaultSettings(body);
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

// Jamoa tarkibi: 11 ta boshlang'ich (lineup, slot tartibida) + zaxira (qolgan o'yinchilar)
async function buildSide(userId) {
  const user = await User.findById(userId).select('lineup club').lean();
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  const lineup = [...(user.lineup || [])].sort((a, b) => a.slot - b.slot);
  if (lineup.length !== 11) {
    throw new AppError(400, `Avval Game Plan bo'limida 11 ta o'yinchili tarkib tuzing (hozir ${lineup.length} ta)`);
  }
  const lineupIds = lineup.map((e) => e.owned);
  const [starterDocs, benchDocs] = await Promise.all([
    OwnedPlayer.find({ _id: { $in: lineupIds } }).populate('player').lean(),
    OwnedPlayer.find({ owner: userId, _id: { $nin: lineupIds } }).sort({ createdAt: -1 }).limit(BENCH_SIZE).populate('player').lean(),
  ]);
  const byId = new Map(starterDocs.map((o) => [String(o._id), o]));
  const toP = (o) => ({
    id: String(o._id),
    name: o.player?.name || '?',
    position: o.player?.position || 'CM',
    rating: (o.player?.rating || 0) + (o.ratingBonus || 0),
    stats: effectiveStats(o.player, o.ratingBonus || 0),
  });
  const starters = lineup.map((e) => {
    const o = byId.get(String(e.owned));
    if (!o) throw new AppError(400, "Tarkibda noma'lum o'yinchi bor, tarkibni qayta saqlang");
    return toP(o);
  });
  return {
    userId: String(userId),
    name: user.club?.name || 'Klub',
    players: [...starters, ...benchDocs.map(toP)],
    starters: starters.map((p) => p.id),
  };
}

function engineInput(doc, plan) {
  return {
    teams: doc.teams.map((t) => ({ name: t.name, players: t.players, starters: t.starters })),
    settings: doc.settings,
    seed: doc.seed,
    plan: plan || doc.plan,
  };
}

function summarize(r) {
  return { score: r.score, penaltyScore: r.penaltyScore, winner: r.winner, decidedBy: r.decidedBy, events: r.events };
}

function pauseFrom(r) {
  return { index: r.stoppage.index, minute: r.stoppage.minute, kind: r.stoppage.kind, events: r.events, score: r.score, teams: r.teams };
}

function sideOf(doc, userId) {
  if (String(doc.homeUser) === String(userId)) return 0;
  if (String(doc.awayUser) === String(userId)) return 1;
  return -1;
}

function view(doc, userId) {
  const side = sideOf(doc, userId);
  if (side < 0) throw new AppError(403, "Bu o'yin sizniki emas");
  return {
    id: String(doc._id),
    status: doc.status,
    mySide: side,
    ready: doc.ready,
    deadline: doc.deadline,
    teamNames: (doc.teams || []).map((t) => t.name),
    pause: doc.pause,
    result: doc.result,
    settings: doc.settings,
  };
}

// Do'st o'yin taklif qiladi. Tarkib qabul qilingan paytda olinadi.
async function createChallenge({ homeUserId, awayUserId }) {
  if (String(homeUserId) === String(awayUserId)) throw new AppError(400, "O'zingiz bilan o'ynab bo'lmaydi");
  if (!(await areFriends(homeUserId, awayUserId))) throw new AppError(403, "Faqat do'stingiz bilan o'ynash mumkin");
  const doc = await MiniMatch.create({ homeUser: homeUserId, awayUser: awayUserId, status: 'invited', ready: [false, false] });
  const from = await nameOf(homeUserId);
  notifyUser(awayUserId, `⚽ <b>${esc(from)}</b> sizni mini o‘yinga taklif qildi. Qabul qilish uchun ilovani oching.`, matchButton(String(doc._id)));
  return view(doc.toObject(), homeUserId);
}

// Matchni shu paytdagi tarkib bilan boshlash (invited doc'dan). Taklif va online qidiruv uchun umumiy.
async function beginMatch(doc) {
  const settings = await getSettings();
  const [home, away] = await Promise.all([buildSide(doc.homeUser), buildSide(doc.awayUser)]);
  const seed = Math.floor(Math.random() * 1e9) + 1;
  const plan = { subs: [], tactics: [] };
  // Boshlanish to'xtashida kutilmaydi: o'yin darhol boshlanadi, birinchi to'xtash — gol yoki yarim vaqt
  const r = simulate({ teams: [home, away], settings, seed, plan }, { stopAt: 1 });
  const set = r.paused
    ? { status: 'waiting', teams: [home, away], settings, seed, plan, pause: pauseFrom(r), deadline: deadlineFor(settings), ready: [false, false] }
    : { status: 'finished', teams: [home, away], settings, seed, plan, pause: null, result: summarize(r), deadline: null };
  const res = await MiniMatch.updateOne({ _id: doc._id, status: 'invited' }, { $set: set, $inc: { version: 1 } });
  if (!res.modifiedCount) throw new AppError(409, 'Holat o‘zgargan');
  if (!r.paused) await grantWinReward(doc._id, { ...doc, teams: [home, away], settings }, set.result);
  return doc._id;
}

// Taklifni qabul qilish: o'yin shu paytdagi tarkib bilan boshlanadi (birinchi to'xtash — boshlanish)
async function acceptChallenge(matchId, userId) {
  const doc = await MiniMatch.findById(matchId).lean();
  if (!doc) throw new AppError(404, "O'yin topilmadi");
  if (String(doc.awayUser) !== String(userId)) throw new AppError(403, "Bu taklif sizga emas");
  if (doc.status !== 'invited') throw new AppError(400, "Taklif allaqachon javob berilgan");
  await beginMatch(doc);
  const who = await nameOf(userId);
  notifyUser(doc.homeUser, `✅ <b>${esc(who)}</b> taklifingizni qabul qildi. O‘yin boshlandi!`, matchButton(String(doc._id)));
  return getMatch(matchId, userId);
}

async function declineChallenge(matchId, userId) {
  const doc = await MiniMatch.findById(matchId).lean();
  if (!doc) throw new AppError(404, "O'yin topilmadi");
  if (String(doc.awayUser) !== String(userId)) throw new AppError(403, "Bu taklif sizga emas");
  if (doc.status !== 'invited') throw new AppError(400, "Taklif allaqachon javob berilgan");
  await MiniMatch.updateOne({ _id: doc._id, status: 'invited' }, { $set: { status: 'declined' }, $inc: { version: 1 } });
  return { id: String(doc._id), status: 'declined' };
}

// ---- Online qidiruv (navbat). Birinchi bo'lib kelgan, boshqa navbatdagi bilan juftlanadi.
const SEARCH_WINDOW_MS = 5 * 60 * 1000;

const LINEUP_SIZE = 11;

async function lineupOk(userId) {
  const u = await User.findById(userId).select('lineup').lean();
  return (u?.lineup || []).length === LINEUP_SIZE;
}

async function onlineStatus(userId) {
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

  // Raqib: navbatda kutayotgan, tarkibi to'liq, muddati o'tmagan. Tarkibi yo'q raqib navbatda qoladi.
  const since = new Date(Date.now() - SEARCH_WINDOW_MS);
  const candidates = await MiniQueue.find({ userId: { $ne: userId }, matchId: null, createdAt: { $gte: since } })
    .sort({ createdAt: 1 }).limit(20).lean();
  let opponentEntry = null;
  for (const c of candidates) {
    if (await lineupOk(c.userId)) { opponentEntry = c; break; }
  }
  if (!opponentEntry) {
    await MiniQueue.create({ userId });
    return { status: 'searching' };
  }

  // Raqibni navbatdan atomik olamiz (boshqa so'rov allaqachon olgan bo'lsa — qidiruvni qaytadan boshlaymiz)
  const taken = await MiniQueue.deleteOne({ _id: opponentEntry._id, matchId: null });
  if (!taken.deletedCount) return onlineJoin(userId);

  let doc = null;
  try {
    doc = await MiniMatch.create({ homeUser: opponentEntry.userId, awayUser: userId, status: 'invited', ready: [false, false] });
    const matchId = await beginMatch(doc.toObject());
    await MiniQueue.create({ userId: opponentEntry.userId, matchId });
    return { status: 'matched', matchId: String(matchId) };
  } catch (err) {
    // Muvaffaqiyatsiz bo'lsa: raqibni navbatga qaytaramiz, yarim tayyor o'yinni o'chiramiz
    if (doc) await MiniMatch.deleteOne({ _id: doc._id }).catch(() => {});
    await MiniQueue.create({ userId: opponentEntry.userId }).catch(() => {});
    throw err;
  }
}

async function onlineLeave(userId) {
  await MiniQueue.deleteOne({ userId, matchId: null });
  return { status: 'idle' };
}


// Ko'rinmagan (kutilayotgan) takliflar: men qabul qilishim kerak bo'lganlar
async function pendingChallenges(userId) {
  const rows = await MiniMatch.find({ awayUser: userId, status: 'invited' }).sort({ createdAt: -1 }).limit(20).lean();
  return rows.map((d) => ({ id: String(d._id), from: String(d.homeUser), createdAt: d.createdAt }));
}

function deadlineFor(settings) {
  return new Date(Date.now() + settings.decisionSeconds * 1000);
}

/**
 * Qaror muddati o'tgan bo'lsa, javob bermagan tomon bo'sh qaror bilan tayyor deb hisoblanadi
 * va o'yin keyingi to'xtashgacha davom etadi.
 */
async function settleTimeout(doc) {
  if (doc.status !== 'waiting' || !doc.deadline || new Date(doc.deadline) > new Date()) return doc;
  if (doc.ready[0] && doc.ready[1]) return doc;
  return advance(doc, doc.plan, [true, true]);
}

// O'yin tugaganda g'olibga admin belgilagan mukofot. Idempotent: har bir o'yin uchun bir marta.
async function grantWinReward(matchId, doc, result) {
  if (result.winner === null || result.winner === undefined) return null;
  const s = doc.settings || {};
  const coins = Number(s.rewardWinCoins) || 0;
  const gold = Number(s.rewardWinGold) || 0;
  if (!coins && !gold) return null;
  const winnerUserId = doc.teams[result.winner].userId;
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
  notifyUser(winnerUserId, `🏆 Mini o‘yinda g‘alaba! Mukofot: ${parts.join(' va ')}.`);
  return reward;
}

// Keyingi to'xtashgacha o'ynatish va holatni saqlash (versiya tekshiruvi bilan)
async function advance(doc, plan, ready) {
  const settings = doc.settings;
  const r = simulate(engineInput(doc, plan), { stopAt: doc.pause.index + 1 });
  const set = r.paused
    ? { plan, ready: [false, false], pause: pauseFrom(r), deadline: deadlineFor(settings) }
    : { plan, ready: [false, false], pause: null, deadline: null, status: 'finished', result: summarize(r) };
  const res = await MiniMatch.updateOne({ _id: doc._id, version: doc.version }, { $set: set, $inc: { version: 1 } });
  if (!res.modifiedCount) throw new AppError(409, "Holat o'zgargan, qayta urinib ko'ring");
  if (!r.paused) await grantWinReward(doc._id, doc, set.result);
  return { ...doc, ...set, version: doc.version + 1 };
}

async function getMatch(matchId, userId) {
  let doc = await MiniMatch.findById(matchId).lean();
  if (!doc) throw new AppError(404, "O'yin topilmadi");
  if (sideOf(doc, userId) < 0) throw new AppError(403, "Bu o'yin sizniki emas");
  doc = await settleTimeout(doc);
  return view(doc, userId);
}

/**
 * To'xtashda o'z tomoni uchun qaror: zamena(lar) va tactika.
 * body = { subs: [{outId, inId}], tactic?: 'normal'|'attack'|'defense' }
 */
async function decide(matchId, userId, body = {}) {
  let doc = await MiniMatch.findById(matchId).lean();
  if (!doc) throw new AppError(404, "O'yin topilmadi");
  doc = await settleTimeout(doc);
  if (doc.status !== 'waiting') throw new AppError(400, "O'yin tugagan yoki hali boshlanmagan");
  const side = sideOf(doc, userId);
  if (side < 0) throw new AppError(403, "Bu o'yin sizniki emas");
  if (doc.ready[side]) throw new AppError(400, "Siz allaqachon tayyorsiz, raqib kutilmoqda");

  const pause = doc.pause;
  const myTeam = pause.teams[side];
  const onField = new Set(myTeam.onField.map((p) => p.id));
  const bench = new Set(myTeam.bench.map((p) => p.id));

  const plan = { subs: [...(doc.plan.subs || [])], tactics: [...(doc.plan.tactics || [])] };
  const subs = Array.isArray(body.subs) ? body.subs.slice(0, MAX_SUBS_PER_STOP) : [];
  for (const s of subs) {
    const outId = String(s.outId || '');
    const inId = String(s.inId || '');
    if (!onField.has(outId)) throw new AppError(400, "Chiqariladigan o'yinchi maydonda emas");
    if (!bench.has(inId)) throw new AppError(400, "Kiritiladigan o'yinchi zaxirada emas");
    plan.subs.push({ team: side, minute: pause.minute, outId, inId });
  }
  if (body.tactic !== undefined) {
    if (!TACTICS.includes(body.tactic)) throw new AppError(400, "Noto'g'ri tactika");
    plan.tactics.push({ team: side, minute: pause.minute, tactic: body.tactic });
  }

  const ready = [...doc.ready];
  ready[side] = true;

  if (!(ready[0] && ready[1])) {
    const res = await MiniMatch.updateOne(
      { _id: doc._id, version: doc.version },
      { $set: { plan, ready }, $inc: { version: 1 } }
    );
    if (!res.modifiedCount) throw new AppError(409, "Holat o'zgargan, qayta urinib ko'ring");
    return getMatch(matchId, userId);
  }

  await advance(doc, plan, ready);
  return getMatch(matchId, userId);
}

// Foydalanuvchining tugagan o'yinlari (eng yangilari birinchi)
async function history(userId) {
  const rows = await MiniMatch.find({
    status: 'finished',
    $or: [{ homeUser: userId }, { awayUser: userId }],
  }).sort({ updatedAt: -1 }).limit(20).lean();
  return rows.map((d) => {
    const mySide = sideOf(d, userId);
    const r = d.result || {};
    const outcome = r.winner === null || r.winner === undefined ? 'draw' : r.winner === mySide ? 'win' : 'loss';
    return {
      id: String(d._id),
      mySide,
      teamNames: (d.teams || []).map((t) => t.name),
      score: r.score,
      penaltyScore: r.penaltyScore || null,
      decidedBy: r.decidedBy,
      outcome,
      reward: r.reward || null,
      playedAt: d.updatedAt,
    };
  });
}

// Admin: so'nggi o'yinlar (nosozliklarni tekshirish uchun)
async function adminList(limit = 100) {
  const rows = await MiniMatch.find({}).sort({ updatedAt: -1 }).limit(Math.min(Number(limit) || 100, 200)).lean();
  return rows.map((d) => ({
    id: String(d._id),
    status: d.status,
    teamNames: (d.teams || []).map((t) => t.name),
    homeUser: String(d.homeUser),
    awayUser: String(d.awayUser),
    score: d.status === 'finished' ? d.result?.score : d.pause?.score,
    decidedBy: d.result?.decidedBy || null,
    stoppage: d.pause ? `${d.pause.minute}' (${d.pause.kind})` : null,
    version: d.version,
    updatedAt: d.updatedAt,
  }));
}

module.exports = {
  history, adminList,
  getSettings, saveSettings, createChallenge, acceptChallenge, declineChallenge,
  pendingChallenges, getMatch, decide, areFriends,
  onlineJoin, onlineStatus, onlineLeave,
};
