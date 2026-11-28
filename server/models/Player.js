const mongoose = require('mongoose');
const { Schema } = mongoose;

const POSITIONS = ['GK', 'CB', 'LB', 'RB', 'CDM', 'CM', 'CAM', 'LW', 'RW', 'ST'];
const MOODS = ['Great', 'Good', 'Normal', 'Poor', 'Terrible'];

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
    points: { type: Number, default: 0, min: 0 },
    mood: { type: String, enum: MOODS, default: 'Normal' },
    category: { type: String, enum: ['box', 'icon'], required: true },
    isActive: { type: Boolean, default: true, index: true },
    // O'yin uslubi moslik bonuslari: tanlangan uslub mos kelsa, shu bonus qo'shiladi
    compat: {
      type: [{ _id: false, style: { type: Schema.Types.ObjectId, ref: 'GameStyle', required: true }, bonus: { type: Number, default: 0 } }],
      default: [],
    },
  },
  { timestamps: true }
);

playerSchema.statics.POSITIONS = POSITIONS;
playerSchema.statics.MOODS = MOODS;

module.exports = mongoose.model('Player', playerSchema);
