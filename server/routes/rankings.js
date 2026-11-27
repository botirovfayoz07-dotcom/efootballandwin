const express = require('express');
const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth);

// Umumiy ballar bo'yicha top 100
router.get('/', asyncHandler(async (req, res) => {
  const top = await User.find({})
    .sort({ points: -1, createdAt: 1 })
    .limit(100)
    .select('username firstName points club.name')
    .lean();

  res.json(
    top.map((u, i) => ({
      rank: i + 1,
      id: String(u._id),
      username: u.username,
      name: u.club?.name || u.firstName,
      points: u.points,
      isMe: String(u._id) === String(req.user._id),
    }))
  );
}));

module.exports = router;
