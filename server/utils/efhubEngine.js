// eFHUB / eFootball rasmiy OVR va statistikani oshirish (progression) formulalari.
// Barcha stat kalitlari loyihamizdagi STAT_KEYS (attAwareness, jumping, tackling, defAwareness, defEngage, gkParrying, ...) nomlariga moslangan.

const POSITION_COLUMN = {
  GK: 0, CB: 1, LB: 2, RB: 3, DMF: 4, CMF: 5, LMF: 6, RMF: 7, AMF: 8, LWF: 9, RWF: 10, SS: 11, CF: 12,
};

const CANONICAL_POS = {
  GK: 'GK',
  CB: 'CB', LCB: 'CB', RCB: 'CB',
  LB: 'LB', LWB: 'LB',
  RB: 'RB', RWB: 'RB',
  DMF: 'DMF', CDM: 'DMF',
  CMF: 'CMF', CM: 'CMF',
  AMF: 'AMF', CAM: 'AMF',
  LMF: 'LMF', LM: 'LMF',
  RMF: 'RMF', RM: 'RMF',
  LWF: 'LWF', LW: 'LWF',
  RWF: 'RWF', RW: 'RWF',
  CF: 'CF', ST: 'CF',
  SS: 'SS',
};

const canon = (pos) => {
  const k = String(pos || '').trim().toUpperCase();
  return CANONICAL_POS[k] || k;
};

// 28 ta qator x 13 ta pozitsiya = 364 ta vazn (eFHUBdan olingan aniq matritsa)
const WEIGHTS = [
  186, 136, 49, 49, 61, 37, 12, 12, 37, 49, 49, 62, 99,
  0, 14, 61, 61, 61, 98, 98, 98, 171, 159, 159, 173, 210,
  13, 27, 86, 86, 122, 171, 171, 171, 196, 159, 159, 210, 123,
  0, 14, 61, 61, 37, 98, 110, 122, 122, 159, 159, 123, 62,
  0, 0, 37, 37, 24, 49, 73, 61, 73, 86, 86, 86, 37,
  27, 41, 61, 61, 122, 208, 135, 135, 196, 73, 73, 99, 37,
  40, 68, 147, 147, 122, 159, 196, 196, 159, 98, 98, 74, 12,
  0, 27, 24, 24, 37, 73, 86, 86, 184, 159, 159, 284, 358,
  0, 14, 24, 24, 12, 12, 24, 24, 12, 12, 12, 12, 12,
  0, 14, 24, 24, 12, 12, 24, 24, 12, 12, 12, 12, 12,
  0, 55, 24, 24, 61, 24, 12, 12, 24, 24, 24, 25, 62,
  13, 286, 147, 147, 220, 86, 49, 49, 24, 12, 12, 0, 0,
  0, 191, 86, 86, 122, 86, 24, 24, 24, 12, 12, 12, 12,
  0, 82, 37, 37, 98, 37, 12, 12, 12, 12, 12, 12, 12,
  53, 27, 24, 24, 49, 73, 24, 24, 73, 61, 61, 99, 123,
  13, 136, 220, 220, 61, 61, 196, 196, 98, 220, 220, 86, 99,
  40, 150, 184, 184, 61, 86, 159, 159, 86, 159, 159, 99, 123,
  80, 204, 98, 98, 122, 49, 24, 24, 24, 37, 37, 37, 86,
  0, 0, 24, 24, 12, 24, 61, 61, 24, 73, 73, 74, 86,
  133, 109, 37, 37, 37, 12, 12, 12, 12, 24, 24, 37, 62,
  279, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  226, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  226, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  173, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  173, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 68, 196, 196, 196, 196, 147, 147, 86, 49, 49, 49, 37,
  4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
  0, 14, 24, 24, 24, 24, 24, 24, 24, 24, 24, 12, 12,
];

