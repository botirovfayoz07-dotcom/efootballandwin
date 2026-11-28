const express = require('express');
const Player = require('../models/Player');
const Pack = require('../models/Pack');
const User = require('../models/User');
const MarketListing = require('../models/MarketListing');
const News = require('../models/News');
const OwnedPlayer = require('../models/OwnedPlayer');
const CoinPackage = require('../models/CoinPackage');
const coinService = require('../services/coinService');
const referralService = require('../services/referralService');
const generalSettings = require('../services/generalSettings');
const pointsService = require('../services/pointsService');
const newsBroadcast = require('../services/newsBroadcastService');
const notify = require('../services/notifyService');
const { requireAuth, requireAdmin, idempotencyKey } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { AppError } = require('../errors');
const admin = require('../services/adminService');
const { serializePlayer } = require('../services/serializers');

const router = express.Router();
router.use(requireAuth, requireAdmin);

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));
const PLAYER_FIELDS = ['name', 'photoUrl', 'club', 'country', 'position', 'rating', 'price', 'mood', 'category', 'isActive'];
const { isMediaUrl } = require('../services/mediaService');
const { isPhotoUrl, saveDataUrl, removePhoto } = require('../services/photoStorage');

// Forma ro'yxatdagi rasm havolasini qaytarib yuborsa — rasm o'zgarmagan, qayta yozilmaydi
const playerBody = async (body) => {
  const b = { ...(body || {}) };
  if (isMediaUrl(b.photoUrl)) delete b.photoUrl;
  else if (typeof b.photoUrl === 'string' && b.photoUrl.startsWith('data:image/')) {
    // Eski usul (base64): faylga aylantirib photos/players/ ga yozamiz
    try {
      b.photoUrl = await saveDataUrl(b.photoUrl, 'players');
    } catch (err) {
      throw new AppError(400, err.message);
    }
  } else if (b.photoUrl !== undefined && b.photoUrl !== '' && !isPhotoUrl(b.photoUrl) && !/^https:\/\//.test(b.photoUrl)) {
    throw new AppError(400, "Rasm noto'g'ri");
  }
  return b;
};

/* ----- O'yinchilar katalogi ----- */
router.get('/players', asyncHandler(async (req, res) => {
  const q = req.query.category ? { category: req.query.category } : {};
  const players = await Player.find(q).sort({ code: 1 }).lean();
  res.json(players.map((p) => ({ ...serializePlayer(p), isActive: p.isActive })));
}));

router.post('/players', asyncHandler(async (req, res) => {
  const code = await admin.nextPlayerCode();
  const player = await Player.create({ ...pick(await playerBody(req.body), PLAYER_FIELDS), code });
  res.status(201).json(serializePlayer(player));
}));

router.put('/players/:id', asyncHandler(async (req, res) => {
  const player = await Player.findById(req.params.id);
  if (!player) throw new AppError(404, "O'yinchi topilmadi");
  const oldPhoto = player.photoUrl;
  Object.assign(player, pick(await playerBody(req.body), PLAYER_FIELDS));
  await player.save();
  if (oldPhoto && oldPhoto !== player.photoUrl) await removePhoto(oldPhoto); // almashtirilgan eski fayl o'chadi
  // O'yinchi bali o'zgarsa, uning egalari reytingi ham yangilanadi
  await pointsService.recalcForPlayer(player._id);
  res.json(serializePlayer(player));
}));

// Butunlay o'chirish: egalaridan, packlardan va sotuvdan olinadi
router.delete('/players/:id', asyncHandler(async (req, res) => {
  res.json(await admin.deletePlayer({
    actorId: req.user._id,
    playerId: req.params.id,
    idempotencyKey: idempotencyKey(req),
  }));
}));

/* ----- Packlar ----- */
router.get('/packs', asyncHandler(async (req, res) => {
  const packs = await Pack.find().sort({ createdAt: -1 }).lean();
  res.json(packs.map((p) => ({ ...p, id: String(p._id), entries: p.entries.map((e) => ({ playerId: String(e.player), weight: e.weight })) })));
}));

function normalizeEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((e) => ({ player: e.playerId, weight: e.weight ?? null }));
}

router.post('/packs', asyncHandler(async (req, res) => {
  const pack = await Pack.create({
    ...pick(req.body, ['name', 'category', 'price', 'openLimit', 'description', 'imageUrl', 'isActive']),
    entries: normalizeEntries(req.body.entries),
  });
  res.status(201).json({ id: String(pack._id) });
}));

