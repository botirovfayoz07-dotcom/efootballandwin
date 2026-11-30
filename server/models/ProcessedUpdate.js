const mongoose = require('mongoose');
const { Schema } = mongoose;

// Qayta ishlangan Telegram update_id lari. Telegram webhookni qayta yuborsa, update ikki marta bajarilmaydi.
// 2 kundan keyin avtomatik o'chadi (TTL).
const processedUpdateSchema = new Schema(
  {
    updateId: { type: Number, required: true, unique: true },
    createdAt: { type: Date, default: Date.now, expires: 2 * 24 * 3600 },
  },
  { versionKey: false }
);

module.exports = mongoose.model('ProcessedUpdate', processedUpdateSchema);
