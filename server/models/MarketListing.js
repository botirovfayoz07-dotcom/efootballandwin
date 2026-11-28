const mongoose = require('mongoose');
const { Schema } = mongoose;

const marketListingSchema = new Schema(
  {
    player: { type: Schema.Types.ObjectId, ref: 'Player', required: true },
    price: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: ['coin', 'gold'], default: 'coin' },
    status: { type: String, enum: ['active', 'sold', 'cancelled'], default: 'active', index: true },
    listedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    buyer: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('MarketListing', marketListingSchema);
