const mongoose = require('mongoose');
const Player = require('../models/Player');
const Pack = require('../models/Pack');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const MarketListing = require('../models/MarketListing');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');

async function nextPlayerCode() {
  const last = await Player.findOne().sort({ code: -1 }).select('code').lean();
  return (last?.code || 0) + 1;
}

// Balans (coin/ball) o'zgartirish — manfiy bo'lishi mumkin, lekin balans 0 dan past tushmaydi
async function adjustBalance({ actorId, targetId, coinsDelta = 0, pointsDelta = 0, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_balance',
    userId: actorId,
    run: async (session) => {
      const user = await User.findById(targetId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      if (user.coins + coinsDelta < 0 || user.points + pointsDelta < 0) {
        throw new AppError(400, "Balans manfiy bo'lib qolishi mumkin emas");
      }
      user.coins += coinsDelta;
      user.points += pointsDelta;
      await user.save({ session });
      return {
        coinsDelta,
        pointsDelta,
        meta: { targetId: String(targetId) },
        result: { coins: user.coins, points: user.points },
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
      const [owned] = await OwnedPlayer.create(
        [{ owner: targetId, player: playerId, source: 'admin', sourceRef: String(actorId) }],
        { session }
      );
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
      await User.updateOne({ _id: targetId }, { $pull: { lineup: owned._id } }, { session });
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

// Bitta foydalanuvchining kolleksiyasini tozalash
async function resetUserCollection({ actorId, targetId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_reset_user',
    userId: actorId,
    run: async (session) => {
      const { deletedCount } = await OwnedPlayer.deleteMany({ owner: targetId }, { session });
      await User.updateOne({ _id: targetId }, { $set: { lineup: [] } }, { session });
      return { meta: { targetId: String(targetId) }, result: { deleted: deletedCount } };
    },
  });
}

// Hamma foydalanuvchilarning kolleksiyasini tozalash
async function resetAllCollections({ actorId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_reset_all',
    userId: actorId,
    run: async (session) => {
      const { deletedCount } = await OwnedPlayer.deleteMany({}, { session });
      await User.updateMany({}, { $set: { lineup: [] } }, { session });
      return { meta: { scope: 'all' }, result: { deleted: deletedCount } };
    },
  });
}

async function createListing({ actorId, playerId, price, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'admin_market_list',
    userId: actorId,
    run: async (session) => {
      const player = await Player.findById(playerId).session(session);
      if (!player) throw new AppError(404, "O'yinchi topilmadi");
      const [listing] = await MarketListing.create(
        [{ player: playerId, price, listedBy: actorId }],
        { session }
      );
      return { meta: { playerId: String(playerId), price }, result: { listingId: String(listing._id) } };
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
  resetUserCollection,
  resetAllCollections,
  createListing,
  cancelListing,
};
