// Bir martalik migratsiya: eski lineup (ObjectId massivi) → yangi format ({ owned, slot }).
// Ishlatish: node scripts/migrate-lineup.js
require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const users = mongoose.connection.collection('users');
  let updated = 0;

  for await (const u of users.find({ 'lineup.0': { $exists: true } })) {
    if (u.lineup.every((x) => x && x.owned)) continue; // allaqachon yangi formatda
    const lineup = u.lineup.map((id, slot) => ({ owned: id, slot }));
    await users.updateOne({ _id: u._id }, { $set: { lineup } });
    updated++;
  }

  console.log(`Migratsiya tugadi: ${updated} ta foydalanuvchi yangilandi`);
  await mongoose.disconnect();
})().catch((err) => {
  console.error('Migratsiya xatosi:', err);
  process.exit(1);
});
