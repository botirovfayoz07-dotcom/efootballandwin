const mongoose = require('mongoose');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const { AppError } = require('../errors');
const { serializePlayer } = require('./serializers');

const LINEUP_SIZE = 11;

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
    lineupSize: LINEUP_SIZE,
    lineupActive: user.lineup.length === LINEUP_SIZE,
    club: user.club,
  };
}

// Lineup faqat aniq 11 ta, o'ziga tegishli, noyob o'yinchilardan iborat bo'lsa saqlanadi
async function setLineup(userId, ownedIds) {
  if (!Array.isArray(ownedIds)) throw new AppError(400, "ownedIds ro'yxat bo'lishi kerak");
  const ids = [...new Set(ownedIds.map(String))].filter((id) => mongoose.isValidObjectId(id));

  if (ids.length !== LINEUP_SIZE || ids.length !== ownedIds.length) {
    throw new AppError(400, `Lineup aniq ${LINEUP_SIZE} ta noyob o'yinchidan iborat bo'lishi kerak`);
  }

  const count = await OwnedPlayer.countDocuments({ _id: { $in: ids }, owner: userId });
  if (count !== LINEUP_SIZE) throw new AppError(403, "Faqat o'zingizga tegishli o'yinchilarni tanlang");

  await User.updateOne({ _id: userId }, { $set: { lineup: ids } });
  return { lineup: ids, lineupActive: true };
}

async function renameClub(userId, name) {
  const clean = String(name || '').trim();
  if (clean.length < 3 || clean.length > 24) throw new AppError(400, "Klub nomi 3–24 belgi bo'lsin");
  await User.updateOne({ _id: userId }, { $set: { 'club.name': clean } });
  return { name: clean };
}

module.exports = { listOwned, getClub, setLineup, renameClub, LINEUP_SIZE };
