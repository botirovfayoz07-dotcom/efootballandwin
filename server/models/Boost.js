const mongoose = require('mongoose');
const { Schema } = mongoose;

// Kuchaytirgich: sotib olinadi va o'yinchining reytingini ratingBonus ga oshiradi
const boostSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    ratingBonus: { type: Number, required: true, min: 1, max: 20 },
    price: { type: Number, required: true, min: 0 },
    imageUrl: { type: String, default: '' },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Boost', boostSchema);
