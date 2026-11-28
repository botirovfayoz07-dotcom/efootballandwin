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
  },
  { timestamps: true }
);

module.exports = mongoose.model('PenaltyChallenge', challengeSchema);
