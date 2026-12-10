const express = require('express');
const Formation = require('../models/Formation');
const Manager = require('../models/Manager');
const User = require('../models/User');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { AppError } = require('../errors');
const { positionCodes, validateFormationSlots } = require('../services/formationLayout');
const { isMediaUrl, mediaUrl } = require('../services/mediaService');
const { saveImage } = require('../services/photoStore');
const tgPhotos = require('../services/tgPhotoStore');

const router = express.Router();
router.use(requireAuth, requireAdmin);

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

/* ----- Taktikalar (Formation) ----- */
router.get('/formations', asyncHandler(async (req, res) => {
  const list = await Formation.find().sort({ key: 1 }).lean();
  res.json(list.map((f) => ({ ...f, slots: positionCodes(f.key, f.slots) })));
}));

router.post('/formations', asyncHandler(async (req, res) => {
  const key = String(req.body?.key || '').trim();
  const name = String(req.body?.name || '').trim();
  if (name.length < 1 || name.length > 40) throw new AppError(400, "Nomi 1–40 belgi bo'lsin");
  const slots = validateFormationSlots(key, req.body?.slots);
  try {
    const f = await Formation.create({
      ...pick(req.body, ['imageUrl', 'isActive']),
      key,
      name,
      slots,
    });
    res.status(201).json(f);
  } catch (err) {
    if (err.code === 11000) throw new AppError(409, 'Bu sxema allaqachon bor');
    throw err;
  }
}));

router.put('/formations/:id', asyncHandler(async (req, res) => {
  const f = await Formation.findById(req.params.id);
  if (!f) throw new AppError(404, 'Taktika topilmadi');
  const nextKey = req.body?.key !== undefined ? String(req.body.key || '').trim() : f.key;
  if (req.body?.name !== undefined) {
    const name = String(req.body.name || '').trim();
    if (name.length < 1 || name.length > 40) throw new AppError(400, "Nomi 1–40 belgi bo'lsin");
    f.name = name;
  }
  const keyChanged = nextKey !== f.key;
  f.key = nextKey;
  if (req.body?.slots !== undefined) {
    f.slots = validateFormationSlots(nextKey, req.body.slots);
  } else if (keyChanged) {
    f.slots = validateFormationSlots(nextKey, null);
  }
  Object.assign(f, pick(req.body, ['imageUrl', 'isActive']));
  try {
    await f.save();
    res.json(f);
  } catch (err) {
    if (err.code === 11000) throw new AppError(409, 'Bu sxema allaqachon bor');
    throw err;
  }
}));

router.delete('/formations/:id', asyncHandler(async (req, res) => {
  await Formation.findByIdAndDelete(req.params.id);
  res.json({ deleted: true });
}));

/* ----- Murabbiylar (Manager) ----- */
const MANAGER_FIELDS = ['name', 'imageUrl', 'rating', 'power', 'specialBonus', 'isActive'];

const serializeAdminManager = (m) => ({
  ...m,
  id: String(m._id),
  imageUrl: mediaUrl('manager', m._id, m.imageUrl),
});

async function managerBody(body) {
  const b = { ...(body || {}) };
  if (b.specialBonus !== undefined) {
    const sb = Math.floor(Number(b.specialBonus) || 0);
    if (sb < 0 || sb > 10) throw new AppError(400, "Murabbiy bonusi 0 dan 10 gacha bo'lsin");
    b.specialBonus = sb;
  }
  if (b.imageUrl !== undefined) {
    const raw = String(b.imageUrl || '').trim();
    if (isMediaUrl(raw)) delete b.imageUrl; // mavjud havola o'zgarmagan
    else if (!raw) b.imageUrl = '';
    else if (tgPhotos.isTgRef(raw)) b.imageUrl = raw;
    else if (tgPhotos.isEnabled() && /^data:image\//.test(raw)) b.imageUrl = await tgPhotos.uploadToChannel(raw);
    else b.imageUrl = saveImage('manager', raw);
  }
  return b;
}

router.get('/managers', asyncHandler(async (req, res) => {
  const list = await Manager.find().sort({ specialBonus: -1, power: -1 }).lean();
  res.json(list.map(serializeAdminManager));
}));

router.post('/managers', asyncHandler(async (req, res) => {
  const body = await managerBody(req.body);
  const m = await Manager.create(pick(body, MANAGER_FIELDS));
  res.status(201).json(serializeAdminManager(m.toObject()));
}));

router.put('/managers/:id', asyncHandler(async (req, res) => {
  const m = await Manager.findById(req.params.id);
  if (!m) throw new AppError(404, 'Murabbiy topilmadi');
  const oldImg = m.imageUrl;
  const body = await managerBody(req.body);
  Object.assign(m, pick(body, MANAGER_FIELDS));
  await m.save();
  if (oldImg && oldImg !== m.imageUrl) await tgPhotos.deleteFromChannel(oldImg);
  res.json(serializeAdminManager(m.toObject()));
}));

router.delete('/managers/:id', asyncHandler(async (req, res) => {
  const id = req.params.id;
  const old = await Manager.findById(id).select('imageUrl').lean();
  await Manager.findByIdAndDelete(id);
  await User.updateMany({ manager: id }, { $set: { manager: null } });
  if (old?.imageUrl) await tgPhotos.deleteFromChannel(old.imageUrl);
  res.json({ deleted: true });
}));

/* ----- Penalti sozlamalari ----- */
const penaltyService = require('../services/penaltyService');
const PenaltyMatch = require('../models/PenaltyMatch');
const ratingService = require('../services/ratingService');
const rankingsRoute = require('./rankings');

router.get('/rating-settings', asyncHandler(async (req, res) => {
  await ratingService.processExpiredSeason().catch((e) => console.error('processExpiredSeason:', e.message));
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
