const mongoose = require('mongoose');
const { Schema } = mongoose;

const newsSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, default: '', maxlength: 5000 },
    imageUrl: { type: String, default: '' },
    isPublished: { type: Boolean, default: false, index: true },
    publishedAt: { type: Date, default: null },
    broadcastedAt: { type: Date, default: null }, // botga yuborilgan vaqt (bir marta)
  },
  { timestamps: true }
);

module.exports = mongoose.model('News', newsSchema);
