const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const clubService = require('../services/clubService');

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  const [club, players] = await Promise.all([
    clubService.getClub(req.user._id),
    clubService.listOwned(req.user._id),
  ]);
  res.json({ ...club, players });
}));

// PUT /api/club/lineup  — body: { ownedIds: [...11 ta] }
router.put('/lineup', asyncHandler(async (req, res) => {
  res.json(await clubService.setLineup(req.user._id, req.body?.ownedIds));
}));

router.put('/name', asyncHandler(async (req, res) => {
  res.json(await clubService.renameClub(req.user._id, req.body?.name));
}));

module.exports = router;
