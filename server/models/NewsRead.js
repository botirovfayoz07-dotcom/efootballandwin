const mongoose = require('mongoose');
const { Schema } = mongoose;

// Yangilik o'qilganligi har bir foydalanuvchi uchun alohida saqlanadi
const newsReadSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    news: { type: Schema.Types.ObjectId, ref: 'News', required: true },
  },
  { timestamps: { createdAt: 'readAt', updatedAt: false } }
);

// Unique indeks "o'qildi" belgisini takroriy so'rovlarga chidamli qiladi
newsReadSchema.index({ user: 1, news: 1 }, { unique: true });
newsReadSchema.index({ news: 1 });

module.exports = mongoose.model('NewsRead', newsReadSchema);
