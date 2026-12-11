const { debit, credit } = require('./currency');
const catchNews = require('./catchNewsService');
const MarketListing = require('../models/MarketListing');
const Player = require('../models/Player');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');
const { serializePlayer } = require('./serializers');
const { recalcUsers } = require('./pointsService');
const { notifyUser } = require('./notifyService');
const { escapeRegex } = require('../utils/escapeRegex');

const PAGE_SIZE = 20;
const P2P_COMMISSION_PCT = 5;
const MAX_USER_LISTINGS = 20;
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
          { $project: { price: 1, currency: 1, player: 1, isUserListing: 1, listedBy: 1, ratingBonus: 1, commissionPct: 1 } },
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

  const sellerIds = [...new Set(res.items.filter((l) => l.isUserListing && l.listedBy).map((l) => String(l.listedBy)))];
  let sellerMap = new Map();
  if (sellerIds.length && typeof User?.find === 'function') {
    const sellers = await User.find({ _id: { $in: sellerIds } }).select('club.name firstName username').lean();
    sellerMap = new Map(sellers.map((s) => [String(s._id), s.club?.name || (s.username ? `@${s.username}` : s.firstName) || "O'yinchi"]));
  }

  return {
    page,
    pageSize: PAGE_SIZE,
    total,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    items: res.items.map((l) => {
      const bonus = Number(l.ratingBonus) || 0;
      const pObj = bonus > 0 ? { ...l.player, rating: (Number(l.player?.rating) || 70) + bonus } : l.player;
      const serialized = serializePlayer(pObj);
      return {
        id: String(l._id),
        price: l.price,
        currency: l.currency || 'coin',
        owned: ownedSet.has(String(l.player?._id)),
        isUserListing: !!l.isUserListing,
        isMine: !!(l.isUserListing && userId && l.listedBy && String(l.listedBy) === String(userId)),
        sellerName: l.isUserListing ? (sellerMap.get(String(l.listedBy)) || "O'yinchi") : null,
        boost: bonus,
        player: { ...serialized, boost: bonus },
      };
    }),
  };
}

async function listMyListings(userId) {
  const rows = await MarketListing.find({ listedBy: userId, isUserListing: true, status: { $in: ['active', 'sold'] } })
    .sort({ createdAt: -1 })
    .limit(50)
    .populate('player')
    .lean();
  return rows
    .filter((l) => l.player)
    .map((l) => {
      const bonus = Number(l.ratingBonus) || 0;
      const pObj = bonus > 0 ? { ...l.player, rating: (Number(l.player?.rating) || 70) + bonus } : l.player;
      const pct = Number.isFinite(Number(l.commissionPct)) ? Number(l.commissionPct) : P2P_COMMISSION_PCT;
      const fee = Math.floor((l.price * pct) / 100);
      return {
        id: String(l._id),
        ownedId: l.ownedPlayer ? String(l.ownedPlayer) : null,
        status: l.status,
        price: l.price,
        netPrice: Math.max(0, l.price - fee),
        currency: l.currency || 'coin',
        boost: bonus,
        createdAt: l.createdAt,
        player: { ...serializePlayer(pObj), boost: bonus },
      };
    });
}

async function createUserListing({ userId, ownedId, price, currency = 'coin', idempotencyKey }) {
  const cur = currency === 'gold' ? 'gold' : 'coin';
  const cleanPrice = Math.floor(Number(price));
  const minP = cur === 'gold' ? 1 : 100;
  const maxP = cur === 'gold' ? 1_000_000 : 100_000_000;
  if (!Number.isFinite(cleanPrice) || cleanPrice < minP || cleanPrice > maxP) {
    throw new AppError(400, `Narx ${minP} dan ${maxP} gacha butun son bo'lsin`);
  }

  return runIdempotent({
    key: idempotencyKey,
    type: 'market_user_list',
    userId,
    run: async (session) => {
      const [user, owned] = await Promise.all([
        User.findById(userId).select('lineup').session(session).lean(),
        OwnedPlayer.findOne({ _id: ownedId, owner: userId }).session(session).populate('player').lean(),
      ]);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      if (!owned || !owned.player) throw new AppError(404, "O'yinchi topilmadi");

      const inLineup = (user.lineup || []).some((l) => String(l.owned) === String(owned._id));
      if (inLineup) {
        throw new AppError(409, "Asosiy tarkibdagi (Game Plan) o'yinchini sotuvga qo'yib bo'lmaydi. Avval zaxiraga oling");
      }

      const [alreadyListed, activeCount] = await Promise.all([
        MarketListing.exists({ ownedPlayer: owned._id, status: 'active' }).session(session),
        MarketListing.countDocuments({ listedBy: userId, isUserListing: true, status: 'active' }).session(session),
      ]);
      if (alreadyListed) throw new AppError(409, "Bu o'yinchi allaqachon sotuvga qo'yilgan");
      if (activeCount >= MAX_USER_LISTINGS) {
        throw new AppError(400, `Bir vaqtda eng ko'pi bilan ${MAX_USER_LISTINGS} ta o'yinchini sotuvga qo'yish mumkin`);
      }

      const [listing] = await MarketListing.create([{
        player: owned.player._id,
        ownedPlayer: owned._id,
        ratingBonus: Number(owned.ratingBonus) || 0,
        extraPositions: Array.isArray(owned.extraPositions) ? owned.extraPositions : [],
        price: cleanPrice,
        currency: cur,
        commissionPct: P2P_COMMISSION_PCT,
        isUserListing: true,
        listedBy: userId,
        status: 'active',
      }], { session });

      const fee = Math.floor((cleanPrice * P2P_COMMISSION_PCT) / 100);
      return {
        meta: { listingId: String(listing._id), ownedId: String(owned._id), price: cleanPrice, currency: cur },
        result: {
          id: String(listing._id),
          price: cleanPrice,
          netPrice: Math.max(0, cleanPrice - fee),
          currency: cur,
          commissionPct: P2P_COMMISSION_PCT,
        },
      };
    },
  });
}

