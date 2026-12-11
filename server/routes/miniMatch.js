const express = require('express');
const { requireAuth, idempotencyKey } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const miniMatch = require('../services/miniMatchService');

const router = express.Router();
router.use(requireAuth);

// Online qidiruv: navbatga qo'shilish, holat, bekor qilish (/:id dan oldin turishi shart)
router.get('/summary', asyncHandler(async (req, res) => {
  res.json(await miniMatch.profileSummary(req.user._id));
}));

router.post('/heartbeat', asyncHandler(async (req, res) => {
  res.json(await miniMatch.heartbeat(req.user._id));
}));

router.get('/online', asyncHandler(async (req, res) => {
  res.json(await miniMatch.onlineStatus(req.user._id));
}));

router.post('/online/join', asyncHandler(async (req, res) => {
  res.json(await miniMatch.onlineJoin(req.user._id));
}));

router.post('/online/leave', asyncHandler(async (req, res) => {
  res.json(await miniMatch.onlineLeave(req.user._id));
}));

// Uzilib qolgan faol matchni tiklash
router.get('/active', asyncHandler(async (req, res) => {
  res.json(await miniMatch.getActiveMatch(req.user._id));
}));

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

router.post('/:id/rematch', asyncHandler(async (req, res) => {
  res.json(await miniMatch.createRematch(req.params.id, req.user._id));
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

// Zamena qilish: body { outId, inId }
router.post('/:id/sub', asyncHandler(async (req, res) => {
  res.json(await miniMatch.substitute(req.params.id, req.user._id, req.body || {}, idempotencyKey(req) || ''));
}));

// Jonli taktika: body { tactic: 'attacking' | 'balanced' | 'defensive' }
router.post('/:id/tactic', asyncHandler(async (req, res) => {
  res.json(await miniMatch.setTactic(req.params.id, req.user._id, req.body?.tactic));
}));

// Match reaksiyasi (emote): body { emoji }
router.post('/:id/emote', asyncHandler(async (req, res) => {
  res.json(await miniMatch.sendEmote(req.params.id, req.user._id, req.body?.emoji));
}));

module.exports = router;
