const mongoose = require('mongoose');
const { Schema } = mongoose;

// Ilova sozlamalari (hozircha to'lov kartasi). key bo'yicha bitta hujjat.
const settingsSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    cardNumber: { type: String, default: '' },
    cardHolder: { type: String, default: '' },
    instructions: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Settings', settingsSchema);
