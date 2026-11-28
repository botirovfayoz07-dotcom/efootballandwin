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
const { isPhotoUrl, saveDataUrl, removePhoto } = require('../services/photoStorage');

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
    let oldFlag = '';
    if (req.body?.flagUrl !== undefined) {
      if (path !== 'countries') throw new AppError(400, "Bu ro'yxat uchun rasm yo'q");
      const flag = String(req.body.flagUrl || '');
      // Ro'yxatdan olingan havola — o'zgarmagan bayroq, qayta yozilmaydi
      if (!isMediaUrl(flag)) {
        const current = await Model.findById(req.params.id).select('flagUrl').lean();
        if (!current) throw new AppError(404, 'Topilmadi');
        if (flag === current.flagUrl) {
          // o'zgarmagan
        } else if (flag === '' || isPhotoUrl(flag) || /^https:\/\//.test(flag)) {
          set.flagUrl = flag; // photos/flags/ dagi fayl yo'li (yoki https havola, yoki bo'sh = olib tashlash)
        } else if (flag.startsWith('data:image/')) {
          // Eski usul (base64): faylga aylantirib saqlaymiz
          try {
            set.flagUrl = await saveDataUrl(flag, 'flags');
          } catch (err) {
            throw new AppError(400, err.message);
          }
        } else {
          throw new AppError(400, "Bayroq: rasm (PNG/JPG/WEBP/GIF) bo'lsin");
        }
        oldFlag = current.flagUrl;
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
      if (oldFlag && oldFlag !== doc.flagUrl) await removePhoto(oldFlag); // almashtirilgan eski fayl o'chadi
      if (path === 'countries') doc.flagUrl = mediaUrl('flag', doc._id, doc.flagUrl);
      res.json(doc);
    } catch (err) {
      if (err.code === 11000) throw new AppError(409, 'Bu nom allaqachon bor');
      throw err;
    }
  }));

  router.delete(`/${path}/:id`, asyncHandler(async (req, res) => {
    const gone = await Model.findByIdAndDelete(req.params.id).lean();
    if (path === 'countries' && gone?.flagUrl) await removePhoto(gone.flagUrl);
    res.json({ deleted: true });
  }));
}

module.exports = router;
