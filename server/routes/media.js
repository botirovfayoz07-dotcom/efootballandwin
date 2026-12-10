const express = require('express');
const mongoose = require('mongoose');
const Player = require('../models/Player');
const Country = require('../models/Country');
const Manager = require('../models/Manager');
const { DATA_RE } = require('../services/mediaService');
const { asyncHandler } = require('../utils/asyncHandler');
const tgPhotos = require('../services/tgPhotoStore');

// Ochiq (autentifikatsiyasiz) rasm marshrutlari: <img src> so'rovlarida token yuborilmaydi
const router = express.Router();

async function send(res, raw) {
  if (tgPhotos.isTgRef(raw)) {
    try {
      const { buffer, contentType } = await tgPhotos.resolve(raw);
      res.set('Content-Type', contentType);
      res.set('Content-Length', String(buffer.length));
      res.set('Cache-Control', 'public, max-age=86400');
      return res.end(buffer);
    } catch (err) {
      console.error('Telegram rasm olinmadi:', err.message);
      return res.status(502).end();
    }
  }
  const m = DATA_RE.exec(String(raw || '').trim());
  if (!m) return res.status(404).end();
  const bytes = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  res.set('Content-Type', m[1]);
  res.set('Content-Length', String(bytes.length));
  res.set('Cache-Control', 'public, max-age=86400');
  return res.end(bytes);
}

router.get('/player/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).end();
  const p = await Player.findById(req.params.id).select('photoUrl').lean();
  return send(res, p?.photoUrl);
}));

router.get('/flag/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).end();
  const c = await Country.findById(req.params.id).select('flagUrl').lean();
  return send(res, c?.flagUrl);
}));

router.get('/manager/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).end();
  const m = await Manager.findById(req.params.id).select('imageUrl').lean();
  return send(res, m?.imageUrl);
}));

module.exports = router;
