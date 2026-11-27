const mongoose = require('mongoose');
const { Schema } = mongoose;

// Har bir pul/ball/o'yinchi o'zgarishi yozib boriladi; idempotencyKey unique
const transactionSchema = new Schema(
  {
    idempotencyKey: { type: String, required: true, unique: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, required: true },
    coinsDelta: { type: Number, default: 0 },
    pointsDelta: { type: Number, default: 0 },
    meta: { type: Schema.Types.Mixed, default: {} },
    result: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Transaction', transactionSchema);
