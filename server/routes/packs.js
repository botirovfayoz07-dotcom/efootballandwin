const express = require('express');
const { requireAuth, idempotencyKey } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const packService = require('../services/packService');

const router = express.Router();
router.use(requireAuth);

// GET /api/packs?category=box|icon
router.get('/', asyncHandler(async (req, res) => {
  res.json(await packService.listPacks({ category: req.query.category, userId: req.user._id }));
}));

// GET /api/packs/:id  — preview (lupa tugmasi)
router.get('/:id', asyncHandler(async (req, res) => {
  res.json(await packService.getPackDetails(req.params.id, req.user._id));
}));

// POST /api/packs/:id/open  — body: { useBonus?: boolean, count?: 1|5|10 }, header: Idempotency-Key
router.post('/:id/open', asyncHandler(async (req, res) => {
  const opened = await packService.openPack({
    userId: req.user._id,
    packId: req.params.id,
    useBonus: !!req.body?.useBonus,
    count: Number(req.body?.count) || 1,
    idempotencyKey: idempotencyKey(req),
  });
  res.json({ ...opened, ...(await packService.openedView(opened.ownedIds)) });
}));

module.exports = router;
