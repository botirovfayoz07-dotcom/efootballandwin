const mongoose = require('mongoose');
const { Schema } = mongoose;

// Do'stlik: requester so'rov yuboradi, addressee qabul qiladi (status: pending → accepted)
const friendshipSchema = new Schema(
  {
    requester: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    addressee: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: ['pending', 'accepted'], default: 'pending' },
    pairKey: { type: String, default: undefined }, // saralangan ikki id: juftlik uchun bitta yozuv
  },
  { timestamps: true }
);

friendshipSchema.index({ requester: 1, addressee: 1 }, { unique: true });

friendshipSchema.index({ pairKey: 1 }, { unique: true, partialFilterExpression: { pairKey: { $exists: true } } });

module.exports = mongoose.model('Friendship', friendshipSchema);
