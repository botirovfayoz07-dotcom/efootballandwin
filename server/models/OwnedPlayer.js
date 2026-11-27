const mongoose = require('mongoose');
const { Schema } = mongoose;

// Har bir o'yinchi nusxasi alohida hujjat — noyob _id
const ownedPlayerSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    player: { type: Schema.Types.ObjectId, ref: 'Player', required: true },
    source: { type: String, enum: ['pack', 'bonus', 'market', 'admin'], required: true },
    sourceRef: { type: String, default: '' },
  },
  { timestamps: true }
);

ownedPlayerSchema.index({ owner: 1, createdAt: -1 });

module.exports = mongoose.model('OwnedPlayer', ownedPlayerSchema);
