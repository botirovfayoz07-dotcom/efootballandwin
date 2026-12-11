const { defaultListingCurrency } = require('./currency');
const Player = require('../models/Player');
const Pack = require('../models/Pack');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const MarketListing = require('../models/MarketListing');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');
const { recalcUsers } = require('./pointsService');

async function nextPlayerCode() {
  const last = await Player.findOne().sort({ code: -1 }).select('code').lean();
  return (last?.code || 0) + 1;
}

// Coin — to'g'ridan-to'g'ri. Ball — bonusPoints orqali (o'yinchi ballaridan tashqari qo'shimcha)
async function adjustBalance({ actorId, targetId, coinsDelta = 0, goldDelta = 0, pointsDelta = 0, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_balance',
    userId: actorId,
    run: async (session) => {
      const user = await User.findById(targetId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      if (user.coins + coinsDelta < 0) throw new AppError(400, "Coin manfiy bo'lib qolishi mumkin emas");
      if ((user.goldCoins || 0) + goldDelta < 0) throw new AppError(400, "Oltin coin manfiy bo'lib qolishi mumkin emas");

      user.coins += coinsDelta;
      user.goldCoins = (user.goldCoins || 0) + goldDelta;
      user.bonusPoints = (user.bonusPoints || 0) + pointsDelta;
      await user.save({ session });
      await recalcUsers([targetId], session);

      const fresh = await User.findById(targetId).select('coins goldCoins points').session(session).lean();
      return {
        coinsDelta,
        pointsDelta,
        meta: { targetId: String(targetId), goldDelta },
        result: { coins: fresh.coins, goldCoins: fresh.goldCoins || 0, points: fresh.points },
      };
    },
  });
}

async function grantPlayer({ actorId, targetId, playerId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_grant_player',
    userId: actorId,
    run: async (session) => {
      const user = await User.findById(targetId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      const player = await Player.findById(playerId).session(session);
      if (!player) throw new AppError(404, "O'yinchi topilmadi");

      const exists = await OwnedPlayer.exists({ owner: targetId, player: playerId }).session(session);
      if (exists) throw new AppError(409, "Bu o'yinchi foydalanuvchida allaqachon bor");

      const [owned] = await OwnedPlayer.create(
        [{ owner: targetId, player: playerId, source: 'admin', sourceRef: String(actorId) }],
        { session }
      );
      await recalcUsers([targetId], session);
      return { meta: { targetId: String(targetId), playerId: String(playerId) }, result: { ownedId: String(owned._id) } };
    },
  });
}

async function revokePlayer({ actorId, targetId, ownedId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_revoke_player',
    userId: actorId,
    run: async (session) => {
      const owned = await OwnedPlayer.findOneAndDelete({ _id: ownedId, owner: targetId }, { session });
      if (!owned) throw new AppError(404, "Bu o'yinchi nusxasi topilmadi");
      await User.updateOne({ _id: targetId }, { $pull: { lineup: { owned: owned._id } } }, { session });
      await recalcUsers([targetId], session);
      return { meta: { targetId: String(targetId), ownedId: String(ownedId) }, result: { removed: true } };
    },
  });
}

async function grantBonusPack({ actorId, targetId, packId, quantity, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_grant_pack',
    userId: actorId,
    run: async (session) => {
      const pack = await Pack.findById(packId).session(session);
      if (!pack) throw new AppError(404, 'Pack topilmadi');
      const user = await User.findById(targetId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');

      const bonus = user.bonusPacks.find((b) => String(b.pack) === String(packId));
      if (bonus) bonus.quantity += quantity;
      else user.bonusPacks.push({ pack: packId, quantity });
      await user.save({ session });

      return { meta: { targetId: String(targetId), packId: String(packId), quantity }, result: { quantity } };
    },
  });
}

async function grantBonusPackAll({ actorId, packId, quantity, includeBots = false, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_grant_pack_all',
    userId: actorId,
    run: async (session) => {
      const pack = await Pack.findById(packId).session(session);
      if (!pack) throw new AppError(404, 'Pack topilmadi');

      const baseFilter = includeBots ? {} : { isBot: { $ne: true } };
      const incRes = await User.updateMany(
        { ...baseFilter, 'bonusPacks.pack': pack._id },
        { $inc: { 'bonusPacks.$[el].quantity': quantity } },
        { arrayFilters: [{ 'el.pack': pack._id }], session }
      );
      const pushRes = await User.updateMany(
        { ...baseFilter, 'bonusPacks.pack': { $ne: pack._id } },
        { $push: { bonusPacks: { pack: pack._id, quantity } } },
        { session }
      );
      const usersCount = (incRes.modifiedCount || 0) + (pushRes.modifiedCount || 0);
      return {
        meta: { scope: includeBots ? 'all_with_bots' : 'all_users', packId: String(pack._id), quantity, usersCount },
        result: { all: true, usersCount, quantity },
      };
    },
  });
}

