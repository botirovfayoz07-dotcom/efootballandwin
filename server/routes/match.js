const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const matchService = require('../services/matchService');

const router = express.Router();
router.use(requireAuth);

// Statistika va tarix
router.get('/summary', asyncHandler(async (req, res) => {
  res.json(await matchService.summary(req.user._id));
}));

// Online qidiruvga kirish
router.post('/queue', asyncHandler(async (req, res) => {
  res.json(await matchService.joinQueue(req.user._id));
}));

// Holatni tekshirish (?since=ISO vaqt)
router.get('/queue', asyncHandler(async (req, res) => {
  res.json(await matchService.queueStatus(req.user._id, req.query.since));
}));

// Qidiruvdan chiqish
router.delete('/queue', asyncHandler(async (req, res) => {
  res.json(await matchService.leaveQueue(req.user._id));
}));

router.get('/:matchId', asyncHandler(async (req, res) => {
  res.json(await matchService.matchDetail(req.user._id, req.params.matchId));
}));

module.exports = router;
