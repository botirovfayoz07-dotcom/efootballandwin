const mongoose = require('mongoose');
const { Schema } = mongoose;

const POSITIONS = ['GK', 'CB', 'LB', 'RB', 'CDM', 'CM', 'CAM', 'LW', 'RW', 'ST'];
const MOODS = ['Great', 'Good', 'Normal', 'Poor', 'Terrible'];
const { PACK_CATEGORIES } = require('../utils/categories');

const playerSchema = new Schema(
  {
    code: { type: Number, required: true, unique: true }, // #1, #2 ...
    name: { type: String, required: true, trim: true, maxlength: 60 },
    photoUrl: { type: String, default: '' },
    club: { type: String, default: '', maxlength: 60 },
    country: { type: String, default: '', maxlength: 60 },
    position: { type: String, enum: POSITIONS, required: true },
    rating: { type: Number, required: true, min: 1, max: 120 },
    price: { type: Number, required: true, min: 0 },
    mood: { type: String, enum: MOODS, default: 'Normal' },
    category: { type: String, enum: PACK_CATEGORIES, required: true },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

playerSchema.statics.POSITIONS = POSITIONS;
playerSchema.statics.MOODS = MOODS;

module.exports = mongoose.model('Player', playerSchema);
