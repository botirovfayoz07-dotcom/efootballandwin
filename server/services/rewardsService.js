const User = require('../models/User');
const Player = require('../models/Player');
const Pack = require('../models/Pack');
const OwnedPlayer = require('../models/OwnedPlayer');
const Settings = require('../models/Settings');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');
const { spend, credit } = require('./currency');
const { recalcUsers } = require('./pointsService');
const { POSITIONS } = require('../utils/positions');
const { canon, computePositionRatings, mergePlayerExtraPositions } = require('../utils/efhubEngine');

const SETTINGS_KEY = 'daily_rewards';
const NOTIFY_STATE_KEY = 'daily_rewards_notified';
const TTL_MS = 30000;
let cfgCache = null;
let cfgCacheAt = 0;

const POSITION_TRAINER_PRICE = 1500;
const DEFAULT_CUTOFF_TIME = '17:00';
const DEFAULT_WINDOW_START = '00:00';
const DEFAULT_WINDOW_END = '23:59';
const DEFAULT_QUEST_RESET_TIME = '00:00';
const WEEKDAY_NAMES = ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];

const DAILY_REWARDS = [
  { day: 1, coins: 1000, goldCoins: 0, trainers: 0, label: '1 000 Coin' },
  { day: 2, coins: 1500, goldCoins: 0, trainers: 0, label: '1 500 Coin' },
  { day: 3, coins: 2000, goldCoins: 20, trainers: 0, label: '2 000 Coin + 20 Gold' },
  { day: 4, coins: 2500, goldCoins: 15, trainers: 0, label: '2 500 Coin + 15 Gold' },
  { day: 5, coins: 3500, goldCoins: 40, trainers: 0, label: '3 500 Coin + 40 Gold' },
  { day: 6, coins: 5000, goldCoins: 50, trainers: 0, label: '5 000 Coin + 50 Gold' },
  { day: 7, coins: 8000, goldCoins: 100, trainers: 0, label: '8 000 Coin + 100 Gold' },
];

const QUEST_DEFS = [
  { id: 'match_1', title: "1 ta Online Match o'yna", field: 'matchesPlayed', target: 1, coins: 1200, goldCoins: 10, trainers: 0 },
  { id: 'goals_3', title: 'Online Matchda 3 ta gol ur', field: 'goalsScored', target: 3, coins: 1500, goldCoins: 15, trainers: 0 },
  { id: 'pack_1', title: '1 ta Pack och', field: 'packsOpened', target: 1, coins: 1000, goldCoins: 10, trainers: 0 },
];

function parseTimeHm(raw, fallbackStr = DEFAULT_WINDOW_START) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(raw || '').trim());
  if (!m) {
    const fb = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(fallbackStr) || ['00:00', '00', '00'];
    return { str: `${fb[1]}:${fb[2]}`, minutes: Number(fb[1]) * 60 + Number(fb[2]) };
  }
  return { str: `${m[1]}:${m[2]}`, minutes: Number(m[1]) * 60 + Number(m[2]) };
}

function parseCutoffTime(raw) {
  return parseTimeHm(raw, DEFAULT_CUTOFF_TIME);
}

