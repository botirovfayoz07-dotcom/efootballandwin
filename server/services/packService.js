const crypto = require('crypto');
const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const { mediaUrl } = require('./mediaService');
const Pack = require('../models/Pack');
const Player = require('../models/Player');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');
const { serializePlayer } = require('./serializers');
const { recalcUsers } = require('./pointsService');
const Country = require('../models/Country');
const { spend, packCurrency } = require('./currency');
const catchNews = require('./catchNewsService');
const rewardsService = require('./rewardsService');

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
async function getPackPreview(pack, ownedSet = new Set()) {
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
    .map((i) => ({
      ...serializePlayer(i.player),
      chance: Math.round((i.weight / total) * 10000) / 100,
      owned: ownedSet.has(String(i.player._id)), // foydalanuvchida allaqachon bor
    }))
    .sort((a, b) => b.rating - a.rating);
}

async function listPacks({ category, userId }) {
  const query = { isActive: true };
  if (category) query.category = category;
  const packs = await Pack.find(query).sort({ price: 1 }).lean();
  const user = await User.findById(userId).lean();

  // Foydalanuvchida yo'q va faol bo'lgan o'yinchilar soni (har bir pack uchun)
  const allIds = [...new Set(packs.flatMap((p) => p.entries.map((e) => String(e.player))))];
  const active = new Set((await Player.find({ _id: { $in: allIds }, isActive: true }).select('_id').lean()).map((p) => String(p._id)));
  const owned = new Set((await OwnedPlayer.find({ owner: userId }).select('player').lean()).map((o) => String(o.player)));

  const opened = await countOpens(userId, packs.map((p) => p._id));

  return packs.map((p) => {
    const bonus = user?.bonusPacks?.find((b) => String(b.pack) === String(p._id));
    const used = opened.get(String(p._id)) || 0;
    const availableCount = p.entries.filter((e) => active.has(String(e.player)) && !owned.has(String(e.player))).length;
    return {
      availableCount,
      openLimit: p.openLimit || 0,
      remainingOpens: p.openLimit > 0 ? Math.max(0, p.openLimit - used) : null,
      currency: packCurrency(p),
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
async function countryFlags(names, session) {
  const unique = [...new Set(names.filter(Boolean))];
  if (!unique.length) return {};
  const q = Country.find({ name: { $in: unique } }).select('name flagUrl');
  const list = await (session ? q.session(session) : q).lean();
  return Object.fromEntries(list.filter((c) => c.flagUrl).map((c) => [c.name, mediaUrl('flag', c._id, c.flagUrl)]));
}

async function getPackDetails(packId, userId) {
  const pack = await Pack.findById(packId).lean();
  if (!pack || !pack.isActive) throw new AppError(404, 'Pack topilmadi');
  const ids = pack.entries.map((e) => e.player);
  const owned = userId
    ? await OwnedPlayer.find({ owner: userId, player: { $in: ids } }).select('player').lean()
    : [];
  const players = await getPackPreview(pack, new Set(owned.map((o) => String(o.player))));
  return {
    id: String(pack._id), name: pack.name, category: pack.category, price: pack.price,
    currency: packCurrency(pack),
    remainingOpens: pack.openLimit > 0 && userId
      ? Math.max(0, pack.openLimit - ((await countOpens(userId, [pack._id])).get(String(pack._id)) || 0))
      : null,
    players,
    flags: await countryFlags(players.map((p) => p.country)),
  };
}

const OPEN_COUNTS = [1, 3, 5]; // bittadan, uchtadan yoki beshtadan ochish

// Foydalanuvchi har bir packdan qancha marta ochganini hisoblaydi: { packId -> son }
async function countOpens(userId, packIds, session) {
  if (!packIds.length) return new Map();
  const q = Transaction.aggregate([
    {
      $match: {
        user: new mongoose.Types.ObjectId(String(userId)),
        type: 'pack_open',
        'meta.packId': { $in: packIds.map(String) },
      },
    },
    { $group: { _id: '$meta.packId', n: { $sum: { $ifNull: ['$meta.count', 1] } } } },
  ]);
  const rows = await (session ? q.session(session) : q);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

// Ochish narxi (1 ta pack)
function priceFor(pack) {
  return pack.price;
}

// 5x ochishda packdagi <= 2.5% kam uchraydigan va yuqori reytingli o'yinchilar tushish ehtimoli har biriga ~+0.5% oshiriladi
function applyFiveXBoost(pool, fullTotalWeight, topTierCutoff) {
  const scale = fullTotalWeight > 100000 ? 1 : 100;
  const addW = Math.max(1, Math.round(0.005 * fullTotalWeight * scale));
  const hasRareTier = pool.some(
    (x) => ((x.weight / fullTotalWeight) * 100) <= 2.5 && (Number(x.player?.rating) || 0) >= topTierCutoff
  );
  return pool.map((x) => {
    const basePct = (x.weight / fullTotalWeight) * 100;
    const isTop = (Number(x.player?.rating) || 0) >= topTierCutoff;
    const isBoosted = hasRareTier ? (basePct <= 2.5 && isTop) : isTop;
    return {
      player: x.player,
      weight: Math.max(1, Math.round(x.weight * scale) + (isBoosted ? addW : 0)),
    };
  });
}

// Foydalanuvchida allaqachon bor o'yinchilar tushmaydi; bitta ochishda takrorlanmaydi
async function pickDrops(pack, userId, count, session) {
  const ids = pack.entries.map((e) => e.player);
  const players = await Player.find({ _id: { $in: ids }, isActive: true }).session(session);
  const byId = new Map(players.map((p) => [String(p._id), p]));

  const owned = await OwnedPlayer.find({ owner: userId, player: { $in: ids } }).select('player').session(session).lean();
  const ownedIds = new Set(owned.map((o) => String(o.player)));

  const allActive = pack.entries
    .filter((e) => byId.has(String(e.player)))
    .map((e) => {
      const player = byId.get(String(e.player));
      return { player, weight: e.weight ?? dropWeight(player), owned: ownedIds.has(String(e.player)) };
    });

  let pool = allActive.filter((x) => !x.owned).map(({ player, weight }) => ({ player, weight }));

  if (!pool.length) throw new AppError(409, "Bu packdagi barcha o'yinchilar sizda allaqachon bor");
  if (pool.length < count) throw new AppError(409, `Bu packda ${count} ta yangi o'yinchi qolmagan`);

  if (count === 5) {
    const fullTotalWeight = allActive.reduce((s, x) => s + x.weight, 0) || 1;
    const sortedRatings = allActive.map((x) => Number(x.player?.rating) || 0).sort((a, b) => a - b);
    const topTierCutoff = Math.round((sortedRatings[0] + sortedRatings[sortedRatings.length - 1]) / 2);
    pool = applyFiveXBoost(pool, fullTotalWeight, topTierCutoff);
  }

  const picked = [];
  for (let i = 0; i < count; i++) {
    const drop = pickWeighted(pool);
    picked.push(drop.player);
    pool.splice(pool.indexOf(drop), 1);
  }
  return picked;
}

async function openPack(args) {
  const result = await openPackTx(args);
  catchNews.publish(result.catchNewsIds);
  rewardsService.recordPackOpen(args.userId, args.count || 1).catch(() => {});
  return result;
}

async function openPackTx({ userId, packId, useBonus, count = 1, idempotencyKey }) {
  if (!OPEN_COUNTS.includes(count)) throw new AppError(400, "Pack faqat 1x, 3x yoki 5x ochiladi");

  return runIdempotent({
    key: idempotencyKey,
    type: 'pack_open',
    userId,
    run: async (session) => {
      const pack = await Pack.findById(packId).session(session);
      if (!pack || !pack.isActive) throw new AppError(404, 'Pack topilmadi');
      const cur = packCurrency(pack);

      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');

      if (pack.openLimit > 0) {
        const used = (await countOpens(user._id, [pack._id], session)).get(String(pack._id)) || 0;
        if (used + count > pack.openLimit) {
          throw new AppError(409, `Bu packni ${pack.openLimit} martadan ko'p ocha olmaysiz (ochilgan: ${used})`);
        }
      }

      let coinsDelta = 0;
      if (useBonus) {
        const bonus = user.bonusPacks.find((b) => String(b.pack) === String(pack._id));
        if (!bonus || bonus.quantity < count) throw new AppError(400, "Bonus pack yetarli emas");
        bonus.quantity -= count;
      } else {
        const unit = priceFor(pack);
        if (unit == null) throw new AppError(400, "Bu ochish turi mavjud emas");
        const cost = unit * count; // 3x ochilsa narx 3 barobar
        spend(user, cur, cost);
        if (cur === 'coin') coinsDelta = -cost;
      }

      const drops = await pickDrops(pack, user._id, count, session);
      const owned = await OwnedPlayer.create(
        drops.map((p) => ({ owner: user._id, player: p._id, source: useBonus ? 'bonus' : 'pack', sourceRef: String(pack._id) })),
        { session, ordered: true } // tranzaksiyada bir nechta hujjat: ordered shart (aks holda MongooseError)
      );
      await user.save({ session });
      await recalcUsers([user._id], session);

      // Har bir ushlangan o'yinchi uchun "ushlash" yangiligi (tranzaksiya ichida)
      const catchNewsIds = await catchNews.createForCatches({ session, user, players: drops });

      // Tranzaksiya yozuvida faqat kichik ma'lumot saqlanadi (rasmlar bilan katta bo'lib ketmasin)
      return {
        coinsDelta,
        meta: { packId: String(pack._id), useBonus: !!useBonus, count, currency: cur },
        result: {
          ownedIds: owned.map((o) => String(o._id)),
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
          currency: cur,
          catchNewsIds,
        },
      };
    },
  });
}

// Ochilgan o'yinchilar (reyting bo'yicha) va ularning davlat bayroqlari — javob uchun, tranzaksiyadan keyin
async function openedView(ownedIds) {
  const owned = await OwnedPlayer.find({ _id: { $in: ownedIds } }).populate('player').lean();
  const players = owned
    .filter((o) => o.player)
    .map((o) => serializePlayer(o.player))
    .sort((a, b) => b.rating - a.rating);
  const flags = await countryFlags(players.map((p) => p.country));
  return { players, player: players[0] || null, flags };
}

module.exports = { dropWeight, applyFiveXBoost, listPacks, getPackDetails, getPackPreview, openPack, openedView, OPEN_COUNTS };
