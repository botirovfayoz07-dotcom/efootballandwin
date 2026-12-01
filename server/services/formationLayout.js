// Formatsiya bo'yicha o'rinlar joylashuvi (frontend club.js bilan bir xil mantiq).
// Slot 0 — darvozabon, keyin orqadan oldinga.

// Futbolchi pozitsiyasi → maydon roli (DEF/MID/FWD). Pozitsiya o'rin roliga mos kelmasa, match reytingi −2.
const POSITION_ROLE = {
  GK: 'GK',
  CB: 'DEF', LCB: 'DEF', RCB: 'DEF', LB: 'DEF', RB: 'DEF', LWB: 'DEF', RWB: 'DEF',
  CDM: 'MID', CM: 'MID', CAM: 'MID', AMF: 'MID', LMF: 'MID', RMF: 'MID',
  LW: 'FWD', RW: 'FWD', LWF: 'FWD', RWF: 'FWD', SS: 'FWD', ST: 'FWD', CF: 'FWD',
};
const OUT_OF_POSITION_PENALTY = 2; // oddiy pozitsiya mos kelmasa
const GK_MISMATCH_PENALTY = 10; // darvozabon o'rniga boshqa o'yinchi yoki GK boshqa o'ringa qo'yilsa

function slotsFor(formation) {
  const rows = formation.split('-').map(Number);
  const slots = [{ role: 'GK', x: 50, y: 90 }];
  rows.forEach((count, r) => {
    const role = r === 0 ? 'DEF' : r === rows.length - 1 ? 'FWD' : 'MID';
    const y = 70 - (r * (70 - 18)) / (rows.length - 1);
    for (let i = 0; i < count; i++) slots.push({ role, x: (100 * (i + 1)) / (count + 1), y });
  });
  return slots;
}

// Futbolchi shu o'rinda pozitsiyasiga mos emasmi
function isOutOfPosition(position, formation, slot) {
  const s = slotsFor(formation)[slot];
  if (!s) return false;
  return POSITION_ROLE[position] !== s.role;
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

/**
 * Match reytingidan ayriladigan jarima:
 *  - GK o'rnida GK bo'lmagan o'yinchi, yoki GK bo'lmagan o'rinda GK bo'lsa: −10
 *  - boshqa pozitsiya mos kelmasa (roli boshqa): −2
 *  - mos bo'lsa: 0
 */
function positionPenalty(position, formation, slot) {
  const s = slotsFor(formation)[slot];
  if (!s) return 0;
  const playerIsGk = position === 'GK';
  const slotIsGk = s.role === 'GK';
  if (playerIsGk !== slotIsGk) return GK_MISMATCH_PENALTY;
  if (POSITION_ROLE[position] !== s.role) return OUT_OF_POSITION_PENALTY;
  return 0;
}

module.exports = {
  slotsFor, penaltyOrder, isOutOfPosition, positionPenalty, POSITION_ROLE,
  OUT_OF_POSITION_PENALTY, GK_MISMATCH_PENALTY,
};