function addDaysKey(dateKey, deltaDays) {
  const d = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateKey;
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

// 1 = Dushanba .. 7 = Yakshanba
function isoWeekdayOf(dateKey) {
  const d = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return 1;
  return ((d.getUTCDay() + 6) % 7) + 1;
}

// O'zbekiston vaqti (UTC+5) va berilgan soat chegarasi bo'yicha YYYY-MM-DD davr kaliti
function dayKey(date = new Date(), cutoffTime = DEFAULT_CUTOFF_TIME) {
  const { minutes } = parseCutoffTime(cutoffTime);
  const shiftMin = minutes === 0 ? 0 : (1440 - minutes);
  return new Date(new Date(date).getTime() + (5 * 60 + shiftMin) * 60 * 1000).toISOString().slice(0, 10);
}

// Dushanba kunining sanasi (hafta kaliti): shu hafta Dushanba..Yakshanba bir xil weekKey ga tushadi
function weekKeyOf(periodKey, startWeekday = 1) {
  const w = isoWeekdayOf(periodKey);
  const offset = (w - (Number(startWeekday) || 1) + 7) % 7;
  return addDaysKey(periodKey, -offset);
}

function evaluateScheduleWindow(nowOrPeriod = new Date(), cfg = {}) {
  const startW = Math.min(7, Math.max(1, Math.floor(Number(cfg.startWeekday) || 1)));
  const endW = Math.min(7, Math.max(1, Math.floor(Number(cfg.endWeekday) || 7)));
  const cycleLength = ((endW - startW + 7) % 7) + 1;
  const startHm = parseTimeHm(cfg.windowStartTime, DEFAULT_WINDOW_START);
  const endHm = parseTimeHm(cfg.windowEndTime, DEFAULT_WINDOW_END);

  let periodDate;
  let inTimeWindow = true;
  let windowStatus = 'open';

  if (typeof nowOrPeriod === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(nowOrPeriod)) {
    periodDate = nowOrPeriod;
  } else {
    const tLocal = new Date(new Date(nowOrPeriod).getTime() + 5 * 3600 * 1000);
    const calDate = tLocal.toISOString().slice(0, 10);
    const minuteOfDay = tLocal.getUTCHours() * 60 + tLocal.getUTCMinutes();
    if (startHm.minutes === endHm.minutes) {
      periodDate = dayKey(nowOrPeriod, endHm.str);
      inTimeWindow = true;
      windowStatus = 'open';
    } else if (startHm.minutes < endHm.minutes) {
      periodDate = calDate;
      const endOk = endHm.minutes === 1439 ? minuteOfDay <= 1439 : minuteOfDay < endHm.minutes;
      if (minuteOfDay < startHm.minutes) {
        inTimeWindow = false;
        windowStatus = 'before_start';
      } else if (endOk) {
        inTimeWindow = true;
        windowStatus = 'open';
      } else {
        inTimeWindow = false;
        windowStatus = 'after_end';
      }
    } else {
      // Tungi oraliq (masalan 17:00 -> 10:00)
      if (minuteOfDay >= startHm.minutes) {
        periodDate = calDate;
        inTimeWindow = true;
        windowStatus = 'open';
      } else if (minuteOfDay < endHm.minutes) {
        periodDate = addDaysKey(calDate, -1);
        inTimeWindow = true;
        windowStatus = 'open';
      } else {
        periodDate = calDate;
        inTimeWindow = false;
        windowStatus = 'before_start';
      }
    }
  }

  const weekday = isoWeekdayOf(periodDate);
  const offset = (weekday - startW + 7) % 7;
  const cycleKey = addDaysKey(periodDate, -offset);
  const inWeekdayRange = offset < cycleLength;

  return {
    periodDate,
    cycleKey,
    weekday,
    offset,
    cycleLength,
    startWeekday: startW,
    endWeekday: endW,
    windowStartTime: startHm.str,
    windowEndTime: endHm.str,
    inTimeWindow,
    windowStatus,
    inWeekdayRange,
    isOpen: inWeekdayRange && inTimeWindow,
  };
}

function emptyDays() {
  return Array.from({ length: 7 }, (_, i) => ({
    day: i + 1,
    coins: 0,
    goldCoins: 0,
    trainers: 0,
    playerId: '',
    packId: '',
    packQty: 1,
    label: 'Mukofot yo\'q',
  }));
}

function hasAnyReward(days) {
  return (Array.isArray(days) ? days : []).some(
    (d) => (Number(d?.coins) || 0) > 0 || (Number(d?.goldCoins) || 0) > 0 || (Number(d?.trainers) || 0) > 0 || !!d?.playerId || !!d?.packId
  );
}

function buildRewardLabel({ coins = 0, goldCoins = 0, packId = '', packQty = 1 }) {
  const parts = [];
  if (coins > 0) parts.push(`${Number(coins).toLocaleString('ru-RU')} Coin`);
  if (goldCoins > 0) parts.push(`${Number(goldCoins).toLocaleString('ru-RU')} Gold`);
  if (packId) parts.push(`${Math.max(1, Number(packQty) || 1)} Free Pack`);
  return parts.join(' + ') || '0 Coin';
}

function defaultConfig(now = new Date()) {
  const startWeekday = 1;
  const endWeekday = 7;
  const curWeek = weekKeyOf(dayKey(now, DEFAULT_WINDOW_END), startWeekday);
  return {
    enabled: true,
    questsEnabled: true,
    startWeekday,
    endWeekday,
    windowStartTime: DEFAULT_WINDOW_START,
    windowEndTime: DEFAULT_WINDOW_END,
    cutoffTime: DEFAULT_WINDOW_END,
    questResetTime: DEFAULT_QUEST_RESET_TIME,
    expireOnMonday: true,
    notifyOnStart: true,
    weekActive: true,
    weekKey: curWeek,
    positionTrainerPrice: POSITION_TRAINER_PRICE,
    days: DAILY_REWARDS.map((d) => ({ playerId: '', packId: '', packQty: 1, ...d })),
    nextDays: emptyDays(),
    quests: QUEST_DEFS.map((q) => ({ playerId: '', packId: '', packQty: 1, ...q })),
  };
}

function normalizeDaysList(rawDays, fallbackList) {
  const clampInt = (v, min, max, fb) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fb;
  };
  const arr = Array.isArray(rawDays) ? rawDays : [];
  return fallbackList.map((d, idx) => {
    const hit = arr.find((x) => Number(x?.day) === d.day) || arr[idx] || {};
    const coins = clampInt(hit.coins, 0, 1000000, d.coins);
    const goldCoins = clampInt(hit.goldCoins, 0, 100000, d.goldCoins);
    const trainers = clampInt(hit.trainers, 0, 50, d.trainers);
    const playerId = typeof hit.playerId === 'string' ? hit.playerId.trim() : '';
    const packId = typeof hit.packId === 'string' ? hit.packId.trim() : '';
    const packQty = clampInt(hit.packQty, 1, 20, d.packQty || 1);
    return {
      day: d.day,
      coins,
      goldCoins,
      trainers,
      playerId,
      packId,
      packQty,
      label: buildRewardLabel({ coins, goldCoins, trainers, packId, packQty }),
    };
  });
}