async function grantBalanceAll({ actorId, coinsDelta = 0, goldDelta = 0, includeBots = false, idempotencyKey }) {
  const coins = Math.floor(Number(coinsDelta) || 0);
  const gold = Math.floor(Number(goldDelta) || 0);
  if (!Number.isFinite(coins) || !Number.isFinite(gold) || coins < 0 || gold < 0 || (coins === 0 && gold === 0)) {
    throw new AppError(400, "Coin yoki oltin coin miqdori musbat bo'lishi kerak");
  }
  if (coins > 1e9 || gold > 1e9) throw new AppError(400, 'Miqdor juda katta');

  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_balance_all',
    userId: actorId,
    run: async (session) => {
      const filter = includeBots ? {} : { isBot: { $ne: true } };
      const inc = {};
      if (coins > 0) inc.coins = coins;
      if (gold > 0) inc.goldCoins = gold;

      const res = await User.updateMany(filter, { $inc: inc }, { session });
      const usersCount = res?.modifiedCount ?? res?.matchedCount ?? 0;
      return {
        coinsDelta: coins,
        meta: { scope: includeBots ? 'all_with_bots' : 'all_users', goldDelta: gold, usersCount },
        result: { all: true, usersCount, coinsDelta: coins, goldDelta: gold },
      };
    },
  });
}

async function grantPlayerAll({ actorId, playerId, includeBots = false, idempotencyKey }) {
  if (!playerId) throw new AppError(400, "O'yinchini tanlang");
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_grant_player_all',
    userId: actorId,
    run: async (session) => {
      const player = await Player.findById(playerId).session(session);
      if (!player) throw new AppError(404, "O'yinchi topilmadi");

      const filter = includeBots ? {} : { isBot: { $ne: true } };
      const users = await User.find(filter).select('_id').session(session).lean();
      const existing = await OwnedPlayer.find({ player: player._id }).select('owner').session(session).lean();
      const ownedSet = new Set(existing.map((o) => String(o.owner)));
      const targetIds = users.map((u) => String(u._id)).filter((id) => !ownedSet.has(id));

      for (let i = 0; i < targetIds.length; i += 500) {
        const chunk = targetIds.slice(i, i + 500).map((uid) => ({
          owner: uid,
          player: player._id,
          source: 'admin',
          sourceRef: String(actorId),
        }));
        await OwnedPlayer.insertMany(chunk, { session, ordered: false });
      }

      const grantedCount = targetIds.length;
      const skippedCount = users.length - grantedCount;
      return {
        meta: {
          scope: includeBots ? 'all_with_bots' : 'all_users',
          playerId: String(player._id),
          grantedCount,
          skippedCount,
        },
        result: {
          all: true,
          grantedCount,
          skippedCount,
          grantedUserIds: targetIds,
          playerName: player.name,
        },
      };
    },
  });
}

async function resetUserCollection({ actorId, targetId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_reset_user',
    userId: actorId,
    run: async (session) => {
      const { deletedCount } = await OwnedPlayer.deleteMany({ owner: targetId }, { session });
      await User.updateOne({ _id: targetId }, { $set: { lineup: [] } }, { session });
      await recalcUsers([targetId], session);
      return { meta: { targetId: String(targetId) }, result: { deleted: deletedCount } };
    },
  });
}

// Hamma kolleksiyalarni tozalash. Ballar faqat bonusPoints qoladi.
async function resetAllCollections({ actorId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_reset_all',
    userId: actorId,
    run: async (session) => {
      const { deletedCount } = await OwnedPlayer.deleteMany({}, { session });
      await User.updateMany(
        {},
        [{ $set: { lineup: [], points: { $max: [0, { $add: [{ $ifNull: ['$matchPoints', 0] }, { $ifNull: ['$bonusPoints', 0] }] }] } } }],
        { session }
      );
      return { meta: { scope: 'all' }, result: { deleted: deletedCount } };
    },
  });
}

// Barcha foydalanuvchilarning coin, gold coin va bepul (free) packlarini bir vaqtda 0 ga tushirish
async function resetAllBalances({ actorId, includeBots = false, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_reset_all_balances',
    userId: actorId,
    run: async (session) => {
      const filter = includeBots ? {} : { isBot: { $ne: true } };
      const res = await User.updateMany(
        filter,
        { $set: { coins: 0, goldCoins: 0, bonusPacks: [] } },
        { session }
      );
      const usersCount = res?.modifiedCount ?? res?.matchedCount ?? 0;
      return {
        meta: { scope: includeBots ? 'all_with_bots' : 'all_users', usersCount },
        result: { usersCount, coins: 0, goldCoins: 0, bonusPacks: 0 },
      };
    },
  });
}

