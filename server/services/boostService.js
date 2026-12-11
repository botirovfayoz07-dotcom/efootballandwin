const { spend } = require('./currency');
const Boost = require('../models/Boost');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');

// O'yinchi reytingining yuqori chegarasi (kuchaytirish shu chegaradan oshmaydi)
const MAX_RATING = 120; // umumiy maksimal reyting (o'yinchida belgilanmagan bo'lsa)

async function listShop(userId) {
  const boosts = await Boost.find({ isActive: true }).sort({ price: 1 }).lean();
  const user = await User.findById(userId).select('boosts').lean();
  return boosts.map((b) => ({
    id: String(b._id),
    name: b.name,
    ratingBonus: b.ratingBonus,
    price: b.price,
    imageUrl: b.imageUrl,
    owned: user?.boosts?.find((x) => String(x.boost) === String(b._id))?.quantity || 0,
  }));
}

async function inventory(userId) {
  const user = await User.findById(userId).select('boosts').lean();
  const held = (user?.boosts || []).filter((x) => x.quantity > 0);
  const docs = await Boost.find({ _id: { $in: held.map((x) => x.boost) } }).lean();
  const byId = new Map(docs.map((d) => [String(d._id), d]));
  return {
    items: held
      .filter((x) => byId.has(String(x.boost)))
      .map((x) => ({
        id: String(x.boost),
        name: byId.get(String(x.boost)).name,
        ratingBonus: byId.get(String(x.boost)).ratingBonus,
        quantity: x.quantity,
      })),
  };
}

async function buy({ userId, boostId, idempotencyKey }) {
  const cur = 'coin'; // kuchaytirgichlar faqat coin bilan
  return runIdempotent({
    key: idempotencyKey,
    type: 'boost_buy',
    userId,
    run: async (session) => {
      const boost = await Boost.findOne({ _id: boostId, isActive: true }).session(session);
      if (!boost) throw new AppError(404, 'Kuchaytirgich topilmadi');

      const user = await User.findById(userId).session(session);
      spend(user, cur, boost.price);
      const inv = user.boosts.find((b) => String(b.boost) === String(boost._id));
      if (inv) inv.quantity += 1;
      else user.boosts.push({ boost: boost._id, quantity: 1 });
      await user.save({ session });

      return {
        coinsDelta: cur === 'coin' ? -boost.price : 0,
        meta: { boostId: String(boost._id), currency: cur },
        result: { coins: user.coins, goldCoins: user.goldCoins || 0 },
      };
    },
  });
}

// Kuchaytirgichni o'yinchiga qo'llash: zaxiradan bittasi sarflanadi
async function apply({ userId, ownedId, boostId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'boost_apply',
    userId,
    run: async (session) => {
      const owned = await OwnedPlayer.findOne({ _id: ownedId, owner: userId }).session(session).populate('player');
      if (!owned || !owned.player) throw new AppError(404, "O'yinchi topilmadi");

      const boost = await Boost.findById(boostId).session(session);
      if (!boost) throw new AppError(404, 'Kuchaytirgich topilmadi');

      const user = await User.findById(userId).session(session);
      const inv = user.boosts.find((b) => String(b.boost) === String(boostId));
      if (!inv || inv.quantity < 1) throw new AppError(400, "Bu kuchaytirgich sizda yo'q");

      const cap = owned.player.maxRating || MAX_RATING;
      const room = cap - (owned.player.rating + (owned.ratingBonus || 0));
      const add = Math.min(boost.ratingBonus, room);
      if (add <= 0) throw new AppError(409, "Bu o'yinchi o'z maksimal reytingida");

      inv.quantity -= 1;
      await user.save({ session });
      await OwnedPlayer.updateOne({ _id: owned._id }, { $inc: { ratingBonus: add } }, { session });

      return {
        meta: { ownedId: String(owned._id), boostId: String(boost._id), added: add },
        result: { added: add, rating: owned.player.rating + (owned.ratingBonus || 0) + add },
      };
    },
  });
}

