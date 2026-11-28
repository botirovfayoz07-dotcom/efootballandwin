const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const clubService = require('../services/clubService');
const configService = require('../services/configService');

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  const [club, players] = await Promise.all([
    clubService.getClub(req.user._id),
    clubService.listOwned(req.user._id),
  ]);
  res.json({ ...club, players });
}));

// Tanlash uchun faol sxemalar, uslublar va murabbiylar
router.get('/options', asyncHandler(async (req, res) => {
  res.json(await configService.listOptions());
}));

// body: { lineup: [{ ownedId, slot }, ...] } (6–11 ta), formation: "4-3-3"
router.put('/lineup', asyncHandler(async (req, res) => {
  res.json(await clubService.setLineup(req.user._id, req.body?.lineup, req.body?.formation));
}));

// body: { styleId }
router.put('/style', asyncHandler(async (req, res) => {
  res.json(await clubService.setGameStyle(req.user._id, req.body?.styleId || null));
}));

// body: { managerId }
router.put('/manager', asyncHandler(async (req, res) => {
  res.json(await clubService.setManager(req.user._id, req.body?.managerId || null));
}));

router.put('/name', asyncHandler(async (req, res) => {
  res.json(await clubService.renameClub(req.user._id, req.body?.name));
}));

module.exports = router;
