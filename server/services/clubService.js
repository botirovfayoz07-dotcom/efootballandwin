const mongoose = require('mongoose');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const Formation = require('../models/Formation');
const GameStyle = require('../models/GameStyle');
const Manager = require('../models/Manager');
const { AppError } = require('../errors');
const { serializePlayer } = require('./serializers');

const MAX_LINEUP = 11;
const MIN_LINEUP = 6;
const FORMATION_RE = /^[2-5](-[1-5]){2,3}$/;

// Asosiy tarkib to'g'ri: kamida 6 ta o'yinchi va darvozabon (slot 0) bor
function lineupIsValid(lineup) {
  return Array.isArray(lineup) && lineup.length >= MIN_LINEUP && lineup.some((l) => l.slot === 0);
}

async function listOwned(userId) {
  const owned = await OwnedPlayer.find({ owner: userId }).sort({ createdAt: -1 }).populate('player').lean();
  return owned
    .filter((o) => o.player)
    .map((o) => ({ ownedId: String(o._id), acquiredFrom: o.source, player: serializePlayer(o.player) }));
}

async function getClub(userId) {
  const user = await User.findById(userId).lean();
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  return {
    lineup: user.lineup.map((l) => ({ ownedId: String(l.owned), slot: l.slot })),
    formation: user.formation || '4-3-3',
    gameStyle: user.gameStyle ? String(user.gameStyle) : null,
    manager: user.manager ? String(user.manager) : null,
    lineupSize: MAX_LINEUP,
    minLineup: MIN_LINEUP,
    lineupActive: lineupIsValid(user.lineup),
    club: user.club,
  };
}

/**
 * entries: [{ ownedId, slot }] — o'yinchi va uning formatsiyadagi o'rni (0–10).
 * Qoidalar: 6–11 ta o'yinchi, darvozabon 0-o'rinda, tarkibda aynan bitta GK.
 */
async function setLineup(userId, entries, formation) {
  if (!FORMATION_RE.test(formation || '')) throw new AppError(400, "Formatsiya noto'g'ri");
  const outfield = formation.split('-').map(Number).reduce((a, b) => a + b, 0);
  if (outfield !== MAX_LINEUP - 1) throw new AppError(400, "Formatsiya 10 ta maydon o'yinchisidan iborat bo'lishi kerak");
  if (!(await Formation.exists({ key: formation, isActive: true }))) {
    throw new AppError(400, 'Bu formatsiya faol emas');
  }

  if (!Array.isArray(entries) || entries.length < MIN_LINEUP || entries.length > MAX_LINEUP) {
    throw new AppError(400, `Asosiy tarkib ${MIN_LINEUP} tadan ${MAX_LINEUP} tagacha o'yinchidan iborat bo'lishi kerak`);
  }

  const ownedIds = entries.map((e) => String(e.ownedId));
  const slots = entries.map((e) => Number(e.slot));
  if (!ownedIds.every((id) => mongoose.isValidObjectId(id)) || new Set(ownedIds).size !== entries.length) {
    throw new AppError(400, "Tarkibda takroriy yoki noto'g'ri o'yinchi bor");
  }
  if (slots.some((s) => !Number.isInteger(s) || s < 0 || s > MAX_LINEUP - 2) || new Set(slots).size !== slots.length) {
    throw new AppError(400, "O'yinchilar o'rinlari noto'g'ri");
  }
  if (!slots.includes(0)) throw new AppError(400, "Darvozabon (GK) o'rni majburiy");

  const owned = await OwnedPlayer.find({ _id: { $in: ownedIds }, owner: userId }).populate('player', 'position').lean();
  if (owned.length !== entries.length) throw new AppError(403, "Faqat o'zingizga tegishli o'yinchilarni tanlang");

  const gkCount = owned.filter((o) => o.player.position === 'GK').length;
  if (gkCount !== 1) throw new AppError(400, "Asosiy tarkibda aynan bitta darvozabon (GK) bo'lishi kerak");

  const byId = new Map(owned.map((o) => [String(o._id), o.player]));
  if (byId.get(ownedIds[slots.indexOf(0)]).position !== 'GK') {
    throw new AppError(400, "Darvozabon (GK) 1-o'rinda bo'lishi kerak");
  }

  const lineup = entries.map((e) => ({ owned: String(e.ownedId), slot: Number(e.slot) }));
  await User.updateOne({ _id: userId }, { $set: { lineup, formation } });
  return { lineup, formation, lineupActive: true };
}

async function setGameStyle(userId, styleId) {
  if (styleId && !(await GameStyle.exists({ _id: styleId, isActive: true }))) {
    throw new AppError(400, "O'yin uslubi topilmadi yoki faol emas");
  }
  await User.updateOne({ _id: userId }, { $set: { gameStyle: styleId || null } });
  return { gameStyle: styleId || null };
}

async function setManager(userId, managerId) {
  if (managerId && !(await Manager.exists({ _id: managerId, isActive: true }))) {
    throw new AppError(400, 'Murabbiy topilmadi yoki faol emas');
  }
  await User.updateOne({ _id: userId }, { $set: { manager: managerId || null } });
  return { manager: managerId || null };
}

async function renameClub(userId, name) {
  const clean = String(name || '').trim();
  if (clean.length < 3 || clean.length > 24) throw new AppError(400, "Klub nomi 3–24 belgi bo'lsin");
  await User.updateOne({ _id: userId }, { $set: { 'club.name': clean } });
  return { name: clean };
}

module.exports = {
  listOwned, getClub, setLineup, setGameStyle, setManager, renameClub,
  lineupIsValid, LINEUP_SIZE: MAX_LINEUP, MIN_LINEUP,
};
