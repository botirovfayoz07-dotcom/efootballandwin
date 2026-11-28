const OwnedPlayer = require('../models/OwnedPlayer');
const Player = require('../models/Player');
const User = require('../models/User');

/**
 * Foydalanuvchi reytingi ballari = o'zidagi o'yinchilar ballari yig'indisi + admin bergan bonus ball.
 * Har qanday kolleksiya o'zgarganda shu funksiya chaqiriladi.
 */
async function recalcUsers(userIds, session) {
  const q = (query) => (session ? query.session(session) : query);

  for (const id of [...new Set(userIds.map(String))]) {
    const owned = await q(OwnedPlayer.find({ owner: id }).select('player')).lean();
    const players = await q(Player.find({ _id: { $in: owned.map((o) => o.player) } }).select('points')).lean();
    const total = players.reduce((sum, p) => sum + (p.points || 0), 0);

    const user = await q(User.findById(id).select('bonusPoints')).lean();
    const points = Math.max(0, total + (user?.bonusPoints || 0));

    await q(User.updateOne({ _id: id }, { $set: { points } }));
  }
}

// O'yinchi bali o'zgarganda uning barcha egalarini qayta hisoblaydi
async function recalcForPlayer(playerId, session) {
  const owners = await OwnedPlayer.distinct('owner', { player: playerId });
  return recalcUsers(owners, session);
}

module.exports = { recalcUsers, recalcForPlayer };
