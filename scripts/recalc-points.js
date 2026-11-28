// Bir martalik: barcha foydalanuvchilar reytingini qayta hisoblash
// (reyting = match ballari + admin ballari; o'yinchi ballari kirmaydi)
// Ishlatish: node scripts/recalc-points.js
require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const users = mongoose.connection.collection('users');
  let n = 0;
  for await (const u of users.find({})) {
    const points = Math.max(0, (u.matchPoints || 0) + (u.bonusPoints || 0));
    await users.updateOne({ _id: u._id }, { $set: { points } });
    n++;
  }
  console.log(`Reyting qayta hisoblandi: ${n} ta foydalanuvchi`);
  await mongoose.disconnect();
})().catch((err) => {
  console.error('Xatolik:', err);
  process.exit(1);
});
