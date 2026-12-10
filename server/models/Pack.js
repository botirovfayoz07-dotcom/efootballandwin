const mongoose = require('mongoose');
const { Schema } = mongoose;
const { PACK_CATEGORIES } = require('../utils/categories');

const packSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    category: { type: String, enum: PACK_CATEGORIES, required: true },
    price: { type: Number, required: true, min: 0 }, // 1 ta ochish narxi
    price5: { type: Number, min: 0, default: null }, // 5 marta ochish narxi (null = yo'q)
    price10: { type: Number, min: 0, default: null }, // 10 marta ochish narxi (null = yo'q)
    openLimit: { type: Number, min: 0, default: 0 }, // har bir user necha marta ocha oladi (0 = cheksiz)
    description: { type: String, default: '', maxlength: 300 },
    imageUrl: { type: String, default: '' },
    isActive: { type: Boolean, default: true, index: true },
    entries: {
      type: [
        {
          _id: false,
          player: { type: Schema.Types.ObjectId, ref: 'Player', required: true },
          weight: { type: Number, min: 1, default: null }, // 1x/3x vazni (null = server hisoblaydi)
          weight5x: { type: Number, min: 1, default: null }, // 5x vazni (null = weight / server hisoblaydi)
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

const MIN_PACK_PLAYERS = 6;
const MAX_PACK_PLAYERS = 150;

// Faol pack 6–150 o'yinchidan iborat bo'lishi va o'yinchilar takrorlanmasligi shart
packSchema.pre('validate', function (next) {
  if (this.isActive) {
    const n = this.entries.length;
    if (n < MIN_PACK_PLAYERS || n > MAX_PACK_PLAYERS) {
      this.invalidate('entries', `Pack ${MIN_PACK_PLAYERS}–${MAX_PACK_PLAYERS} o'yinchidan iborat bo'lishi kerak`);
    }
    const ids = this.entries.map((e) => String(e.player));
    if (new Set(ids).size !== ids.length) this.invalidate('entries', "Packda o'yinchi takrorlanmasligi kerak");
  }
  next();
});

module.exports = mongoose.model('Pack', packSchema);
