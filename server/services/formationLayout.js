// Formatsiya bo'yicha o'rinlar joylashuvi (frontend club.js bilan bir xil mantiq).
// Slot 0 — darvozabon, keyin orqadan oldinga.
function slotsFor(formation) {
  const rows = formation.split('-').map(Number);
  const slots = [{ role: 'GK', x: 50, y: 90 }];
  rows.forEach((count, r) => {
    const y = 70 - (r * (70 - 18)) / (rows.length - 1);
    for (let i = 0; i < count; i++) slots.push({ x: (100 * (i + 1)) / (count + 1), y });
  });
  return slots;
}

/**
 * Penalti tartibi: tanlangan o'rinlar bo'yicha. Oldinga (kichik y) qarab, chapdan o'ngga;
 * darvozabon (slot 0) ENG OXIRIDA.
 * slots — tarkibdagi o'yinchilarning o'rin raqamlari. Qaytadi: slots indekslari tartibda.
 */
function penaltyOrder(formation, slots) {
  const layout = slotsFor(formation);
  const gkIdx = slots.indexOf(0);
  const idx = slots.map((_, i) => i).filter((i) => i !== gkIdx);
  idx.sort((a, b) => (layout[slots[a]].y - layout[slots[b]].y) || (layout[slots[a]].x - layout[slots[b]].x));
  return [...idx, gkIdx];
}

module.exports = { slotsFor, penaltyOrder };
