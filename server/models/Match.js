const mongoose = require('mongoose');
const { Schema } = mongoose;

// Tugagan match. Hisoblash vaqtidagi tarkib, taktika, uslub va murabbiy "snapshot" sifatida saqlanadi,
// shuning uchun keyinchalik admin o'zgartirsa ham tarixiy natija o'zgarmaydi.
const lineupItemSchema = new Schema(
  {
    _id: false,
    name: String,
    code: Number,
    position: String,
    rating: Number,
    points: Number,
    photoUrl: String,
  },
  { _id: false }
);

const sideSchema = new Schema(
  {
    _id: false,
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    username: { type: String, default: '' },
    firstName: { type: String, default: '' },
    clubName: { type: String, default: '' },
    lineup: { type: [lineupItemSchema], default: [] },
    formation: { key: String, name: String, points: Number },
    gameStyle: { id: { type: Schema.Types.ObjectId, default: null }, name: String, rating: Number },
    manager: { id: { type: Schema.Types.ObjectId, default: null }, name: String, power: Number },
    breakdown: {
      formationPoints: Number,
      playerPoints: Number,
      gameStylePoints: Number,
      compatBonus: Number,
      managerPoints: Number,
      total: Number,
    },
    total: Number,
    result: { type: String, enum: ['win', 'loss', 'draw'] },
  },
  { _id: false }
);

const matchSchema = new Schema(
  {
    sides: {
      type: [sideSchema],
      validate: { validator: (v) => v.length === 2, message: 'Match 2 tomondan iborat bo\'lishi kerak' },
    },
    userIds: [{ type: Schema.Types.ObjectId, ref: 'User', index: true }],
    winner: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    outcome: { type: String, enum: ['win', 'draw'], required: true },
    playedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Match', matchSchema);
