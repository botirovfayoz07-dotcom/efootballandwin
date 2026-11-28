const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const penalty = require('../services/penaltyService');

const router = express.Router();
router.use(requireAuth);

// Statistika va tarix
router.get('/summary', asyncHandler(async (req, res) => {
  res.json(await penalty.summary(req.user._id));
}));

// Online Penalty qidiruviga kirish
router.post('/queue', asyncHandler(async (req, res) => {
  res.json(await penalty.joinQueue(req.user._id));
}));

// Qidiruv holati (?since=ISO)
router.get('/queue', asyncHandler(async (req, res) => {
  res.json(await penalty.queueStatus(req.user._id, req.query.since));
}));

router.delete('/queue', asyncHandler(async (req, res) => {
  res.json(await penalty.leaveQueue(req.user._id));
}));

// Uzilib qolgan faol matchni tiklash
router.get('/active', asyncHandler(async (req, res) => {
  res.json(await penalty.activeMatch(req.user._id));
}));

router.post('/:matchId/ready', asyncHandler(async (req, res) => {
  res.json(await penalty.setReady(req.user._id, req.params.matchId));
}));

// Zarba tartibini o'zgartirish (tayyorgarlikda): body { from, to }
router.post('/:matchId/order', asyncHandler(async (req, res) => {
  res.json(await penalty.reorderKickers(req.user._id, req.params.matchId, Number(req.body?.from), Number(req.body?.to)));
}));

router.get('/:matchId', asyncHandler(async (req, res) => {
  res.json(await penalty.matchView(req.user._id, req.params.matchId));
}));

module.exports = router;
