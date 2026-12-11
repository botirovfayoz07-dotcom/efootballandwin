const express = require('express');
const mongoose = require('mongoose');
const Player = require('../models/Player');
const Pack = require('../models/Pack');
const User = require('../models/User');
const MarketListing = require('../models/MarketListing');
const News = require('../models/News');
const OwnedPlayer = require('../models/OwnedPlayer');
const MatchQueue = require('../models/MatchQueue');
const NewsRead = require('../models/NewsRead');
const { escapeRegex } = require('../utils/escapeRegex');
const { broadcast } = require('../realtime/emitter');
const CoinPackage = require('../models/CoinPackage');
const coinService = require('../services/coinService');
const referralService = require('../services/referralService');
const generalSettings = require('../services/generalSettings');
const pointsService = require('../services/pointsService');
const newsBroadcast = require('../services/newsBroadcastService');
const catchNewsService = require('../services/catchNewsService');
const subscriptionService = require('../services/subscriptionService');
const miniMatchService = require('../services/miniMatchService');

const notify = require('../services/notifyService');
const { requireAuth, requireAdmin, idempotencyKey } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { AppError } = require('../errors');
const admin = require('../services/adminService');
const ChannelPost = require('../models/ChannelPost');
const { parsePostText, parsePostUrl, resolveClubAndCountry, STAT_KEYS } = require('../services/botPlayerWizard');
const efhubImporter = require('../services/efhubImporter');
const { PACK_CATEGORIES } = require('../utils/categories');
const { serializePlayer } = require('../services/serializers');


const router = express.Router();

router.use(requireAuth, requireAdmin);

router.get('/subscription-settings', asyncHandler(async (req, res) => {
  res.json(await subscriptionService.getSettings());
}));

router.put('/subscription-settings', asyncHandler(async (req, res) => {
  res.json(await subscriptionService.saveSettings(req.body || {}));
}));

router.get('/mini-match-settings', asyncHandler(async (req, res) => {
  res.json(await miniMatchService.getSettings());
}));

router.put('/mini-match-settings', asyncHandler(async (req, res) => {
  res.json(await miniMatchService.saveSettings(req.body || {}));
}));

router.get('/mini-matches', asyncHandler(async (req, res) => {
  res.json(await miniMatchService.adminList(req.query.limit));
}));

router.delete('/mini-matches', asyncHandler(async (req, res) => {
  const all = req.query.all === '1' || req.body?.all === true;
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
  res.json(await miniMatchService.adminDeleteMatches({ ids, all }));
}));

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));
const PLAYER_FIELDS = ['name', 'photoUrl', 'club', 'country', 'position', 'additionalPositions', 'height', 'weakFootAccuracy', 'rating', 'maxRating', 'stats', 'price', 'mood', 'category', 'isActive'];
const { isMediaUrl } = require('../services/mediaService');
const { saveImage } = require('../services/photoStore');
const tgPhotos = require('../services/tgPhotoStore');

// Forma ro'yxatdagi rasm havolasini qaytarib yuborsa — rasm o'zgarmagan, qayta yozilmaydi
const playerBody = async (body) => {
  const b = { ...(body || {}) };
  if (b.photoUrl !== undefined) {
    if (isMediaUrl(b.photoUrl)) delete b.photoUrl; // ro'yxatdan olingan — o'zgarmagan
    else if (tgPhotos.isTgRef(b.photoUrl)) { /* allaqachon kanalda */ }
    else if (tgPhotos.isEnabled() && /^data:image\//.test(b.photoUrl)) b.photoUrl = await tgPhotos.uploadToChannel(b.photoUrl);
    else b.photoUrl = saveImage('player', b.photoUrl); // kanal sozlanmagan — eski usul
  }
  return b;
};

// Statistika: faqat ruxsat etilgan kalitlar, qiymat 0..99 butun son (bo'sh = o'chirish)
function validateStats(body) {
  if (body.stats === undefined) return;
  const src = body.stats && typeof body.stats === 'object' ? body.stats : {};
  const out = {};
  for (const [k, v] of Object.entries(src)) {
    if (!STAT_KEYS.includes(k)) throw new AppError(400, `Noma'lum statistika: ${k}`);
    if (v === null || v === '' || v === undefined) continue;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 99) throw new AppError(400, `${k} 0 dan 99 gacha butun son bo'lsin`);
    out[k] = n;
  }
  body.stats = out;
}

