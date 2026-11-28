// Bazadagi eski rasmlarni (base64 data URL) photos/ papkasiga ko'chiradi.
// Ishga tushirish:  node scripts/migrate-photos.js
// Xavfsiz: faqat "data:image/..." qiymatlarni o'zgartiradi, qolganlariga tegmaydi. Qayta ishga tushirsa ham zarar yo'q.
require('dotenv').config();
const mongoose = require('mongoose');
const { saveDataUrl } = require('../server/services/photoStorage');

const TARGETS = [
  ['Player', 'photoUrl', 'players'],
  ['Country', 'flagUrl', 'flags'],
  ['Boost', 'imageUrl', 'other'],
  ['Formation', 'imageUrl', 'other'],
  ['Manager', 'imageUrl', 'other'],
];

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  let total = 0;
  for (const [modelName, field, folder] of TARGETS) {
    const Model = require(`../server/models/${modelName}`);
    const cursor = Model.find({ [field]: /^data:image\// }).select(field).cursor();
    let n = 0;
    for await (const doc of cursor) {
      try {
        const url = await saveDataUrl(doc[field], folder);
        await Model.updateOne({ _id: doc._id }, { $set: { [field]: url } });
        n += 1;
      } catch (err) {
        console.warn(`  ! ${modelName} ${doc._id}: ${err.message}`);
      }
    }
    console.log(`${modelName}.${field}: ${n} ta rasm photos/${folder}/ ga ko'chirildi`);
    total += n;
  }
  console.log(`Tayyor. Jami: ${total}`);
  await mongoose.disconnect();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
