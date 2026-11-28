const mongoose = require('mongoose');

// Admin yaratadigan klub nomlari (o'yinchi formasida tanlanadi)
const clubSchema = new mongoose.Schema(
  { name: { type: String, required: true, trim: true, unique: true, maxlength: 60 } },
  { timestamps: true }
);

module.exports = mongoose.model('Club', clubSchema);
