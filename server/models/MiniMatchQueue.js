const mongoose = require('mongoose');
const { Schema } = mongoose;

// Online qidiruv navbati: foydalanuvchi "qidirish"ni bosadi, boshqasi bilan juftlanadi.
// matchId to'ldirilgach, navbatdagi foydalanuvchi o'z o'yinini shu yerdan topadi.
const queueSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  matchId: { type: Schema.Types.ObjectId, ref: 'MiniMatch', default: null },
  createdAt: { type: Date, default: Date.now, expires: 15 * 60 }, // 15 daqiqadan keyin avtomatik o'chadi
});

module.exports = mongoose.model('MiniMatchQueue', queueSchema);
