const express = require('express');
const { requireAuth, idempotencyKey } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const boostService = require('../services/boostService');

const router = express.Router();
router.use(requireAuth);

router.get('/shop', asyncHandler(async (req, res) => {
  res.json({ items: await boostService.listShop(req.user._id) });
}));

router.get('/inventory', asyncHandler(async (req, res) => {
  res.json(await boostService.inventory(req.user._id));
}));

router.post('/buy', asyncHandler(async (req, res) => {
  res.json(await boostService.buy({
    userId: req.user._id,
    boostId: req.body?.boostId,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.post('/apply', asyncHandler(async (req, res) => {
  res.json(await boostService.apply({
    userId: req.user._id,
    ownedId: req.body?.ownedId,
    boostId: req.body?.boostId,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.post('/apply-auto', asyncHandler(async (req, res) => {
  res.json(await boostService.applyAuto({
    userId: req.user._id,
    ownedId: req.body?.ownedId,
    boostId: req.body?.boostId || null,
    idempotencyKey: idempotencyKey(req),
  }));
}));

module.exports = router;
