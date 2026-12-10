const mongoose = require('mongoose');
const { Schema } = mongoose;

// Har bir o'yinchi nusxasi alohida hujjat — noyob _id
const ownedPlayerSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    player: { type: Schema.Types.ObjectId, ref: 'Player', required: true },
    source: { type: String, enum: ['pack', 'bonus', 'market', 'admin'], required: true },
    sourceRef: { type: String, default: '' },
    ratingBonus: { type: Number, default: 0, min: 0 }, // kuchaytirgichlardan qo'shilgan reyting
    extraPositions: {
      type: [{ _id: false, position: String, familiarity: { type: Number, default: 2 } }],
      default: [],
    },
  },
  { timestamps: true }
);

ownedPlayerSchema.index({ owner: 1, createdAt: -1 });
// Bir user bir o'yinchini faqat bir marta oladi
ownedPlayerSchema.index({ owner: 1, player: 1 }, { unique: true });

module.exports = mongoose.model('OwnedPlayer', ownedPlayerSchema);