function normalizeConfig(raw = {}) {
  const def = defaultConfig();
  const enabled = raw.enabled !== undefined ? !!raw.enabled : def.enabled;
  const questsEnabled = raw.questsEnabled !== undefined ? !!raw.questsEnabled : def.questsEnabled;
  const clampInt = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
  };
  const startWeekday = clampInt(raw.startWeekday, 1, 7, def.startWeekday);
  const endWeekday = clampInt(raw.endWeekday, 1, 7, def.endWeekday);

  let windowStartTime = def.windowStartTime;
  let windowEndTime = def.windowEndTime;
  if (raw.windowStartTime !== undefined || raw.windowEndTime !== undefined) {
    windowStartTime = parseTimeHm(raw.windowStartTime, def.windowStartTime).str;
    windowEndTime = parseTimeHm(raw.windowEndTime, def.windowEndTime).str;
  } else if (raw.cutoffTime !== undefined) {
    const c = parseTimeHm(raw.cutoffTime, DEFAULT_CUTOFF_TIME).str;
    windowStartTime = c;
    windowEndTime = c;
  }
  const cutoffTime = windowEndTime;
  const questResetTime = parseTimeHm(raw.questResetTime, def.questResetTime).str;
  const expireOnMonday = raw.expireOnMonday !== undefined ? !!raw.expireOnMonday : def.expireOnMonday;
  const notifyOnStart = raw.notifyOnStart !== undefined ? !!raw.notifyOnStart : def.notifyOnStart;
  const positionTrainerPrice = clampInt(raw.positionTrainerPrice, 0, 1000000, def.positionTrainerPrice);

  const days = normalizeDaysList(raw.days, def.days);
  const nextDays = normalizeDaysList(raw.nextDays, emptyDays());
  const weekKey = typeof raw.weekKey === 'string' ? raw.weekKey.trim() : '';
  const weekActive = raw.weekActive !== undefined ? !!raw.weekActive : hasAnyReward(days);

  const rawQuests = Array.isArray(raw.quests) ? raw.quests : [];
  const quests = def.quests.map((q) => {
    const hit = rawQuests.find((x) => x?.id === q.id) || {};
    const title = typeof hit.title === 'string' && hit.title.trim() ? hit.title.trim().slice(0, 80) : q.title;
    const target = clampInt(hit.target, 1, 100, q.target);
    const coins = clampInt(hit.coins, 0, 1000000, q.coins);
    const goldCoins = clampInt(hit.goldCoins, 0, 100000, q.goldCoins);
    const trainers = clampInt(hit.trainers, 0, 50, q.trainers);
    const playerId = typeof hit.playerId === 'string' ? hit.playerId.trim() : '';
    const packId = typeof hit.packId === 'string' ? hit.packId.trim() : '';
    const packQty = clampInt(hit.packQty, 1, 20, 1);
    return { ...q, title, target, coins, goldCoins, trainers, playerId, packId, packQty };
  });

  return {
    enabled,
    questsEnabled,
    startWeekday,
    endWeekday,
    windowStartTime,
    windowEndTime,
    cutoffTime,
    questResetTime,
    expireOnMonday,
    notifyOnStart,
    weekActive,
    weekKey,
    positionTrainerPrice,
    days,
    nextDays,
    quests,
  };
}

async function persistWeeklyConfig(next) {
  if (typeof Settings?.updateOne === 'function') {
    await Settings.updateOne(
      { key: SETTINGS_KEY },
      { $set: { key: SETTINGS_KEY, values: next } },
      { upsert: true }
    );
  }
  cfgCache = next;
  cfgCacheAt = Date.now();
  return next;
}

async function rollWeekIfNeeded(conf, now = new Date()) {
  const win = evaluateScheduleWindow(now, conf);
  const curWeek = win.cycleKey;
  if (!curWeek) return conf;
  if (!conf.weekKey) {
    return persistWeeklyConfig({ ...conf, weekKey: curWeek, weekActive: hasAnyReward(conf.days) });
  }
  if (conf.weekKey === curWeek) return conf;

  // Yangi haftalik sikl boshlandi: agar keyingi hafta navbati bo'lsa o'tkazamiz, aks holda avtomatik yopiladi
  if (hasAnyReward(conf.nextDays)) {
    const promoted = normalizeConfig({
      ...conf,
      days: conf.nextDays,
      nextDays: emptyDays(),
      weekKey: curWeek,
      weekActive: true,
    });
    return persistWeeklyConfig(promoted);
  }
  if (conf.expireOnMonday) {
    const expired = normalizeConfig({
      ...conf,
      days: emptyDays(),
      nextDays: emptyDays(),
      weekKey: curWeek,
      weekActive: false,
    });
    return persistWeeklyConfig(expired);
  }
  return persistWeeklyConfig({ ...conf, weekKey: curWeek });
}

