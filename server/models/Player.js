const mongoose = require('mongoose');
const { Schema } = mongoose;

const POSITIONS = ['GK', 'CB', 'LCB', 'RCB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'AMF', 'LMF', 'RMF', 'LW', 'RW', 'LWF', 'RWF', 'SS', 'ST', 'CF'];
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
    maxRating: { type: Number, min: 1, max: 120, default: null }, // kuchaytirish chegarasi (null = umumiy 99)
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

playerSchema.statics.POSITIONS = POSITIONS;
playerSchema.statics.MOODS = MOODS;

module.exports = mongoose.model('Player', playerSchema);
