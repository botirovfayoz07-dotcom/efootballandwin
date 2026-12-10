const { debit } = require('./currency');
const catchNews = require('./catchNewsService');
const MarketListing = require('../models/MarketListing');
const Player = require('../models/Player');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');
const { serializePlayer } = require('./serializers');
const { recalcUsers } = require('./pointsService');
const { escapeRegex } = require('../utils/escapeRegex');

const PAGE_SIZE = 20;
const SORTS = {
  new: { createdAt: -1, _id: -1 },
  price_asc: { price: 1, _id: 1 },
  price_desc: { price: -1, _id: 1 },
  rating_desc: { 'player.rating': -1, _id: 1 },
  rating_asc: { 'player.rating': 1, _id: 1 },
};

const num = (v) => (v === undefined || v === '' || v === null ? null : Number(v));

/**
 * Faol sotuvlar: sahifalangan (20 tadan), filtr va saralash bilan. Bitta aggregate so'rovi:
 * avval status/narx/valyuta bo'yicha indeks, keyin o'yinchi bilan birlashtirib reyting/pozitsiya/nom filtri.
 * query: { page, position, currency, minPrice, maxPrice, minRating, maxRating, q, sort }
 */
async function listActive(query = {}, userId = null) {
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const sort = SORTS[query.sort] || SORTS.new;

  const match = { status: 'active' };
  if (query.currency === 'coin' || query.currency === 'gold') match.currency = query.currency;
  const minPrice = num(query.minPrice);
  const maxPrice = num(query.maxPrice);
  if (Number.isFinite(minPrice) || Number.isFinite(maxPrice)) {
    match.price = {};
    if (Number.isFinite(minPrice)) match.price.$gte = minPrice;
    if (Number.isFinite(maxPrice)) match.price.$lte = maxPrice;
  }

  const playerMatch = {};
  if (require('../utils/positions').ENUM.includes(query.position)) playerMatch['player.position'] = query.position;
  const minRating = num(query.minRating);
  const maxRating = num(query.maxRating);
  if (Number.isFinite(minRating) || Number.isFinite(maxRating)) {
    playerMatch['player.rating'] = {};
    if (Number.isFinite(minRating)) playerMatch['player.rating'].$gte = minRating;
    if (Number.isFinite(maxRating)) playerMatch['player.rating'].$lte = maxRating;
  }
  const text = String(query.q || '').trim().slice(0, 40);
  if (text) playerMatch['player.name'] = { $regex: escapeRegex(text), $options: 'i' };

  const [res] = await MarketListing.aggregate([
    { $match: match },
    { $lookup: { from: Player.collection.name, localField: 'player', foreignField: '_id', as: 'player' } },
    { $unwind: '$player' },
    { $match: playerMatch },
    {
      $facet: {
        items: [
          { $sort: sort },
          { $skip: (page - 1) * PAGE_SIZE },
          { $limit: PAGE_SIZE },
          { $project: { price: 1, currency: 1, player: 1 } },
        ],
        total: [{ $count: 'n' }],
      },
    },
  ]);

  const total = res.total[0]?.n || 0;
  let ownedSet = new Set();
  if (userId && res.items.length && typeof OwnedPlayer?.find === 'function') {
    const pids = res.items.map((l) => l.player?._id).filter(Boolean);
    const ownedRows = await OwnedPlayer.find({ owner: userId, player: { $in: pids } }).select('player').lean();
    ownedSet = new Set(ownedRows.map((o) => String(o.player)));
  }
  return {
    page,
    pageSize: PAGE_SIZE,
    total,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    items: res.items.map((l) => ({
      id: String(l._id),
      price: l.price,
      currency: l.currency || 'coin',
      owned: ownedSet.has(String(l.player?._id)),
      player: serializePlayer(l.player),
    })),
  };
}

async function buyListingTx({ userId, listingId, idempotencyKey }) {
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
      ).lean();
      if (!listing) throw new AppError(409, "Bu o'yinchi sotilgan yoki mavjud emas");
      const cur = listing.currency || 'coin'; // sotuvdagi valyuta (admin tanlagan)

      if (await OwnedPlayer.exists({ owner: userId, player: listing.player }).session(session)) {
        throw new AppError(409, "Bu o'yinchi sizda allaqachon bor");
      }

      // Atomik yechish: balans yetarli bo'lsagina ayiriladi
      const user = await debit(User, userId, cur, listing.price, session);

      const [player, [owned]] = await Promise.all([
        Player.findById(listing.player).session(session).lean(),
        OwnedPlayer.create(
          [{ owner: userId, player: listing.player, source: 'market', sourceRef: String(listing._id) }],
          { session }
        ),
      ]);
      await recalcUsers([userId], session);

      // "Ushlash" yangiligi: tranzaksiya ichida yaratiladi, yuborish tranzaksiyadan keyin
      const catchUser = await User.findById(userId).select('username firstName').session(session).lean();
      const catchNewsIds = await catchNews.createForCatches({ session, user: catchUser, players: player ? [player] : [] });

      return {
        coinsDelta: cur === 'coin' ? -listing.price : 0,
        meta: { listingId: String(listing._id), currency: cur },
        result: {
          ownedId: String(owned._id), player: serializePlayer(player), coins: user.coins, goldCoins: user.goldCoins || 0,
          catchNewsIds,
        },
      };
    },
  });
}

async function buyListing(args) {
  const result = await buyListingTx(args);
  catchNews.publish(result.catchNewsIds);
  return result;
}

module.exports = { listActive, buyListing, PAGE_SIZE };