async function getConfig(now = new Date()) {
  if (cfgCache && Date.now() - cfgCacheAt < TTL_MS) {
    const curWeek = evaluateScheduleWindow(now, cfgCache).cycleKey;
    if (!cfgCache.weekKey || cfgCache.weekKey === curWeek) return cfgCache;
  }
  try {
    if (typeof Settings?.findOne !== 'function') return defaultConfig(now);
    const doc = await Settings.findOne({ key: SETTINGS_KEY }).lean();
    const parsed = normalizeConfig(doc?.values || {});
    const rolled = await rollWeekIfNeeded(parsed, now);
    cfgCache = rolled;
    cfgCacheAt = Date.now();
    return rolled;
  } catch (_) {
    return defaultConfig(now);
  }
}

async function saveConfig(body = {}, now = new Date()) {
  const next = normalizeConfig(body);
  next.weekKey = evaluateScheduleWindow(now, next).cycleKey;
  next.weekActive = body.weekActive !== undefined ? !!body.weekActive : hasAnyReward(next.days);
  return persistWeeklyConfig(next);
}

async function resetConfig(now = new Date()) {
  return persistWeeklyConfig(defaultConfig(now));
}

function prevDayKey(day) {
  const ts = Date.parse(`${day}T00:00:00Z`) - 24 * 3600 * 1000;
  return new Date(ts).toISOString().slice(0, 10);
}

const RELEASE_CAT_MULT = {
  big_time: 2.6,
  epic: 2.4,
  legend: 2.2,
  icon: 2.2,
  selection: 1.5,
  potw: 1.5,
};

function releasePriceFor(player, ratingBonus = 0) {
  const rating = (Number(player?.rating) || 70) + (Number(ratingBonus) || 0);
  const cat = String(player?.category || 'box').toLowerCase();
  const base = Math.max(250, Math.round((rating - 58) * 60));
  const mult = RELEASE_CAT_MULT[cat] || 1;
  return Math.round(base * mult);
}

function computeStatusSnapshot(user, nowOrPeriod = new Date(), cfg = defaultConfig()) {
  const conf = normalizeConfig(cfg);
  const win = evaluateScheduleWindow(nowOrPeriod, conf);
  const today = win.periodDate;
  const wKey = win.cycleKey;
  const totalDays = win.cycleLength;
  const streak = user?.dailyStreak || {};
  const isSameWeek = streak.weekKey
    ? streak.weekKey === wKey
    : (streak.lastClaimDay ? weekKeyOf(streak.lastClaimDay, conf.startWeekday) === wKey : false);
  const activeCount = isSameWeek ? Math.min(totalDays, Math.max(0, Number(streak.count) || 0)) : 0;
  const claimedToday = isSameWeek && streak.lastClaimDay === today;
  const weekCompleted = activeCount >= totalDays;
  const nextDay = claimedToday ? Math.max(1, activeCount) : Math.min(totalDays, activeCount + 1);

  const remainingClaimsInWeek = win.inWeekdayRange
    ? Math.max(0, totalDays - win.offset - (claimedToday ? 1 : 0))
    : 0;
  const maxReachableDay = Math.min(totalDays, activeCount + remainingClaimsInWeek);

  const questDay = (typeof nowOrPeriod === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(nowOrPeriod))
    ? nowOrPeriod
    : dayKey(nowOrPeriod, conf.questResetTime);
  const qRaw = user?.dailyQuests?.day === questDay ? user.dailyQuests : {};
  const claimedSet = new Set(Array.isArray(qRaw.claimed) ? qRaw.claimed : []);
  const quests = conf.quests.map((q) => {
    const progress = Math.min(q.target, Number(qRaw[q.field]) || 0);
    return {
      id: q.id,
      title: q.title,
      target: q.target,
      progress,
      done: progress >= q.target,
      claimed: claimedSet.has(q.id),
      coins: q.coins,
      goldCoins: q.goldCoins,
      trainers: q.trainers,
      playerId: q.playerId || '',
      packId: q.packId || '',
      packQty: q.packQty || 1,
    };
  });

  const canClaimNow = conf.enabled && conf.weekActive !== false && win.isOpen && !claimedToday && !weekCompleted;
  const dailyReady = canClaimNow ? 1 : 0;
  const questsReady = conf.questsEnabled ? quests.filter((q) => q.done && !q.claimed).length : 0;

  return {
    today,
    questDay,
    questResetTime: conf.questResetTime,
    weekKey: wKey,
    questsEnabled: conf.questsEnabled,
    daily: {
      enabled: conf.enabled,
      weekActive: conf.weekActive !== false,
      weekKey: wKey,
      startWeekday: win.startWeekday,
      endWeekday: win.endWeekday,
      totalDays,
      windowStartTime: win.windowStartTime,
      windowEndTime: win.windowEndTime,
      cutoffTime: conf.cutoffTime,
      expireOnMonday: conf.expireOnMonday,
      notifyOnStart: conf.notifyOnStart,
      inWeekdayRange: win.inWeekdayRange,
      inTimeWindow: win.inTimeWindow,
      windowStatus: win.windowStatus,
      isOpen: win.isOpen,
      canClaimNow,
      claimedToday,
      weekCompleted,
      streakCount: activeCount,
      nextDay,
      maxReachableDay,
      days: conf.days.slice(0, totalDays),
    },
    quests,
    claimableCount: dailyReady + questsReady,
    positionTrainers: Number(user?.positionTrainers) || 0,
    positionTrainerPrice: conf.positionTrainerPrice,
  };
}

