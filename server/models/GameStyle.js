const mongoose = require('mongoose');
const { Schema } = mongoose;

// O'yin uslubi (Possession Game, Quick Counter ...). rating — uslubning kuch ballari.
const gameStyleSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: '', maxlength: 300 },
    imageUrl: { type: String, default: '' },
    rating: { type: Number, required: true, default: 0, min: 0 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('GameStyle', gameStyleSchema);
