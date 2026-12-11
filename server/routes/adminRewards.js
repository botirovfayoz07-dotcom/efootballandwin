const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const rewardsService = require('../services/rewardsService');

const router = express.Router();
router.use(requireAuth, requireAdmin);

router.get('/daily-bonus', asyncHandler(async (req, res) => {
  res.json(await rewardsService.getConfig());
}));

router.put('/daily-bonus', asyncHandler(async (req, res) => {
  res.json(await rewardsService.saveConfig(req.body || {}));
}));

router.post('/daily-bonus/reset', asyncHandler(async (req, res) => {
  res.json(await rewardsService.resetConfig());
}));

router.post('/daily-bonus/quests/reset', asyncHandler(async (req, res) => {
  res.json(await rewardsService.restartAllQuests());
}));

module.exports = router;
