const mongoose = require('mongoose');
const { Schema } = mongoose;

const { POSITIONS, ENUM: POSITION_ENUM } = require('../utils/positions');
const MOODS = ['Great', 'Good', 'Normal', 'Poor', 'Terrible'];
const { PACK_CATEGORIES } = require('../utils/categories');

const playerSchema = new Schema(
  {
    code: { type: Number, required: true, unique: true }, // #1, #2 ...
    efhubId: { type: String, default: '', index: true }, // efhub.com ID (qayta sinxronlash uchun)
    name: { type: String, required: true, trim: true, maxlength: 60 },
    photoUrl: { type: String, default: '' },
    club: { type: String, default: '', maxlength: 60 },
    country: { type: String, default: '', maxlength: 60 },
    position: { type: String, enum: POSITION_ENUM, required: true },
    rating: { type: Number, required: true, min: 1, max: 120 },
    maxRating: { type: Number, min: 1, max: 120, default: null }, // kuchaytirish chegarasi (null = umumiy 120)
    height: { type: Number, default: 178, min: 130, max: 230 },
    weakFootAccuracy: { type: Number, default: 2, min: 1, max: 4 },
    additionalPositions: [
      {
        _id: false,
        position: { type: String, enum: POSITION_ENUM, required: true },
        familiarity: { type: Number, enum: [1, 2], default: 2 },
      },
    ],
    price: { type: Number, required: true, min: 0 },
    mood: { type: String, enum: MOODS, default: 'Normal' },
    // eFootball statistikasi (0–99). Kalitlar Mongo uchun nuqtasiz (att.awareness -> attAwareness)
    stats: {
      attAwareness: Number, ballControl: Number, dribbling: Number, tightPossession: Number,
      lowPass: Number, loftedPass: Number, finishing: Number, heading: Number, setPieceTaking: Number,
      curl: Number, speed: Number, acceleration: Number, kickingPower: Number, jumping: Number,
      physicalContact: Number, balance: Number, stamina: Number, defAwareness: Number, defEngage: Number,
      tackling: Number, aggression: Number, gkAwareness: Number, gkCatching: Number, gkParrying: Number,
      gkReflexes: Number, gkReach: Number,
    },
    category: { type: String, enum: PACK_CATEGORIES, required: true },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

playerSchema.statics = playerSchema.statics || {};
playerSchema.statics.POSITIONS = POSITIONS;
playerSchema.statics.MOODS = MOODS;

module.exports = mongoose.model('Player', playerSchema);
