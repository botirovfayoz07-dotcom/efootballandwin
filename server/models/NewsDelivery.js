const mongoose = require('mongoose');
const { Schema } = mongoose;

// Yangilikning har bir foydalanuvchiga yuborilish holati. (news, telegramId) noyob —
// bir xil xabar bir foydalanuvchiga ikki marta yuborilmaydi.
const newsDeliverySchema = new Schema(
  {
    news: { type: Schema.Types.ObjectId, ref: 'News', required: true },
    telegramId: { type: Number, required: true },
    status: { type: String, enum: ['pending', 'sending', 'sent', 'failed', 'blocked'], default: 'pending' },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    photoSent: { type: Boolean, default: false }, // rasm yuborilgan bo'lsa, qayta urinishda takrorlanmaydi
    lockedAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
  },
  { timestamps: true }
);

newsDeliverySchema.index({ news: 1, telegramId: 1 }, { unique: true });
newsDeliverySchema.index({ news: 1, status: 1, nextAttemptAt: 1 });

module.exports = mongoose.model('NewsDelivery', newsDeliverySchema);
