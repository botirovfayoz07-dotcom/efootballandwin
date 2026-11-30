/**
 * v1.5.0 migratsiyasi (bir necha marta ishga tushirsa ham xavfsiz):
 *  1) lineup maydoni yo'q foydalanuvchilarga bo'sh lineup beradi (GET /api/club xatosining sababi);
 *  2) Transaction: eski global unique indeks o'rniga {user, idempotencyKey} indeksi;
 *  3) tugallangan matchlarda active=false, tugallanmaganlarda active=true (partial unique indeks uchun).
 * Ishga tushirish: node scripts/migrate-v38.js
 */
require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const User = require('../server/models/User');
  const Transaction = require('../server/models/Transaction');
  const PenaltyMatch = require('../server/models/PenaltyMatch');

  const u = await User.collection.updateMany({ lineup: { $exists: false } }, { $set: { lineup: [] } });
  console.log(`lineup to'ldirildi: ${u.modifiedCount} ta foydalanuvchi`);

  // Faqat haqiqatan tugamagan matchlar faol (tugaganlar: decided yoki winnerSide bor)
  await PenaltyMatch.collection.updateMany({ $or: [{ decided: true }, { winnerSide: { $ne: null } }] }, { $set: { active: false } });
  const open = await PenaltyMatch.collection.updateMany(
    { decided: { $ne: true }, winnerSide: null, endAt: { $gt: new Date() } },
    { $set: { active: true } }
  );
  console.log(`faol matchlar belgilandi: ${open.modifiedCount}`);

  await Transaction.collection.updateMany({ state: { $exists: false } }, { $set: { state: 'done' } });
  await Transaction.syncIndexes();
  await PenaltyMatch.syncIndexes();
  console.log('Indekslar sinxronlandi');
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
