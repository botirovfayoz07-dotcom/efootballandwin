const User = require('../models/User');

/**
 * Reyting ballari (points) = match ballari + admin bergan ballar.
 * O'yinchilar (player.points) reytingga KIRMAYDI — ular faqat match kuchi uchun.
 */
async function recalcUsers(userIds, session) {
  const q = (query) => (session ? query.session(session) : query);
  for (const id of [...new Set(userIds.map(String))]) {
    const user = await q(User.findById(id).select('matchPoints bonusPoints')).lean();
    const points = Math.max(0, (user?.matchPoints || 0) + (user?.bonusPoints || 0));
    await q(User.updateOne({ _id: id }, { $set: { points } }));
  }
}

// O'yinchi bali o'zgarganda reyting o'zgarmaydi (o'yinchi ballari reytingga kirmaydi)
async function recalcForPlayer() {
  return;
}

module.exports = { recalcUsers, recalcForPlayer };
