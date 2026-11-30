// Ishlatish: node scripts/seed-lists.js
// Klublar (faqat nom) va davlatlar (bayroq bilan) ro'yxatini bazaga qo'shadi.
// Qayta ishga tushirsa xavfsiz: mavjud nomlar o'chirilmaydi, admin yuklagan bayroqlar saqlanadi.
require('dotenv').config();
const mongoose = require('mongoose');
const Club = require('../server/models/Club');
const Country = require('../server/models/Country');
const { CLUBS, COUNTRIES } = require('./data/efootball-lists');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);

  const clubRes = await Club.bulkWrite(
    CLUBS.map((name) => ({
      updateOne: { filter: { name }, update: { $setOnInsert: { name } }, upsert: true },
    })),
    { ordered: false }
  );

  // Davlat: yangi bo'lsa qo'shiladi; bayrog'i yo'q bo'lsa standart bayroq qo'yiladi
  const countryOps = [];
  for (const { name, flagUrl } of COUNTRIES) {
    countryOps.push({
      updateOne: { filter: { name }, update: { $setOnInsert: { name } }, upsert: true },
    });
    countryOps.push({
      updateOne: {
        filter: { name, $or: [{ flagUrl: '' }, { flagUrl: { $exists: false } }] },
        update: { $set: { flagUrl } },
      },
    });
  }
  const countryRes = await Country.bulkWrite(countryOps, { ordered: false });

  console.log(
    `Klublar: ${CLUBS.length} ta ro'yxatda, ${clubRes.upsertedCount} tasi yangi qo'shildi. ` +
    `Davlatlar: ${COUNTRIES.length} ta ro'yxatda, ${countryRes.upsertedCount} tasi yangi qo'shildi.`
  );
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