router.put('/packs/:id', asyncHandler(async (req, res) => {
  const pack = await Pack.findById(req.params.id);
  if (!pack) throw new AppError(404, 'Pack topilmadi');
  Object.assign(pack, pick(req.body, ['name', 'category', 'price', 'openLimit', 'description', 'imageUrl', 'isActive']));
  if (req.body.entries) pack.entries = normalizeEntries(req.body.entries);
  await pack.save();
  res.json({ id: String(pack._id) });
}));

router.delete('/packs/:id', asyncHandler(async (req, res) => {
  await Pack.findByIdAndDelete(req.params.id);
  res.json({ deleted: true });
}));

// Bonus pack berish — body: { userId, quantity }
router.post('/packs/:id/grant', asyncHandler(async (req, res) => {
  const quantity = Math.max(1, Math.min(100, Number(req.body.quantity) || 1));
  const result = await admin.grantBonusPack({
    actorId: req.user._id,
    targetId: req.body.userId,
    packId: req.params.id,
    quantity,
    idempotencyKey: idempotencyKey(req),
  });
  const pack = await Pack.findById(req.params.id).select('name').lean();
  if (pack) notify.notifyPackGift(req.body.userId, pack.name, quantity);
  res.json(result);
}));

/* ----- Foydalanuvchilar ----- */
router.get('/users', asyncHandler(async (req, res) => {
  const q = req.query.q ? { $or: [{ username: new RegExp(req.query.q, 'i') }, { firstName: new RegExp(req.query.q, 'i') }] } : {};
  const users = await User.find(q).sort({ points: -1 }).limit(200).lean();
  res.json(users.map((u) => ({ id: String(u._id), telegramId: u.telegramId, username: u.username, firstName: u.firstName, role: u.role, coins: u.coins, goldCoins: u.goldCoins || 0, points: u.points })));
}));

// Balans o'zgartirish — body: { coinsDelta?, pointsDelta? }
router.patch('/users/:id/balance', asyncHandler(async (req, res) => {
  const coinsDelta = Number(req.body.coinsDelta) || 0;
  const goldDelta = Number(req.body.goldDelta) || 0;
  const result = await admin.adjustBalance({
    actorId: req.user._id,
    targetId: req.params.id,
    coinsDelta,
    goldDelta,
    pointsDelta: Number(req.body.pointsDelta) || 0,
    idempotencyKey: idempotencyKey(req),
  });
  // Faqat qo'shish (sovg'a) haqida xabar; ayirish bo'lsa xabar yo'q
  notify.notifyCoinGift(req.params.id, { coins: coinsDelta, gold: goldDelta });
  res.json(result);
}));

// O'yinchi berish — body: { playerId }
router.post('/users/:id/players', asyncHandler(async (req, res) => {
  const result = await admin.grantPlayer({
    actorId: req.user._id,
    targetId: req.params.id,
    playerId: req.body.playerId,
    idempotencyKey: idempotencyKey(req),
  });
  const player = await Player.findById(req.body.playerId).select('name').lean();
  if (player) notify.notifyPlayerGift(req.params.id, player.name);
  res.json(result);
}));

