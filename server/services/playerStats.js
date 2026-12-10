// Kuchaytirish (ratingBonus), kayfiyat (mood), qo'shimcha pozitsiyalar va murabbiy bonusi ta'siri:
// - 26 ta stat to'liq bo'lsa: ratingBonus eFHUB progression qoidasi bo'yicha OVRni oshiruvchi statlarga taqsimlanadi.
// - Har bir pozitsiyada o'sha pozitsiya uchun eFHUB reytingi (computePositionRatings) olinadi; -2/-5/-10 minuslar yo'q.
const STAT_CAP = 99;
const STAT_MIN = 1;
const MOOD_BONUS = { Great: 2, Good: 1, Normal: 0, Poor: -1, Terrible: -2 };
const moodDelta = (mood) => MOOD_BONUS[mood] || 0;

const GROUP_STATS = {
  GK: ['gkAwareness', 'gkCatching', 'gkParrying', 'gkReflexes', 'gkReach'],
  DEF: ['tackling', 'defAwareness', 'defEngage', 'physicalContact', 'jumping'],
  MID: ['lowPass', 'loftedPass', 'tightPossession', 'ballControl', 'stamina'],
  FWD: ['finishing', 'dribbling', 'speed', 'acceleration', 'ballControl', 'attAwareness'],
};

const { roleOfPos: roleOf } = require('../utils/positions');
const {
  canon,
  hasFullStats,
  progressStatsByBonus,
  computePositionRatings,
  familiarityFor,
} = require('../utils/efhubEngine');

// player: { position, rating, stats, height, weakFootAccuracy }, bonus: ratingBonus, penalty: pozitsiya jarimasi, managerBoost: murabbiy +1/+2/+3
function effectiveStats(player, bonus = 0, penalty = 0, managerBoost = 0) {
  const base = player?.stats || {};
  const bNum = Number(bonus) || 0;
  const mgr = Math.max(0, Number(managerBoost) || 0);
  const mDelta = moodDelta(player?.mood);
  const role = roleOf(player?.position);
  const keys = GROUP_STATS[role] || GROUP_STATS.MID;
  const fallbackRating = Number(player?.rating) || 70;
  const full = hasFullStats(base);

  let out;
  if (full) {
    out = bNum > 0
      ? progressStatsByBonus({
          baseStats: base,
          position: player?.position,
          bonus: bNum,
          height: player?.height,
          weakFootAccuracy: player?.weakFootAccuracy,
        })
      : { ...base };
    if (mDelta !== 0) {
      for (const k of keys) {
        const cur = Number.isFinite(out[k]) ? out[k] : fallbackRating;
        out[k] = Math.max(STAT_MIN, Math.min(STAT_CAP, cur + mDelta));
      }
    }
  } else {
    out = { ...base };
    const groupDelta = bNum + mDelta;
    if (groupDelta !== 0) {
      for (const k of keys) {
        const b = Number.isFinite(out[k]) ? out[k] : fallbackRating;
        out[k] = Math.max(STAT_MIN, Math.min(STAT_CAP, b + groupDelta));
      }
    }
  }

  const pen = Math.max(0, Number(penalty) || 0);
  if (pen > 0) {
    let numericKeys = Object.keys(out).filter((k) => Number.isFinite(out[k]));
    if (numericKeys.length < 5) {
      const fillDelta = full ? mDelta : (bNum + mDelta);
      for (const k of keys) {
        if (!Number.isFinite(out[k])) out[k] = Math.max(STAT_MIN, Math.min(STAT_CAP, fallbackRating + fillDelta));
      }
      numericKeys = Object.keys(out).filter((k) => Number.isFinite(out[k]));
    }
    const top5 = numericKeys
      .sort((a, b) => (out[b] - out[a]) || a.localeCompare(b))
      .slice(0, 5);
    for (const k of top5) {
      out[k] = Math.max(STAT_MIN, out[k] - pen);
    }
  }

  // Murabbiy bonusi (+1/+2/+3): maksimal stat chegarasidan ham yuqoriga oshiradi
  if (mgr > 0) {
    for (const k of keys) {
      const cur = Number.isFinite(out[k]) ? out[k] : fallbackRating;
      out[k] = Math.max(STAT_MIN, cur + mgr);
    }
  }

  return out;
}

// Slot pozitsiyasi uchun o'yinchining haqiqiy eFHUB reytingini hisoblaydi (+ kayfiyat va murabbiy bonusi, -2/-5/-10 jarimasiz)
function resolveSlotRating(player, targetPos, bonus = 0, _penalty = 0, managerBoost = 0) {
  const bNum = Number(bonus) || 0;
  const mgr = Math.max(0, Number(managerBoost) || 0);
  const mDelta = moodDelta(player?.mood);
  const key = targetPos ? canon(targetPos) : canon(player?.position || 'CMF');
  const posRatings = computePositionRatings(player, bNum);
  const posOvr = posRatings[key] ?? ((Number(player?.rating) || 70) + bNum);
  return Math.max(30, posOvr + mDelta + mgr);
}

module.exports = {
  effectiveStats,
  resolveSlotRating,
  computePositionRatings,
  familiarityFor,
  roleOf,
  GROUP_STATS,
  STAT_CAP,
  MOOD_BONUS,
  moodDelta,
};
