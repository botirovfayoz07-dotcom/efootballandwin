const mongoose = require('mongoose');
const { Schema } = mongoose;

// User coin sotib olish so'rovi. Pul karta orqali o'tadi, admin tasdiqlaydi.
const paymentRequestSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    package: { type: Schema.Types.ObjectId, ref: 'CoinPackage', required: true },
    coins: { type: Number, required: true, min: 1 },
    amount: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

paymentRequestSchema.index({ user: 1, status: 1 });

module.exports = mongoose.model('PaymentRequest', paymentRequestSchema);
