const express = require('express');
const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth);

// Top 100 ro'yxati hamma uchun bir xil — 15 soniya xotirada saqlanadi (har so'rovda bazaga bormaslik uchun).
// "isMe" belgisi keshga kirmaydi, har so'rovda alohida hisoblanadi.
const CACHE_MS = 15 * 1000;
let cache = { at: 0, top: null, loading: null };

function invalidateCache() {
  cache = { at: 0, top: null, loading: null };
}

async function loadTop() {
  if (cache.top && Date.now() - cache.at < CACHE_MS) return cache.top;
  if (!cache.loading) {
    cache.loading = User.find({ isBot: { $ne: true } })
      .sort({ points: -1, createdAt: 1 })
      .limit(100)
      .select('username firstName points club.name')
      .lean()
      .then((top) => { cache = { at: Date.now(), top, loading: null }; return top; })
      .catch((err) => { cache.loading = null; throw err; });
  }
  return cache.loading;
}

// Umumiy ballar bo'yicha top 100
router.get('/', asyncHandler(async (req, res) => {
  const top = await loadTop();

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

router.invalidateCache = invalidateCache;
module.exports = router;
