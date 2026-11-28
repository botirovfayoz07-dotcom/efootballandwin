const mongoose = require('mongoose');
const { Schema } = mongoose;

// Ilova sozlamalari (hozircha to'lov kartasi). key bo'yicha bitta hujjat.
const settingsSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    cardNumber: { type: String, default: '' },
    cardHolder: { type: String, default: '' },
    instructions: { type: String, default: '' },
    values: { type: Schema.Types.Mixed, default: {} }, // boshqa sozlamalar (masalan, penalti)
  },
  { timestamps: true }
);

module.exports = mongoose.model('Settings', settingsSchema);
