const mongoose = require('mongoose');
const { Schema } = mongoose;

// Taktik sxema. key — sxema ko'rinishi (masalan "4-3-3"), points — admin belgilagan ball.
const formationSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, match: /^[2-5](-[1-5]){2,3}$/ },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    imageUrl: { type: String, default: '' },
    points: { type: Number, required: true, default: 0, min: 0 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Formation', formationSchema);
