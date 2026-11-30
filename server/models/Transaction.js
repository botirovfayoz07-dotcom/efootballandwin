const mongoose = require('mongoose');
const { Schema } = mongoose;

// Har bir pul/ball/o'yinchi o'zgarishi yozib boriladi; idempotencyKey unique
const transactionSchema = new Schema(
  {
    idempotencyKey: { type: String, required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, required: true },
    state: { type: String, enum: ['pending', 'done'], default: 'done' }, // 'pending' faqat tranzaksiya ichida ko'rinadi
    coinsDelta: { type: Number, default: 0 },
    pointsDelta: { type: Number, default: 0 },
    meta: { type: Schema.Types.Mixed, default: {} },
    result: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

// Kalit foydalanuvchi doirasida noyob: boshqa foydalanuvchi bir xil kalit ishlatsa ham to'qnashmaydi
transactionSchema.index({ user: 1, idempotencyKey: 1 }, { unique: true });
transactionSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('Transaction', transactionSchema);
