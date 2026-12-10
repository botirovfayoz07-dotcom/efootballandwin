const express = require('express');
const { requireAuth, idempotencyKey } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const rewardsService = require('../services/rewardsService');

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  res.json(await rewardsService.getStatus(req.user._id));
}));

router.post('/daily/claim', asyncHandler(async (req, res) => {
  res.json(await rewardsService.claimDaily({ userId: req.user._id, idempotencyKey: idempotencyKey(req) }));
}));

router.post('/quests/:questId/claim', asyncHandler(async (req, res) => {
  res.json(await rewardsService.claimQuest({
    userId: req.user._id,
    questId: req.params.questId,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.post('/position-trainer/buy', asyncHandler(async (req, res) => {
  res.json(await rewardsService.buyPositionTrainer({ userId: req.user._id, idempotencyKey: idempotencyKey(req) }));
}));

router.post('/position-trainer/apply', asyncHandler(async (req, res) => {
  res.json(await rewardsService.trainPosition({
    userId: req.user._id,
    ownedId: req.body?.ownedId,
    targetPosition: req.body?.targetPosition,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.post('/release', asyncHandler(async (req, res) => {
  res.json(await rewardsService.releasePlayer({
    userId: req.user._id,
    ownedId: req.body?.ownedId,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.post('/release-bulk', asyncHandler(async (req, res) => {
  res.json(await rewardsService.releaseBulk({
    userId: req.user._id,
    maxRating: req.body?.maxRating,
    idempotencyKey: idempotencyKey(req),
  }));
}));

module.exports = router;
