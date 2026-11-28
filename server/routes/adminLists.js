const express = require('express');
const Club = require('../models/Club');
const Country = require('../models/Country');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { AppError } = require('../errors');

const router = express.Router();
router.use(requireAuth, requireAdmin);

// Klublar va davlatlar: ro'yxat, qo'shish, o'chirish
const LISTS = { clubs: Club, countries: Country };
const { mediaUrl, isMediaUrl } = require('../services/mediaService');
const FLAG_RE = /^(data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+|https:\/\/\S+)$/;
const MAX_FLAG_CHARS = 2.8e6; // ~2 MB

for (const [path, Model] of Object.entries(LISTS)) {
  router.get(`/${path}`, asyncHandler(async (req, res) => {
    const items = await Model.find().sort({ name: 1 }).lean();
    // Bayroqlar havola ko'rinishida (ro'yxat yengil bo'lishi uchun)
    if (path === 'countries') items.forEach((c) => { c.flagUrl = mediaUrl('flag', c._id, c.flagUrl); });
    res.json(items);
  }));

  router.post(`/${path}`, asyncHandler(async (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (name.length < 2 || name.length > 60) throw new AppError(400, "Nom 2–60 belgi bo'lsin");
    try {
      const doc = await Model.create({ name });
      res.status(201).json(doc);
    } catch (err) {
      if (err.code === 11000) throw new AppError(409, 'Bu nom allaqachon bor');
      throw err;
    }
  }));

  router.put(`/${path}/:id`, asyncHandler(async (req, res) => {
    const set = {};
    if (req.body?.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (name.length < 2 || name.length > 60) throw new AppError(400, "Nom 2–60 belgi bo'lsin");
      set.name = name;
    }
    if (req.body?.flagUrl !== undefined) {
      if (path !== 'countries') throw new AppError(400, "Bu ro'yxat uchun rasm yo'q");
      const flag = String(req.body.flagUrl || '');
      // Ro'yxatdan olingan havola — o'zgarmagan bayroq, qayta yozilmaydi
      if (!isMediaUrl(flag)) {
        if (flag && !FLAG_RE.test(flag)) throw new AppError(400, "Bayroq: rasm (PNG/JPG/WEBP) yoki https havola bo'lsin");
        if (flag.length > MAX_FLAG_CHARS) throw new AppError(400, "Bayroq rasmi 1.5 MB dan katta bo'lmasin");
        set.flagUrl = flag;
      }
    }
    if (!Object.keys(set).length) {
      const same = await Model.findById(req.params.id).lean();
      if (!same) throw new AppError(404, 'Topilmadi');
      same.flagUrl = mediaUrl('flag', same._id, same.flagUrl);
      return res.json(same);
    }
    try {
      const doc = await Model.findByIdAndUpdate(req.params.id, { $set: set }, { new: true }).lean();
      if (!doc) throw new AppError(404, 'Topilmadi');
      res.json(doc);
    } catch (err) {
      if (err.code === 11000) throw new AppError(409, 'Bu nom allaqachon bor');
      throw err;
    }
  }));

  router.delete(`/${path}/:id`, asyncHandler(async (req, res) => {
    await Model.findByIdAndDelete(req.params.id);
    res.json({ deleted: true });
  }));
}

module.exports = router;
