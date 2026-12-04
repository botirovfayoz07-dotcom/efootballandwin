const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const miniMatch = require('../services/miniMatchService');

const router = express.Router();
router.use(requireAuth);

// Mening tugagan o'yinlarim
router.get('/history', asyncHandler(async (req, res) => {
  res.json(await miniMatch.history(req.user._id));
}));

// Men qabul qilishim kerak bo'lgan takliflar
router.get('/pending', asyncHandler(async (req, res) => {
  res.json(await miniMatch.pendingChallenges(req.user._id));
}));

// Do'stga o'yin taklif qilish (qabul qilinmaguncha o'yin boshlanmaydi)
router.post('/challenge', asyncHandler(async (req, res) => {
  res.json(await miniMatch.createChallenge({ homeUserId: req.user._id, awayUserId: req.body?.opponentId }));
}));

router.post('/:id/accept', asyncHandler(async (req, res) => {
  res.json(await miniMatch.acceptChallenge(req.params.id, req.user._id));
}));

router.post('/:id/decline', asyncHandler(async (req, res) => {
  res.json(await miniMatch.declineChallenge(req.params.id, req.user._id));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  res.json(await miniMatch.getMatch(req.params.id, req.user._id));
}));

router.post('/:id/decide', asyncHandler(async (req, res) => {
  res.json(await miniMatch.decide(req.params.id, req.user._id, req.body || {}));
}));

module.exports = router;
