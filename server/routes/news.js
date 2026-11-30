const express = require('express');
const mongoose = require('mongoose');
const News = require('../models/News');
const NewsRead = require('../models/NewsRead');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { AppError } = require('../errors');

const router = express.Router();
router.use(requireAuth);

async function unreadCount(userId) {
  const readIds = await NewsRead.distinct('news', { user: userId });
  return News.countDocuments({ isPublished: true, _id: { $nin: readIds } });
}

// Yangiliklar ro'yxati: har biri uchun shu foydalanuvchining o'qilgan holati
router.get('/', asyncHandler(async (req, res) => {
  const items = await News.find({ isPublished: true }).sort({ publishedAt: -1 }).limit(50).lean();
  const reads = await NewsRead.find({ user: req.user._id, news: { $in: items.map((n) => n._id) } }).select('news').lean();
  const readSet = new Set(reads.map((r) => String(r.news)));
  res.json(items.map((n) => ({
    id: String(n._id),
    title: n.title,
    body: n.body,
    imageUrl: n.imageUrl,
    publishedAt: n.publishedAt,
    read: readSet.has(String(n._id)),
  })));
}));

// Qizil belgi uchun
router.get('/unread-count', asyncHandler(async (req, res) => {
  res.json({ unread: await unreadCount(req.user._id) });
}));

// Yangilik ochilganda chaqiriladi: o'qilgan deb belgilaydi (takroriy chaqiriq zarar qilmaydi)
router.post('/:id/read', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError(400, "Noto'g'ri ID");
  if (!(await News.exists({ _id: req.params.id, isPublished: true }))) throw new AppError(404, 'Yangilik topilmadi');
  try {
    await NewsRead.updateOne({ user: req.user._id, news: req.params.id }, { $setOnInsert: { readAt: new Date() } }, { upsert: true });
  } catch (err) {
    if (err.code !== 11000) throw err; // ikki parallel so'rov: natija bir xil
  }
  res.json({ read: true, unread: await unreadCount(req.user._id) });
}));

module.exports = router;