async function loadRewardPlayersMap(cfg) {
  const ids = [
    ...(cfg.days || []).map((d) => d.playerId),
    ...(cfg.nextDays || []).map((d) => d.playerId),
    ...(cfg.quests || []).map((q) => q.playerId),
  ].filter(Boolean);
  if (!ids.length || typeof Player?.find !== 'function') return new Map();
  try {
    const docs = await Player.find({ _id: { $in: ids }, isActive: true }).select('name rating position category').lean();
    return new Map(docs.map((p) => [String(p._id), { id: String(p._id), name: p.name, rating: p.rating, position: p.position }]));
  } catch (_) {
    return new Map();
  }
}

async function loadRewardPacksMap(cfg) {
  const ids = [
    ...(cfg.days || []).map((d) => d.packId),
    ...(cfg.nextDays || []).map((d) => d.packId),
    ...(cfg.quests || []).map((q) => q.packId),
  ].filter(Boolean);
  if (!ids.length || typeof Pack?.find !== 'function') return new Map();
  try {
    const docs = await Pack.find({ _id: { $in: ids } }).select('name category isActive').lean();
    return new Map(docs.map((p) => [String(p._id), { id: String(p._id), name: p.name, category: p.category }]));
  } catch (_) {
    return new Map();
  }
}

async function grantRewardPack(session, user, packId, packQty = 1) {
  if (!packId || typeof Pack?.findById !== 'function') return null;
  const pack = await Pack.findById(packId).session(session);
  if (!pack || pack.isActive === false) return null;
  const qty = Math.max(1, Math.min(20, Math.floor(Number(packQty) || 1)));
  if (!Array.isArray(user.bonusPacks)) user.bonusPacks = [];
  const existing = user.bonusPacks.find((b) => String(b.pack) === String(pack._id));
  if (existing) existing.quantity += qty;
  else user.bonusPacks.push({ pack: pack._id, quantity: qty });
  return { id: String(pack._id), name: pack.name, category: pack.category, quantity: qty };
}

async function grantRewardPlayer(session, user, playerId) {
  if (!playerId || typeof Player?.findById !== 'function') return { grantedPlayer: null, duplicateCoins: 0 };
  const player = await Player.findById(playerId).session(session);
  if (!player || !player.isActive) return { grantedPlayer: null, duplicateCoins: 0 };

  const already = typeof OwnedPlayer?.findOne === 'function'
    ? await OwnedPlayer.findOne({ owner: user._id, player: player._id }).select('_id').session(session).lean()
    : null;
  if (already) {
    const dupCoins = releasePriceFor(player, 0);
    credit(user, 'coin', dupCoins);
    return { grantedPlayer: null, duplicateCoins: dupCoins };
  }

  await OwnedPlayer.create(
    [{ owner: user._id, player: player._id, source: 'bonus', sourceRef: 'daily_reward' }],
    { session }
  );
  await recalcUsers([user._id], session);
  return {
    grantedPlayer: { id: String(player._id), name: player.name, rating: player.rating, position: player.position },
    duplicateCoins: 0,
  };
}

async function getStatus(userId, now = new Date()) {
  const [user, cfg] = await Promise.all([
    User.findById(userId).select('dailyStreak dailyQuests positionTrainers').lean(),
    getConfig(now),
  ]);
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  const snap = computeStatusSnapshot(user, now, cfg);
  const [pMap, packMap] = await Promise.all([loadRewardPlayersMap(cfg), loadRewardPacksMap(cfg)]);
  snap.daily.days = snap.daily.days.map((d) => ({
    ...d,
    player: d.playerId ? (pMap.get(d.playerId) || null) : null,
    pack: d.packId ? (packMap.get(d.packId) || null) : null,
  }));
  snap.quests = snap.quests.map((q) => ({
    ...q,
    player: q.playerId ? (pMap.get(q.playerId) || null) : null,
    pack: q.packId ? (packMap.get(q.packId) || null) : null,
  }));
  return snap;
}

