const express = require('express');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { serializeUser, serializePlayer, serializeClub } = require('../services/serializers');
const { getProfilePhoto } = require('../services/telegramService');
const { LINEUP_SIZE, lineupIsValid } = require('../services/clubService');

const router = express.Router();

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const [ownedCount, invited] = await Promise.all([
    OwnedPlayer.countDocuments({ owner: req.user._id }),
    User.countDocuments({ referredBy: req.user._id }),
  ]);
  const user = serializeUser(req.user);
  res.json({ ...user, ownedCount, invited, lineupSize: LINEUP_SIZE, lineupActive: lineupIsValid(req.user.lineup) });
}));

// Har qanday login qilgan user boshqa userning avatarini ko'ra oladi (reyting uchun)
router.get('/users/:userId/avatar', requireAuth, asyncHandler(async (req, res) => {
  const target = await User.findById(req.params.userId).select('telegramId').lean();
  if (!target) return res.status(404).end();
  const photo = await getProfilePhoto(target.telegramId);
  if (!photo) return res.status(404).end();
  res.set('Content-Type', photo.contentType);
  res.set('Cache-Control', 'private, max-age=3600');
  res.send(photo.buffer);
}));

// Boshqa user profili: username, ballar va oxirgi 5 ta o'yinchi
router.get('/users/:userId/profile', requireAuth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.userId).select('username firstName club points').lean();
  if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });

  const last = await OwnedPlayer.find({ owner: user._id })
    .sort({ createdAt: -1 })
    .limit(5)
    .populate('player')
    .lean();

  res.json({
    id: String(user._id),
    username: user.username,
    firstName: user.firstName,
    club: serializeClub(user),
    points: user.points,
    telegramLink: user.username ? `https://t.me/${user.username}` : null,
    lastPlayers: last.filter((o) => o.player).map((o) => serializePlayer(o.player)),
  });
}));

module.exports = router;