// Maksimal reyting: bo'sh yoki null bo'lsa umumiy 120. Bo'lsa — 1..120 butun son va joriy reytingdan kam emas.
function validateMaxRating(body, currentRating) {
  if (body.maxRating === undefined) return;
  if (body.maxRating === null || body.maxRating === '') { body.maxRating = null; return; }
  const max = Number(body.maxRating);
  if (!Number.isInteger(max) || max < 1 || max > 120) {
    throw new AppError(400, "Maksimal reyting 1 dan 120 gacha butun son bo'lsin");
  }
  const rating = body.rating !== undefined ? Number(body.rating) : currentRating;
  if (Number.isFinite(rating) && max < rating) {
    throw new AppError(400, `Maksimal reyting (${max}) joriy reytingdan (${rating}) kam bo'lmasligi kerak`);
  }
  body.maxRating = max;
}

/* ----- O'yinchilar katalogi ----- */
router.get('/players', asyncHandler(async (req, res) => {
  const q = req.query.category ? { category: req.query.category } : {};
  const players = await Player.find(q).sort({ code: 1 }).lean();
  res.json(players.map((p) => ({ ...serializePlayer(p), isActive: p.isActive })));
}));

router.get('/players/export', asyncHandler(async (req, res) => {
  const players = await Player.find({}).sort({ code: 1 }).lean();
  const format = String(req.query.format || 'json').toLowerCase();
  if (format === 'csv') {
    const csvCell = (v) => {
      const s = String(v ?? '');
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = ['code', 'name', 'position', 'rating', 'maxRating', 'price', 'club', 'country', 'category', 'efhubId', 'isActive'];
    const lines = [header.join(',')];
    for (const p of players) {
      lines.push([
        p.code ?? '',
        p.name || '',
        p.position || 'CF',
        p.rating ?? 70,
        p.maxRating ?? '',
        p.price ?? 0,
        p.club || '',
        p.country || '',
        p.category || 'box',
        p.efhubId || '',
        p.isActive !== false ? 'true' : 'false',
      ].map(csvCell).join(','));
    }
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="players.csv"');
    return res.send(`\uFEFF${lines.join('\r\n')}`);
  }
  res.json({
    exportedAt: new Date().toISOString(),
    count: players.length,
    players: players.map((p) => ({
      code: p.code,
      efhubId: p.efhubId || '',
      name: p.name,
      position: p.position,
      rating: p.rating,
      maxRating: p.maxRating || null,
      price: p.price || 0,
      club: p.club || '',
      country: p.country || '',
      category: p.category || 'box',
      height: p.height || 178,
      weakFootAccuracy: p.weakFootAccuracy || 2,
      additionalPositions: Array.isArray(p.additionalPositions) ? p.additionalPositions : [],
      stats: p.stats || {},
      photoUrl: p.photoUrl || '',
      isActive: p.isActive !== false,
    })),
  });
}));

router.post('/players/import', asyncHandler(async (req, res) => {
  const list = Array.isArray(req.body?.players) ? req.body.players : (Array.isArray(req.body) ? req.body : null);
  if (!list || !list.length) throw new AppError(400, "Import uchun players[] massivi yuboring");
  if (list.length > 500) throw new AppError(400, "Bir martada ko'pi bilan 500 ta o'yinchi import qilinadi");
  const mode = req.body?.mode === 'upsert' ? 'upsert' : 'skip';

  let nextCode = await admin.nextPlayerCode();
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const errors = [];

  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object') { errors.push(`#${i + 1}: noto'g'ri obyekt`); continue; }
    const name = String(raw.name || '').trim();
    const rating = Math.floor(Number(raw.rating));
    if (!name || !Number.isFinite(rating) || rating < 1 || rating > 120) {
      errors.push(`#${i + 1} (${name || '?'}): ism yoki reyting noto'g'ri`);
      continue;
    }
    const category = PACK_CATEGORIES.includes(raw.category) ? raw.category : 'box';
    const position = String(raw.position || 'CF').trim() || 'CF';
    const maxRating = raw.maxRating ? Math.min(120, Math.max(rating, Math.floor(Number(raw.maxRating)))) : null;
    const efhubId = raw.efhubId ? String(raw.efhubId).trim() : '';

    let existing = null;
    if (efhubId) existing = await Player.findOne({ efhubId });
    if (!existing) existing = await Player.findOne({ name, category });

    if (existing) {
      if (mode !== 'upsert') {
        skipped += 1;
        continue;
      }
      existing.position = position;
      existing.rating = rating;
      existing.maxRating = maxRating;
      if (raw.price !== undefined) existing.price = Math.max(0, Math.floor(Number(raw.price) || 0));
      if (raw.club !== undefined) existing.club = String(raw.club || '').trim();
      if (raw.country !== undefined) existing.country = String(raw.country || '').trim();
      if (raw.stats && typeof raw.stats === 'object') existing.stats = raw.stats;
      if (Array.isArray(raw.additionalPositions)) existing.additionalPositions = raw.additionalPositions;
      if (raw.isActive !== undefined) existing.isActive = !!raw.isActive;
      await existing.save();
      updated += 1;
    } else {
      await Player.create({
        code: nextCode++,
        efhubId,
        name,
        position,
        rating,
        maxRating,
        price: Math.max(0, Math.floor(Number(raw.price) || 0)),
        club: String(raw.club || '').trim(),
        country: String(raw.country || '').trim(),
        category,
        height: Number(raw.height) || 178,
        weakFootAccuracy: Number(raw.weakFootAccuracy) || 2,
        additionalPositions: Array.isArray(raw.additionalPositions) ? raw.additionalPositions : [],
        stats: raw.stats && typeof raw.stats === 'object' ? raw.stats : {},
        photoUrl: typeof raw.photoUrl === 'string' ? raw.photoUrl : '',
        isActive: raw.isActive !== false,
      });
      created += 1;
    }
  }
  res.json({ created, updated, skipped, errors: errors.slice(0, 20) });
}));