async function claimDaily({ userId, idempotencyKey, now = new Date() }) {
  const cfg = await getConfig(now);
  if (!cfg.enabled) throw new AppError(403, "Kunlik bonus hozircha o'chirilgan");
  if (cfg.weekActive === false) {
    throw new AppError(403, "Bu hafta uchun bonuslar yakunlangan. Admin yangi hafta bonuslarini qo'yguncha kuting");
  }
  const win = evaluateScheduleWindow(now, cfg);
  if (!win.inWeekdayRange) {
    throw new AppError(403, `Bonus faqat ${WEEKDAY_NAMES[win.startWeekday - 1]}–${WEEKDAY_NAMES[win.endWeekday - 1]} kunlari olinadi`);
  }
  if (!win.inTimeWindow) {
    throw new AppError(
      403,
      win.windowStatus === 'before_start'
        ? `Bugungi bonus olish vaqti soat ${win.windowStartTime} da boshlanadi`
        : `Bugungi bonus olish vaqti (${win.windowEndTime}) tugadi`
    );
  }
  const today = win.periodDate;
  const wKey = win.cycleKey;
  const totalDays = win.cycleLength;

  return runIdempotent({
    key: idempotencyKey,
    type: 'daily_claim',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');

      const streak = user.dailyStreak || {};
      const isSameWeek = streak.weekKey
        ? streak.weekKey === wKey
        : (streak.lastClaimDay ? weekKeyOf(streak.lastClaimDay, cfg.startWeekday) === wKey : false);
      const prevCount = isSameWeek ? Math.min(totalDays, Math.max(0, Number(streak.count) || 0)) : 0;

      if (isSameWeek && streak.lastClaimDay === today) {
        throw new AppError(409, 'Bugungi kunlik bonus allaqachon olingan');
      }
      if (prevCount >= totalDays) {
        throw new AppError(409, `Bu haftalik barcha ${totalDays} ta bonus olingan`);
      }

      const nextCount = prevCount + 1;
      const reward = cfg.days[nextCount - 1] || cfg.days[0];

      user.dailyStreak = { count: nextCount, lastClaimDay: today, weekKey: wKey };
      if (reward.coins) credit(user, 'coin', reward.coins);
      if (reward.goldCoins) credit(user, 'gold', reward.goldCoins);

      const [{ grantedPlayer, duplicateCoins }, grantedPack] = await Promise.all([
        grantRewardPlayer(session, user, reward.playerId),
        grantRewardPack(session, user, reward.packId, reward.packQty),
      ]);
      await user.save({ session });

      return {
        coinsDelta: (reward.coins || 0) + duplicateCoins,
        meta: {
          day: today,
          weekKey: wKey,
          streak: nextCount,
          reward,
          grantedPlayerId: grantedPlayer?.id || null,
          grantedPackId: grantedPack?.id || null,
          duplicateCoins,
        },
        result: {
          reward,
          grantedPlayer,
          grantedPack,
          duplicateCoins,
          streakCount: nextCount,
          weekKey: wKey,
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
          positionTrainers: user.positionTrainers || 0,
        },
      };
    },
  });
}

async function claimQuest({ userId, questId, idempotencyKey, now = new Date() }) {
  const cfg = await getConfig(now);
  if (!cfg.questsEnabled) throw new AppError(403, "Kunlik topshiriqlar hozircha o'chirilgan");
  const def = cfg.quests.find((q) => q.id === questId);
  if (!def) throw new AppError(404, 'Topshiriq topilmadi');
  const today = dayKey(now, cfg.questResetTime);

  return runIdempotent({
    key: idempotencyKey,
    type: 'quest_claim',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      const dq = user.dailyQuests || {};
      if (dq.day !== today) throw new AppError(400, 'Bugungi topshiriq hali bajarilmagan');
      const progress = Number(dq[def.field]) || 0;
      if (progress < def.target) throw new AppError(400, `Topshiriq hali tugamagan (${progress}/${def.target})`);
      const claimed = Array.isArray(dq.claimed) ? dq.claimed : [];
      if (claimed.includes(def.id)) throw new AppError(409, 'Bu topshiriq mukofoti allaqachon olingan');

      user.dailyQuests.claimed = [...claimed, def.id];
      if (def.coins) credit(user, 'coin', def.coins);
      if (def.goldCoins) credit(user, 'gold', def.goldCoins);

      const [{ grantedPlayer, duplicateCoins }, grantedPack] = await Promise.all([
        grantRewardPlayer(session, user, def.playerId),
        grantRewardPack(session, user, def.packId, def.packQty),
      ]);
      await user.save({ session });

      return {
        coinsDelta: (def.coins || 0) + duplicateCoins,
        meta: {
          day: today,
          questId: def.id,
          grantedPlayerId: grantedPlayer?.id || null,
          grantedPackId: grantedPack?.id || null,
          duplicateCoins,
        },
        result: {
          questId: def.id,
          grantedPlayer,
          grantedPack,
          duplicateCoins,
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
          positionTrainers: user.positionTrainers || 0,
        },
      };
    },
  });
}

async function buyPositionTrainer({ userId, idempotencyKey }) {
  const cfg = await getConfig();
  const price = cfg.positionTrainerPrice;
  return runIdempotent({
    key: idempotencyKey,
    type: 'position_trainer_buy',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      spend(user, 'coin', price);
      user.positionTrainers = (user.positionTrainers || 0) + 1;
      await user.save({ session });
      return {
        coinsDelta: -price,
        meta: { price },
        result: {
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
          positionTrainers: user.positionTrainers,
        },
      };
    },
  });
}

