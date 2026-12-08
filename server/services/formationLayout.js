// Formatsiya bo'yicha o'rinlar joylashuvi (frontend club.js bilan bir xil mantiq).
// Slot 0 — darvozabon, keyin orqadan oldinga.
const { POSITIONS, ROLE: POSITION_ROLE } = require('../utils/positions');
const { AppError } = require('../errors');
const FORMATION_KEY_RE = /^[2-5](-[1-5]){2,3}$/;
const OUTFIELD_POSITIONS = new Set(POSITIONS.filter((p) => p !== 'GK'));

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

function defaultPositionCodes(formation) {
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

function positionCodes(formation, customSlots = null) {
  if (Array.isArray(customSlots) && customSlots.length === 11) {
    return customSlots.map((c) => canonicalPos(c));
  }
  return defaultPositionCodes(formation);
}

function validateFormationSlots(key, slots) {
  if (!FORMATION_KEY_RE.test(String(key || ''))) {
    throw new AppError(400, "Sxema noto'g'ri (masalan: 4-3-3 yoki 4-2-3-1)");
  }
  const outfield = String(key).split('-').map(Number).reduce((a, b) => a + b, 0);
  if (outfield !== 10) {
    throw new AppError(400, "Sxema jami 10 ta maydon o'yinchisidan iborat bo'lishi kerak");
  }
  if (!slots || (Array.isArray(slots) && slots.length === 0)) {
    return defaultPositionCodes(key);
  }
  if (!Array.isArray(slots) || slots.length !== 11) {
    throw new AppError(400, "Taktika o'rinlari ro'yxati 11 ta bo'lishi kerak");
  }
  const normalized = slots.map((s) => canonicalPos(s));
  if (normalized[0] !== 'GK') {
    throw new AppError(400, "1-o'rin doim darvozabon (GK) bo'lishi kerak");
  }
  for (let i = 1; i < 11; i++) {
    if (!OUTFIELD_POSITIONS.has(normalized[i])) {
      throw new AppError(400, `${i + 1}-o'rin uchun noto'g'ri pozitsiya: ${slots[i]}`);
    }
  }
  return normalized;
}

function slotsFor(formation, customSlots = null) {
  const rows = String(formation || '4-3-3').split('-').map(Number);
  const codes = positionCodes(formation, customSlots);
  const slots = [{ role: 'GK', code: codes[0] || 'GK', x: 50, y: 90 }];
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
function positionPenalty(position, formation, slot, customSlots = null, additionalPositions = []) {
  const s = slotsFor(formation, customSlots)[slot];
  if (!s) return 0;
  const pCanon = canonicalPos(position);
  const sCanon = canonicalPos(s.code);
  const slotGroup = POSITION_ROLE[sCanon] || s.role;
  const playerIsGk = pCanon === 'GK';
  const slotIsGk = slotGroup === 'GK';
  if (pCanon === sCanon) return 0;
  if (Array.isArray(additionalPositions) && additionalPositions.some((a) => canonicalPos(a?.position || a) === sCanon)) {
    return 0;
  }
  if (playerIsGk !== slotIsGk) return GK_MISMATCH_PENALTY;
  if ((POSITION_ROLE[pCanon] || POSITION_ROLE[position]) === slotGroup) return SAME_GROUP_PENALTY;
  return CROSS_GROUP_PENALTY;
}

function isOutOfPosition(position, formation, slot, customSlots = null, additionalPositions = []) {
  return positionPenalty(position, formation, slot, customSlots, additionalPositions) > 0;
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
  defaultPositionCodes,
  validateFormationSlots,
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
