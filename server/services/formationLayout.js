// Formatsiya bo'yicha o'rinlar joylashuvi (frontend club.js bilan bir xil mantiq).
// index 0 — darvozabon, keyin orqadan oldinga.
function slotsFor(formation) {
  const rows = formation.split('-').map(Number);
  const slots = [{ role: 'GK', x: 50, y: 90 }];
  rows.forEach((count, r) => {
    const y = 70 - (r * (70 - 18)) / (rows.length - 1);
    for (let i = 0; i < count; i++) slots.push({ x: (100 * (i + 1)) / (count + 1), y });
  });
  return slots;
}

// Penalti tartibi: oldinga (kichik y) qarab, chapdan o'ngga; darvozabon ENG OXIRIDA.
// Qaytadi: lineup indekslari tartibda.
function penaltyOrder(formation, lineupLength) {
  const layout = slotsFor(formation);
  const idx = [];
  for (let i = 1; i < lineupLength; i++) idx.push(i);
  idx.sort((a, b) => (layout[a].y - layout[b].y) || (layout[a].x - layout[b].x));
  return [...idx, 0];
}

module.exports = { slotsFor, penaltyOrder };
