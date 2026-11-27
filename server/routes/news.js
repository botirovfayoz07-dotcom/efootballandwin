const express = require('express');
const News = require('../models/News');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  const items = await News.find({ isPublished: true }).sort({ publishedAt: -1 }).limit(50).lean();
  res.json(items.map((n) => ({ id: String(n._id), title: n.title, body: n.body, imageUrl: n.imageUrl, publishedAt: n.publishedAt })));
}));

module.exports = router;
