// Bir martalik: bazadagi eski data URL rasmlarni faylga ko'chiradi (o'yinchi foto va davlat bayroqlari).
// Ishlatish: node scripts/migrate-photos.js
require('dotenv').config();
const mongoose = require('mongoose');
const Player = require('../server/models/Player');
const Country = require('../server/models/Country');
const { migrateValue } = require('../server/services/photoStore');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  let moved = 0;

  for (const p of await Player.find({ photoUrl: /^data:image\// }).select('photoUrl').lean()) {
    await Player.updateOne({ _id: p._id }, { $set: { photoUrl: migrateValue('player', p.photoUrl) } });
    moved++;
  }
  for (const c of await Country.find({ flagUrl: /^data:image\// }).select('flagUrl').lean()) {
    await Country.updateOne({ _id: c._id }, { $set: { flagUrl: migrateValue('flag', c.flagUrl) } });
    moved++;
  }

  console.log(`Ko'chirildi: ${moved} ta rasm`);
  await mongoose.disconnect();
})().catch((err) => {
  console.error('Xato:', err.message);
  process.exit(1);
});
