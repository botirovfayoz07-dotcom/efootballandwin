const mongoose = require('mongoose');
const { Schema } = mongoose;

// Kanal postlari (bot admin bo'lgan kanaldan kelgan yoki eFHUBdan zaxiralangan postlar).
// Zaxira postlar efhub.com ishlamay qolganda kanaldan qayta o'qish uchun saqlanadi.
const channelPostSchema = new Schema({
  chatId: { type: Number, required: true },
  chatUsername: { type: String, default: '' },
  messageId: { type: Number, required: true },
  text: { type: String, required: true },
  photoFileId: { type: String, default: '' }, // post rasmi (Telegram file_id)
  fallbackPhotoUrl: { type: String, default: '' }, // kanal sozlanmaganda data URL zaxira
  efhubId: { type: String, default: '', index: true }, // efhub.com o'yinchi ID si (zaxira uchun)
  hasOverlay: { type: Boolean, default: false }, // rasmga reyting/pozitsiya/ism chizilganmi
  createdAt: { type: Date, default: Date.now },
});
channelPostSchema.index({ chatId: 1, messageId: 1 }, { unique: true });

module.exports = mongoose.model('ChannelPost', channelPostSchema);
