const mongoose = require('mongoose');
const User = require('../models/User');
const OwnedPlayer = require('../models/OwnedPlayer');
const Player = require('../models/Player');
const Formation = require('../models/Formation');
const Tournament = require('../models/Tournament');
const TournamentParticipant = require('../models/TournamentParticipant');
const { AppError } = require('../errors');
const { serializePlayer } = require('./serializers');
const { computePositionRatings, mergePlayerExtraPositions, familiarityFor } = require('../utils/efhubEngine');
const { normalizePlayerName, MIN_LINEUP, LINEUP_SIZE } = require('./clubService');
const { positionCodes, positionPenalty, canonicalPos } = require('./formationLayout');
const { ROLE: POSITION_ROLE } = require('../utils/positions');
const { syncActiveBots } = require('./miniMatchService');

const FORMATION_RE = /^[2-5](-[1-5]){2,3}$/;

async function nextBotTelegramId() {
  const minDoc = await User.findOne({ telegramId: { $lt: 0 } }).sort({ telegramId: 1 }).select('telegramId').lean();
  const prev = minDoc?.telegramId || 0;
  return prev < 0 ? prev - 1 : -100000;
}

function serializeBotClub(u, ownedDocs = [], formationSlotsMap = new Map()) {
  const formation = u.formation || '4-3-3';
  const customSlots = formationSlotsMap.get(formation) || null;
  const byOwned = new Map();
  for (const o of ownedDocs) {
    if (!o.player) continue;
    const bonus = o.ratingBonus || 0;
    const merged = mergePlayerExtraPositions(o.player, o.extraPositions);
    byOwned.set(String(o._id), {
      ownedId: String(o._id),
      boost: bonus,
      player: {
        ...serializePlayer({ ...merged, rating: merged.rating + bonus }),
        baseRating: merged.rating,
        boost: bonus,
        positionRatings: computePositionRatings(merged, bonus),
      },
    });
  }

  const starterIds = new Set();
  const lineup = [];
  for (const entry of (u.lineup || [])) {
    const item = byOwned.get(String(entry.owned));
    if (!item || starterIds.has(item.ownedId)) continue;
    starterIds.add(item.ownedId);
    const pen = positionPenalty(item.player.position, formation, entry.slot, customSlots, item.player.additionalPositions);
    lineup.push({ slot: entry.slot, penalty: pen, ...item });
  }
  lineup.sort((a, b) => a.slot - b.slot);

  const bench = [...byOwned.values()].filter((it) => !starterIds.has(it.ownedId));
  const hasGk = lineup.some((l) => l.slot === 0);
  const ready = lineup.length >= MIN_LINEUP && hasGk;
  const ms = u.matchStats || {};
  const bonusPacksCount = (u.bonusPacks || []).reduce((sum, b) => sum + (b.quantity > 0 ? b.quantity : 0), 0);

  return {
    id: String(u._id),
    name: u.club?.name || u.firstName || 'Bot klub',
    formation,
    botActive: !!u.botActive,
    ready,
    minLineup: MIN_LINEUP,
    maxLineup: LINEUP_SIZE,
    starterCount: lineup.length,
    benchCount: bench.length,
    coins: u.coins || 0,
    goldCoins: u.goldCoins || 0,
    bonusPacksCount,
    lineup,
    bench,
    stats: {
      played: ms.played || 0,
      wins: ms.wins || 0,
      draws: ms.draws || 0,
      losses: ms.losses || 0,
    },
    createdAt: u.createdAt,
  };
}

async function listBotClubs() {
  const [bots, formations] = await Promise.all([
    User.find({ isBot: true }).sort({ botActive: -1, createdAt: -1 }).lean(),
    Formation.find({ isActive: true }).sort({ key: 1 }).lean(),
  ]);
  const botIds = bots.map((b) => b._id);
  const owned = botIds.length
    ? await OwnedPlayer.find({ owner: { $in: botIds } }).sort({ createdAt: -1 }).populate('player').lean()
    : [];

  const byOwner = new Map();
  for (const o of owned) {
    const k = String(o.owner);
    if (!byOwner.has(k)) byOwner.set(k, []);
    byOwner.get(k).push(o);
  }
  const slotMap = new Map(formations.map((f) => [f.key, positionCodes(f.key, f.slots)]));

  return {
    clubs: bots.map((b) => serializeBotClub(b, byOwner.get(String(b._id)) || [], slotMap)),
    formations: formations.map((f) => ({
      id: String(f._id),
      key: f.key,
      name: f.name,
      slots: positionCodes(f.key, f.slots),
    })),
  };
}

