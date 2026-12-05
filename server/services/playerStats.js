// Kuchaytirish (ratingBonus), kayfiyat (mood) va pozitsiya jarimasi (penalty) statistikaga ta'siri:
// - ratingBonus + mood: o'yinchining pozitsiya guruhiga mos statistikalarga ta'sir qiladi (1..99).
// - penalty (-2, -5, -10): o'yinchining ENG KUCHLI 5 ta statistikasidan ayriladi (kamida 1).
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

// player: { position, rating, stats }, bonus: ratingBonus, penalty: pozitsiya jarimasi (0, 2, 5, 10)
function effectiveStats(player, bonus = 0, penalty = 0) {
  const base = player?.stats || {};
  const out = { ...base };
  const role = roleOf(player?.position);
  const keys = GROUP_STATS[role] || GROUP_STATS.MID;
  const fallbackRating = Number(player?.rating) || 70;
  const mDelta = moodDelta(player?.mood);
  const groupDelta = (Number(bonus) || 0) + mDelta;

  if (groupDelta !== 0) {
    for (const k of keys) {
      const b = Number.isFinite(out[k]) ? out[k] : fallbackRating;
      out[k] = Math.max(STAT_MIN, Math.min(STAT_CAP, b + groupDelta));
    }
  }

  const pen = Math.max(0, Number(penalty) || 0);
  if (pen > 0) {
    // Agar o'yinchida 5 tadan kam stat to'ldirilgan bo'lsa, guruh statlari bilan to'ldirib olamiz
    let numericKeys = Object.keys(out).filter((k) => Number.isFinite(out[k]));
    if (numericKeys.length < 5) {
      for (const k of keys) {
        if (!Number.isFinite(out[k])) out[k] = Math.max(STAT_MIN, Math.min(STAT_CAP, fallbackRating + groupDelta));
      }
      numericKeys = Object.keys(out).filter((k) => Number.isFinite(out[k]));
    }
    // Eng kuchli 5 ta statni tanlash (qiymati bo'yicha kamayish tartibida)
    const top5 = numericKeys
      .sort((a, b) => (out[b] - out[a]) || a.localeCompare(b))
      .slice(0, 5);
    for (const k of top5) {
      out[k] = Math.max(STAT_MIN, out[k] - pen);
    }
  }

  return out;
}

module.exports = { effectiveStats, roleOf, GROUP_STATS, STAT_CAP, MOOD_BONUS, moodDelta };
