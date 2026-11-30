const mongoose = require('mongoose');
const { Schema } = mongoose;

const newsSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, default: '', maxlength: 5000 },
    imageUrl: { type: String, default: '' },
    isPublished: { type: Boolean, default: false, index: true },
    publishedAt: { type: Date, default: null },
    broadcastedAt: { type: Date, default: null }, // botga yuborish boshlangan vaqt (bir marta)
    // Yuborish jarayoni holati (server qayta ishga tushsa shu yerdan davom etadi)
    broadcast: {
      status: { type: String, enum: ['idle', 'running', 'done'], default: 'idle' },
      seeded: { type: Boolean, default: false }, // qabul qiluvchilar ro'yxati yaratildi
      total: { type: Number, default: 0 },
      sent: { type: Number, default: 0 },
      failed: { type: Number, default: 0 }, // qayta urinishlardan keyin ham yuborilmagan
      blocked: { type: Number, default: 0 }, // bot bloklangan / chat yo'q
      leaseUntil: { type: Date, default: null }, // bitta ishchi jarayon (replica) uchun ijara
      finishedAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

newsSchema.index({ isPublished: 1, publishedAt: -1 });

module.exports = mongoose.model('News', newsSchema);
