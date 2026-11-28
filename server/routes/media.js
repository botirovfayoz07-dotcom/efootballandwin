const express = require('express');
const mongoose = require('mongoose');
const Player = require('../models/Player');
const Country = require('../models/Country');
const { DATA_RE } = require('../services/mediaService');
const { asyncHandler } = require('../utils/asyncHandler');

// Ochiq (autentifikatsiyasiz) rasm marshrutlari: <img src> so'rovlarida token yuborilmaydi
const router = express.Router();

function send(res, raw) {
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

module.exports = router;
