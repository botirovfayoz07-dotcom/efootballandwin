const mongoose = require('mongoose');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const Formation = require('../models/Formation');
const GameStyle = require('../models/GameStyle');
const Manager = require('../models/Manager');
const { AppError } = require('../errors');
const { serializePlayer } = require('./serializers');

const LINEUP_SIZE = 11;
const FORMATION_RE = /^[2-5](-[1-5]){2,3}$/;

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
    lineup: user.lineup.map(String),
    formation: user.formation || '4-3-3',
    gameStyle: user.gameStyle ? String(user.gameStyle) : null,
    manager: user.manager ? String(user.manager) : null,
    lineupSize: LINEUP_SIZE,
    lineupActive: user.lineup.length === LINEUP_SIZE,
    club: user.club,
  };
}

async function setLineup(userId, ownedIds, formation) {
  if (!FORMATION_RE.test(formation || '')) throw new AppError(400, "Formatsiya noto'g'ri");
  const outfield = formation.split('-').map(Number).reduce((a, b) => a + b, 0);
  if (outfield !== LINEUP_SIZE - 1) throw new AppError(400, "Formatsiya 10 ta maydon o'yinchisidan iborat bo'lishi kerak");
  if (!(await Formation.exists({ key: formation, isActive: true }))) {
    throw new AppError(400, 'Bu formatsiya faol emas');
  }

  if (!Array.isArray(ownedIds) || ownedIds.length !== LINEUP_SIZE) {
    throw new AppError(400, `Lineup aniq ${LINEUP_SIZE} ta o'yinchidan iborat bo'lishi kerak`);
  }
  const ids = ownedIds.map(String);
  if (new Set(ids).size !== LINEUP_SIZE || !ids.every((id) => mongoose.isValidObjectId(id))) {
    throw new AppError(400, "Lineupda takroriy yoki noto'g'ri o'yinchi bor");
  }

  const owned = await OwnedPlayer.find({ _id: { $in: ids }, owner: userId }).populate('player', 'position').lean();
  if (owned.length !== LINEUP_SIZE) throw new AppError(403, "Faqat o'zingizga tegishli o'yinchilarni tanlang");

  const gkCount = owned.filter((o) => o.player.position === 'GK').length;
  if (gkCount !== 1) throw new AppError(400, "Asosiy tarkibda aynan bitta darvozabon (GK) bo'lishi kerak");

  const byId = new Map(owned.map((o) => [String(o._id), o]));
  if (byId.get(ids[0]).player.position !== 'GK') {
    throw new AppError(400, "Birinchi o'rin darvozabon (GK) uchun bo'lishi kerak");
  }

  await User.updateOne({ _id: userId }, { $set: { lineup: ids, formation } });
  return { lineup: ids, formation, lineupActive: true };
}

// Game Style tanlash (null — tanlovni bekor qilish)
async function setGameStyle(userId, styleId) {
  if (styleId && !(await GameStyle.exists({ _id: styleId, isActive: true }))) {
    throw new AppError(400, "O'yin uslubi topilmadi yoki faol emas");
  }
  await User.updateOne({ _id: userId }, { $set: { gameStyle: styleId || null } });
  return { gameStyle: styleId || null };
}

// Murabbiy tanlash (null — tanlovni bekor qilish)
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

module.exports = { listOwned, getClub, setLineup, setGameStyle, setManager, renameClub, LINEUP_SIZE };
