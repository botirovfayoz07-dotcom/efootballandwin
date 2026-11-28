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

for (const [path, Model] of Object.entries(LISTS)) {
  router.get(`/${path}`, asyncHandler(async (req, res) => {
    res.json(await Model.find().sort({ name: 1 }).lean());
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

  router.delete(`/${path}/:id`, asyncHandler(async (req, res) => {
    await Model.findByIdAndDelete(req.params.id);
    res.json({ deleted: true });
  }));
}

module.exports = router;