async function trainPosition({ userId, ownedId, targetPosition, idempotencyKey }) {
  const target = canon(targetPosition);
  if (!POSITIONS.includes(target)) throw new AppError(400, "Pozitsiya noto'g'ri");

  return runIdempotent({
    key: idempotencyKey,
    type: 'position_train',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      if ((user.positionTrainers || 0) < 1) {
        throw new AppError(400, "Pozitsiya tokeni yetarli emas. Shop yoki kunlik bonusdan oling");
      }

      const owned = await OwnedPlayer.findOne({ _id: ownedId, owner: userId }).session(session).populate('player');
      if (!owned || !owned.player) throw new AppError(404, "O'yinchi topilmadi");

      const primary = canon(owned.player.position);
      if (target === primary) throw new AppError(409, "Bu o'yinchining asosiy pozitsiyasi");
      if ((primary === 'GK') !== (target === 'GK')) {
        throw new AppError(400, "Darvozabon va maydon o'yinchisi pozitsiyasini almashtirib bo'lmaydi");
      }

      const merged = mergePlayerExtraPositions(owned.player.toObject ? owned.player.toObject() : owned.player, owned.extraPositions);
      const existing = (merged.additionalPositions || []).find((a) => canon(a.position) === target);
      if (existing && Number(existing.familiarity) >= 2) {
        throw new AppError(409, `${target} pozitsiyasi allaqachon to'liq ochilgan`);
      }

      user.positionTrainers -= 1;
      const nextExtras = Array.isArray(owned.extraPositions) ? [...owned.extraPositions] : [];
      const exIdx = nextExtras.findIndex((e) => canon(e.position) === target);
      if (exIdx >= 0) nextExtras[exIdx] = { position: target, familiarity: 2 };
      else nextExtras.push({ position: target, familiarity: 2 });
      owned.extraPositions = nextExtras;

      await user.save({ session });
      await owned.save({ session });

      const finalMerged = mergePlayerExtraPositions(owned.player.toObject ? owned.player.toObject() : owned.player, owned.extraPositions);
      return {
        meta: { ownedId: String(owned._id), targetPosition: target },
        result: {
          ownedId: String(owned._id),
          targetPosition: target,
          positionTrainers: user.positionTrainers,
          additionalPositions: finalMerged.additionalPositions,
          positionRatings: computePositionRatings(finalMerged, owned.ratingBonus || 0),
        },
      };
    },
  });
}

async function releasePlayer({ userId, ownedId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'player_release',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      const owned = await OwnedPlayer.findOne({ _id: ownedId, owner: userId }).session(session).populate('player');
      if (!owned || !owned.player) throw new AppError(404, "O'yinchi topilmadi");

      const inLineup = (user.lineup || []).some((l) => String(l.owned) === String(owned._id));
      if (inLineup) throw new AppError(409, "Asosiy tarkibdagi o'yinchini chiqarib bo'lmaydi. Avval zaxiraga oling");

      const price = releasePriceFor(owned.player, owned.ratingBonus || 0);
      await OwnedPlayer.deleteOne({ _id: owned._id }, { session });
      try {
        const MarketListing = require('../models/MarketListing');
        if (typeof MarketListing?.updateMany === 'function') {
          await MarketListing.updateMany({ ownedPlayer: owned._id, status: 'active' }, { $set: { status: 'cancelled' } }, { session });
        }
      } catch (_) {}
      credit(user, 'coin', price);
      await user.save({ session });
      await recalcUsers([user._id], session);

      return {
        coinsDelta: price,
        meta: { ownedId: String(owned._id), playerName: owned.player.name, earnedCoins: price },
        result: {
          releasedId: String(owned._id),
          earnedCoins: price,
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
        },
      };
    },
  });
}

// Zaxiradagi past reytingli (masalan <80) o'yinchilarni bitta bosishda Coin ga chiqarish
async function releaseBulk({ userId, maxRating = 79, idempotencyKey }) {
  const cap = Math.max(50, Math.min(85, Number(maxRating) || 79));
  return runIdempotent({
    key: idempotencyKey,
    type: 'player_release_bulk',
    userId,
    run: async (session) => {
      const user = await User.findById(userId).session(session);
      if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
      const lineupSet = new Set((user.lineup || []).map((l) => String(l.owned)));
      const allOwned = await OwnedPlayer.find({ owner: userId }).session(session).populate('player');

      const targets = [];
      let earnedCoins = 0;
      for (const o of allOwned) {
        if (!o.player || lineupSet.has(String(o._id))) continue;
        const tot = (Number(o.player.rating) || 70) + (Number(o.ratingBonus) || 0);
        if (tot <= cap) {
          targets.push(o._id);
          earnedCoins += releasePriceFor(o.player, o.ratingBonus || 0);
        }
      }
      if (!targets.length) throw new AppError(400, `Zaxirada ${cap} va undan past reytingli o'yinchi yo'q`);

      await OwnedPlayer.deleteMany({ _id: { $in: targets } }, { session });
      try {
        const MarketListing = require('../models/MarketListing');
        if (typeof MarketListing?.updateMany === 'function') {
          await MarketListing.updateMany({ ownedPlayer: { $in: targets }, status: 'active' }, { $set: { status: 'cancelled' } }, { session });
        }
      } catch (_) {}
      credit(user, 'coin', earnedCoins);
      await user.save({ session });
      await recalcUsers([user._id], session);

      return {
        coinsDelta: earnedCoins,
        meta: { count: targets.length, maxRating: cap, earnedCoins },
        result: {
          releasedCount: targets.length,
          earnedCoins,
          coins: user.coins,
          goldCoins: user.goldCoins || 0,
        },
      };
    },
  });
}