// Kanal posti yoki eFHUB havolasi orqali yaratish (eFHUB ma'lumoti kanalga ham zaxiralanadi)
router.post('/players/from-channel', asyncHandler(async (req, res) => {
  const { url, channelUrl, category } = req.body || {};
  const rawUrl = String(url || channelUrl || '').trim();

  let parsed;
  let club = '';
  let country = '';
  let photoUrl = '';
  let importSource = 'channel';
  let backedUpToChannel = false;

  if (efhubImporter.parseEfhubUrl(rawUrl)) {
    const imported = await efhubImporter.importFromEfhub(rawUrl);
    parsed = imported.parsed;
    club = imported.club;
    country = imported.country;
    photoUrl = imported.photoUrl;
    importSource = imported.importSource;
    backedUpToChannel = !!imported.backedUpToChannel;
  } else {
    const ref = parsePostUrl(rawUrl);
    if (!ref) {
      throw new AppError(400, "Havola noto'g'ri. Telegram kanal (t.me/...) yoki efhub.com/players/... havolasini kiriting");
    }
    const post = await ChannelPost.findOne(
      ref.chatId ? { chatId: ref.chatId, messageId: ref.messageId } : { chatUsername: ref.chatUsername, messageId: ref.messageId }
    ).lean();
    if (!post) throw new AppError(404, "Bu post topilmadi. Bot kanalda admin bo'lishi va post bot ulangandan keyin yuborilgan bo'lishi kerak");
    if (!post.photoFileId) throw new AppError(400, "Postda rasm yo'q");
    parsed = parsePostText(post.text);
    if (parsed.error) throw new AppError(400, `Postni o'qib bo'lmadi: ${parsed.error}`);
    const resolved = await resolveClubAndCountry(parsed.club, parsed.country);
    club = resolved.club;
    country = resolved.country;
    photoUrl = `tg:${post.photoFileId}`;
  }

  const mx = { maxRating: parsed.maxRating };
  validateMaxRating(mx, parsed.rating);
  const finalCategory = PACK_CATEGORIES.includes(category) ? category : 'box';
  const code = await admin.nextPlayerCode();
  const player = await Player.create({
    code,
    efhubId: parsed.efhubId || '',
    maxRating: mx.maxRating ?? null,
    height: parsed.height || 178,
    weakFootAccuracy: parsed.weakFootAccuracy || 2,
    additionalPositions: Array.isArray(parsed.additionalPositions) ? parsed.additionalPositions : [],
    name: parsed.name,
    rating: parsed.rating,
    position: parsed.position,
    price: parsed.price,
    stats: parsed.stats,
    photoUrl,
    club,
    country,
    category: finalCategory,
  });
  res.status(201).json({ ...serializePlayer(player), importSource, backedUpToChannel });
}));

