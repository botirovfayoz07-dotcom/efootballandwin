const mongoose = require('mongoose');

// Admin yaratadigan davlatlar (o'yinchi formasida tanlanadi)
const countrySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, unique: true, maxlength: 60 },
    flagUrl: { type: String, default: '' }, // bayroq rasmi (data URL yoki https havola)
  },
  { timestamps: true }
);

module.exports = mongoose.model('Country', countrySchema);
