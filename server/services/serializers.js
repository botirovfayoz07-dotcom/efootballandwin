const { mediaUrl } = require('./mediaService');

function serializePlayer(p) {
  return {
    id: String(p._id),
    code: p.code,
    name: p.name,
    photoUrl: mediaUrl('player', p._id, p.photoUrl),
    club: p.club,
    country: p.country,
    position: p.position,
    rating: p.rating,
    price: p.price,
    mood: p.mood,
    category: p.category,
  };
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
    club: u.club,
  };
}

module.exports = { serializePlayer, serializeUser };
