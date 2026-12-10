const mongoose = require('mongoose');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const Formation = require('../models/Formation');
const Manager = require('../models/Manager');
const { AppError } = require('../errors');
const { serializePlayer, serializeClub } = require('./serializers');
const { computePositionRatings, mergePlayerExtraPositions } = require('../utils/efhubEngine');

const MAX_LINEUP = 11;
// Asosiy tarkib: kamida 6 ta, ko'pi bilan 11 ta o'yinchi. Darvozabon (GK) majburiy.
const MIN_LINEUP = 6;
const FORMATION_RE = /^[2-5](-[1-5]){2,3}$/;

// Ismi bir xil kartalarni (masalan, Standard + Selection) aniqlash uchun nomni normallashtirish
function normalizePlayerName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

// Asosiy tarkib to'g'ri: kamida MIN_LINEUP ta o'yinchi, o'rinlar 0–10 oralig'ida takrorsiz va darvozabon (slot 0) bor.
// Bir o'yinchi (ownedId) ikki o'rinda bo'lmaydi. Match boshlanishidan oldin ham shu tekshiruv ishlaydi.
function lineupIsValid(lineup) {
  if (!Array.isArray(lineup) || lineup.length < MIN_LINEUP || lineup.length > MAX_LINEUP) return false;
  const slots = new Set();
  const owned = new Set();
  for (const l of lineup) {
    if (!l || !l.owned || !Number.isInteger(l.slot) || l.slot < 0 || l.slot > MAX_LINEUP - 1) return false;
    slots.add(l.slot);
    owned.add(String(l.owned));
  }
  return slots.size === lineup.length && owned.size === lineup.length && slots.has(0);
}

async function listOwned(userId) {
  const owned = await OwnedPlayer.find({ owner: userId }).sort({ createdAt: -1 }).populate('player').lean();
  return owned
    .filter((o) => o.player)
    .map((o) => {
      const bonus = o.ratingBonus || 0;
      const merged = mergePlayerExtraPositions(o.player, o.extraPositions);
      return {
        ownedId: String(o._id),
        acquiredFrom: o.source,
        boost: bonus,
        // reyting = bazaviy + boost; karta "80+1" ko'rinishi uchun bazaviy va boost alohida ham ketadi
        player: {
          ...serializePlayer({ ...merged, rating: merged.rating + bonus }),
          baseRating: merged.rating,
          boost: bonus,
          maxRating: merged.maxRating || 120,
          positionRatings: computePositionRatings(merged, bonus),
        },
      };
    });
}

async function getClub(userId) {
  const user = await User.findById(userId).lean();
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  // .lean() Mongoose defaultlarini qo'llamaydi: eski hujjatlarda lineup maydoni bo'lmasligi mumkin
  const lineup = Array.isArray(user.lineup) ? user.lineup : [];
  return {
    lineup: lineup.map((l) => ({ ownedId: String(l.owned), slot: l.slot })),
    formation: user.formation || '4-3-3',
    manager: user.manager ? String(user.manager) : null,
    lineupSize: MAX_LINEUP,
    minLineup: MIN_LINEUP,
    lineupActive: lineupIsValid(lineup),
    club: serializeClub(user), // doim obyekt: { name } (nom yo'q bo'lsa null)
    hasClub: !!serializeClub(user).name,
  };
}

/**
 * entries: [{ ownedId, slot }] — o'yinchi va uning formatsiyadagi o'rni (0–10).
 * Qoidalar: MIN_LINEUP (standart 11) ta o'yinchi, 0-o'rin (darvozabon o'rni) to'ldirilgan bo'lishi kerak.
 * Pozitsiya cheklovi yo'q: har bir o'rinda o'yinchining eFHUB pozitsiya reytingi hisoblanadi.
 */
async function setLineup(userId, entries, formation) {
  if (!FORMATION_RE.test(formation || '')) throw new AppError(400, "Formatsiya noto'g'ri");
  const outfield = formation.split('-').map(Number).reduce((a, b) => a + b, 0);
  if (outfield !== MAX_LINEUP - 1) throw new AppError(400, "Formatsiya 10 ta maydon o'yinchisidan iborat bo'lishi kerak");
  if (!(await Formation.exists({ key: formation, isActive: true }))) {
    throw new AppError(400, 'Bu formatsiya faol emas');
  }

  if (!Array.isArray(entries) || entries.length < MIN_LINEUP || entries.length > MAX_LINEUP) {
    throw new AppError(400, `Asosiy tarkib ${MIN_LINEUP} tadan ${MAX_LINEUP} tagacha o'yinchidan iborat bo'lishi kerak`);
  }

  const ownedIds = entries.map((e) => String(e.ownedId));
  const slots = entries.map((e) => Number(e.slot));
  if (!ownedIds.every((id) => mongoose.isValidObjectId(id)) || new Set(ownedIds).size !== entries.length) {
    throw new AppError(400, "Tarkibda takroriy yoki noto'g'ri o'yinchi bor");
  }
  if (slots.some((s) => !Number.isInteger(s) || s < 0 || s > MAX_LINEUP - 1) || new Set(slots).size !== slots.length) {
    throw new AppError(400, "O'yinchilar o'rinlari noto'g'ri");
  }
  if (!slots.includes(0)) throw new AppError(400, "Darvozabon (GK) o'rni majburiy");

  const ownedDocs = await OwnedPlayer.find({ _id: { $in: ownedIds }, owner: userId })
    .populate('player', 'name')
    .lean();
  if (ownedDocs.length !== entries.length) throw new AppError(403, "Faqat o'zingizga tegishli o'yinchilarni tanlang");

  // Bir futbolchining ikki xil kartasi (masalan, Selection va Standart) bitta Game Planda bo'lmasligi kerak
  const seenNames = new Set();
  for (const o of ownedDocs) {
    const key = normalizePlayerName(o.player?.name);
    if (!key) continue;
    if (seenNames.has(key)) {
      throw new AppError(400, `Ismi bir xil bo'lgan futbolchilar bitta tarkibda bo'lishi mumkin emas: ${o.player.name}`);
    }
    seenNames.add(key);
  }

  // Faol match davomida tarkib o'zgarishi match snapshotiga ta'sir qilmaydi (match tuzilganda nusxa olinadi)

  const lineup = entries.map((e) => ({ owned: String(e.ownedId), slot: Number(e.slot) }));
  await User.updateOne({ _id: userId }, { $set: { lineup, formation } });
  return { lineup, formation, lineupActive: lineupIsValid(lineup) };
}

async function setManager(userId, managerId) {
  if (managerId && !(await Manager.exists({ _id: managerId, isActive: true }))) {
    throw new AppError(400, 'Murabbiy topilmadi yoki faol emas');
  }
  await User.updateOne({ _id: userId }, { $set: { manager: managerId || null } });
  return { manager: managerId || null };
}

async function renameClub(userId, name) {
  const clean = String(name || '').trim();
  if (clean.length < 3 || clean.length > 24) throw new AppError(400, "Klub nomi 3–24 belgi bo'lsin");
  await User.updateOne({ _id: userId }, { $set: { 'club.name': clean } });
  return { name: clean };
}

module.exports = {
  listOwned, getClub, setLineup, setManager, renameClub,
  lineupIsValid, normalizePlayerName, LINEUP_SIZE: MAX_LINEUP, MIN_LINEUP,
};
