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

// body: { ownedIds: [11 ta, o'rin tartibida], formation: "4-3-3" }
router.put('/lineup', asyncHandler(async (req, res) => {
  res.json(await clubService.setLineup(req.user._id, req.body?.ownedIds, req.body?.formation));
}));

router.put('/name', asyncHandler(async (req, res) => {
  res.json(await clubService.renameClub(req.user._id, req.body?.name));
}));

module.exports = router;
