// Bir martalik: botga start bonusi joriy userlarga berilmasligi uchun ularni belgilaydi.
// Ishlatish (deploy'dan OLDIN): node scripts/mark-existing-start-bonus.js
require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const res = await mongoose.connection.collection('users').updateMany(
    { startBonusGiven: { $ne: true } },
    { $set: { startBonusGiven: true } }
  );
  console.log(`Belgilandi: ${res.modifiedCount} ta mavjud foydalanuvchi (start bonusi berilmaydi)`);
  await mongoose.disconnect();
})().catch((err) => {
  console.error('Xato:', err);
  process.exit(1);
});