router.delete('/users/:id/players/:ownedId', asyncHandler(async (req, res) => {
  res.json(await admin.revokePlayer({
    actorId: req.user._id,
    targetId: req.params.id,
    ownedId: req.params.ownedId,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.post('/users/:id/reset', asyncHandler(async (req, res) => {
  res.json(await admin.resetUserCollection({
    actorId: req.user._id,
    targetId: req.params.id,
    idempotencyKey: idempotencyKey(req),
  }));
}));

// Hammasini tozalash — body: { confirm: "RESET" }
router.post('/reset-all', asyncHandler(async (req, res) => {
  if (req.body?.confirm !== 'RESET') throw new AppError(400, "Tasdiqlash uchun confirm: \"RESET\" yuboring");
  res.json(await admin.resetAllCollections({ actorId: req.user._id, idempotencyKey: idempotencyKey(req) }));
}));

// Foydalanuvchining barcha o'yinchilari (kolleksiya ko'rish uchun)
router.get('/users/:id/players', asyncHandler(async (req, res) => {
  const owned = await OwnedPlayer.find({ owner: req.params.id })
    .sort({ createdAt: -1 })
    .populate('player')
    .lean();
  res.json(
    owned
      .filter((o) => o.player)
      .map((o) => ({ ownedId: String(o._id), source: o.source, player: serializePlayer(o.player) }))
  );
}));

/* ----- Market ----- */
router.get('/market', asyncHandler(async (req, res) => {
  const listings = await MarketListing.find().sort({ createdAt: -1 }).limit(200).populate('player').lean();
  res.json(listings.filter((l) => l.player).map((l) => ({ id: String(l._id), status: l.status, price: l.price, currency: l.currency || 'coin', player: serializePlayer(l.player) })));
}));

router.post('/market', asyncHandler(async (req, res) => {
  res.json(await admin.createListing({
    actorId: req.user._id,
    playerId: req.body.playerId,
    price: Number(req.body.price),
    currency: req.body.currency,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.delete('/market/:id', asyncHandler(async (req, res) => {
  res.json(await admin.cancelListing({ actorId: req.user._id, listingId: req.params.id, idempotencyKey: idempotencyKey(req) }));
}));

/* ----- Coin paketlari, to'lovlar, karta sozlamalari ----- */
router.get('/coin-packages', asyncHandler(async (req, res) => {
  const list = await CoinPackage.find().sort({ priceUzs: 1 }).lean();
  res.json(list.map((c) => ({ ...c, id: String(c._id) })));
}));

router.post('/coin-packages', asyncHandler(async (req, res) => {
  const pkg = await CoinPackage.create(pick(req.body, ['title', 'coins', 'priceUzs', 'currency', 'isActive']));
  res.status(201).json({ id: String(pkg._id) });
}));

router.put('/coin-packages/:id', asyncHandler(async (req, res) => {
  const pkg = await CoinPackage.findById(req.params.id);
  if (!pkg) throw new AppError(404, 'Paket topilmadi');
  Object.assign(pkg, pick(req.body, ['title', 'coins', 'priceUzs', 'currency', 'isActive']));
  await pkg.save();
  res.json({ id: String(pkg._id) });
}));

router.delete('/coin-packages/:id', asyncHandler(async (req, res) => {
  await CoinPackage.findByIdAndDelete(req.params.id);
  res.json({ deleted: true });
}));

router.get('/payments', asyncHandler(async (req, res) => {
  res.json(await coinService.listPayments(req.query.status || 'pending'));
}));

router.post('/payments/:id/approve', asyncHandler(async (req, res) => {
  res.json(await coinService.approvePayment({
    actorId: req.user._id,
    requestId: req.params.id,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.post('/payments/:id/reject', asyncHandler(async (req, res) => {
  res.json(await coinService.rejectPayment({
    actorId: req.user._id,
    requestId: req.params.id,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.get('/settings', asyncHandler(async (req, res) => {
  res.json(await coinService.getSettings());
}));

router.put('/settings', asyncHandler(async (req, res) => {
  res.json(await coinService.saveSettings(req.body || {}));
}));

/* ----- Umumiy: yangi userga beriladigan boshlang'ich coin ----- */
router.get('/general-settings', asyncHandler(async (req, res) => {
  res.json(await generalSettings.getGeneralSettings());
}));

router.put('/general-settings', asyncHandler(async (req, res) => {
  res.json(await generalSettings.saveGeneralSettings(req.body || {}));
}));

/* ----- Taklif bonusi (do'st taklif qilganda beriladigan coin) ----- */
router.get('/referral-settings', asyncHandler(async (req, res) => {
  res.json(await referralService.getReferralSettings());
}));

router.put('/referral-settings', asyncHandler(async (req, res) => {
  res.json(await referralService.saveReferralSettings(req.body || {}));
}));

/* ----- Yangiliklar ----- */
router.get('/news', asyncHandler(async (req, res) => {
  res.json(await News.find().sort({ createdAt: -1 }).lean());
}));

router.post('/news', asyncHandler(async (req, res) => {
  const item = await News.create({ ...pick(req.body, ['title', 'body', 'imageUrl', 'isPublished']), publishedAt: req.body.isPublished ? new Date() : null });
  if (item.isPublished && req.body.notify !== false) await newsBroadcast.queue(item._id);
  res.status(201).json(item);
}));

router.put('/news/:id', asyncHandler(async (req, res) => {
  const item = await News.findById(req.params.id);
  if (!item) throw new AppError(404, 'Yangilik topilmadi');
  const wasPublished = item.isPublished;
  Object.assign(item, pick(req.body, ['title', 'body', 'imageUrl', 'isPublished']));
  if (item.isPublished && !wasPublished) item.publishedAt = new Date();
  await item.save();
  if (item.isPublished && req.body.notify !== false) await newsBroadcast.queue(item._id);
  res.json(item);
}));

router.delete('/news/:id', asyncHandler(async (req, res) => {
  await News.findByIdAndDelete(req.params.id);
  res.json({ deleted: true });
}));

module.exports = router;
