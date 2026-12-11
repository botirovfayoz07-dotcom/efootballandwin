const mongoose = require('mongoose');
const { Schema } = mongoose;

const marketListingSchema = new Schema(
  {
    player: { type: Schema.Types.ObjectId, ref: 'Player', required: true },
    price: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: ['coin', 'gold'], default: 'coin' },
    status: { type: String, enum: ['active', 'sold', 'cancelled'], default: 'active', index: true },
    isUserListing: { type: Boolean, default: false, index: true },
    ownedPlayer: { type: Schema.Types.ObjectId, ref: 'OwnedPlayer', default: null },
    ratingBonus: { type: Number, default: 0 },
    extraPositions: { type: [String], default: () => [] },
    commissionPct: { type: Number, default: 5 },
    listedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    buyer: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

// Sahifalash va filtrlar uchun
marketListingSchema.index({ status: 1, createdAt: -1 });
marketListingSchema.index({ status: 1, price: 1 });
marketListingSchema.index({ status: 1, currency: 1, price: 1 });
marketListingSchema.index({ ownedPlayer: 1, status: 1 });
marketListingSchema.index({ listedBy: 1, status: 1 });

module.exports = mongoose.model('MarketListing', marketListingSchema);