async function getBotClub(id) {
  if (!mongoose.isValidObjectId(id)) throw new AppError(404, 'Bot klub topilmadi');
  const [bot, formations] = await Promise.all([
    User.findOne({ _id: id, isBot: true }).lean(),
    Formation.find({ isActive: true }).sort({ key: 1 }).lean(),
  ]);
  if (!bot) throw new AppError(404, 'Bot klub topilmadi');
  const owned = await OwnedPlayer.find({ owner: bot._id }).sort({ createdAt: -1 }).populate('player').lean();
  const slotMap = new Map(formations.map((f) => [f.key, positionCodes(f.key, f.slots)]));
  return {
    club: serializeBotClub(bot, owned, slotMap),
    formations: formations.map((f) => ({
      id: String(f._id),
      key: f.key,
      name: f.name,
      slots: positionCodes(f.key, f.slots),
    })),
  };
}

async function createBotClub({ name, formation = '4-3-3' } = {}) {
  const cleanName = String(name || '').trim();
  if (cleanName.length < 2 || cleanName.length > 24) {
    throw new AppError(400, "Klub nomi 2–24 belgi bo'lsin");
  }
  const fmt = String(formation || '4-3-3').trim();
  if (!FORMATION_RE.test(fmt) || !(await Formation.exists({ key: fmt, isActive: true }))) {
    throw new AppError(400, "Tanlangan taktika faol emas yoki noto'g'ri");
  }

  const tgId = await nextBotTelegramId();
  const doc = await User.create({
    telegramId: tgId,
    username: '',
    firstName: cleanName,
    lastName: '(Bot)',
    role: 'user',
    isBot: true,
    botActive: false,
    club: { name: cleanName },
    formation: fmt,
    lineup: [],
    coins: 0,
    goldCoins: 0,
  });
  return (await getBotClub(doc._id)).club;
}

// Formatsiya o'zgarganda mavjud o'yinchilarni eng mos o'rinlarga qayta joylash
function remapLineupForFormation(lineup, ownedDocs, newFormation, customSlots = null) {
  const codes = positionCodes(newFormation, customSlots);
  const byOwned = new Map(ownedDocs.filter((o) => o.player).map((o) => [String(o._id), o]));
  const remaining = lineup
    .map((l) => byOwned.get(String(l.owned)))
    .filter(Boolean);
  const next = [];
  const usedSlots = new Set();

  // 1) Aynan pozitsiyasi mos o'rinlar (GK -> 0, RMF -> RMF va h.k.)
  for (let slot = 0; slot < LINEUP_SIZE; slot++) {
    const targetCanon = canonicalPos(codes[slot]);
    const idx = remaining.findIndex((o) => canonicalPos(o.player.position) === targetCanon);
    if (idx !== -1) {
      next.push({ owned: remaining[idx]._id, slot });
      usedSlots.add(slot);
      remaining.splice(idx, 1);
    }
  }
  // 2) Bir chiziq (role) ichidagi o'rinlar
  for (let slot = 0; slot < LINEUP_SIZE; slot++) {
    if (usedSlots.has(slot)) continue;
    const slotGroup = POSITION_ROLE[canonicalPos(codes[slot])] || 'MID';
    const idx = remaining.findIndex((o) => (POSITION_ROLE[canonicalPos(o.player.position)] || 'MID') === slotGroup);
    if (idx !== -1) {
      next.push({ owned: remaining[idx]._id, slot });
      usedSlots.add(slot);
      remaining.splice(idx, 1);
    }
  }
  // 3) Qolganlarni bo'sh o'rinlarga qo'yish
  for (let slot = 0; slot < LINEUP_SIZE && remaining.length; slot++) {
    if (usedSlots.has(slot)) continue;
    next.push({ owned: remaining.shift()._id, slot });
    usedSlots.add(slot);
  }
  return next;
}

