// Futbolchi pozitsiyalari. Yangi o'yinchi faqat POSITIONS dan tanlanadi.
// LEGACY_POSITIONS — eski o'yinchilar saqlanib qolishi uchun (ularni tahrirlaganda ham xato bermaydi).
const POSITIONS = ['CF', 'SS', 'LWF', 'RWF', 'AMF', 'LMF', 'RMF', 'CMF', 'DMF', 'LB', 'RB', 'CB', 'GK'];
const LEGACY_POSITIONS = ['LCB', 'RCB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LW', 'RW', 'ST'];

// Pozitsiya → maydon roli (DEF/MID/FWD/GK). Frontend (club.js, mini-match.js) bilan bir xil bo'lishi kerak.
const ROLE = {
  GK: 'GK',
  CB: 'DEF', LB: 'DEF', RB: 'DEF',
  DMF: 'MID', CMF: 'MID', AMF: 'MID', LMF: 'MID', RMF: 'MID',
  CF: 'FWD', SS: 'FWD', LWF: 'FWD', RWF: 'FWD',
  // eski kodlar
  LCB: 'DEF', RCB: 'DEF', LWB: 'DEF', RWB: 'DEF',
  CDM: 'MID', CM: 'MID', CAM: 'MID',
  LW: 'FWD', RW: 'FWD', ST: 'FWD',
};

const roleOfPos = (pos) => ROLE[pos] || 'MID';

module.exports = { POSITIONS, LEGACY_POSITIONS, ENUM: [...POSITIONS, ...LEGACY_POSITIONS], ROLE, roleOfPos };
