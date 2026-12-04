const express = require('express');
const Formation = require('../models/Formation');
const Manager = require('../models/Manager');
const User = require('../models/User');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { AppError } = require('../errors');

const router = express.Router();
router.use(requireAuth, requireAdmin);

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

/* ----- Taktikalar (Formation) ----- */
router.get('/formations', asyncHandler(async (req, res) => {
  res.json(await Formation.find().sort({ points: -1 }).lean());
}));

router.post('/formations', asyncHandler(async (req, res) => {
  const f = await Formation.create(pick(req.body, ['key', 'name', 'imageUrl', 'isActive']));
  res.status(201).json(f);
}));

router.put('/formations/:id', asyncHandler(async (req, res) => {
  const f = await Formation.findById(req.params.id);
  if (!f) throw new AppError(404, 'Taktika topilmadi');
  Object.assign(f, pick(req.body, ['key', 'name', 'imageUrl', 'isActive']));
  await f.save();
  res.json(f);
}));

router.delete('/formations/:id', asyncHandler(async (req, res) => {
  await Formation.findByIdAndDelete(req.params.id);
  res.json({ deleted: true });
}));

/* ----- Murabbiylar (Manager) ----- */
router.get('/managers', asyncHandler(async (req, res) => {
  res.json(await Manager.find().sort({ power: -1 }).lean());
}));

router.post('/managers', asyncHandler(async (req, res) => {
  const m = await Manager.create({
    ...pick(req.body, ['name', 'imageUrl', 'rating', 'power', 'specialBonus', 'isActive']),
  });
  res.status(201).json(m);
}));

router.put('/managers/:id', asyncHandler(async (req, res) => {
  const m = await Manager.findById(req.params.id);
  if (!m) throw new AppError(404, 'Murabbiy topilmadi');
  Object.assign(m, pick(req.body, ['name', 'imageUrl', 'rating', 'power', 'specialBonus', 'isActive']));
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
const ratingService = require('../services/ratingService');
const rankingsRoute = require('./rankings');

router.get('/rating-settings', asyncHandler(async (req, res) => {
  res.json(await ratingService.getSettings());
}));

router.put('/rating-settings', asyncHandler(async (req, res) => {
  res.json(await ratingService.saveSettings(req.body || {}));
}));

router.post('/rating-reset', asyncHandler(async (req, res) => {
  const out = await ratingService.resetRating({ confirm: req.body?.confirm, keepBonus: !!req.body?.keepBonus });
  if (typeof rankingsRoute.invalidateCache === 'function') rankingsRoute.invalidateCache();
  res.json(out);
}));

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

// Tugagan o'yinlarni tozalash. ?resetStats=1 bo'lsa, o'yin statistikasi va match ballari ham nolga tushadi
router.delete('/penalty-matches', asyncHandler(async (req, res) => {
  const { deletedCount } = await PenaltyMatch.deleteMany({ endAt: { $lt: new Date() } });
  const resetStats = req.query.resetStats === '1';
  if (resetStats) {
    await User.updateMany({}, [{
      $set: {
        matchStats: { $literal: { played: 0, wins: 0, draws: 0, losses: 0 } },
        matchPoints: 0,
        points: { $max: [0, { $ifNull: ['$bonusPoints', 0] }] },
      },
    }]);
  }
  res.json({ deleted: deletedCount, resetStats });
}));

router.get('/penalty-matches/:id', asyncHandler(async (req, res) => {
  const m = await PenaltyMatch.findById(req.params.id).lean();
  if (!m) throw new AppError(404, 'Match topilmadi');
  res.json(m);
}));

module.exports = router;
