// Formatsiya bo'yicha o'rinlar joylashuvi (frontend club.js bilan bir xil mantiq).
// Slot 0 — darvozabon, keyin orqadan oldinga.
const { ROLE: POSITION_ROLE } = require('../utils/positions');

const SAME_GROUP_PENALTY = 2;  // bir chiziq ichida boshqa pozitsiya (masalan RMF -> CMF)
const CROSS_GROUP_PENALTY = 5; // boshqa chiziqqa o'tsa (masalan RMF -> CF yoki CB)
const GK_MISMATCH_PENALTY = 10; // darvozabon o'rniga maydon o'yinchisi yoki aksincha

// Eski va yangi pozitsiya kodlarini yagona kanonik nomga keltirish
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

function canonicalPos(pos) {
  const key = String(pos || '').trim().toUpperCase();
  return CANONICAL_POS[key] || key;
}

function positionCodes(formation) {
  const rows = String(formation || '4-3-3').split('-').map(Number);
  const codes = ['GK'];
  rows.forEach((n, r) => {
    const first = r === 0;
    const last = r === rows.length - 1;
    const isFourRow = rows.length >= 4;
    for (let i = 0; i < n; i++) {
      let c;
      if (first) {
        c = n === 1 ? 'CB' : i === 0 ? 'LB' : i === n - 1 ? 'RB' : 'CB';
      } else if (last) {
        c = n <= 2 ? 'CF' : i === 0 ? 'LWF' : i === n - 1 ? 'RWF' : 'CF';
      } else if (isFourRow && r === 1) {
        c = n <= 2 ? 'DMF' : i === 0 ? 'LMF' : i === n - 1 ? 'RMF' : 'DMF';
      } else if (isFourRow && r === rows.length - 2) {
        c = n === 1 ? 'AMF' : n === 2 ? 'AMF' : i === 0 ? 'LMF' : i === n - 1 ? 'RMF' : 'AMF';
      } else {
        c = n === 1 ? 'DMF' : n === 2 ? 'CMF' : i === 0 ? 'LMF' : i === n - 1 ? 'RMF' : 'CMF';
      }
      codes.push(c);
    }
  });
  return codes;
}

function slotsFor(formation) {
  const rows = String(formation || '4-3-3').split('-').map(Number);
  const codes = positionCodes(formation);
  const slots = [{ role: 'GK', code: 'GK', x: 50, y: 90 }];
  let idx = 1;
  rows.forEach((count, r) => {
    const role = r === 0 ? 'DEF' : r === rows.length - 1 ? 'FWD' : 'MID';
    const y = 70 - (r * (70 - 18)) / (rows.length - 1);
    for (let i = 0; i < count; i++) {
      slots.push({ role, code: codes[idx++] || role, x: (100 * (i + 1)) / (count + 1), y });
    }
  });
  return slots;
}

/**
 * Match reytingi va kuchli 5 statdan ayriladigan jarima:
 *  - Darvozabon bilan bog'liq mos kelmaslik (GK <-> maydon): −10
 *  - Aynan o'z pozitsiyasida (masalan RMF -> RMF): 0
 *  - Bir chiziq ichida boshqa pozitsiya (masalan RMF -> CMF/LMF/DMF/AMF): −2
 *  - Boshqa chiziqqa o'tsa (masalan MID <-> FWD/DEF): −5
 */
function positionPenalty(position, formation, slot) {
  const s = slotsFor(formation)[slot];
  if (!s) return 0;
  const pCanon = canonicalPos(position);
  const sCanon = canonicalPos(s.code);
  const playerIsGk = pCanon === 'GK';
  const slotIsGk = s.role === 'GK';
  if (playerIsGk !== slotIsGk) return GK_MISMATCH_PENALTY;
  if (pCanon === sCanon) return 0;
  if ((POSITION_ROLE[pCanon] || POSITION_ROLE[position]) === s.role) return SAME_GROUP_PENALTY;
  return CROSS_GROUP_PENALTY;
}

function isOutOfPosition(position, formation, slot) {
  return positionPenalty(position, formation, slot) > 0;
}

/**
 * Penalti tartibi: tanlangan o'rinlar bo'yicha. Oldinga (kichik y) qarab, chapdan o'ngga;
 * darvozabon (slot 0) ENG OXIRIDA.
 */
function penaltyOrder(formation, slots) {
  const layout = slotsFor(formation);
  const gkIdx = slots.indexOf(0);
  const idx = slots.map((_, i) => i).filter((i) => i !== gkIdx);
  idx.sort((a, b) => (layout[slots[a]].y - layout[slots[b]].y) || (layout[slots[a]].x - layout[slots[b]].x));
  return [...idx, gkIdx];
}

module.exports = {
  slotsFor,
  positionCodes,
  canonicalPos,
  penaltyOrder,
  isOutOfPosition,
  positionPenalty,
  POSITION_ROLE,
  SAME_GROUP_PENALTY,
  CROSS_GROUP_PENALTY,
  GK_MISMATCH_PENALTY,
  OUT_OF_POSITION_PENALTY: SAME_GROUP_PENALTY,
};