async function ensureQuestDay(userId, today) {
  if (typeof User?.updateOne !== 'function') return;
  await User.updateOne(
    { _id: userId, 'dailyQuests.day': { $ne: today } },
    {
      $set: {
        dailyQuests: { day: today, matchesPlayed: 0, goalsScored: 0, packsOpened: 0, claimed: [] },
      },
    }
  );
}

async function recordPackOpen(userId, count = 1) {
  if (!userId || typeof User?.updateOne !== 'function') return;
  const cfg = await getConfig().catch(() => defaultConfig());
  const today = dayKey(new Date(), cfg.questResetTime);
  await ensureQuestDay(userId, today);
  await User.updateOne(
    { _id: userId, 'dailyQuests.day': today },
    { $inc: { 'dailyQuests.packsOpened': Math.max(1, Number(count) || 1) } }
  );
}

async function recordMatchProgress(userId, { played = 1, goals = 0 } = {}) {
  if (!userId || typeof User?.updateOne !== 'function') return;
  const cfg = await getConfig().catch(() => defaultConfig());
  const today = dayKey(new Date(), cfg.questResetTime);
  await ensureQuestDay(userId, today);
  const inc = {};
  if (played > 0) inc['dailyQuests.matchesPlayed'] = played;
  if (goals > 0) inc['dailyQuests.goalsScored'] = goals;
  if (Object.keys(inc).length) {
    await User.updateOne({ _id: userId, 'dailyQuests.day': today }, { $inc: inc });
  }
}

// Barcha foydalanuvchilarning kunlik vazifalarini nolga tushirish (bajarganlar ham qayta bajaradi)
async function restartAllQuests() {
  if (typeof User?.updateMany !== 'function') return { resetCount: 0 };
  const res = await User.updateMany(
    {},
    {
      $set: {
        dailyQuests: { day: '', matchesPlayed: 0, goalsScored: 0, packsOpened: 0, claimed: [] },
      },
    }
  );
  return { resetCount: res?.modifiedCount ?? res?.matchedCount ?? 0 };
}

async function checkAndNotifyWindowStart(now = new Date()) {
  const cfg = await getConfig(now);
  if (!cfg.enabled || cfg.weekActive === false || cfg.notifyOnStart === false) return { sent: 0, reason: 'disabled' };
  const win = evaluateScheduleWindow(now, cfg);
  if (!win.inWeekdayRange || !win.inTimeWindow) return { sent: 0, reason: 'outside_window' };
  if (typeof Settings?.findOne !== 'function' || typeof User?.find !== 'function') return { sent: 0, reason: 'no_db' };

  const prev = await Settings.findOne({ key: NOTIFY_STATE_KEY }).lean();
  if (prev?.values?.periodKey === win.periodDate) return { sent: 0, reason: 'already_notified' };

  await Settings.updateOne(
    { key: NOTIFY_STATE_KEY },
    { $set: { key: NOTIFY_STATE_KEY, values: { periodKey: win.periodDate, sentAt: new Date(now).toISOString() } } },
    { upsert: true }
  );

  const users = await User.find({
    isBot: { $ne: true },
    suspended: { $ne: true },
    telegramId: { $gt: 0 },
    'dailyStreak.lastClaimDay': { $ne: win.periodDate },
  }).select('telegramId').lean();
  const tgIds = users.map((u) => u.telegramId).filter(Boolean);
  if (tgIds.length) {
    const notify = require('./notifyService');
    const timeText = win.windowStartTime === win.windowEndTime
      ? `Keyingi yangilanish: soat <b>${win.windowEndTime}</b> gacha.`
      : `Vaqt: <b>${win.windowStartTime} – ${win.windowEndTime}</b> gacha.`;
    notify.notifyMany(
      tgIds,
      `🎁 <b>Haftalik bonus olish vaqti boshlandi!</b>\n⏰ ${timeText}\n🔥 Ilovaga kirib bugungi bonusingizni oling!`
    );
  }
  return { sent: tgIds.length, periodDate: win.periodDate };
}

module.exports = {
  POSITION_TRAINER_PRICE,
  DEFAULT_CUTOFF_TIME,
  DEFAULT_WINDOW_START,
  DEFAULT_WINDOW_END,
  DEFAULT_QUEST_RESET_TIME,
  WEEKDAY_NAMES,
  DAILY_REWARDS,
  QUEST_DEFS,
  defaultConfig,
  normalizeConfig,
  getConfig,
  saveConfig,
  resetConfig,
  parseTimeHm,
  parseCutoffTime,
  evaluateScheduleWindow,
  dayKey,
  weekKeyOf,
  prevDayKey,
  releasePriceFor,
  computeStatusSnapshot,
  getStatus,
  claimDaily,
  claimQuest,
  buyPositionTrainer,
  trainPosition,
  releasePlayer,
  releaseBulk,
  recordPackOpen,
  recordMatchProgress,
  restartAllQuests,
  checkAndNotifyWindowStart,
};