async function updateBotClub(id, body = {}) {
  const bot = await User.findOne({ _id: id, isBot: true });
  if (!bot) throw new AppError(404, 'Bot klub topilmadi');

  const ownedDocs = await OwnedPlayer.find({ owner: bot._id }).populate('player').lean();
  const ownedMap = new Map(ownedDocs.map((o) => [String(o._id), o]));

  if (body.name !== undefined) {
    const cleanName = String(body.name || '').trim();
    if (cleanName.length < 2 || cleanName.length > 24) {
      throw new AppError(400, "Klub nomi 2–24 belgi bo'lsin");
    }
    bot.club = { name: cleanName };
    bot.firstName = cleanName;
    await TournamentParticipant.updateMany({ user: bot._id }, { $set: { clubName: cleanName } }).catch(() => {});
  }

  let nextFormation = bot.formation || '4-3-3';
  let formationChanged = false;
  if (body.formation !== undefined && body.formation !== nextFormation) {
    const fmt = String(body.formation || '').trim();
    const fDoc = await Formation.findOne({ key: fmt, isActive: true }).lean();
    if (!FORMATION_RE.test(fmt) || !fDoc) {
      throw new AppError(400, "Tanlangan taktika faol emas yoki noto'g'ri");
    }
    nextFormation = fmt;
    bot.formation = fmt;
    formationChanged = true;
  }

  if (Array.isArray(body.lineup)) {
    const entries = body.lineup;
    if (entries.length > LINEUP_SIZE) throw new AppError(400, `Asosiy tarkib ko'pi bilan ${LINEUP_SIZE} ta bo'lsin`);
    const seenOwned = new Set();
    const seenSlots = new Set();
    const seenNames = new Set();
    const cleanLineup = [];
    for (const e of entries) {
      const oid = String(e?.ownedId || e?.owned || '');
      const slot = Number(e?.slot);
      if (!mongoose.isValidObjectId(oid) || !ownedMap.has(oid)) {
        throw new AppError(400, "Tarkibdagi o'yinchi bu klubga tegishli emas");
      }
      if (!Number.isInteger(slot) || slot < 0 || slot >= LINEUP_SIZE || seenSlots.has(slot)) {
        throw new AppError(400, "O'rin raqami noto'g'ri yoki takrorlangan");
      }
      if (seenOwned.has(oid)) throw new AppError(400, "Tarkibda takroriy o'yinchi bor");
      const playerName = ownedMap.get(oid)?.player?.name;
      const nKey = normalizePlayerName(playerName);
      if (nKey && seenNames.has(nKey)) {
        throw new AppError(400, `Ismi bir xil futbolchilar bitta tarkibda bo'lishi mumkin emas: ${playerName}`);
      }
      if (nKey) seenNames.add(nKey);
      seenOwned.add(oid);
      seenSlots.add(slot);
      cleanLineup.push({ owned: oid, slot });
    }
    bot.lineup = cleanLineup;
  } else if (formationChanged && Array.isArray(bot.lineup) && bot.lineup.length) {
    const fDoc = await Formation.findOne({ key: nextFormation }).select('slots').lean();
    const customSlots = fDoc ? positionCodes(nextFormation, fDoc.slots) : null;
    bot.lineup = remapLineupForFormation(bot.lineup, ownedDocs, nextFormation, customSlots);
  }

  const hasGk = (bot.lineup || []).some((l) => l.slot === 0);
  const ready = (bot.lineup || []).length >= MIN_LINEUP && hasGk;

  if (body.botActive !== undefined) {
    const wantActive = !!body.botActive;
    if (wantActive && !ready) {
      throw new AppError(400, `Aktiv qilish uchun kamida ${MIN_LINEUP} ta futbolchi va darvozabon (GK) o'rni to'ldirilgan bo'lishi kerak`);
    }
    bot.botActive = wantActive;
  } else if (bot.botActive && !ready) {
    bot.botActive = false;
  }

  await bot.save();
  await syncActiveBots();
  return (await getBotClub(bot._id)).club;
}

