const express = require('express');
const Formation = require('../models/Formation');
const GameStyle = require('../models/GameStyle');
const Manager = require('../models/Manager');
const Player = require('../models/Player');
const User = require('../models/User');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { AppError } = require('../errors');

const router = express.Router();
router.use(requireAuth, requireAdmin);

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

// Manager bonuslari: body.styleBonuses = [{ styleId, bonus }]
const normalizeStyleBonuses = (list) =>
  (Array.isArray(list) ? list : []).map((b) => ({ style: b.styleId, bonus: Number(b.bonus) || 0 }));

/* ----- Taktikalar (Formation) ----- */
router.get('/formations', asyncHandler(async (req, res) => {
  res.json(await Formation.find().sort({ points: -1 }).lean());
}));

router.post('/formations', asyncHandler(async (req, res) => {
  const f = await Formation.create(pick(req.body, ['key', 'name', 'imageUrl', 'points', 'isActive']));
  res.status(201).json(f);
}));

router.put('/formations/:id', asyncHandler(async (req, res) => {
  const f = await Formation.findById(req.params.id);
  if (!f) throw new AppError(404, 'Taktika topilmadi');
  Object.assign(f, pick(req.body, ['key', 'name', 'imageUrl', 'points', 'isActive']));
  await f.save();
  res.json(f);
}));

router.delete('/formations/:id', asyncHandler(async (req, res) => {
  await Formation.findByIdAndDelete(req.params.id);
  res.json({ deleted: true });
}));

/* ----- O'yin uslublari (Game Style) ----- */
router.get('/game-styles', asyncHandler(async (req, res) => {
  res.json(await GameStyle.find().sort({ name: 1 }).lean());
}));

router.post('/game-styles', asyncHandler(async (req, res) => {
  const s = await GameStyle.create(pick(req.body, ['code', 'name', 'description', 'imageUrl', 'rating', 'isActive']));
  res.status(201).json(s);
}));

router.put('/game-styles/:id', asyncHandler(async (req, res) => {
  const s = await GameStyle.findById(req.params.id);
  if (!s) throw new AppError(404, "O'yin uslubi topilmadi");
  Object.assign(s, pick(req.body, ['code', 'name', 'description', 'imageUrl', 'rating', 'isActive']));
  await s.save();
  res.json(s);
}));

// O'chirilganda bog'liq joylar tozalanadi: o'yinchi moslik bonuslari, murabbiy bonuslari, foydalanuvchi tanlovi
router.delete('/game-styles/:id', asyncHandler(async (req, res) => {
  const id = req.params.id;
  await GameStyle.findByIdAndDelete(id);
  await Player.updateMany({ 'compat.style': id }, { $pull: { compat: { style: id } } });
  await Manager.updateMany({ 'styleBonuses.style': id }, { $pull: { styleBonuses: { style: id } } });
  await User.updateMany({ gameStyle: id }, { $set: { gameStyle: null } });
  res.json({ deleted: true });
}));

/* ----- Murabbiylar (Manager) ----- */
router.get('/managers', asyncHandler(async (req, res) => {
  const list = await Manager.find().sort({ power: -1 }).lean();
  res.json(list.map((m) => ({
    ...m,
    styleBonuses: (m.styleBonuses || []).map((b) => ({ styleId: String(b.style), bonus: b.bonus })),
  })));
}));

router.post('/managers', asyncHandler(async (req, res) => {
  const m = await Manager.create({
    ...pick(req.body, ['name', 'imageUrl', 'rating', 'power', 'specialBonus', 'isActive']),
    styleBonuses: normalizeStyleBonuses(req.body.styleBonuses),
  });
  res.status(201).json(m);
}));

router.put('/managers/:id', asyncHandler(async (req, res) => {
  const m = await Manager.findById(req.params.id);
  if (!m) throw new AppError(404, 'Murabbiy topilmadi');
  Object.assign(m, pick(req.body, ['name', 'imageUrl', 'rating', 'power', 'specialBonus', 'isActive']));
  if (req.body.styleBonuses) m.styleBonuses = normalizeStyleBonuses(req.body.styleBonuses);
  await m.save();
  res.json(m);
}));

router.delete('/managers/:id', asyncHandler(async (req, res) => {
  const id = req.params.id;
  await Manager.findByIdAndDelete(id);
  await User.updateMany({ manager: id }, { $set: { manager: null } });
  res.json({ deleted: true });
}));

/* ----- Penalti sozlamalari ----- */
const penaltyService = require('../services/penaltyService');
const PenaltyMatch = require('../models/PenaltyMatch');

router.get('/penalty-settings', asyncHandler(async (req, res) => {
  res.json(await penaltyService.getSettings());
}));

router.put('/penalty-settings', asyncHandler(async (req, res) => {
  res.json(await penaltyService.saveSettings(req.body || {}));
}));

/* ----- Penalti matchlari: ko'rish va statistika ----- */
router.get('/penalty-matches', asyncHandler(async (req, res) => {
  const list = await PenaltyMatch.find().sort({ playedAt: -1 }).limit(200).lean();
  res.json(list);
}));

router.get('/penalty-matches/stats', asyncHandler(async (req, res) => {
  const total = await PenaltyMatch.countDocuments();
  const [goals] = await PenaltyMatch.aggregate([
    { $unwind: '$kicks' },
    { $group: { _id: null, goals: { $sum: { $cond: [{ $eq: ['$kicks.result', 'goal'] }, 1, 0] } }, kicks: { $sum: 1 } } },
  ]);
  res.json({ total, goals: goals?.goals || 0, kicks: goals?.kicks || 0 });
}));

router.get('/penalty-matches/:id', asyncHandler(async (req, res) => {
  const m = await PenaltyMatch.findById(req.params.id).lean();
  if (!m) throw new AppError(404, 'Match topilmadi');
  res.json(m);
}));

module.exports = router;
