const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const Pack = require('../models/Pack');
const OwnedPlayer = require('../models/OwnedPlayer');
const Formation = require('../models/Formation');
const Manager = require('../models/Manager');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { serializeUser, serializePlayer, serializeClub } = require('../services/serializers');
const { getProfilePhoto } = require('../services/telegramService');
const { LINEUP_SIZE, lineupIsValid } = require('../services/clubService');
const { positionCodes } = require('../services/formationLayout');
const { computeStatusSnapshot, getConfig: getRewardsConfig } = require('../services/rewardsService');
const { mediaUrl } = require('../services/mediaService');

const router = express.Router();

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const [ownedCount, invited, rwCfg] = await Promise.all([
    OwnedPlayer.countDocuments({ owner: req.user._id }),
    User.countDocuments({ referredBy: req.user._id }),
    getRewardsConfig(),
  ]);
  // Bepul (admin bergan) packlar: kategoriya bo'yicha soni — Draw va bo'limlardagi qizil belgilar uchun
  const bonusRows = (req.user.bonusPacks || []).filter((b) => b.quantity > 0);
  const packDocs = bonusRows.length
    ? await Pack.find({ _id: { $in: bonusRows.map((b) => b.pack) } }).select('category').lean()
    : [];
  const catOf = new Map(packDocs.map((p) => [String(p._id), p.category]));
  const bonusByCategory = {};
  for (const b of bonusRows) {
    const cat = catOf.get(String(b.pack));
    if (cat) bonusByCategory[cat] = (bonusByCategory[cat] || 0) + b.quantity;
  }
  const user = serializeUser(req.user);
  const rw = computeStatusSnapshot(req.user, undefined, rwCfg);
  res.json({
    ...user,
    role: req.actorRole || user.role,
    isBot: !!req.user.isBot,
    botActive: !!req.user.botActive,
    actingAsBot: !!req.actingAsBot,
    actorId: req.actor ? String(req.actor._id) : null,
    actorClubName: req.actor ? (req.actor.club?.name || req.actor.firstName || 'Asosiy profil') : null,
    ownedCount,
    invited,
    bonusByCategory,
    rewardsClaimable: rw.claimableCount,
    lineupSize: LINEUP_SIZE,
    lineupActive: lineupIsValid(req.user.lineup),
  });
}));

// Har qanday login qilgan user boshqa userning avatarini ko'ra oladi (reyting uchun)
router.get('/users/:userId/avatar', requireAuth, asyncHandler(async (req, res) => {
  const target = await User.findById(req.params.userId).select('telegramId').lean();
  if (!target) return res.status(404).end();
  const photo = await getProfilePhoto(target.telegramId);
  if (!photo) return res.status(404).end();
  res.set('Content-Type', photo.contentType);
  res.set('Cache-Control', 'private, max-age=3600');
  res.send(photo.buffer);
}));

// Boshqa user profili (ommaviy): klub nomi, ballar va username
router.get('/users/:userId/profile', requireAuth, asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.userId)) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
  const user = await User.findById(req.params.userId).select('username firstName club points trophies').lean();
  if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });

  res.json({
    id: String(user._id),
    username: user.username,
    firstName: user.firstName,
    club: serializeClub(user),
    points: user.points,
    trophies: Array.isArray(user.trophies) ? user.trophies : [],
    telegramLink: user.username ? `https://t.me/${user.username}` : null,
  });
}));

// Boshqa foydalanuvchining ommaviy Game Plan ma'lumotlari (faqat ko'rish rejimi, shaxsiy ma'lumotlarsiz)
router.get('/users/:userId/game-plan', requireAuth, asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.userId)) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
  const user = await User.findById(req.params.userId)
    .select('username firstName club formation lineup manager points')
    .populate('manager', 'name imageUrl rating power specialBonus isActive')
    .lean();
  if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });

  const formationKey = user.formation || '4-3-3';
  const [formationDoc, ownedDocs] = await Promise.all([
    Formation.findOne({ key: formationKey }).select('key name imageUrl slots').lean(),
    OwnedPlayer.find({ owner: user._id }).populate('player').lean(),
  ]);

  const cardTier = (r) => (r >= 90 ? 'gold' : r >= 85 ? 'silver' : 'bronze');
  const byOwnedId = new Map();
  const allOwned = [];
  for (const o of ownedDocs) {
    if (!o.player) continue;
    const bonus = o.ratingBonus || 0;
    const totalRating = (o.player.rating || 0) + bonus;
    const serialized = serializePlayer(o.player);
    // Boshqa foydalanuvchining Game Planida umumiy reyting ko'rsatilmaydi, faqat training (+bonus) va karta ko'rinishi beriladi
    const item = {
      ownedId: String(o._id),
      _sortRating: totalRating,
      player: {
        id: serialized.id,
        name: serialized.name,
        photoUrl: serialized.photoUrl,
        position: serialized.position,
        boost: bonus,
        cardTier: cardTier(totalRating),
      },
    };
    byOwnedId.set(item.ownedId, item);
    allOwned.push(item);
  }

  const starterIds = new Set();
  const starters = [];
  for (const entry of (user.lineup || [])) {
    const item = byOwnedId.get(String(entry.owned));
    if (!item || starterIds.has(item.ownedId)) continue;
    starterIds.add(item.ownedId);
    starters.push({ slot: entry.slot, ownedId: item.ownedId, player: item.player });
  }
  starters.sort((a, b) => a.slot - b.slot);

  const bench = allOwned
    .filter((item) => !starterIds.has(item.ownedId))
    .sort((a, b) => b._sortRating - a._sortRating)
    .map(({ ownedId, player }) => ({ ownedId, player }));

  const mgr = user.manager && user.manager.name ? {
    id: String(user.manager._id),
    name: user.manager.name,
    imageUrl: mediaUrl('manager', user.manager._id, user.manager.imageUrl),
    power: user.manager.power || 0,
    specialBonus: user.manager.specialBonus || 0,
  } : null;

  res.json({
    userId: String(user._id),
    username: user.username || '',
    firstName: user.firstName || '',
    club: serializeClub(user),
    points: user.points || 0,
    formation: formationKey,
    tactic: {
      key: formationDoc?.key || formationKey,
      name: formationDoc?.name || formationKey,
      imageUrl: formationDoc?.imageUrl || '',
      slots: positionCodes(formationKey, formationDoc?.slots),
    },
    manager: mgr,
    starters,
    bench,
    readOnly: true,
  });
}));

module.exports = router;
