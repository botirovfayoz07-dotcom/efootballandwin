const mongoose = require('mongoose');
const { Schema } = mongoose;

// Admin belgilaydigan coin paketlari (coin soni va so'mdagi narx)
const coinPackageSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 60 },
    coins: { type: Number, required: true, min: 1 },
    priceUzs: { type: Number, required: true, min: 1 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CoinPackage', coinPackageSchema);