// Eski o'yinchilarning pozitsiya reytinglari, statlari va qo'shimcha pozitsiyalarini eFHUB / kanaldan qayta chaqirib yangilash
router.post('/players/resync', asyncHandler(async (req, res) => {
  const summary = await efhubImporter.resyncExistingPlayers({ onlyMissing: !!req.body?.onlyMissing });
  res.json(summary);
}));

router.post('/players/:id/resync', asyncHandler(async (req, res) => {
  const player = await Player.findById(req.params.id);
  if (!player) throw new AppError(404, "O'yinchi topilmadi");
  const rawUrl = String(req.body?.url || req.body?.efhubUrl || '').trim();
  if (rawUrl) {
    const ref = /^\d+$/.test(rawUrl) ? { efhubId: rawUrl } : efhubImporter.parseEfhubUrl(rawUrl);
    if (!ref) throw new AppError(400, "eFHUB havolasi noto'g'ri");
    await Player.updateOne({ _id: player._id }, { $set: { efhubId: ref.efhubId } });
  }
  const summary = await efhubImporter.resyncExistingPlayers({ playerIds: [player._id] });
  const updated = await Player.findById(player._id).lean();
  res.json({ summary, player: { ...serializePlayer(updated), isActive: updated.isActive } });
}));

// Yangi o'yinchi faqat kanal posti orqali (/players/from-channel). Qo'lda yaratish o'chirilgan.
router.post('/players', asyncHandler(async (req, res) => {
  throw new AppError(400, "Yangi o'yinchi faqat kanal posti orqali qo'shiladi");
}));

router.put('/players/:id', asyncHandler(async (req, res) => {
  const player = await Player.findById(req.params.id);
  if (!player) throw new AppError(404, "O'yinchi topilmadi");
  const oldPhoto = player.photoUrl;
  const body = await playerBody(req.body);
  validateMaxRating(body, player.rating);
  validateStats(body);
  Object.assign(player, pick(body, PLAYER_FIELDS));
  await player.save();
  // Rasm almashsa, eski rasm xabari kanaldan o'chiriladi
  if (oldPhoto && oldPhoto !== player.photoUrl) await tgPhotos.deleteFromChannel(oldPhoto);
  // O'yinchi bali o'zgarsa, uning egalari reytingi ham yangilanadi
  await pointsService.recalcForPlayer(player._id);
  res.json(serializePlayer(player));
}));

// Barcha o'yinchilar bazasini tozalash — body: { confirm: "DELETE_ALL" | "RESET" }
router.delete('/players', asyncHandler(async (req, res) => {
  const c = req.body?.confirm || req.query?.confirm;
  if (c !== 'DELETE_ALL' && c !== 'RESET') {
    throw new AppError(400, "Tasdiqlash uchun confirm: \"RESET\" yuboring");
  }
  const result = await admin.deleteAllPlayers({
    actorId: req.actor?._id || req.user._id,
    idempotencyKey: idempotencyKey(req),
  });
  const photoUrls = Array.isArray(result.photoUrls) ? result.photoUrls : [];
  if (photoUrls.length) {
    Promise.all(photoUrls.map((u) => tgPhotos.deleteFromChannel(u).catch(() => {}))).catch(() => {});
  }
  res.json({ deleted: result.deleted || 0, ownedDeleted: result.ownedDeleted || 0 });
}));

// Butunlay o'chirish: egalaridan, packlardan va sotuvdan olinadi
router.delete('/players/:id', asyncHandler(async (req, res) => {
  const old = mongoose.isValidObjectId(req.params.id)
    ? await Player.findById(req.params.id).select('photoUrl').lean()
    : null;
  const result = await admin.deletePlayer({
    actorId: req.actor?._id || req.user._id,
    playerId: req.params.id,
    idempotencyKey: idempotencyKey(req),
  });
  // O'yinchi o'chgach, uning rasm xabari ham kanaldan o'chiriladi
  if (old?.photoUrl) await tgPhotos.deleteFromChannel(old.photoUrl);
  res.json(result);
}));

/* ----- Packlar ----- */
router.get('/packs', asyncHandler(async (req, res) => {
  const packs = await Pack.find().sort({ createdAt: -1 }).lean();
  res.json(packs.map((p) => ({
    ...p,
    id: String(p._id),
    entries: p.entries.map((e) => ({ playerId: String(e.player), weight: e.weight, weight5x: e.weight5x ?? null })),
  })));
}));

function normalizeEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((e) => ({ player: e.playerId, weight: e.weight ?? null, weight5x: e.weight5x ?? null }));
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

// Bonus pack berish — body: { userId?, all?, includeBots?, quantity }
router.post('/packs/:id/grant', asyncHandler(async (req, res) => {
  const quantity = Math.max(1, Math.min(100, Number(req.body.quantity) || 1));
  const actorId = req.actor?._id || req.user._id;
  const toAll = req.body?.all === true || req.body?.userId === '__all__';

  if (toAll) {
    const includeBots = !!req.body?.includeBots;
    const result = await admin.grantBonusPackAll({
      actorId,
      packId: req.params.id,
      quantity,
      includeBots,
      idempotencyKey: idempotencyKey(req),
    });
    const [pack, targets] = await Promise.all([
      Pack.findById(req.params.id).select('name').lean(),
      User.find({ isBot: { $ne: true }, telegramId: { $gt: 0 } }).select('telegramId').lean(),
    ]);
    if (pack && targets.length) {
      notify.notifyPackGiftAll(targets.map((u) => u.telegramId), pack.name, quantity);
    }
    return res.json(result);
  }

  const result = await admin.grantBonusPack({
    actorId,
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
  // Qidiruv matni RegExp uchun xavfsiz qilinadi; ro'yxat sahifalanadi (page, limit; standart 200)
  const term = String(req.query.q || '').trim().replace(/^@/, '').slice(0, 40);
  const rx = term ? new RegExp(escapeRegex(term), 'i') : null;
  const filter = rx ? { $or: [{ username: rx }, { firstName: rx }, { 'club.name': rx }] } : {};
  if (req.query.includeBots !== '1') filter.isBot = { $ne: true };
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 200));
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const users = await User.find(filter).sort({ isBot: 1, points: -1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean();
  res.json(users.map((u) => ({
    id: String(u._id),
    telegramId: u.telegramId,
    username: u.username,
    firstName: u.firstName,
    clubName: u.club?.name || '',
    isBot: !!u.isBot,
    botActive: !!u.botActive,
    role: u.role,
    coins: u.coins,
    goldCoins: u.goldCoins || 0,
    points: u.points,
    suspended: !!u.suspended,
  })));
}));

// Foydalanuvchi statistikasi: match natijalari va taklif (referral) statistikasi
router.get('/users/:id/stats', asyncHandler(async (req, res) => {
  const u = await User.findById(req.params.id).lean();
  if (!u) throw new AppError(404, 'Foydalanuvchi topilmadi');
  const [invited, ownedCount] = await Promise.all([
    User.countDocuments({ referredBy: u._id }),
    OwnedPlayer.countDocuments({ owner: u._id }),
  ]);
  const ms = u.matchStats || {};
  res.json({
    id: String(u._id),
    points: u.points,
    ownedCount,
    invited,
    referredBy: u.referredBy ? String(u.referredBy) : null,
    suspended: !!u.suspended,
    suspendedReason: u.suspendedReason || '',
    match: { played: ms.played || 0, wins: ms.wins || 0, losses: ms.losses || 0, winRate: ms.played ? Math.round((ms.wins / ms.played) * 100) : 0 },
    createdAt: u.createdAt,
  });
}));

// Hisobni bloklash / blokdan chiqarish. Adminni bloklab bo'lmaydi.
router.post('/users/:id/suspend', asyncHandler(async (req, res) => {
  const target = await User.findById(req.params.id);
  if (!target) throw new AppError(404, 'Foydalanuvchi topilmadi');
  if (target.role === 'admin' || String(target._id) === String(req.actor?._id || req.user._id)) throw new AppError(400, "Adminni bloklab bo'lmaydi");
  target.suspended = true;
  target.suspendedReason = String(req.body?.reason || '').slice(0, 200);
  await target.save();
  await MatchQueue.deleteOne({ userId: target._id }); // qidiruvdan chiqariladi
  res.json({ suspended: true });
}));

router.post('/users/:id/reactivate', asyncHandler(async (req, res) => {
  const target = await User.findById(req.params.id);
  if (!target) throw new AppError(404, 'Foydalanuvchi topilmadi');
  target.suspended = false;
  target.suspendedReason = '';
  await target.save();
  res.json({ suspended: false });
}));

// Balans o'zgartirish — body: { coinsDelta?, pointsDelta? }
router.patch('/users/:id/balance', asyncHandler(async (req, res) => {
  const coinsDelta = Number(req.body.coinsDelta) || 0;
  const goldDelta = Number(req.body.goldDelta) || 0;
  const result = await admin.adjustBalance({
    actorId: req.actor?._id || req.user._id,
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
    actorId: req.actor?._id || req.user._id,
    targetId: req.params.id,
    playerId: req.body.playerId,
    idempotencyKey: idempotencyKey(req),
  });
  const player = await Player.findById(req.body.playerId).select('name').lean();
  if (player) notify.notifyPlayerGift(req.params.id, player.name);
  res.json(result);
}));

/* ----- Bonuslar -> Hozir: barcha foydalanuvchilarga darhol coin/gold yoki player berish ----- */
router.post('/bonus/now/balance', asyncHandler(async (req, res) => {
  const coinsDelta = Math.max(0, Math.floor(Number(req.body?.coins) || 0));
  const goldDelta = Math.max(0, Math.floor(Number(req.body?.gold) || 0));
  const includeBots = !!req.body?.includeBots;
  const result = await admin.grantBalanceAll({
    actorId: req.actor?._id || req.user._id,
    coinsDelta,
    goldDelta,
    includeBots,
    idempotencyKey: idempotencyKey(req),
  });
  const targets = await User.find({ isBot: { $ne: true }, telegramId: { $gt: 0 } }).select('telegramId').lean();
  if (targets.length) {
    notify.notifyCoinGiftAll(targets.map((u) => u.telegramId), { coins: coinsDelta, gold: goldDelta });
  }
  res.json(result);
}));

router.post('/bonus/now/player', asyncHandler(async (req, res) => {
  const playerId = req.body?.playerId;
  if (!mongoose.isValidObjectId(playerId)) throw new AppError(400, "O'yinchi ID noto'g'ri");
  const includeBots = !!req.body?.includeBots;
  const result = await admin.grantPlayerAll({
    actorId: req.actor?._id || req.user._id,
    playerId,
    includeBots,
    idempotencyKey: idempotencyKey(req),
  });
  const grantedIds = Array.isArray(result.grantedUserIds) ? result.grantedUserIds : [];
  if (grantedIds.length && result.playerName) {
    const targets = await User.find({ _id: { $in: grantedIds }, isBot: { $ne: true }, telegramId: { $gt: 0 } })
      .select('telegramId')
      .lean();
    if (targets.length) {
      notify.notifyPlayerGiftAll(targets.map((u) => u.telegramId), result.playerName);
    }
  }
  res.json({
    all: true,
    grantedCount: result.grantedCount || 0,
    skippedCount: result.skippedCount || 0,
    playerName: result.playerName || '',
  });
}));

router.delete('/users/:id/players/:ownedId', asyncHandler(async (req, res) => {
  res.json(await admin.revokePlayer({
    actorId: req.actor?._id || req.user._id,
    targetId: req.params.id,
    ownedId: req.params.ownedId,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.post('/users/:id/reset', asyncHandler(async (req, res) => {
  res.json(await admin.resetUserCollection({
    actorId: req.actor?._id || req.user._id,
    targetId: req.params.id,
    idempotencyKey: idempotencyKey(req),
  }));
}));

// Hammasini tozalash — body: { confirm: "RESET" }
router.post('/reset-all', asyncHandler(async (req, res) => {
  if (req.body?.confirm !== 'RESET') throw new AppError(400, "Tasdiqlash uchun confirm: \"RESET\" yuboring");
  res.json(await admin.resetAllCollections({ actorId: req.actor?._id || req.user._id, idempotencyKey: idempotencyKey(req) }));
}));

// Barcha foydalanuvchilarning coin, gold coin va free packlarini 0 ga tushirish — body: { confirm: "RESET", includeBots? }
router.post('/reset-balances', asyncHandler(async (req, res) => {
  if (req.body?.confirm !== 'RESET') throw new AppError(400, "Tasdiqlash uchun confirm: \"RESET\" yuboring");
  res.json(await admin.resetAllBalances({
    actorId: req.actor?._id || req.user._id,
    includeBots: !!req.body?.includeBots,
    idempotencyKey: idempotencyKey(req),
  }));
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
    actorId: req.actor?._id || req.user._id,
    playerId: req.body.playerId,
    price: Number(req.body.price),
    currency: req.body.currency,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.delete('/market/:id', asyncHandler(async (req, res) => {
  res.json(await admin.cancelListing({ actorId: req.actor?._id || req.user._id, listingId: req.params.id, idempotencyKey: idempotencyKey(req) }));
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
    actorId: req.actor?._id || req.user._id,
    requestId: req.params.id,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.post('/payments/:id/reject', asyncHandler(async (req, res) => {
  res.json(await coinService.rejectPayment({
    actorId: req.actor?._id || req.user._id,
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
  if (item.isPublished) broadcast('news:new', { id: String(item._id) }); // qizil belgi darhol chiqadi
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
  if (item.isPublished && !wasPublished) broadcast('news:new', { id: String(item._id) });
  res.json(item);
}));

router.delete('/news/:id', asyncHandler(async (req, res) => {
  await News.findByIdAndDelete(req.params.id);
  await NewsRead.deleteMany({ news: req.params.id });
  res.json({ deleted: true });
}));

// "Ushlash" xabarlari: umumiy matn va o'yinchiga xos matnlar
router.get('/catch-news-settings', asyncHandler(async (req, res) => {
  res.json(await catchNewsService.getSettings());
}));

router.put('/catch-news-settings', asyncHandler(async (req, res) => {
  res.json(await catchNewsService.saveSettings(req.body || {}));
}));

/* ----- Admin Statistika / Analitika Dashboardi ----- */
router.get('/dashboard-stats', asyncHandler(async (req, res) => {
  const MiniMatch = require('../models/MiniMatch');
  const Transaction = require('../models/Transaction');
  const PaymentRequest = require('../models/PaymentRequest');
  const Tournament = require('../models/Tournament');

  const now = new Date();
  const dayStart = new Date(now.getTime() - 24 * 3600 * 1000);
  const weekStart = new Date(now.getTime() - 7 * 24 * 3600 * 1000);

  const [
    totalHumans,
    bots,
    active24h,
    active7d,
    suspended,
    balAgg,
    playersCount,
    packsCount,
    miniTotal,
    miniToday,
    miniLive,
    packsTotal,
    packsToday,
    payPending,
    payApprovedToday,
    marketActive,
    marketUserActive,
    marketUserSold,
    trActive,
    trUpcoming,
  ] = await Promise.all([
    User.countDocuments({ isBot: { $ne: true } }),
    User.countDocuments({ isBot: true }),
    User.countDocuments({ isBot: { $ne: true }, lastSeenAt: { $gte: dayStart } }),
    User.countDocuments({ isBot: { $ne: true }, lastSeenAt: { $gte: weekStart } }),
    User.countDocuments({ suspended: true }),
    User.aggregate([
      { $match: { isBot: { $ne: true } } },
      { $group: { _id: null, coins: { $sum: '$coins' }, gold: { $sum: { $ifNull: ['$goldCoins', 0] } } } },
    ]),
    Player.countDocuments({}),
    Pack.countDocuments({}),
    MiniMatch.countDocuments({ status: 'finished' }),
    MiniMatch.countDocuments({ status: 'finished', updatedAt: { $gte: dayStart } }),
    MiniMatch.countDocuments({ status: 'live' }),
    Transaction.countDocuments({ type: 'pack_open' }),
    Transaction.countDocuments({ type: 'pack_open', createdAt: { $gte: dayStart } }),
    PaymentRequest.countDocuments({ status: 'pending' }),
    PaymentRequest.countDocuments({ status: 'approved', updatedAt: { $gte: dayStart } }),
    MarketListing.countDocuments({ status: 'active' }),
    MarketListing.countDocuments({ status: 'active', isUserListing: true }),
    MarketListing.countDocuments({ status: 'sold', isUserListing: true }),
    Tournament.countDocuments({ status: 'active' }),
    Tournament.countDocuments({ status: 'upcoming' }),
  ]);

  res.json({
    users: {
      totalHumans,
      bots,
      active24h,
      active7d,
      suspended,
      totalCoins: balAgg[0]?.coins || 0,
      totalGold: balAgg[0]?.gold || 0,
    },
    catalog: { players: playersCount, packs: packsCount },
    matches: { finishedTotal: miniTotal, finishedToday: miniToday, liveNow: miniLive },
    packs: { openedTotal: packsTotal, openedToday: packsToday },
    payments: { pending: payPending, approvedToday: payApprovedToday },
    market: { activeAll: marketActive, userActive: marketUserActive, userSold: marketUserSold },
    tournaments: { active: trActive, upcoming: trUpcoming },
  });
}));

module.exports = router;
