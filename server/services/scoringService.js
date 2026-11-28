// Match kuchini hisoblash: sof funksiyalar (DB'ga bog'liq emas), shuning uchun tekshirish oson.
// TOTAL = Formation + Player + GameStyle + Compatibility + Manager

// O'yinchining tanlangan Game Style bo'yicha moslik bonusi
function playerCompat(player, styleId) {
  if (!styleId) return 0;
  const hit = (player.compat || []).find((c) => String(c.style) === String(styleId));
  return hit ? hit.bonus || 0 : 0;
}

function sideBreakdown({ formation, players, style, manager }) {
  const formationPoints = formation?.points || 0;
  const playerPoints = players.reduce((sum, p) => sum + (p.points || 0), 0);
  const gameStylePoints = style?.rating || 0;
  const compatBonus = style ? players.reduce((sum, p) => sum + playerCompat(p, style._id), 0) : 0;

  let managerPoints = 0;
  if (manager) {
    const styleBonus = style
      ? ((manager.styleBonuses || []).find((b) => String(b.style) === String(style._id))?.bonus || 0)
      : 0;
    managerPoints = (manager.power || 0) + styleBonus + (manager.specialBonus || 0);
  }

  const total = formationPoints + playerPoints + gameStylePoints + compatBonus + managerPoints;
  return { formationPoints, playerPoints, gameStylePoints, compatBonus, managerPoints, total };
}

// 'a' — birinchi tomon g'olib, 'b' — ikkinchi tomon, 'draw' — durang
function decideOutcome(totalA, totalB) {
  if (totalA === totalB) return 'draw';
  return totalA > totalB ? 'a' : 'b';
}

module.exports = { sideBreakdown, decideOutcome, playerCompat };