// O'yinchini butunlay o'chirish: egalaridan olinadi, packlardan chiqariladi, sotuvdan olinadi
async function deletePlayer({ actorId, playerId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_delete_player',
    userId: actorId,
    run: async (session) => {
      const player = await Player.findById(playerId).session(session);
      if (!player) throw new AppError(404, "O'yinchi topilmadi");

      const owned = await OwnedPlayer.find({ player: playerId }).select('_id owner').session(session).lean();
      const ownedIds = owned.map((o) => o._id);
      const owners = [...new Set(owned.map((o) => String(o.owner)))];

      await OwnedPlayer.deleteMany({ player: playerId }, { session });
      if (ownedIds.length) {
        await User.updateMany({ 'lineup.owned': { $in: ownedIds } }, { $pull: { lineup: { owned: { $in: ownedIds } } } }, { session });
      }
      await Pack.updateMany({ 'entries.player': playerId }, { $pull: { entries: { player: playerId } } }, { session });
      await Pack.updateMany(
        { isActive: true, $expr: { $lt: [{ $size: '$entries' }, 6] } },
        { $set: { isActive: false } },
        { session }
      );
      await MarketListing.updateMany({ player: playerId, status: 'active' }, { $set: { status: 'cancelled' } }, { session });
      await Player.deleteOne({ _id: playerId }, { session });
      await recalcUsers(owners, session);

      return { meta: { playerId: String(playerId) }, result: { deleted: true, removedFrom: owners.length } };
    },
  });
}

// Butun Player katalogini tozalash: barcha o'yinchilar, user kolleksiyalari/lineuplari, pack yozuvlari va sotuvlar tozalanadi
async function deleteAllPlayers({ actorId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_delete_all_players',
    userId: actorId,
    run: async (session) => {
      const photos = await Player.find({}).select('photoUrl').session(session).lean();
      const photoUrls = photos.map((p) => p.photoUrl).filter(Boolean);

      const { deletedCount: ownedDeleted } = await OwnedPlayer.deleteMany({}, { session });
      await User.updateMany(
        {},
        [{ $set: { lineup: [], points: { $max: [0, { $add: [{ $ifNull: ['$matchPoints', 0] }, { $ifNull: ['$bonusPoints', 0] }] }] } } }],
        { session }
      );
      await Pack.updateMany({}, { $set: { entries: [], isActive: false } }, { session });
      await MarketListing.updateMany({ status: 'active' }, { $set: { status: 'cancelled' } }, { session });
      const { deletedCount: deleted } = await Player.deleteMany({}, { session });

      return {
        meta: { scope: 'all_players', deleted, ownedDeleted },
        result: { deleted, ownedDeleted, photoUrls },
      };
    },
  });
}

async function createListing({ actorId, playerId, price, currency, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_market_list',
    userId: actorId,
    run: async (session) => {
      const player = await Player.findById(playerId).select('category').session(session).lean();
      if (!player) throw new AppError(404, "O'yinchi topilmadi");
      if (!['coin', 'gold'].includes(currency || defaultListingCurrency(player.category))) throw new AppError(400, "Valyuta noto'g'ri");
      const cur = currency || defaultListingCurrency(player.category);
      const [listing] = await MarketListing.create([{ player: playerId, price, currency: cur, listedBy: actorId }], { session });
      return { meta: { playerId: String(playerId), price, currency: cur }, result: { listingId: String(listing._id) } };
    },
  });
}

async function cancelListing({ actorId, listingId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_market_cancel',
    userId: actorId,
    run: async (session) => {
      const listing = await MarketListing.findOneAndUpdate(
        { _id: listingId, status: 'active' },
        { $set: { status: 'cancelled' } },
        { session }
      );
      if (!listing) throw new AppError(409, 'Faol listing topilmadi');
      return { meta: { listingId: String(listingId) }, result: { cancelled: true } };
    },
  });
}

module.exports = {
  nextPlayerCode,
  adjustBalance,
  grantPlayer,
  revokePlayer,
  grantBonusPack,
  grantBonusPackAll,
  grantBalanceAll,
  grantPlayerAll,
  resetUserCollection,
  resetAllCollections,
  resetAllBalances,
  deletePlayer,
  deleteAllPlayers,
  createListing,
  cancelListing,
};
