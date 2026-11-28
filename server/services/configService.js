const Formation = require('../models/Formation');
const GameStyle = require('../models/GameStyle');
const Manager = require('../models/Manager');

// Birinchi ishga tushirishda standart sxemalar va o'yin uslublari (admin keyin o'zgartiradi)
const DEFAULT_FORMATIONS = [
  { key: '4-3-3', name: '4-3-3', points: 10 },
  { key: '4-2-4', name: '4-2-4', points: 5 },
  { key: '4-4-2', name: '4-4-2', points: 8 },
  { key: '3-5-2', name: '3-5-2', points: 7 },
  { key: '4-2-3-1', name: '4-2-3-1', points: 9 },
  { key: '4-3-1-2', name: '4-3-1-2', points: 6 },
  { key: '4-1-4-1', name: '4-1-4-1', points: 6 },
  { key: '3-4-3', name: '3-4-3', points: 6 },
  { key: '5-3-2', name: '5-3-2', points: 5 },
];

const DEFAULT_STYLES = [
  { code: 'possession', name: 'Possession Game', description: "To'p ustidan nazorat", rating: 0 },
  { code: 'quick_counter', name: 'Quick Counter', description: 'Tez qarshi hujum', rating: 0 },
  { code: 'long_ball_counter', name: 'Long Ball Counter', description: 'Uzun paslar bilan qarshi hujum', rating: 0 },
  { code: 'out_wide', name: 'Out Wide', description: 'Yon tomonlardan hujum', rating: 0 },
  { code: 'long_ball', name: 'Long Ball', description: 'Uzun to\'plar', rating: 0 },
  { code: 'overload', name: 'Overload', description: 'Maydonning bir tomonida ustunlik', rating: 0 },
];

async function ensureDefaults() {
  if (!(await Formation.exists({}))) await Formation.insertMany(DEFAULT_FORMATIONS);
  if (!(await GameStyle.exists({}))) await GameStyle.insertMany(DEFAULT_STYLES);
}

// Foydalanuvchi klub sozlamasida tanlay oladigan faol ro'yxatlar
async function listOptions() {
  const [formations, styles, managers] = await Promise.all([
    Formation.find({ isActive: true }).sort({ points: -1 }).lean(),
    GameStyle.find({ isActive: true }).sort({ name: 1 }).lean(),
    Manager.find({ isActive: true }).sort({ power: -1 }).lean(),
  ]);

  return {
    formations: formations.map((f) => ({ id: String(f._id), key: f.key, name: f.name, imageUrl: f.imageUrl, points: f.points })),
    gameStyles: styles.map((s) => ({
      id: String(s._id), code: s.code, name: s.name, description: s.description, imageUrl: s.imageUrl, rating: s.rating,
    })),
    managers: managers.map((m) => ({
      id: String(m._id),
      name: m.name,
      imageUrl: m.imageUrl,
      rating: m.rating,
      power: m.power,
      specialBonus: m.specialBonus,
      styleBonuses: (m.styleBonuses || []).map((b) => ({ styleId: String(b.style), bonus: b.bonus })),
    })),
  };
}

module.exports = { ensureDefaults, listOptions };
