const mongoose = require('mongoose');
const { Schema } = mongoose;

// Barcha admin amallari (POST/PUT/PATCH/DELETE) shu yerga yoziladi
const adminLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    actorTelegramId: { type: Number },
    method: { type: String, required: true },
    path: { type: String, required: true },
    status: { type: Number },
    body: { type: Schema.Types.Mixed, default: null },
    ip: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

adminLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('AdminLog', adminLogSchema);
