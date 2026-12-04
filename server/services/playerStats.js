// Kuchaytirish (ratingBonus) statistikaga ta'siri: pozitsiya guruhiga mos statistikalarga +bonus, 99 dan oshmaydi.
// Asos: o'yinchining bazaviy statistikasi (bo'lmasa — bazaviy reyting). Bonus har bir mos statistikaga teng qo'shiladi.
const STAT_CAP = 99;

const GROUP_STATS = {
  GK: ['gkAwareness', 'gkCatching', 'gkParrying', 'gkReflexes', 'gkReach'],
  DEF: ['tackling', 'defAwareness', 'defEngage', 'physicalContact'],
  MID: ['lowPass', 'loftedPass', 'tightPossession', 'ballControl', 'stamina'],
  FWD: ['finishing', 'dribbling', 'speed', 'acceleration', 'ballControl', 'attAwareness'],
};

function roleOf(pos) {
  if (pos === 'GK') return 'GK';
  if (/^(CB|LCB|RCB|LB|RB|LWB|RWB)$/.test(pos)) return 'DEF';
  if (/^(ST|CF|SS|LW|RW|LWF|RWF)$/.test(pos)) return 'FWD';
  return 'MID';
}

// player: { position, rating, stats }, bonus: ratingBonus
function effectiveStats(player, bonus = 0) {
  const base = player?.stats || {};
  const out = { ...base };
  const keys = GROUP_STATS[roleOf(player?.position)] || GROUP_STATS.MID;
  if (!bonus) return out;
  for (const k of keys) {
    const b = Number.isFinite(base[k]) ? base[k] : player.rating;
    out[k] = Math.min(STAT_CAP, b + bonus);
  }
  return out;
}

module.exports = { effectiveStats, roleOf, GROUP_STATS, STAT_CAP };