const PROGRESSION_SLIDERS = [
  { key: 'shooting', affectedStats: ['finishing', 'setPieceTaking', 'curl'] },
  { key: 'passing', affectedStats: ['lowPass', 'loftedPass'] },
  { key: 'dribbling', affectedStats: ['ballControl', 'dribbling', 'tightPossession'] },
  { key: 'dexterity', affectedStats: ['attAwareness', 'acceleration', 'balance'] },
  { key: 'lowerBodyStrength', affectedStats: ['speed', 'kickingPower', 'stamina'] },
  { key: 'aerialStrength', affectedStats: ['heading', 'jumping', 'physicalContact'] },
  { key: 'defending', affectedStats: ['defAwareness', 'tackling', 'aggression', 'defEngage'] },
  { key: 'gk1', affectedStats: ['gkAwareness', 'jumping'] },
  { key: 'gk2', affectedStats: ['gkParrying', 'gkReach'] },
  { key: 'gk3', affectedStats: ['gkCatching', 'gkReflexes'] },
];

const MAX_SLIDER_VALUE = 25;
const STAT_KEYS_LIST = [
  'attAwareness', 'ballControl', 'dribbling', 'tightPossession', 'lowPass', 'loftedPass', 'finishing',
  'heading', 'setPieceTaking', 'curl', 'speed', 'acceleration', 'kickingPower', 'jumping',
  'physicalContact', 'balance', 'stamina', 'defAwareness', 'defEngage', 'tackling', 'aggression',
  'gkAwareness', 'gkCatching', 'gkParrying', 'gkReflexes', 'gkReach',
];

