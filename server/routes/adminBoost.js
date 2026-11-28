const express = require('express');
const Boost = require('../models/Boost');
const User = require('../models/User');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { AppError } = require('../errors');

const router = express.Router();
router.use(requireAuth, requireAdmin);

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));
const FIELDS = ['name', 'ratingBonus', 'price', 'imageUrl', 'isActive'];

router.get('/boosts', asyncHandler(async (req, res) => {
  res.json(await Boost.find().sort({ price: 1 }).lean());
}));

router.post('/boosts', asyncHandler(async (req, res) => {
  res.status(201).json(await Boost.create(pick(req.body, FIELDS)));
}));

router.put('/boosts/:id', asyncHandler(async (req, res) => {
  const b = await Boost.findById(req.params.id);
  if (!b) throw new AppError(404, 'Kuchaytirgich topilmadi');
  Object.assign(b, pick(req.body, FIELDS));
  await b.save();
  res.json(b);
}));

router.delete('/boosts/:id', asyncHandler(async (req, res) => {
  const id = req.params.id;
  await Boost.findByIdAndDelete(id);
  await User.updateMany({ 'boosts.boost': id }, { $pull: { boosts: { boost: id } } });
  res.json({ deleted: true });
}));

module.exports = router;
