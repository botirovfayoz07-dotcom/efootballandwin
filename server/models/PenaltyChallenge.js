const mongoose = require('mongoose');
const { Schema } = mongoose;

// Do'stga penalti taklifi. pending → accepted (matchId bilan) | declined | expired | done
const challengeSchema = new Schema(
  {
    from: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    to: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: ['pending', 'accepted', 'declined', 'expired', 'done'], default: 'pending', index: true },
    matchId: { type: Schema.Types.ObjectId, ref: 'PenaltyMatch', default: null },
    expiresAt: { type: Date, required: true },
    pairKey: { type: String, default: undefined }, // ikki foydalanuvchi id si (saralangan); pending davrida noyob
  },
  { timestamps: true }
);

// Bir juftlik o'rtasida bir vaqtda faqat bitta pending taklif
challengeSchema.index(
  { pairKey: 1 },
  { unique: true, partialFilterExpression: { status: 'pending', pairKey: { $exists: true } }, name: 'one_pending_per_pair' }
);

module.exports = mongoose.model('PenaltyChallenge', challengeSchema);
