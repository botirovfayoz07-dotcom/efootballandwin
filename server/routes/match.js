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

// Zarba yo'nalishini tanlash (faqat o'z zarbasida, 15 soniya ichida): body { choice: 'left'|'center'|'right' }
router.post('/:matchId/shot', asyncHandler(async (req, res) => {
  res.json(await penalty.chooseDirection(req.user._id, req.params.matchId, req.body?.choice));
}));

// Zarba tartibini o'zgartirish (tayyorgarlikda): body { from, to }
router.post('/:matchId/order', asyncHandler(async (req, res) => {
  res.json(await penalty.reorderKickers(req.user._id, req.params.matchId, Number(req.body?.from), Number(req.body?.to)));
}));

// Match bo'limi uchun bitta so'rov: onlayn holat + takliflar (oldin ikkita alohida so'rov edi)
router.get('/live', asyncHandler(async (req, res) => {
  const [online, challenges] = await Promise.all([
    penalty.onlineStats(),
    penalty.listChallenges(req.user._id),
  ]);
  res.json({ online, challenges });
}));

// Onlayn holat: hozir nechta o'yinchi penalti o'ynayotgani va qidirayotgani
router.get('/online', asyncHandler(async (req, res) => {
  res.json(await penalty.onlineStats());
}));

// Do'stlardan kelgan / yuborilgan penalti takliflari
router.get('/challenges', asyncHandler(async (req, res) => {
  res.json(await penalty.listChallenges(req.user._id));
}));

// Do'stga penalti taklif qilish: body { userId }
router.post('/challenge', asyncHandler(async (req, res) => {
  res.json(await penalty.sendChallenge(req.user._id, req.body?.userId));
}));

router.post('/challenges/:id/accept', asyncHandler(async (req, res) => {
  res.json(await penalty.acceptChallenge(req.user._id, req.params.id));
}));

router.delete('/challenges/:id', asyncHandler(async (req, res) => {
  res.json(await penalty.declineChallenge(req.user._id, req.params.id));
}));

router.get('/:matchId', asyncHandler(async (req, res) => {
  res.json(await penalty.matchView(req.user._id, req.params.matchId));
}));

module.exports = router;
