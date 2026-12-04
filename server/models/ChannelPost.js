const mongoose = require('mongoose');
const { Schema } = mongoose;

// Kanal postlari (bot admin bo'lgan kanaldan kelgan matnli postlar). Bot Bot API orqali eski postni o'qiy olmaydi,
// shuning uchun ular update kelganda saqlanadi. 60 kundan keyin avtomatik o'chadi.
const channelPostSchema = new Schema({
  chatId: { type: Number, required: true },
  chatUsername: { type: String, default: '' },
  messageId: { type: Number, required: true },
  text: { type: String, required: true },
  photoFileId: { type: String, default: '' }, // post rasmi (Telegram file_id)
  createdAt: { type: Date, default: Date.now, expires: 60 * 24 * 60 * 60 },
});
channelPostSchema.index({ chatId: 1, messageId: 1 }, { unique: true });

module.exports = mongoose.model('ChannelPost', channelPostSchema);