// Avto kuchaytirish: o'yinchini maksimal reytingigacha yetadigan tokenlarni sarflaydi (yetmasa borini beradi)
async function applyAuto({ userId, ownedId, boostId = null, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'boost_apply_auto',
    userId,
    run: async (session) => {
      const owned = await OwnedPlayer.findOne({ _id: ownedId, owner: userId }).session(session).populate('player');
      if (!owned || !owned.player) throw new AppError(404, "O'yinchi topilmadi");

      const cap = owned.player.maxRating || MAX_RATING;
      const cur = (Number(owned.player.rating) || 0) + (Number(owned.ratingBonus) || 0);
      let remaining = cap - cur;
      if (remaining <= 0) throw new AppError(409, "Bu o'yinchi o'z maksimal reytingida");

      const user = await User.findById(userId).session(session);
      const held = (user?.boosts || []).filter(
        (x) => (Number(x.quantity) || 0) > 0 && (!boostId || String(x.boost) === String(boostId))
      );
      if (!held.length) throw new AppError(400, "Sizda training token yo'q");

      const docs = await Boost.find({ _id: { $in: held.map((x) => x.boost) } }).session(session);
      const byId = new Map(docs.map((d) => [String(d._id), d]));
      const entries = held
        .map((inv) => {
          const doc = byId.get(String(inv.boost));
          return doc && Number(doc.ratingBonus) > 0 ? { inv, doc, bonus: Number(doc.ratingBonus) } : null;
        })
        .filter(Boolean)
        .sort((a, b) => b.bonus - a.bonus);

      if (!entries.length) throw new AppError(400, "Sizda training token yo'q");

      let totalAdded = 0;
      let tokensUsed = 0;
      const usedBreakdown = [];

      // 1-bosqich: maksimal reytingdan oshirmaydigan eng katta tokenlarni qo'llash
      for (const e of entries) {
        if (remaining <= 0) break;
        const fit = Math.min(Number(e.inv.quantity) || 0, Math.floor(remaining / e.bonus));
        if (fit > 0) {
          e.inv.quantity -= fit;
          const pts = fit * e.bonus;
          totalAdded += pts;
          tokensUsed += fit;
          remaining -= pts;
          usedBreakdown.push({ boostId: String(e.doc._id), name: e.doc.name, ratingBonus: e.bonus, count: fit });
        }
      }

      // 2-bosqich: qolgan qismini eng kichik mavjud token bilan maxRating gacha yetkazish
      if (remaining > 0) {
        for (let i = entries.length - 1; i >= 0; i -= 1) {
          const e = entries[i];
          if ((Number(e.inv.quantity) || 0) > 0) {
            e.inv.quantity -= 1;
            const pts = Math.min(remaining, e.bonus);
            totalAdded += pts;
            tokensUsed += 1;
            remaining -= pts;
            const prev = usedBreakdown.find((u) => u.boostId === String(e.doc._id));
            if (prev) prev.count += 1;
            else usedBreakdown.push({ boostId: String(e.doc._id), name: e.doc.name, ratingBonus: e.bonus, count: 1 });
            break;
          }
        }
      }

      if (totalAdded <= 0 || tokensUsed <= 0) {
        throw new AppError(400, "Sizda training token yo'q");
      }

      await user.save({ session });
      await OwnedPlayer.updateOne({ _id: owned._id }, { $inc: { ratingBonus: totalAdded } }, { session });

      return {
        meta: {
          ownedId: String(owned._id),
          boostId: boostId ? String(boostId) : 'auto',
          added: totalAdded,
          tokensUsed,
        },
        result: {
          added: totalAdded,
          tokensUsed,
          usedBreakdown,
          rating: cur + totalAdded,
          maxRating: cap,
          reachedMax: cur + totalAdded >= cap,
        },
      };
    },
  });
}

module.exports = { listShop, inventory, buy, apply, applyAuto, MAX_RATING };
