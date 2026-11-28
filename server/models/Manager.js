const mongoose = require('mongoose');
const { Schema } = mongoose;

// Murabbiy. power — umumiy kuch ballari, styleBonuses — har bir o'yin uslubi uchun bonus,
// specialBonus — maxsus bonus. rating — reyting (ko'rsatish uchun).
const managerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    imageUrl: { type: String, default: '' },
    rating: { type: Number, default: 0, min: 0 },
    power: { type: Number, default: 0, min: 0 },
    specialBonus: { type: Number, default: 0 },
    styleBonuses: {
      type: [
        {
          _id: false,
          style: { type: Schema.Types.ObjectId, ref: 'GameStyle', required: true },
          bonus: { type: Number, default: 0 },
        },
      ],
      default: [],
    },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Manager', managerSchema);
