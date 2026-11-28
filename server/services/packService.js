const crypto = require('crypto');
const Pack = require('../models/Pack');
const Player = require('../models/Player');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');
const { serializePlayer } = require('./serializers');
const { recalcUsers } = require('./pointsService');
const Country = require('../models/Country');

// Server tomonida hisoblanadigan default og'irlik: reyting qancha yuqori bo'lsa, shuncha kam tushadi
function dropWeight(p) {
  return Math.max(1, Math.round(10000 / (p.rating ** 2)));
}

function pickWeighted(pool) {
  const total = pool.reduce((sum, x) => sum + x.weight, 0);
  let r = crypto.randomInt(total);
  for (const item of pool) {
    r -= item.weight;
    if (r < 0) return item;
  }
  return pool[pool.length - 1];
}

// Pack ichidagi o'yinchilar va ularning haqiqiy ehtimolligi (foizda)
async function getPackPreview(pack) {
  const ids = pack.entries.map((e) => e.player);
  const players = await Player.find({ _id: { $in: ids }, isActive: true }).lean();
  const byId = new Map(players.map((p) => [String(p._id), p]));

  const items = pack.entries
    .filter((e) => byId.has(String(e.player)))
    .map((e) => {
      const p = byId.get(String(e.player));
      return { player: p, weight: e.weight ?? dropWeight(p) };
    });

  const total = items.reduce((s, i) => s + i.weight, 0) || 1;
  return items
    .map((i) => ({ ...serializePlayer(i.player), chance: Math.round((i.weight / total) * 10000) / 100 }))
    .sort((a, b) => b.rating - a.rating);
}

async function listPacks({ category, userId }) {
  const query = { isActive: true };
  if (category) query.category = category;
  const packs = await Pack.find(query).sort({ price: 1 }).lean();
  const user = await User.findById(userId).lean();

  return packs.map((p) => {
    const bonus = user?.bonusPacks?.find((b) => String(b.pack) === String(p._id));
    return {
      id: String(p._id),
      name: p.name,
      category: p.category,
      price: p.price,
      description: p.description,
      imageUrl: p.imageUrl,
      playerCount: p.entries.length,
      bonusQuantity: bonus?.quantity || 0,
    };
  });
}

// Davlat nomi → bayroq rasmi (har bir davlat bir marta yuboriladi)
async function countryFlags(names) {
  const unique = [...new Set(names.filter(Boolean))];
  if (!unique.length) return {};
  const list = await Country.find({ name: { $in: unique } }).select('name flagUrl').lean();
  return Object.fromEntries(list.filter((c) => c.flagUrl).map((c) => [c.name, c.flagUrl]));
}

async function getPackDetails(packId) {
  const pack = await Pack.findById(packId).lean();
  if (!pack || !pack.isActive) throw new AppError(404, 'Pack topilmadi');
  const players = await getPackPreview(pack);
  return {
    id: String(pack._id), name: pack.name, category: pack.category, price: pack.price,
    players,
    flags: await countryFlags(players.map((p) => p.country)),
  };
}

// Foydalanuvchida allaqachon bor o'yinchilar tushmaydi
async function pickDrop(pack, userId, session) {
  const ids = pack.entries.map((e) => e.player);
  const players = await Player.find({ _id: { $in: ids }, isActive: true }).session(session);
  const byId = new Map(players.map((p) => [String(p._id), p]));

  const owned = await OwnedPlayer.find({ owner: userId, player: { $in: ids } }).select('player').session(session).lean();
  const ownedIds = new Set(owned.map((o) => String(o.player)));

  const pool = pack.entries
    .filter((e) => byId.has(String(e.player)) && !ownedIds.has(String(e.player)))
    .map((e) => {
      const player = byId.get(String(e.player));
      return { player, weight: e.weight ?? dropWeight(player) };
    });

  if (!pool.length) throw new AppError(409, "Bu packdagi barcha o'yinchilar sizda allaqachon bor");
  return pickWeighted(pool);
}

async function openPack({ userId, packId, useBonus, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'pack_open',
    userId,
    run: async (session) => {
      const pack = await Pack.findById(packId).session(session);
      if (!pack || !pack.isActive) throw new AppError(404, 'Pack topilmadi');

      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');

      let coinsDelta = 0;
      if (useBonus) {
        const bonus = user.bonusPacks.find((b) => String(b.pack) === String(pack._id));
        if (!bonus || bonus.quantity < 1) throw new AppError(400, "Bonus pack yo'q");
        bonus.quantity -= 1;
      } else {
        if (user.coins < pack.price) throw new AppError(400, 'Coin yetarli emas');
        user.coins -= pack.price;
        coinsDelta = -pack.price;
      }

      const drop = await pickDrop(pack, user._id, session);
      const [owned] = await OwnedPlayer.create(
        [{ owner: user._id, player: drop.player._id, source: useBonus ? 'bonus' : 'pack', sourceRef: String(pack._id) }],
        { session }
      );
      await user.save({ session });
      await recalcUsers([user._id], session);

      // Davlat bayrog'i (admin paneldan): ochilish animatsiyasining birinchi bosqichi
      const country = drop.player.country
        ? await Country.findOne({ name: drop.player.country }).select('flagUrl').session(session).lean()
        : null;

      return {
        coinsDelta,
        meta: { packId: String(pack._id), useBonus: !!useBonus },
        result: {
          ownedId: String(owned._id),
          player: { ...serializePlayer(drop.player), flagUrl: country?.flagUrl || '' },
          coins: user.coins,
        },
      };
    },
  });
}

module.exports = { dropWeight, listPacks, getPackDetails, getPackPreview, openPack };
