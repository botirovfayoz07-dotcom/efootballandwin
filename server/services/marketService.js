const { spend } = require('./currency');
const MarketListing = require('../models/MarketListing');
const Player = require('../models/Player');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');
const { serializePlayer } = require('./serializers');
const { recalcUsers } = require('./pointsService');

async function listActive() {
  const listings = await MarketListing.find({ status: 'active' }).sort({ createdAt: -1 }).lean();
  const players = await Player.find({ _id: { $in: listings.map((l) => l.player) } }).lean();
  const byId = new Map(players.map((p) => [String(p._id), p]));

  return listings
    .filter((l) => byId.has(String(l.player)))
    .map((l) => ({
      id: String(l._id),
      price: l.price,
      currency: l.currency || 'coin',
      player: serializePlayer(byId.get(String(l.player))),
    }));
}

async function buyListing({ userId, listingId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'market_buy',
    userId,
    run: async (session) => {
      // Atomik: faqat "active" bo'lsa "sold" qiladi — ikki kishi bir vaqtda sotib ololmaydi
      const listing = await MarketListing.findOneAndUpdate(
        { _id: listingId, status: 'active' },
        { $set: { status: 'sold', buyer: userId } },
        { new: false, session }
      );
      if (!listing) throw new AppError(409, "Bu o'yinchi sotilgan yoki mavjud emas");
      const cur = listing.currency || 'coin'; // sotuvdagi valyuta (admin tanlagan)

      const already = await OwnedPlayer.exists({ owner: userId, player: listing.player }).session(session);
      if (already) throw new AppError(409, "Bu o'yinchi sizda allaqachon bor");

      const user = await User.findById(userId).session(session);
      spend(user, cur, listing.price);
      await user.save({ session });

      const player = await Player.findById(listing.player).session(session);
      const [owned] = await OwnedPlayer.create(
        [{ owner: userId, player: listing.player, source: 'market', sourceRef: String(listing._id) }],
        { session }
      );
      await recalcUsers([userId], session);

      return {
        coinsDelta: cur === 'coin' ? -listing.price : 0,
        meta: { listingId: String(listing._id), currency: cur },
        result: { ownedId: String(owned._id), player: serializePlayer(player), coins: user.coins, goldCoins: user.goldCoins || 0 },
      };
    },
  });
}

module.exports = { listActive, buyListing };
