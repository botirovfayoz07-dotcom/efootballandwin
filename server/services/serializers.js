const { mediaUrl } = require('./mediaService');
const { computePositionRatings } = require('../utils/efhubEngine');

function serializePlayer(p) {
  return {
    id: String(p._id),
    code: p.code,
    efhubId: p.efhubId || '',
    name: p.name,
    photoUrl: mediaUrl('player', p._id, p.photoUrl),
    club: p.club,
    country: p.country,
    position: p.position,
    additionalPositions: Array.isArray(p.additionalPositions)
      ? p.additionalPositions.map((a) => ({ position: a.position, familiarity: Number(a.familiarity) === 1 ? 1 : 2 }))
      : [],
    height: p.height || 178,
    weakFootAccuracy: p.weakFootAccuracy || 2,
    rating: p.rating,
    maxRating: p.maxRating || 120, // kuchaytirish chegarasi (belgilanmagan bo'lsa umumiy 120)
    price: p.price,
    mood: p.mood,
    category: p.category,
    stats: p.stats && typeof p.stats === 'object' ? p.stats : null,
    positionRatings: computePositionRatings(p, 0),
  };
}

// Klub obyekti: .lean() natijasida (yoki eski hujjatlarda) `club` maydoni bo'lmasligi mumkin.
// Har doim { name } qaytaradi; nom yo'q bo'lsa name = null (hasClub = false).
function serializeClub(u) {
  const name = typeof u?.club?.name === 'string' ? u.club.name.trim() : '';
  return { name: name || null };
}

function serializeUser(u) {
  return {
    id: String(u._id),
    telegramId: u.telegramId,
    username: u.username,
    firstName: u.firstName,
    lastName: u.lastName,
    role: u.role,
    coins: u.coins,
    goldCoins: u.goldCoins || 0,
    points: u.points,
    club: serializeClub(u),
    trophies: Array.isArray(u.trophies) ? u.trophies : [],
  };
}

module.exports = { serializePlayer, serializeUser, serializeClub };