async function cancelUserListing({ userId, listingId }) {
  const updated = await MarketListing.findOneAndUpdate(
    { _id: listingId, isUserListing: true, listedBy: userId, status: 'active' },
    { $set: { status: 'cancelled' } },
    { new: true }
  ).lean();
  if (!updated) throw new AppError(404, 'Faol sotuv topilmadi');
  return { cancelled: true, id: String(updated._id) };
}

async function buyListingTx({ userId, listingId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'market_buy',
    userId,
    run: async (session) => {
      if (typeof MarketListing.findById === 'function') {
        const pre = await MarketListing.findById(listingId).select('isUserListing listedBy').session(session).lean();
        if (pre?.isUserListing && pre.listedBy && String(pre.listedBy) === String(userId)) {
          throw new AppError(400, "O'zingiz sotuvga qo'ygan o'yinchini sotib ololmaysiz");
        }
      }
      // Atomik: faqat "active" bo'lsa "sold" qiladi — ikki kishi bir vaqtda sotib ololmaydi
      const listing = await MarketListing.findOneAndUpdate(
        { _id: listingId, status: 'active' },
        { $set: { status: 'sold', buyer: userId } },
        { new: false, session }
      ).lean();
      if (!listing) throw new AppError(409, "Bu o'yinchi sotilgan yoki mavjud emas");
      if (listing.isUserListing && listing.listedBy && String(listing.listedBy) === String(userId)) {
        throw new AppError(400, "O'zingiz sotuvga qo'ygan o'yinchini sotib ololmaysiz");
      }
      const cur = listing.currency || 'coin'; // sotuvdagi valyuta (admin yoki sotuvchi tanlagan)

      if (await OwnedPlayer.exists({ owner: userId, player: listing.player }).session(session)) {
        throw new AppError(409, "Bu o'yinchi sizda allaqachon bor");
      }

      let sellerId = null;
      let sellerNet = 0;
      if (listing.isUserListing && listing.ownedPlayer) {
        const removed = await OwnedPlayer.findOneAndDelete(
          { _id: listing.ownedPlayer, owner: listing.listedBy },
          { session }
        ).lean();
        if (!removed) throw new AppError(409, "Sotuvdagi o'yinchi endi mavjud emas");
        await User.updateOne(
          { _id: listing.listedBy },
          { $pull: { lineup: { owned: listing.ownedPlayer } } },
          { session }
        );
        sellerId = listing.listedBy;
        const pct = Number.isFinite(Number(listing.commissionPct)) ? Number(listing.commissionPct) : P2P_COMMISSION_PCT;
        const fee = Math.floor((listing.price * pct) / 100);
        sellerNet = Math.max(1, listing.price - fee);
      }

      // Atomik yechish: balans yetarli bo'lsagina ayiriladi
      const user = await debit(User, userId, cur, listing.price, session);

      if (sellerId && sellerNet > 0) {
        const sellerDoc = await User.findById(sellerId).session(session);
        if (sellerDoc) {
          credit(sellerDoc, cur, sellerNet);
          await sellerDoc.save({ session });
        }
      }

      const [player, [owned]] = await Promise.all([
        Player.findById(listing.player).session(session).lean(),
        OwnedPlayer.create(
          [{
            owner: userId,
            player: listing.player,
            ratingBonus: Number(listing.ratingBonus) || 0,
            extraPositions: Array.isArray(listing.extraPositions) ? listing.extraPositions : [],
            source: 'market',
            sourceRef: String(listing._id),
          }],
          { session }
        ),
      ]);
      await recalcUsers(sellerId ? [userId, sellerId] : [userId], session);

      // "Ushlash" yangiligi: tranzaksiya ichida yaratiladi, yuborish tranzaksiyadan keyin
      const catchUser = await User.findById(userId).select('username firstName').session(session).lean();
      const catchNewsIds = await catchNews.createForCatches({ session, user: catchUser, players: player ? [player] : [] });

      return {
        coinsDelta: cur === 'coin' ? -listing.price : 0,
        meta: { listingId: String(listing._id), currency: cur, isUserListing: !!listing.isUserListing, sellerNet },
        result: {
          ownedId: String(owned._id),
          player: serializePlayer(player),
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
          sellerId: sellerId ? String(sellerId) : null,
          sellerNet,
          currency: cur,
          catchNewsIds,
        },
      };
    },
  });
}

async function buyListing(args) {
  const result = await buyListingTx(args);
  catchNews.publish(result.catchNewsIds);
  if (result.sellerId && result.sellerNet > 0 && result.player?.name) {
    const lbl = result.currency === 'gold' ? 'oltin coin' : 'coin';
    const escN = String(result.player.name).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    notifyUser(
      result.sellerId,
      `💰 Transfer bozorida <b>${escN}</b> sotildi!\nHisobingizga <b>+${result.sellerNet} ${lbl}</b> tushdi.`
    );
  }
  return result;
}

module.exports = { listActive, listMyListings, createUserListing, cancelUserListing, buyListing, PAGE_SIZE };
