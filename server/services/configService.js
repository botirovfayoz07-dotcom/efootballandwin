const Formation = require('../models/Formation');
const Manager = require('../models/Manager');
const { positionCodes } = require('./formationLayout');
const { mediaUrl } = require('./mediaService');

// Birinchi ishga tushirishda standart taktikalar (admin keyin o'zgartiradi)
const DEFAULT_FORMATIONS = [
  { key: '4-3-3', name: '4-3-3' },
  { key: '4-2-4', name: '4-2-4' },
  { key: '4-4-2', name: '4-4-2' },
  { key: '3-5-2', name: '3-5-2' },
  { key: '4-2-3-1', name: '4-2-3-1' },
  { key: '4-3-1-2', name: '4-3-1-2' },
  { key: '4-1-4-1', name: '4-1-4-1' },
  { key: '3-4-3', name: '3-4-3' },
  { key: '5-3-2', name: '5-3-2' },
];

async function ensureDefaults() {
  if (!(await Formation.exists({}))) await Formation.insertMany(DEFAULT_FORMATIONS);
}

// Foydalanuvchi klub sozlamasida tanlay oladigan faol ro'yxatlar
async function listOptions() {
  const [formations, managers] = await Promise.all([
    Formation.find({ isActive: true }).sort({ key: 1 }).lean(),
    Manager.find({ isActive: true }).sort({ specialBonus: -1, power: -1 }).lean(),
  ]);

  return {
    formations: formations.map((f) => ({
      id: String(f._id),
      key: f.key,
      name: f.name,
      imageUrl: f.imageUrl,
      slots: positionCodes(f.key, f.slots),
    })),
    managers: managers.map((m) => ({
      id: String(m._id),
      name: m.name,
      imageUrl: mediaUrl('manager', m._id, m.imageUrl),
      rating: m.rating,
      power: m.power,
      specialBonus: m.specialBonus,
    })),
  };
}

module.exports = { ensureDefaults, listOptions };