async function addPlayerToBotClub(id, { playerId, slot = null, ratingBonus = 0 } = {}) {
  const [bot, player] = await Promise.all([
    User.findOne({ _id: id, isBot: true }),
    Player.findById(playerId).lean(),
  ]);
  if (!bot) throw new AppError(404, 'Bot klub topilmadi');
  if (!player) throw new AppError(404, "O'yinchi topilmadi");

  const existingOwned = await OwnedPlayer.find({ owner: bot._id }).populate('player', 'name').lean();
  const nKey = normalizePlayerName(player.name);
  if (nKey && existingOwned.some((o) => normalizePlayerName(o.player?.name) === nKey)) {
    throw new AppError(409, `Bu klubda "${player.name}" ismli futbolchi allaqachon bor`);
  }

  const bonus = Math.max(0, Math.min(20, Math.floor(Number(ratingBonus) || 0)));
  const owned = await OwnedPlayer.create({
    owner: bot._id,
    player: player._id,
    ratingBonus: bonus,
    source: 'admin',
    sourceRef: 'bot_club',
  });

  // O'rin berilgan bo'lsa shu o'ringa, aks holda bo'sh qolgan eng mos o'ringa qo'yiladi
  const lineup = [...(bot.lineup || [])].map((l) => ({ owned: String(l.owned), slot: l.slot }));
  let targetSlot = slot !== null && slot !== undefined && slot !== '' ? Number(slot) : null;

  if (targetSlot !== null) {
    if (!Number.isInteger(targetSlot) || targetSlot < 0 || targetSlot >= LINEUP_SIZE) {
      throw new AppError(400, "Noto'g'ri o'rin raqami (0–10)");
    }
    const filtered = lineup.filter((l) => l.slot !== targetSlot);
    filtered.push({ owned: String(owned._id), slot: targetSlot });
    bot.lineup = filtered;
  } else if (lineup.length < LINEUP_SIZE) {
    const fDoc = await Formation.findOne({ key: bot.formation || '4-3-3' }).select('slots').lean();
    const slotCodes = positionCodes(bot.formation || '4-3-3', fDoc?.slots || null);
    const usedSlots = new Set(lineup.map((l) => l.slot));
    const pCanon = canonicalPos(player.position);
    const pGroup = POSITION_ROLE[pCanon] || 'MID';
    const posRatings = computePositionRatings(player, 0);
    let bestSlot = -1;
    let bestScore = -Infinity;
    for (let s = 0; s < LINEUP_SIZE; s++) {
      if (usedSlots.has(s)) continue;
      const sCode = canonicalPos(slotCodes[s] || 'CMF');
      const sGroup = POSITION_ROLE[sCode] || 'MID';
      const fam = familiarityFor(player, sCode);
      const gkScore = (s === 0 && pCanon === 'GK') ? 5000 : ((s === 0) !== (pCanon === 'GK') ? -2000 : 0);
      const famScore = fam === 'primary' ? 1200 : fam === 'high' ? 900 : fam === 'low' ? 600 : (pGroup === sGroup ? 300 : 0);
      const ovr = posRatings[sCode] ?? (Number(player.rating) || 70);
      const score = gkScore + famScore + ovr;
      if (score > bestScore) {
        bestScore = score;
        bestSlot = s;
      }
    }
    if (bestSlot !== -1) {
      lineup.push({ owned: String(owned._id), slot: bestSlot });
      bot.lineup = lineup;
    }
  }

  await bot.save();
  await syncActiveBots();
  return (await getBotClub(bot._id)).club;
}

async function removePlayerFromBotClub(id, ownedId) {
  const bot = await User.findOne({ _id: id, isBot: true });
  if (!bot) throw new AppError(404, 'Bot klub topilmadi');
  await OwnedPlayer.deleteOne({ _id: ownedId, owner: bot._id });
  bot.lineup = (bot.lineup || []).filter((l) => String(l.owned) !== String(ownedId));
  const hasGk = bot.lineup.some((l) => l.slot === 0);
  if (bot.botActive && (bot.lineup.length < MIN_LINEUP || !hasGk)) {
    bot.botActive = false;
  }
  await bot.save();
  await syncActiveBots();
  return (await getBotClub(bot._id)).club;
}

async function deleteBotClub(id) {
  const bot = await User.findOne({ _id: id, isBot: true }).lean();
  if (!bot) throw new AppError(404, 'Bot klub topilmadi');

  const activePart = await TournamentParticipant.find({ user: bot._id }).select('tournament').lean();
  if (activePart.length) {
    const activeTr = await Tournament.exists({
      _id: { $in: activePart.map((p) => p.tournament) },
      status: { $in: ['active', 'paused'] },
    });
    if (activeTr) {
      throw new AppError(400, "Faol turnirda qatnashayotgan Bot klubni o'chirib bo'lmaydi");
    }
    await TournamentParticipant.deleteMany({ user: bot._id });
  }

  await OwnedPlayer.deleteMany({ owner: bot._id });
  await User.deleteOne({ _id: bot._id, isBot: true });
  await syncActiveBots();
  return { deleted: true };
}

module.exports = {
  listBotClubs,
  getBotClub,
  createBotClub,
  updateBotClub,
  addPlayerToBotClub,
  removePlayerFromBotClub,
  deleteBotClub,
};
