const mongoose = require('mongoose');
const { Schema } = mongoose;

const packSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    category: { type: String, enum: ['box', 'icon'], required: true },
    price: { type: Number, required: true, min: 0 },
    description: { type: String, default: '', maxlength: 300 },
    imageUrl: { type: String, default: '' },
    isActive: { type: Boolean, default: true, index: true },
    entries: {
      type: [
        {
          _id: false,
          player: { type: Schema.Types.ObjectId, ref: 'Player', required: true },
          weight: { type: Number, min: 1, default: null }, // null = server hisoblaydi
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

// Faol pack 6–20 o'yinchidan iborat bo'lishi va o'yinchilar takrorlanmasligi shart
packSchema.pre('validate', function (next) {
  if (this.isActive) {
    const n = this.entries.length;
    if (n < 6 || n > 20) this.invalidate('entries', "Pack 6–20 o'yinchidan iborat bo'lishi kerak");
    const ids = this.entries.map((e) => String(e.player));
    if (new Set(ids).size !== ids.length) this.invalidate('entries', "Packda o'yinchi takrorlanmasligi kerak");
  }
  next();
});

module.exports = mongoose.model('Pack', packSchema);