const normStat = (e) => (e > 25 ? e - 25 : 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function hasFullStats(stats = {}) {
  if (!stats || typeof stats !== 'object') return false;
  let count = 0;
  for (const k of STAT_KEYS_LIST) {
    if (Number.isFinite(stats[k])) count += 1;
  }
  return count >= 20;
}

function normalizeStatsForCalc(stats = {}, fallback = 70) {
  const out = {};
  for (const k of STAT_KEYS_LIST) {
    out[k] = Number.isFinite(stats[k]) ? clamp(Math.round(stats[k]), 1, 99) : fallback;
  }
  return out;
}

function rawWeightedSum({ position, height = 178, weakFootAccuracy = 2, stats = {} }) {
  const col = POSITION_COLUMN[canon(position)];
  if (col === undefined) return null;
  const h = Number.isFinite(Number(height)) ? Number(height) : 178;
  const wfa = Number.isFinite(Number(weakFootAccuracy)) ? Number(weakFootAccuracy) : 2;
  const u = (offset) => WEIGHTS[offset + col];
  const s = (k, def = 70) => (Number.isFinite(stats[k]) ? stats[k] : def);
  return (
    u(0) * normStat(h - 111) +
    u(13) * normStat(s('attAwareness')) +
    u(26) * normStat(s('ballControl')) +
    u(39) * normStat(s('dribbling')) +
    u(52) * normStat(s('tightPossession')) +
    u(65) * normStat(s('lowPass')) +
    u(78) * normStat(s('loftedPass')) +
    u(91) * normStat(s('finishing')) +
    u(104) * normStat(s('setPieceTaking')) +
    u(117) * normStat(s('curl')) +
    u(130) * normStat(s('heading')) +
    u(143) * normStat(s('defAwareness')) +
    u(156) * normStat(s('tackling')) +
    u(169) * normStat(s('aggression')) +
    u(182) * normStat(s('kickingPower')) +
    u(195) * normStat(s('speed')) +
    u(208) * normStat(s('acceleration')) +
    u(221) * normStat(s('physicalContact')) +
    u(234) * normStat(s('balance')) +
    u(247) * normStat(s('jumping')) +
    u(260) * normStat(s('gkAwareness')) +
    u(273) * normStat(s('gkReach')) +
    u(286) * normStat(s('gkCatching')) +
    u(299) * normStat(s('gkParrying')) +
    u(312) * normStat(s('gkReflexes')) +
    u(325) * normStat(s('stamina')) +
    u(338) * normStat(Math.floor((59 * wfa) / 3 + 40)) +
    u(351) * normStat(s('defEngage'))
  );
}

function computeOverallRating(params) {
  const raw = rawWeightedSum(params);
  if (raw === null) return 70;
  const ovr = Math.floor((raw + 500) / 1000);
  return ovr < 40 ? 40 : ovr;
}

function computeOverallRatingDecimal(params) {
  const raw = rawWeightedSum(params);
  if (raw === null) return 70;
  return Math.round(100 * Math.max((raw + 500) / 1000, 40)) / 100;
}

const stepCost = (level) => Math.ceil(level / 4);

function defaultSliders() {
  return {
    shooting: 0,
    passing: 0,
    dribbling: 0,
    dexterity: 0,
    lowerBodyStrength: 0,
    aerialStrength: 0,
    defending: 0,
    gk1: 0,
    gk2: 0,
    gk3: 0,
  };
}

function applyProgression(stats, sliders) {
  const out = { ...stats };
  for (const g of PROGRESSION_SLIDERS) {
    const n = sliders[g.key] || 0;
    if (n <= 0) continue;
    for (const k of g.affectedStats) {
      if (Number.isFinite(out[k])) out[k] = Math.min(99, out[k] + n);
    }
  }
  return out;
}

function computeMaxSliders(stats, position, height = 178, weakFootAccuracy = 2, points = 0) {
  const sliders = defaultSliders();
  let rem = Math.max(0, Math.floor(points));
  const pos = canon(position);

  while (rem > 0) {
    let bestKey = null;
    let bestEfficiency = -Infinity;
    const curStats = applyProgression(stats, sliders);
    const curDec = computeOverallRatingDecimal({ position: pos, height, weakFootAccuracy, stats: curStats });

    for (const g of PROGRESSION_SLIDERS) {
      const lvl = sliders[g.key];
      if (lvl >= MAX_SLIDER_VALUE) continue;
      const nextLvl = lvl + 1;
      const cost = stepCost(nextLvl);
      if (cost > rem) continue;
      const nextStats = applyProgression(stats, { ...sliders, [g.key]: nextLvl });
      const nextDec = computeOverallRatingDecimal({ position: pos, height, weakFootAccuracy, stats: nextStats });
      const eff = (nextDec - curDec) / cost;
      if (eff > bestEfficiency) {
        bestEfficiency = eff;
        bestKey = g.key;
      }
    }
    if (bestKey === null || bestEfficiency <= 0) break;
    sliders[bestKey] += 1;
    rem -= stepCost(sliders[bestKey]);
  }

  if (rem > 0) {
    for (const g of PROGRESSION_SLIDERS) {
      while (sliders[g.key] < MAX_SLIDER_VALUE && rem > 0) {
        const cost = stepCost(sliders[g.key] + 1);
        if (cost > rem) break;
        sliders[g.key] += 1;
        rem -= cost;
      }
      if (rem === 0) break;
    }
  }

  return sliders;
}

function computeMaxOverall({ baseStats, position, height = 178, weakFootAccuracy = 2, levelCap = 1 }) {
  const norm = normalizeStatsForCalc(baseStats, 70);
  const pts = Math.max(0, (Math.floor(Number(levelCap) || 1) - 1) * 2);
  if (pts === 0) {
    return computeOverallRating({ position, height, weakFootAccuracy, stats: norm });
  }
  const sliders = computeMaxSliders(norm, position, height, weakFootAccuracy, pts);
  const maxStats = applyProgression(norm, sliders);
  return computeOverallRating({ position, height, weakFootAccuracy, stats: maxStats });
}

/**
 * Kuchaytirish (+bonus reyting) berilganda eFHUB progression qoidasi bo'yicha
 * faqat shu pozitsiya reytingini oshiruvchi statistikalarni navbatma-navbat oshiradi.
 */
function progressStatsByBonus({ baseStats, position, bonus = 0, height = 178, weakFootAccuracy = 2 }) {
  const b = Math.max(0, Math.floor(Number(bonus) || 0));
  const out = { ...baseStats };
  if (b <= 0) return out;

  const pos = canon(position);
  if (POSITION_COLUMN[pos] === undefined) return out;

  const baseOvr = computeOverallRating({ position: pos, height, weakFootAccuracy, stats: out });
  const targetOvr = baseOvr + b;
  const sliders = defaultSliders();

  // Safety guard: max 250 qadam (barcha sliderlar to'lganicha)
  for (let step = 0; step < 250; step++) {
    const curStats = applyProgression(out, sliders);
    const curOvr = computeOverallRating({ position: pos, height, weakFootAccuracy, stats: curStats });
    if (curOvr >= targetOvr) return curStats;

    const curDec = computeOverallRatingDecimal({ position: pos, height, weakFootAccuracy, stats: curStats });
    let bestKey = null;
    let bestGain = -Infinity;

    for (const g of PROGRESSION_SLIDERS) {
      const lvl = sliders[g.key];
      if (lvl >= MAX_SLIDER_VALUE) continue;
      const nextLvl = lvl + 1;
      const cost = stepCost(nextLvl);
      const nextStats = applyProgression(out, { ...sliders, [g.key]: nextLvl });
      const nextDec = computeOverallRatingDecimal({ position: pos, height, weakFootAccuracy, stats: nextStats });
      const gain = (nextDec - curDec) / cost;
      if (gain > bestGain) {
        bestGain = gain;
        bestKey = g.key;
      }
    }
    if (bestKey === null || bestGain <= 0) break;
    sliders[bestKey] += 1;
  }

  return applyProgression(out, sliders);
}

function familiarityFor(player, targetPos) {
  const pCanon = canon(player?.position);
  const tCanon = canon(targetPos);
  if (pCanon === tCanon) return 'primary';
  const list = Array.isArray(player?.additionalPositions) ? player.additionalPositions : [];
  const found = list.find((ap) => canon(ap.position) === tCanon);
  if (!found) return 'none';
  return Number(found.familiarity) === 2 ? 'high' : 'low';
}

function computePositionRatings(player, bonus = 0) {
  const baseRating = Number(player?.rating) || 70;
  const height = Number(player?.height) || 178;
  const wfa = Number(player?.weakFootAccuracy) || 2;
  const primary = canon(player?.position || 'CMF');
  const full = hasFullStats(player?.stats);

  let boostedStats;
  let offset = 0;
  if (full) {
    const rawBaseOvr = computeOverallRating({ position: primary, height, weakFootAccuracy: wfa, stats: player.stats });
    offset = baseRating - rawBaseOvr;
    boostedStats = progressStatsByBonus({ baseStats: player.stats, position: primary, bonus, height, weakFootAccuracy: wfa });
  } else {
    boostedStats = normalizeStatsForCalc(player?.stats, baseRating);
  }

  const ratings = {};
  for (const pos of Object.keys(POSITION_COLUMN)) {
    if (pos === primary) {
      ratings[pos] = clamp(baseRating + bonus, 1, 120);
    } else if (full) {
      const raw = computeOverallRating({ position: pos, height, weakFootAccuracy: wfa, stats: boostedStats });
      ratings[pos] = clamp(raw + offset, 1, 120);
    } else {
      ratings[pos] = clamp(baseRating + bonus, 1, 120);
    }
  }
  return ratings;
}

function mergePlayerExtraPositions(player, extraPositions) {
  if (!player) return player;
  const extras = Array.isArray(extraPositions) ? extraPositions : [];
  if (!extras.length) return player;
  const map = new Map();
  (Array.isArray(player.additionalPositions) ? player.additionalPositions : []).forEach((a) => {
    const pos = canon(a?.position || a);
    if (pos) map.set(pos, { position: pos, familiarity: Number(a?.familiarity) === 1 ? 1 : 2 });
  });
  extras.forEach((e) => {
    const pos = canon(e?.position || e);
    if (!pos) return;
    const prev = map.get(pos);
    const fam = Number(e?.familiarity) === 1 ? 1 : 2;
    map.set(pos, { position: pos, familiarity: prev ? Math.max(prev.familiarity, fam) : fam });
  });
  return { ...player, additionalPositions: [...map.values()] };
}

module.exports = {
  POSITION_COLUMN,
  WEIGHTS,
  PROGRESSION_SLIDERS,
  STAT_KEYS_LIST,
  canon,
  hasFullStats,
  normalizeStatsForCalc,
  computeOverallRating,
  computeOverallRatingDecimal,
  applyProgression,
  computeMaxSliders,
  computeMaxOverall,
  progressStatsByBonus,
  familiarityFor,
  computePositionRatings,
  mergePlayerExtraPositions,
};
