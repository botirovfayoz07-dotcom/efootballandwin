// 90 daqiqalik deterministik futbol match simulyatori (pure funksiyalar, baza yo'q).
// Bir xil tarkib, bir xil seed va bir xil zamena rejasi uchun natija 100% deterministik.

const { roleOfPos } = require('../utils/positions');
const { AppError } = require('../errors');

const MIN_DURATION_MINUTES = 3;
const MAX_DURATION_MINUTES = 10;
const DEFAULT_DURATION_MINUTES = 5;

// Markazlashtirilgan match simulyatsiyasi sozlamalari (voqealar balansi va ehtimolliklar)
const SIM_CONFIG = {
  dangerousAttackBaseProb: 0.14,  // xavfli hujum (zarba/gol/burchak manbai)
  attackBaseProb: 0.22,           // oddiy hujum (xilma-xil o'yin oqimi)
  foulBaseProb: 0.065,            // foul va jarima zarbasi (cooldown bilan cheklangan)
  offsideBaseProb: 0.038,         // ofsayd
  throwInBaseProb: 0.078,         // aut
  foulCooldownMinutes: 4,         // ketma-ket jarima zarbalarini oldini olish (min daqiqa oralig'i)
  maxFoulsPerMatch: 10,           // bitta o'yindagi maksimal foul chegarasi
  shotFromDangerProb: 0.74,       // xavfli hujumdan zarba chiqishi
  cornerFromDangerProb: 0.16,     // xavfli hujumdan burchak to'pi
  shotFromAttackProb: 0.17,       // oddiy hujumda nazorat ustun, kamroq tasodifiy zarba
  cornerFromAttackProb: 0.14,     // oddiy hujumdan burchak to'pi
  onTargetBaseProb: 0.48,         // darvozaga aniq zarba asosiy ehtimoli
  goalBaseProb: 0.28,             // aniq zarbadan gol bo'lish asosiy ehtimoli
  cornerAfterSaveProb: 0.36,      // seyvdan keyin burchak to'pi
  cornerAfterMissProb: 0.14,      // noaniq zarbadan keyin burchak to'pi
  shotFromCornerProb: 0.34,       // burchak to'pidan bosh / zarba chiqishi
  shotFromFreeKickProb: 0.38,     // jarima zarbasidan to'g'ridan-to'g'ri zarba
  penaltyInMatchProb: 0.14,       // jarima maydonchasi ichidagi foul -> penalti
  tackleBreakProb: 0.36,          // oddiy hujumda himoyachi to'pni olib qo'yishi
  yellowCardBaseProb: 0.28,       // foul uchun sariq kartochka
  directRedBaseProb: 0.012,       // to'g'ridan-to'g'ri qizil kartochka
  assistProb: 0.82,               // golda assistent qayd etilishi
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function statVal(p, k) {
  return p.stats && Number.isFinite(p.stats[k]) ? p.stats[k] : (Number(p.rating) || 70);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Har bir futbol daqiqasi (1..90) uchun alohida deterministik RNG oqimi.
// Shunda o'yin davomida zamena qilinganda ham oldingi daqiqalar o'zgarmaydi va qayta hisoblash bir xil natija beradi.
function minuteRng(seed, minute) {
  let h = ((Number(seed) || 1) ^ Math.imul(minute + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return mulberry32(((h ^ (h >>> 16)) >>> 0) || 1);
}

function defaultSettings(s = {}) {
  const rawDur = s.durationMinutes !== undefined ? s.durationMinutes : s.matchMinutes;
  const durNum = Math.floor(Number(rawDur));
  const durationMinutes =
    Number.isFinite(durNum) && durNum >= MIN_DURATION_MINUTES && durNum <= MAX_DURATION_MINUTES
      ? durNum
      : DEFAULT_DURATION_MINUTES;

  const subsNum = Math.floor(Number(s.maxSubs));
  const maxSubs = Number.isFinite(subsNum) ? clamp(subsNum, 0, 11) : 3;

  return {
    durationMinutes,
    maxSubs,
    rewardWinCoins: clamp(Math.floor(Number(s.rewardWinCoins) || 0), 0, 1000000),
    rewardWinGold: clamp(Math.floor(Number(s.rewardWinGold) || 0), 0, 100000),
  };
}

function validateSettings(body = {}) {
  const dur = Number(body.durationMinutes);
  if (!Number.isFinite(dur) || !Number.isInteger(dur) || dur < MIN_DURATION_MINUTES || dur > MAX_DURATION_MINUTES) {
    throw new AppError(400, `Match davomiyligi ${MIN_DURATION_MINUTES} dan ${MAX_DURATION_MINUTES} daqiqagacha butun son bo'lishi kerak`);
  }
  const maxSubs = Number(body.maxSubs ?? 3);
  if (!Number.isFinite(maxSubs) || !Number.isInteger(maxSubs) || maxSubs < 0 || maxSubs > 11) {
    throw new AppError(400, "Zamena soni 0 dan 11 gacha butun son bo'lishi kerak");
  }
  const rewardWinCoins = Number(body.rewardWinCoins ?? 0);
  if (!Number.isFinite(rewardWinCoins) || rewardWinCoins < 0 || rewardWinCoins > 1000000) {
    throw new AppError(400, "G'alaba uchun coin 0–1 000 000 oralig'ida bo'lsin");
  }
  const rewardWinGold = Number(body.rewardWinGold ?? 0);
  if (!Number.isFinite(rewardWinGold) || rewardWinGold < 0 || rewardWinGold > 100000) {
    throw new AppError(400, "G'alaba uchun gold 0–100 000 oralig'ida bo'lsin");
  }
  return {
    durationMinutes: dur,
    maxSubs,
    rewardWinCoins: Math.floor(rewardWinCoins),
    rewardWinGold: Math.floor(rewardWinGold),
  };
}

// 90 futbol daqiqasi tanlangan real vaqtga mutanosib taqsimlanadi; tanaffus umumiy davomiylik ichiga kiradi (10%).
function computeTiming(durationMinutes, startedAt = new Date()) {
  const dur = clamp(Math.floor(Number(durationMinutes) || DEFAULT_DURATION_MINUTES), 1, 15);
  const totalMs = dur * 60 * 1000;
  const halfPlayMs = Math.round((totalMs * 0.9) / 2);
  const halftimeMs = totalMs - 2 * halfPlayMs;
  const startMs = new Date(startedAt).getTime();
  return {
    startedAt: new Date(startMs),
    halfPlayMs,
    halftimeMs,
    totalMs,
    endsAt: new Date(startMs + totalMs),
  };
}

function playerProfile(p) {
  const role = roleOfPos(p.position);
  const isNaturalGk = p.position === 'GK';
  const rating = clamp(Number(p.rating) || 70, 30, 120);
  const attBase = avg([
    statVal(p, 'finishing'),
    statVal(p, 'attAwareness'),
    statVal(p, 'dribbling'),
    statVal(p, 'speed'),
    statVal(p, 'acceleration'),
    statVal(p, 'kickingPower'),
    statVal(p, 'heading'),
    statVal(p, 'ballControl'),
    rating,
  ]);
  const midBase = avg([
    statVal(p, 'lowPass'),
    statVal(p, 'loftedPass'),
    statVal(p, 'tightPossession'),
    statVal(p, 'ballControl'),
    statVal(p, 'stamina'),
    rating,
  ]);
  const defBase = avg([
    statVal(p, 'tackling'),
    statVal(p, 'defAwareness'),
    statVal(p, 'defEngage'),
    statVal(p, 'physicalContact'),
    statVal(p, 'aggression'),
    statVal(p, 'jumping'),
    rating,
  ]);
  const gkRaw = avg([
    statVal(p, 'gkReflexes'),
    statVal(p, 'gkCatching'),
    statVal(p, 'gkParrying'),
    statVal(p, 'gkReach'),
    statVal(p, 'gkAwareness'),
    rating,
  ]);
  const gkBase = isNaturalGk ? gkRaw : Math.max(35, gkRaw * 0.72);
  const stamina = clamp(statVal(p, 'stamina'), 35, 99);
  return {
    id: String(p.id),
    catalogPlayerId: p.catalogPlayerId ? String(p.catalogPlayerId) : '',
    photoUrl: p.photoUrl || '',
    name: p.name || 'Futbolchi',
    position: p.position || 'CM',
    role,
    rating,
    finishing: statVal(p, 'finishing'),
    heading: statVal(p, 'heading'),
    kickingPower: statVal(p, 'kickingPower'),
    dribbling: statVal(p, 'dribbling'),
    passing: avg([statVal(p, 'lowPass'), statVal(p, 'loftedPass'), statVal(p, 'ballControl')]),
    aggression: statVal(p, 'aggression'),
    tackling: statVal(p, 'tackling'),
    att: attBase,
    mid: midBase,
    def: defBase,
    gk: gkBase,
    drain: 0.28 + ((99 - stamina) / 99) * 0.34,
  };
}

const STARTER_JERSEYS = [1, 2, 4, 5, 3, 6, 8, 10, 7, 11, 9];

function buildTeamState(team, index) {
  const all = (team.players || []).map(playerProfile);
  const byId = new Map(all.map((p) => [p.id, p]));
  const startIds = (team.starters && team.starters.length ? team.starters : all.slice(0, 11).map((p) => p.id)).map(String);
  if (startIds.length < 6) throw new Error(`Jamoa ${index}: kamida 6 ta boshlang'ich o'yinchi kerak`);

  const onField = [];
  const used = [];
  const sentOff = [];

  startIds.forEach((id, slotIdx) => {
    const p = byId.get(id);
    if (!p) throw new Error(`Jamoa ${index}: o'yinchi topilmadi (${id})`);
    const rawNum = Number(team.players?.find((tp) => String(tp.id) === id)?.number);
    const number = Number.isFinite(rawNum) && rawNum > 0 ? rawNum : (STARTER_JERSEYS[slotIdx] || (slotIdx + 1));
    onField.push({
      id: p.id,
      name: p.name,
      position: p.position,
      role: p.role,
      rating: p.rating,
      isGk: slotIdx === 0,
      slot: slotIdx,
      number,
      energy: 100,
      yellowCards: 0,
      redCard: false,
      profile: p,
    });
  });

  const startSet = new Set(startIds);
  const bench = all
    .filter((p) => !startSet.has(p.id))
    .map((p, idx) => {
      const rawNum = Number(team.players?.find((tp) => String(tp.id) === p.id)?.number);
      const number = Number.isFinite(rawNum) && rawNum > 0 ? rawNum : (12 + idx);
      return {
        id: p.id,
        name: p.name,
        position: p.position,
        role: p.role,
        rating: p.rating,
        number,
        profile: p,
      };
    });

  return {
    userId: team.userId ? String(team.userId) : '',
    name: team.name || `Klub ${index + 1}`,
    formation: team.formation || '4-3-3',
    customSlots: Array.isArray(team.customSlots) && team.customSlots.length === 11 ? team.customSlots : null,
    tactic: team.tactic || 'balanced',
    subsMade: 0,
    onField,
    bench,
    used,
    sentOff,
  };
}

function teamStrength(team) {
  const field = team.onField;
  const factor = (e) => 0.72 + 0.28 * (clamp(e.energy, 0, 100) / 100);
  const outfield = field.filter((e) => !e.isGk);
  const gkEntry = field.find((e) => e.isGk);

  const wAvg = (list, fn) => {
    let sum = 0;
    let wSum = 0;
    for (const e of list) {
      const { val, w } = fn(e);
      sum += val * w;
      wSum += w;
    }
    return wSum ? sum / wSum : 55;
  };

  const att = wAvg(outfield, (e) => {
    const w = e.role === 'FWD' ? 1.4 : e.role === 'MID' ? 0.9 : 0.4;
    return { val: e.profile.att * factor(e), w };
  });
  const mid = wAvg(outfield, (e) => {
    const w = e.role === 'MID' ? 1.4 : e.role === 'FWD' ? 0.8 : 0.75;
    return { val: e.profile.mid * factor(e), w };
  });
  const def = wAvg(outfield, (e) => {
    const w = e.role === 'DEF' ? 1.4 : e.role === 'MID' ? 0.85 : 0.35;
    return { val: e.profile.def * factor(e), w };
  });
  const gk = gkEntry ? gkEntry.profile.gk * factor(gkEntry) : 45;

  // Qizil kartochka o'yinchi sonini kamaytirganda jamoa kuchi pasayadi; jonli taktika balansni o'zgartiradi
  const tactic = team.tactic || 'balanced';
  const tAtt = tactic === 'attacking' ? 1.10 : tactic === 'defensive' ? 0.90 : 1.0;
  const tMid = tactic === 'attacking' ? 1.02 : tactic === 'defensive' ? 0.98 : 1.0;
  const tDef = tactic === 'attacking' ? 0.90 : tactic === 'defensive' ? 1.12 : 1.0;
  const countFactor = Math.pow(clamp(field.length, 6, 11) / 11, 0.85);
  return {
    att: att * countFactor * tAtt,
    mid: mid * countFactor * tMid,
    def: def * countFactor * tDef,
    gk,
  };
}

function pickWeighted(list, weightFn, rnd) {
  if (!list.length) return null;
  const weights = list.map((item) => Math.max(0.5, weightFn(item)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  for (let i = 0; i < list.length; i++) {
    r -= weights[i];
    if (r <= 0) return list[i];
  }
  return list[list.length - 1];
}

function pushEvent(state, ev) {
  state.seq += 1;
  const full = { seq: state.seq, ...ev };
  state.events.push(full);
  return full;
}

function bumpPerf(state, playerId, delta) {
  if (!playerId) return;
  const key = String(playerId);
  state.playerPerf[key] = (state.playerPerf[key] || 0) + delta;
}

function bumpActivity(state, playerId, delta = {}) {
  if (!playerId) return;
  const key = String(playerId);
  if (!state.playerActivity) state.playerActivity = {};
  if (!state.playerActivity[key]) {
    state.playerActivity[key] = {
      passesAttempted: 0,
      passesCompleted: 0,
      keyPasses: 0,
      tackles: 0,
      saves: 0,
      shots: 0,
      shotsOnTarget: 0,
      goals: 0,
      assists: 0,
    };
  }
  const cur = state.playerActivity[key];
  for (const [k, v] of Object.entries(delta)) {
    cur[k] = (cur[k] || 0) + (Number(v) || 0);
  }
}

function createInitialState({ teams, settings, seed }) {
  const built = [buildTeamState(teams[0], 0), buildTeamState(teams[1], 1)];
  const playerPerf = {};
  const playerMeta = {};
  for (let side = 0; side < 2; side++) {
    for (const p of built[side].onField) {
      playerPerf[p.id] = p.rating * 0.45;
      playerMeta[p.id] = {
        name: p.name,
        position: p.position,
        rating: p.rating,
        number: p.number,
        catalogPlayerId: p.profile.catalogPlayerId || '',
        photoUrl: p.profile.photoUrl || '',
        side,
      };
    }
    for (const p of built[side].bench) {
      playerMeta[p.id] = {
        name: p.name,
        position: p.position,
        rating: p.rating,
        number: p.number,
        catalogPlayerId: p.profile.catalogPlayerId || '',
        photoUrl: p.profile.photoUrl || '',
        side,
      };
    }
  }
  return {
    seed: Number(seed) || 1,
    settings: defaultSettings(settings),
    teams: built,
    score: [0, 0],
    possessionTicks: [0, 0],
    stats: {
      attacks: [0, 0],
      dangerousAttacks: [0, 0],
      shots: [0, 0],
      shotsOnTarget: [0, 0],
      saves: [0, 0],
      passesAttempted: [0, 0],
      passesCompleted: [0, 0],
      tackles: [0, 0],
      corners: [0, 0],
      offsides: [0, 0],
      fouls: [0, 0],
      yellowCards: [0, 0],
      redCards: [0, 0],
    },
    lastFoulMinute: -99,
    playerPerf,
    playerActivity: {},
    playerMeta,
    events: [],
    scorers: [],
    seq: 0,
    simulatedMinute: 0,
    halftimeEmitted: false,
    fulltimeEmitted: false,
  };
}

function applySubstitution(state, sub, maxSubs) {
  const side = Number(sub.team);
  if (side !== 0 && side !== 1) throw new AppError(400, "Noto'g'ri jamoa");
  const t = state.teams[side];
  if (t.subsMade >= maxSubs) {
    throw new AppError(400, `Zamenalar limiti tugagan (maksimal ${maxSubs} ta)`);
  }
  const outIdx = t.onField.findIndex((p) => p.id === String(sub.outId));
  if (outIdx === -1) {
    throw new AppError(400, "Chiqariladigan o'yinchi maydonda emas");
  }
  const inIdx = t.bench.findIndex((p) => p.id === String(sub.inId));
  if (inIdx === -1) {
    throw new AppError(400, "Kiritiladigan o'yinchi zaxirada emas");
  }
  if (t.used.includes(String(sub.inId))) {
    throw new AppError(400, "Bu o'yinchi allaqachon zamenaga chiqqan");
  }

  const outPlayer = t.onField[outIdx];
  const inPlayer = t.bench[inIdx];

  t.onField.splice(outIdx, 1);
  t.used.push(outPlayer.id);
  t.bench.splice(inIdx, 1);

  const wasGk = outPlayer.isGk;
  const entered = {
    id: inPlayer.id,
    name: inPlayer.name,
    position: inPlayer.position,
    role: inPlayer.role,
    rating: inPlayer.rating,
    isGk: wasGk,
    slot: outPlayer.slot,
    number: inPlayer.number || outPlayer.number,
    energy: 100,
    yellowCards: 0,
    redCard: false,
    profile: inPlayer.profile,
  };
  // Agar darvozabon o'rniga maydon o'yinchisi tushsa yoki aksincha, gk kuchi qayta hisoblanadi
  if (wasGk && inPlayer.position !== 'GK') {
    entered.profile = { ...inPlayer.profile, gk: Math.max(35, inPlayer.profile.gk * 0.72) };
  }
  t.onField.push(entered);
  t.subsMade += 1;

  if (state.playerPerf[entered.id] === undefined) {
    state.playerPerf[entered.id] = entered.rating * 0.35;
  }

  const minute = clamp(Number(sub.minute) || state.simulatedMinute || 1, 1, 90);
  const ev = pushEvent(state, {
    minute,
    type: 'sub',
    team: side,
    teamName: t.name,
    slot: outPlayer.slot,
    outId: outPlayer.id,
    out: outPlayer.name,
    outNumber: outPlayer.number || null,
    inId: entered.id,
    in: entered.name,
    inNumber: entered.number || null,
  });
  return ev;
}

function sendOffPlayer(state, teamIdx, playerEntry) {
  const t = state.teams[teamIdx];
  const idx = t.onField.findIndex((p) => p.id === playerEntry.id);
  if (idx === -1) return;
  t.onField.splice(idx, 1);
  t.sentOff.push({
    id: playerEntry.id,
    name: playerEntry.name,
    position: playerEntry.position,
    slot: playerEntry.slot,
    number: playerEntry.number || null,
  });
  // Agar GK chetlatilsa, eng himoyachi maydon o'yinchisi vaqtincha darvozaga turadi
  if (playerEntry.isGk && t.onField.length) {
    t.onField[0].isGk = true;
  }
}

function pickShotStyle(source, shooter, rnd) {
  if (source === 'penalty') return { style: 'penalty', distanceM: 11 };
  if (source === 'free_kick') return { style: 'free_kick', distanceM: 18 + Math.floor(rnd() * 12) };
  if (source === 'corner') {
    const isHeader = rnd() < clamp(0.60 + ((shooter.profile.heading || 70) - 70) * 0.004, 0.45, 0.80);
    return {
      style: isHeader ? 'header' : 'volley',
      distanceM: 4 + Math.floor(rnd() * 7),
    };
  }
  const styles = [
    { style: 'close_range', w: 46 + (shooter.role === 'FWD' ? 16 : 0), minD: 4, maxD: 11 },
    { style: 'finesse', w: 24 + Math.max(0, (shooter.profile.dribbling || 70) - 65) * 0.4, minD: 10, maxD: 16 },
    { style: 'header', w: 18 + Math.max(0, (shooter.profile.heading || 70) - 65) * 0.45, minD: 5, maxD: 11 },
    { style: 'volley', w: 12 + Math.max(0, (shooter.profile.finishing || 70) - 70) * 0.3, minD: 8, maxD: 15 },
    { style: 'long_shot', w: 6 + Math.max(0, (shooter.profile.kickingPower || 70) - 72) * 0.25, minD: 20, maxD: 28 },
  ];
  const picked = pickWeighted(styles, (s) => s.w, rnd) || styles[0];
  return {
    style: picked.style,
    distanceM: picked.minD + Math.floor(rnd() * (picked.maxD - picked.minD + 1)),
  };
}

function pickAssistType(source, assister, rnd) {
  if (!assister) return '';
  if (source === 'corner') return 'corner_cross';
  const passSkill = assister.profile.passing || 72;
  const superProb = clamp(0.26 + (passSkill - 75) * 0.008, 0.16, 0.52);
  if (rnd() < superProb) return 'super_pass';
  const r = rnd();
  if (r < 0.38) return 'through_ball';
  if (r < 0.72) return 'cross';
  return 'cutback';
}

function calcGoalBeauty({ source, style, distanceM, assistType, isSuperGoal }) {
  const baseMap = {
    free_kick: 60,
    long_shot: 58,
    volley: 56,
    finesse: 45,
    header: 40,
    close_range: 25,
    penalty: 18,
  };
  let sc = (baseMap[style] || 30) + Math.min(26, Math.round(distanceM * 0.75));
  if (source === 'corner') sc += 7;
  if (source === 'counter') sc += 6;
  if (assistType === 'super_pass') sc += 12;
  if (isSuperGoal) sc += 18;
  return sc;
}

function emitCornerWithFollow(state, minute, attIdx, defIdx, A, D, sd, outfieldA, gkD, carrier, rnd, newEvents) {
  state.stats.corners[attIdx] += 1;
  const takerCands = outfieldA.filter((p) => p.id !== carrier?.id);
  const taker = takerCands.length
    ? pickWeighted(takerCands, (p) => (p.role === 'MID' ? 2.6 : 1.3) * (0.6 + p.profile.passing / 140), rnd)
    : carrier;
  newEvents.push(pushEvent(state, {
    minute,
    type: 'corner',
    team: attIdx,
    teamName: A.name,
    playerId: taker ? taker.id : '',
    player: taker ? taker.name : (carrier?.name || ''),
  }));
  if (rnd() < SIM_CONFIG.shotFromCornerProb && outfieldA.length) {
    resolveShotSequence(state, minute, attIdx, defIdx, A, D, sd, outfieldA, gkD, rnd, newEvents, 0.02, {
      source: 'corner',
      forcedAssister: taker,
    });
  }
}

function resolvePenaltyInMatch(state, minute, attIdx, defIdx, A, D, outfieldA, gkD, rnd, newEvents) {
  const kicker = pickWeighted(
    outfieldA,
    (p) => (p.role === 'FWD' ? 3.5 : p.role === 'MID' ? 1.8 : 0.4) * (0.6 + p.profile.finishing / 120),
    rnd
  );
  if (!kicker) return;
  state.stats.shots[attIdx] += 1;
  state.stats.shotsOnTarget[attIdx] += 1;
  bumpActivity(state, kicker.id, { shots: 1, shotsOnTarget: 1 });

  const gkVal = gkD ? gkD.profile.gk : 65;
  const chance = clamp(0.73 + 0.16 * (kicker.profile.finishing / 99) - 0.18 * (gkVal / 99), 0.45, 0.88);
  if (rnd() < chance) {
    state.score[attIdx] += 1;
    bumpPerf(state, kicker.id, 35);
    bumpActivity(state, kicker.id, { goals: 1 });
    const beautyScore = calcGoalBeauty({ source: 'penalty', style: 'penalty', distanceM: 11, assistType: '', isSuperGoal: false });
    const goalEv = pushEvent(state, {
      minute,
      type: 'goal',
      team: attIdx,
      teamName: A.name,
      playerId: kicker.id,
      player: kicker.name,
      assistId: '',
      assist: '',
      assistType: '',
      source: 'penalty',
      style: 'penalty',
      distanceM: 11,
      isSuperGoal: false,
      beautyScore,
      score: [...state.score],
    });
    state.scorers.push({
      seq: goalEv.seq,
      team: attIdx,
      teamName: A.name,
      playerId: kicker.id,
      player: kicker.name,
      assistId: '',
      assist: '',
      assistType: '',
      source: 'penalty',
      style: 'penalty',
      distanceM: 11,
      isSuperGoal: false,
      beautyScore,
      minute,
    });
    newEvents.push(goalEv);
  } else {
    if (!state.stats.saves) state.stats.saves = [0, 0];
    state.stats.saves[defIdx] += 1;
    if (gkD) {
      bumpPerf(state, gkD.id, 24);
      bumpActivity(state, gkD.id, { saves: 1 });
    }
    newEvents.push(pushEvent(state, {
      minute,
      type: 'save',
      team: defIdx,
      teamName: D.name,
      playerId: gkD ? gkD.id : '',
      player: gkD ? gkD.name : 'Darvozabon',
      shooterId: kicker.id,
      shooter: kicker.name,
      source: 'penalty',
      distanceM: 11,
    }));
  }
}

function resolveShotSequence(state, minute, attIdx, defIdx, A, D, sd, outfieldA, gkD, rnd, newEvents, dangerBonus = 0, opts = {}) {
  const source = opts.source || 'open_play';
  const shooter = opts.forcedShooter || pickWeighted(
    outfieldA,
    (p) => (p.role === 'FWD' ? 3.2 : p.role === 'MID' ? 1.7 : 0.5) * (0.6 + p.profile.att / 140) * (0.7 + p.energy / 300),
    rnd
  );
  if (!shooter) return;
  const shotMeta = pickShotStyle(source, shooter, rnd);
  state.stats.shots[attIdx] += 1;
  bumpActivity(state, shooter.id, { shots: 1 });

  const onTargetProb = clamp(
    SIM_CONFIG.onTargetBaseProb + dangerBonus + (shooter.profile.finishing - sd.def) * 0.0042,
    0.24,
    0.74
  );
  if (rnd() < onTargetProb) {
    state.stats.shotsOnTarget[attIdx] += 1;
    bumpActivity(state, shooter.id, { shotsOnTarget: 1 });
    const shootSkill = shooter.profile.att * 0.55 + shooter.profile.finishing * 0.45;
    const goalProb = clamp(
      SIM_CONFIG.goalBaseProb + dangerBonus * 0.65 + (shootSkill - sd.gk) * 0.0058,
      0.13,
      0.58
    );

    if (rnd() < goalProb) {
      state.score[attIdx] += 1;
      bumpPerf(state, shooter.id, 40);
      bumpActivity(state, shooter.id, { goals: 1 });

      let assister = null;
      if (source !== 'free_kick' && source !== 'penalty') {
        if (opts.forcedAssister && opts.forcedAssister.id !== shooter.id) {
          assister = opts.forcedAssister;
        } else {
          const assistCands = outfieldA.filter((p) => p.id !== shooter.id);
          assister = assistCands.length && rnd() < SIM_CONFIG.assistProb
            ? pickWeighted(assistCands, (p) => (p.role === 'MID' ? 2.8 : p.role === 'FWD' ? 1.8 : 0.8) * (0.6 + p.profile.passing / 140), rnd)
            : null;
        }
      }
      const assistType = pickAssistType(source, assister, rnd);
      if (assister) {
        bumpPerf(state, assister.id, assistType === 'super_pass' ? 26 : 22);
        bumpActivity(state, assister.id, { assists: 1, keyPasses: assistType === 'super_pass' ? 1 : 0 });
      }
      const isSuperGoal =
        (shotMeta.style === 'long_shot' && shotMeta.distanceM >= 25) ||
        (shotMeta.style === 'free_kick' && shotMeta.distanceM >= 22) ||
        (shotMeta.style === 'volley' && shotMeta.distanceM >= 13) ||
        (assistType === 'super_pass' && rnd() < 0.45) ||
        rnd() < 0.12;
      const beautyScore = calcGoalBeauty({
        source,
        style: shotMeta.style,
        distanceM: shotMeta.distanceM,
        assistType,
        isSuperGoal,
      });

      const goalEv = pushEvent(state, {
        minute,
        type: 'goal',
        team: attIdx,
        teamName: A.name,
        playerId: shooter.id,
        player: shooter.name,
        assistId: assister ? assister.id : '',
        assist: assister ? assister.name : '',
        assistType,
        source,
        style: shotMeta.style,
        distanceM: shotMeta.distanceM,
        isSuperGoal,
        beautyScore,
        score: [...state.score],
      });
      state.scorers.push({
        seq: goalEv.seq,
        team: attIdx,
        teamName: A.name,
        playerId: shooter.id,
        player: shooter.name,
        assistId: assister ? assister.id : '',
        assist: assister ? assister.name : '',
        assistType,
        source,
        style: shotMeta.style,
        distanceM: shotMeta.distanceM,
        isSuperGoal,
        beautyScore,
        minute,
      });
      newEvents.push(goalEv);
    } else {
      bumpPerf(state, shooter.id, 6);
      if (!state.stats.saves) state.stats.saves = [0, 0];
      state.stats.saves[defIdx] += 1;
      if (gkD) {
        bumpPerf(state, gkD.id, 18);
        bumpActivity(state, gkD.id, { saves: 1 });
      }
      newEvents.push(pushEvent(state, {
        minute,
        type: 'save',
        team: defIdx,
        teamName: D.name,
        playerId: gkD ? gkD.id : '',
        player: gkD ? gkD.name : 'Darvozabon',
        shooterId: shooter.id,
        shooter: shooter.name,
        source,
        style: shotMeta.style,
        distanceM: shotMeta.distanceM,
      }));
      if (source !== 'corner' && rnd() < SIM_CONFIG.cornerAfterSaveProb) {
        state.stats.corners[attIdx] += 1;
        bumpPerf(state, shooter.id, 3);
        newEvents.push(pushEvent(state, {
          minute,
          type: 'corner',
          team: attIdx,
          teamName: A.name,
          playerId: shooter.id,
          player: shooter.name,
        }));
      }
    }
  } else {
    bumpPerf(state, shooter.id, 2);
    newEvents.push(pushEvent(state, {
      minute,
      type: 'shot',
      team: attIdx,
      teamName: A.name,
      playerId: shooter.id,
      player: shooter.name,
      onTarget: false,
      source,
      style: shotMeta.style,
      distanceM: shotMeta.distanceM,
    }));
    if (source !== 'corner' && rnd() < SIM_CONFIG.cornerAfterMissProb) {
      state.stats.corners[attIdx] += 1;
      newEvents.push(pushEvent(state, {
        minute,
        type: 'corner',
        team: attIdx,
        teamName: A.name,
        playerId: shooter.id,
        player: shooter.name,
      }));
    }
  }
}

function simulateMinute(state, minute, seed) {
  if (minute <= state.simulatedMinute || minute > 120) return [];
  const rnd = minuteRng(seed || state.seed, minute);
  const newEvents = [];

  // Charchash: maydondagi har bir o'yinchining energiyasi kamayadi (hujumkor uslub ko'proq charchatadi)
  for (const t of state.teams) {
    const drainMult = t.tactic === 'attacking' ? 1.12 : t.tactic === 'defensive' ? 0.90 : 1.0;
    for (const p of t.onField) {
      p.energy = Math.max(25, p.energy - p.profile.drain * drainMult);
    }
  }

  const s0 = teamStrength(state.teams[0]);
  const s1 = teamStrength(state.teams[1]);
  const midSum = s0.mid + s1.mid || 1;
  const basePoss0 = clamp(s0.mid / midSum, 0.25, 0.75);
  const tickPoss0 = clamp(basePoss0 + (rnd() - 0.5) * 0.14, 0.2, 0.8);
  state.possessionTicks[0] += tickPoss0;
  state.possessionTicks[1] += 1 - tickPoss0;

  if (!state.stats.passesAttempted) state.stats.passesAttempted = [0, 0];
  if (!state.stats.passesCompleted) state.stats.passesCompleted = [0, 0];
  if (!state.stats.tackles) state.stats.tackles = [0, 0];
  const teamStr = [s0, s1];
  for (let side = 0; side < 2; side++) {
    const possShare = side === 0 ? tickPoss0 : (1 - tickPoss0);
    const attCount = 2 + Math.round(possShare * 6) + Math.floor(rnd() * 3);
    const acc = clamp(0.73 + (teamStr[side].mid - teamStr[1 - side].def) * 0.0022 + (rnd() - 0.5) * 0.08, 0.65, 0.94);
    const okCount = Math.min(attCount, Math.max(1, Math.round(attCount * acc)));
    state.stats.passesAttempted[side] += attCount;
    state.stats.passesCompleted[side] += okCount;
    const outP = state.teams[side].onField.filter((p) => !p.isGk);
    if (outP.length) {
      const passerTick = outP[Math.floor(rnd() * outP.length)];
      bumpActivity(state, passerTick.id, { passesAttempted: attCount, passesCompleted: okCount });
    }
  }

  const attIdx = rnd() < tickPoss0 ? 0 : 1;
  const defIdx = 1 - attIdx;
  const A = state.teams[attIdx];
  const D = state.teams[defIdx];
  const sa = attIdx === 0 ? s0 : s1;
  const sd = attIdx === 0 ? s1 : s0;

  const outfieldA = A.onField.filter((p) => !p.isGk);
  const outfieldD = D.onField.filter((p) => !p.isGk);
  const gkD = D.onField.find((p) => p.isGk) || D.onField[0];

  const attVsDef = sa.att / (sa.att + sd.def || 1);
  const dangerProb = clamp(SIM_CONFIG.dangerousAttackBaseProb + (attVsDef - 0.5) * 0.14 + (sa.mid - sd.mid) * 0.001, 0.07, 0.22);
  const attackProb = clamp(SIM_CONFIG.attackBaseProb + (attVsDef - 0.5) * 0.08, 0.14, 0.30);

  const totalFouls = (state.stats.fouls[0] || 0) + (state.stats.fouls[1] || 0);
  const foulCooldownOk = (minute - (state.lastFoulMinute ?? -99)) >= SIM_CONFIG.foulCooldownMinutes;
  const foulProb = foulCooldownOk && totalFouls < SIM_CONFIG.maxFoulsPerMatch
    ? clamp(SIM_CONFIG.foulBaseProb + (sa.att - sd.def) * 0.0004, 0.03, 0.095)
    : 0;
  const offsideProb = SIM_CONFIG.offsideBaseProb;
  const throwInProb = SIM_CONFIG.throwInBaseProb;

  const roll = rnd();
  const c1 = dangerProb;
  const c2 = c1 + attackProb;
  const c3 = c2 + foulProb;
  const c4 = c3 + offsideProb;
  const c5 = c4 + throwInProb;

  if (roll < c1 && outfieldA.length) {
    // 1) Xavfli hujum -> ajoyib uzatma + zarba (gol/seyv/noaniq) yoki burchak to'pi
    const carrier = pickWeighted(outfieldA, (p) => (p.role === 'FWD' ? 3 : p.role === 'MID' ? 2 : 0.6), rnd);
    const passerCands = outfieldA.filter((p) => p.id !== carrier.id);
    const passer = passerCands.length
      ? pickWeighted(passerCands, (p) => (p.role === 'MID' ? 2.8 : p.role === 'DEF' ? 1.3 : 1.1) * (0.6 + p.profile.passing / 140), rnd)
      : null;
    const isSuperPass = !!(passer && rnd() < clamp(0.30 + (passer.profile.passing - 75) * 0.007, 0.18, 0.52));
    state.stats.attacks[attIdx] += 1;
    state.stats.dangerousAttacks[attIdx] += 1;
    bumpPerf(state, carrier.id, 3);
    if (passer) {
      bumpPerf(state, passer.id, isSuperPass ? 5 : 2);
      bumpActivity(state, passer.id, { keyPasses: isSuperPass ? 1 : 0 });
    }
    newEvents.push(pushEvent(state, {
      minute,
      type: 'dangerous_attack',
      team: attIdx,
      teamName: A.name,
      playerId: carrier.id,
      player: carrier.name,
      passerId: passer ? passer.id : '',
      passer: passer ? passer.name : '',
      passQuality: passer ? (isSuperPass ? 'super_pass' : 'good_pass') : '',
    }));

    const follow = rnd();
    const shotCut = clamp(SIM_CONFIG.shotFromDangerProb + (attVsDef - 0.5) * 0.16, 0.55, 0.85);
    if (follow < shotCut) {
      resolveShotSequence(state, minute, attIdx, defIdx, A, D, sd, outfieldA, gkD, rnd, newEvents, 0.05, {
        source: rnd() < 0.25 ? 'counter' : 'open_play',
        forcedAssister: passer,
      });
    } else if (follow < shotCut + SIM_CONFIG.cornerFromDangerProb) {
      emitCornerWithFollow(state, minute, attIdx, defIdx, A, D, sd, outfieldA, gkD, carrier, rnd, newEvents);
    }
  } else if (roll < c2 && outfieldA.length) {
    // 2) Oddiy hujum -> zarba, burchak yoki himoyachi to'pni olib qo'yishi
    const carrier = pickWeighted(outfieldA, (p) => (p.role === 'MID' ? 2.4 : p.role === 'FWD' ? 1.8 : 0.9), rnd);
    const passerCands = outfieldA.filter((p) => p.id !== carrier.id);
    const passer = passerCands.length && rnd() < 0.65
      ? pickWeighted(passerCands, (p) => (p.role === 'MID' ? 2.2 : p.role === 'DEF' ? 1.5 : 0.9), rnd)
      : null;
    state.stats.attacks[attIdx] += 1;
    bumpPerf(state, carrier.id, 1.5);
    newEvents.push(pushEvent(state, {
      minute,
      type: 'attack',
      team: attIdx,
      teamName: A.name,
      playerId: carrier.id,
      player: carrier.name,
      passerId: passer ? passer.id : '',
      passer: passer ? passer.name : '',
    }));

    const follow = rnd();
    const shotCut = clamp(SIM_CONFIG.shotFromAttackProb + (attVsDef - 0.5) * 0.12, 0.15, 0.40);
    if (follow < shotCut) {
      resolveShotSequence(state, minute, attIdx, defIdx, A, D, sd, outfieldA, gkD, rnd, newEvents, -0.02, {
        source: 'open_play',
        forcedAssister: passer,
      });
    } else if (follow < shotCut + SIM_CONFIG.cornerFromAttackProb) {
      emitCornerWithFollow(state, minute, attIdx, defIdx, A, D, sd, outfieldA, gkD, carrier, rnd, newEvents);
    } else if (outfieldD.length && rnd() < SIM_CONFIG.tackleBreakProb) {
      const tackler = pickWeighted(
        outfieldD,
        (p) => (p.role === 'DEF' ? 2.8 : p.role === 'MID' ? 1.7 : 0.5) * (0.6 + p.profile.tackling / 140),
        rnd
      );
      if (tackler) {
        state.stats.tackles[defIdx] += 1;
        bumpPerf(state, tackler.id, 5);
        bumpActivity(state, tackler.id, { tackles: 1 });
        newEvents.push(pushEvent(state, {
          minute,
          type: 'tackle',
          team: defIdx,
          teamName: D.name,
          playerId: tackler.id,
          player: tackler.name,
          opponentId: carrier.id,
          opponent: carrier.name,
          kind: rnd() < 0.55 ? 'steal' : 'intercept',
        }));
      }
    }
  } else if (roll < c3 && outfieldD.length && outfieldA.length) {
    // 3) Foul -> Jarima zarbasi yoki Penalti + mantiqiy Sariq / Qizil kartochka
    state.lastFoulMinute = minute;
    const fouler = pickWeighted(
      outfieldD,
      (p) => (p.role === 'DEF' ? 2.1 : p.role === 'MID' ? 1.5 : 0.7) * (0.7 + p.profile.aggression / 140),
      rnd
    );
    const victim = pickWeighted(outfieldA, (p) => (p.role === 'FWD' ? 2.2 : 1.2), rnd);
    const isPenalty = rnd() < SIM_CONFIG.penaltyInMatchProb;
    state.stats.fouls[defIdx] += 1;
    bumpPerf(state, fouler.id, isPenalty ? -6 : -2);
    bumpPerf(state, victim.id, 3);

    newEvents.push(pushEvent(state, {
      minute,
      type: 'free_kick',
      team: attIdx,
      teamName: A.name,
      playerId: victim.id,
      player: victim.name,
      foulById: fouler.id,
      foulBy: fouler.name,
      foulZone: isPenalty ? 'penalty_box' : 'outside_box',
    }));

    const cardRoll = rnd();
    const directRedProb = clamp(SIM_CONFIG.directRedBaseProb + (fouler.profile.aggression - fouler.profile.tackling) * 0.0002, 0.005, 0.025);
    const yellowProb = clamp(SIM_CONFIG.yellowCardBaseProb + (fouler.profile.aggression - 75) * 0.002, 0.18, 0.38);

    if (cardRoll < directRedProb && D.onField.length > 7) {
      state.stats.redCards[defIdx] += 1;
      bumpPerf(state, fouler.id, -25);
      fouler.redCard = true;
      sendOffPlayer(state, defIdx, fouler);
      newEvents.push(pushEvent(state, {
        minute,
        type: 'red_card',
        team: defIdx,
        teamName: D.name,
        playerId: fouler.id,
        player: fouler.name,
        reason: 'direct',
      }));
    } else if (cardRoll < directRedProb + yellowProb) {
      state.stats.yellowCards[defIdx] += 1;
      fouler.yellowCards += 1;
      bumpPerf(state, fouler.id, -8);
      newEvents.push(pushEvent(state, {
        minute,
        type: 'yellow_card',
        team: defIdx,
        teamName: D.name,
        playerId: fouler.id,
        player: fouler.name,
      }));
      if (fouler.yellowCards >= 2 && D.onField.length > 7) {
        state.stats.redCards[defIdx] += 1;
        bumpPerf(state, fouler.id, -20);
        fouler.redCard = true;
        sendOffPlayer(state, defIdx, fouler);
        newEvents.push(pushEvent(state, {
          minute,
          type: 'red_card',
          team: defIdx,
          teamName: D.name,
          playerId: fouler.id,
          player: fouler.name,
          reason: 'second_yellow',
        }));
      }
    }

    if (isPenalty) {
      resolvePenaltyInMatch(state, minute, attIdx, defIdx, A, D, outfieldA, gkD, rnd, newEvents);
    } else if (rnd() < SIM_CONFIG.shotFromFreeKickProb) {
      const fkTaker = pickWeighted(
        outfieldA,
        (p) => (p.role === 'FWD' ? 2.4 : p.role === 'MID' ? 2.2 : 0.6) * (0.6 + (p.profile.kickingPower || p.rating) / 140),
        rnd
      );
      resolveShotSequence(state, minute, attIdx, defIdx, A, D, sd, outfieldA, gkD, rnd, newEvents, 0.02, {
        source: 'free_kick',
        forcedShooter: fkTaker,
      });
    }
  } else if (roll < c4 && outfieldA.length) {
    // 4) Ofsayd
    const offPlayer = pickWeighted(outfieldA, (p) => (p.role === 'FWD' ? 3.5 : p.role === 'MID' ? 0.9 : 0.2), rnd);
    if (!state.stats.offsides) state.stats.offsides = [0, 0];
    state.stats.offsides[attIdx] += 1;
    newEvents.push(pushEvent(state, {
      minute,
      type: 'offside',
      team: attIdx,
      teamName: A.name,
      playerId: offPlayer.id,
      player: offPlayer.name,
    }));
  } else if (roll < c5 && outfieldA.length) {
    // 5) Aut
    const thrower = pickWeighted(outfieldA, (p) => (p.role === 'DEF' ? 2.2 : p.role === 'MID' ? 1.4 : 0.7), rnd);
    newEvents.push(pushEvent(state, {
      minute,
      type: 'throw_in',
      team: attIdx,
      teamName: A.name,
      playerId: thrower.id,
      player: thrower.name,
    }));
  }

  // Har daqiqada faol o'yinchilarga kichik barqaror reyting balli
  for (const t of state.teams) {
    for (const p of t.onField) {
      bumpPerf(state, p.id, p.rating * 0.008);
    }
  }

  state.simulatedMinute = minute;
  return newEvents;
}

function emitHalftime(state) {
  if (state.halftimeEmitted) return null;
  state.halftimeEmitted = true;

  const pa = state.stats.passesAttempted || [0, 0];
  const pc = state.stats.passesCompleted || [0, 0];
  const passAccuracy = [
    pa[0] > 0 ? Math.round((pc[0] / pa[0]) * 100) : 78,
    pa[1] > 0 ? Math.round((pc[1] / pa[1]) * 100) : 78,
  ];
  const sh = state.stats.shots || [0, 0];
  const sot = state.stats.shotsOnTarget || [0, 0];
  const shotAccuracy = [
    sh[0] > 0 ? Math.round((sot[0] / sh[0]) * 100) : 0,
    sh[1] > 0 ? Math.round((sot[1] / sh[1]) * 100) : 0,
  ];
  const saves = [...(state.stats.saves || [0, 0])];

  const actMap = state.playerActivity || {};
  const candHighlights = [];
  for (let side = 0; side < 2; side++) {
    const t = state.teams[side];
    for (const p of t.onField) {
      const a = actMap[p.id] || {};
      const actScore =
        (a.goals || 0) * 35 +
        (a.assists || 0) * 24 +
        (a.saves || 0) * 18 +
        (a.keyPasses || 0) * 14 +
        (a.shotsOnTarget || 0) * 12 +
        (a.tackles || 0) * 11 +
        (a.passesCompleted || 0) * 0.4;
      if (actScore <= 0) continue;

      const tags = [];
      if (a.goals) tags.push(`${a.goals} ta gol`);
      if (a.assists) tags.push(`${a.assists} ta assist`);
      if (a.saves) tags.push(`${a.saves} ta seyf`);
      if (a.keyPasses) tags.push(`${a.keyPasses} ta super pas`);
      if (a.shotsOnTarget) tags.push(`${a.shotsOnTarget} ta aniq zarba`);
      if (a.tackles) tags.push(`${a.tackles} ta to'p olib qo'yish`);
      if (!tags.length && a.passesAttempted >= 3) {
        const pct = Math.round(((a.passesCompleted || 0) / a.passesAttempted) * 100);
        tags.push(`${pct}% aniq uzatma`);
      }
      candHighlights.push({
        id: p.id,
        name: p.name,
        team: side,
        teamName: t.name,
        score: actScore,
        summary: tags.slice(0, 2).join(', '),
      });
    }
  }
  candHighlights.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  const highlights = candHighlights.slice(0, 3).map(({ name, team, teamName, summary }) => ({
    name,
    team,
    teamName,
    summary,
  }));

  return pushEvent(state, {
    minute: 45,
    type: 'halftime',
    team: null,
    teamName: '',
    score: [...state.score],
    halfStats: {
      passAccuracy,
      shotAccuracy,
      saves,
      shots: [...sh],
      shotsOnTarget: [...sot],
    },
    highlights,
  });
}

function takePenalties(state, seed) {
  const rnd = minuteRng(seed || state.seed, 121);
  const kickersOf = (t) => {
    const out = t.onField.filter((p) => !p.isGk).sort((a, b) => (b.profile?.finishing || b.rating) - (a.profile?.finishing || a.rating));
    return out.length ? out : t.onField;
  };
  const ka = kickersOf(state.teams[0]);
  const kb = kickersOf(state.teams[1]);
  const gkA = state.teams[0].onField.find((p) => p.isGk) || state.teams[0].onField[0];
  const gkB = state.teams[1].onField.find((p) => p.isGk) || state.teams[1].onField[0];
  const score = [0, 0];

  const kick = (team, shooter, gk) => {
    const shFin = shooter?.profile?.finishing || shooter?.rating || 75;
    const gkVal = gk?.profile?.gk || gk?.rating || 75;
    const chance = clamp(0.75 + 0.2 * (shFin / 99) - 0.25 * (gkVal / 99), 0.15, 0.95);
    const ok = rnd() < chance;
    if (ok) score[team] += 1;
    pushEvent(state, {
      minute: state.simulatedMinute >= 120 ? 120 : 90,
      type: 'penalty',
      team,
      teamName: state.teams[team].name,
      playerId: shooter?.id || '',
      player: shooter?.name || 'Futbolchi',
      goal: ok,
    });
  };

  for (let r = 0; r < 5; r++) {
    kick(0, ka[r % ka.length], gkB);
    kick(1, kb[r % kb.length], gkA);
  }
  let round = 5;
  while (score[0] === score[1] && round < 20) {
    kick(0, ka[round % ka.length], gkB);
    kick(1, kb[round % kb.length], gkA);
    round += 1;
  }
  if (score[0] === score[1]) {
    if (rnd() < 0.5) score[0] += 1;
    else score[1] += 1;
  }
  state.penaltyScore = score;
  return score;
}

// Turnir matchlarida durangga ruxsat bo'lmaganda qo'shimcha vaqt (91–120') va penalti
function resolveTiebreaker(state, seed, rules = {}) {
  if (rules.allowDraw !== false) return;
  if (state.score[0] !== state.score[1]) return;

  if (rules.allowExtraTime) {
    pushEvent(state, { minute: 90, type: 'extra_time_start', team: null, teamName: '', score: [...state.score] });
    for (let m = 91; m <= 120; m++) {
      simulateMinute(state, m, seed);
    }
    state.extraTimeScore = [...state.score];
    if (state.score[0] !== state.score[1]) {
      state.decidedBy = 'extra_time';
      return;
    }
  }

  if (rules.allowPenalties || rules.allowDraw === false) {
    pushEvent(state, { minute: state.simulatedMinute >= 120 ? 120 : 90, type: 'penalties_start', team: null, teamName: '', score: [...state.score] });
    takePenalties(state, seed);
    state.decidedBy = 'penalties';
  }
}

function emitFulltime(state, minute = 90) {
  if (state.fulltimeEmitted) return null;
  state.fulltimeEmitted = true;
  // Darvozabonga quruq o'yin (clean sheet) bonusi
  for (const side of [0, 1]) {
    if (state.score[1 - side] === 0) {
      const gk = state.teams[side].onField.find((p) => p.isGk);
      if (gk) bumpPerf(state, gk.id, 15);
    }
  }
  return pushEvent(state, {
    minute,
    type: 'fulltime',
    team: null,
    teamName: '',
    score: [...state.score],
  });
}

function computeStatsView(state) {
  const t0 = state.possessionTicks[0] || 0;
  const t1 = state.possessionTicks[1] || 0;
  const total = t0 + t1;
  const poss0 = total > 0 ? Math.round((t0 / total) * 100) : 50;
  const poss1 = 100 - poss0;
  const pa = state.stats.passesAttempted || [0, 0];
  const pc = state.stats.passesCompleted || [0, 0];
  const passAcc = [
    pa[0] > 0 ? Math.round((pc[0] / pa[0]) * 100) : 78,
    pa[1] > 0 ? Math.round((pc[1] / pa[1]) * 100) : 78,
  ];
  const offsidesFallback = [0, 0];
  if (!state.stats.offsides && Array.isArray(state.events)) {
    for (const ev of state.events) {
      if (ev.type === 'offside' && (ev.team === 0 || ev.team === 1)) offsidesFallback[ev.team] += 1;
    }
  }
  return {
    possession: [poss0, poss1],
    passAccuracy: passAcc,
    attacks: [...(state.stats.attacks || [0, 0])],
    dangerousAttacks: [...(state.stats.dangerousAttacks || [0, 0])],
    shots: [...state.stats.shots],
    shotsOnTarget: [...state.stats.shotsOnTarget],
    saves: [...(state.stats.saves || [0, 0])],
    tackles: [...(state.stats.tackles || [0, 0])],
    corners: [...state.stats.corners],
    offsides: [...(state.stats.offsides || offsidesFallback)],
    fouls: [...state.stats.fouls],
    yellowCards: [...state.stats.yellowCards],
    redCards: [...state.stats.redCards],
  };
}

function finalizeResult(state) {
  const pen = state.penaltyScore || null;
  const winner =
    state.score[0] > state.score[1] ? 0
    : state.score[1] > state.score[0] ? 1
    : pen && pen[0] !== pen[1] ? (pen[0] > pen[1] ? 0 : 1)
    : null;
  const decidedBy = state.decidedBy || (winner === null ? 'draw' : 'regulation');

  // G'olib jamoa o'yinchilariga MVP uchun qo'shimcha ball
  const perfBonus = new Map();
  if (winner !== null) {
    for (const p of state.teams[winner].onField) perfBonus.set(p.id, 10);
  }

  // Barcha ishtirok etgan o'yinchilarni yig'ish (maydondagi + zamenaga chiqqan + chetlatilgan)
  const candidates = [];
  for (let side = 0; side < 2; side++) {
    const t = state.teams[side];
    const seen = new Set();
    for (const p of t.onField) {
      seen.add(p.id);
      const meta = state.playerMeta?.[p.id] || {};
      candidates.push({
        id: p.id, name: p.name, position: p.position, rating: p.rating,
        team: side, teamName: t.name, isGk: !!p.isGk,
        catalogPlayerId: meta.catalogPlayerId || '', photoUrl: meta.photoUrl || '',
      });
    }
    for (const uid of t.used) {
      if (seen.has(uid)) continue;
      seen.add(uid);
      const meta = state.playerMeta?.[uid] || {};
      candidates.push({
        id: uid, name: meta.name || uid, position: meta.position || '', rating: meta.rating || 0,
        team: side, teamName: t.name, isGk: false,
        catalogPlayerId: meta.catalogPlayerId || '', photoUrl: meta.photoUrl || '',
      });
    }
    for (const sp of (t.sentOff || [])) {
      if (seen.has(sp.id)) continue;
      seen.add(sp.id);
      const meta = state.playerMeta?.[sp.id] || {};
      candidates.push({
        id: sp.id, name: sp.name || meta.name || sp.id, position: sp.position || meta.position || '', rating: meta.rating || 0,
        team: side, teamName: t.name, isGk: false,
        catalogPlayerId: meta.catalogPlayerId || '', photoUrl: meta.photoUrl || '',
      });
    }
  }

  const goalsByPlayer = {};
  const assistsByPlayer = {};
  const savesByPlayer = {};
  for (const ev of state.events) {
    if (ev.type === 'goal') {
      if (ev.playerId) goalsByPlayer[ev.playerId] = (goalsByPlayer[ev.playerId] || 0) + 1;
      if (ev.assistId) assistsByPlayer[ev.assistId] = (assistsByPlayer[ev.assistId] || 0) + 1;
    }
    if (ev.type === 'save' && ev.playerId) savesByPlayer[ev.playerId] = (savesByPlayer[ev.playerId] || 0) + 1;
  }

  let mvp = null;
  let bestScore = -Infinity;
  for (const c of candidates) {
    const base = state.playerPerf[c.id];
    if (base === undefined) continue;
    const score = base + (perfBonus.get(c.id) || 0);
    if (score > bestScore || (score === bestScore && mvp && c.id < mvp.id)) {
      bestScore = score;
      mvp = {
        id: c.id,
        catalogPlayerId: c.catalogPlayerId || '',
        photoUrl: c.photoUrl || '',
        name: c.name,
        position: c.position,
        rating: c.rating,
        team: c.team,
        teamName: c.teamName,
        goals: goalsByPlayer[c.id] || 0,
        assists: assistsByPlayer[c.id] || 0,
        saves: savesByPlayer[c.id] || 0,
      };
    }
  }

  if (mvp && mvp.name === mvp.id) {
    const subEv = state.events.find((e) => e.type === 'sub' && e.outId === mvp.id);
    if (subEv) mvp.name = subEv.out;
  }

  // Turnir statistikasi uchun har bir ishtirok etgan o'yinchi xulosasi
  const playerStats = candidates.map((c) => {
    const conceded = state.score[1 - c.team] || 0;
    const isKeeper = c.isGk || c.position === 'GK';
    return {
      playerId: c.id,
      catalogPlayerId: c.catalogPlayerId || '',
      photoUrl: c.photoUrl || '',
      name: c.name,
      position: c.position || 'CM',
      team: c.team,
      teamName: c.teamName,
      goals: goalsByPlayer[c.id] || 0,
      assists: assistsByPlayer[c.id] || 0,
      saves: savesByPlayer[c.id] || 0,
      cleanSheet: isKeeper && conceded === 0 ? 1 : 0,
      goalsConceded: isKeeper ? conceded : 0,
      isMvp: mvp ? mvp.id === c.id : false,
    };
  });

  // Eng chiroyli golni aniqlash (yakuniy natija va lenta uchun)
  let bestIdx = -1;
  let bestBeauty = -1;
  for (let i = 0; i < state.scorers.length; i++) {
    const sc = Number(state.scorers[i].beautyScore) || 0;
    if (sc > bestBeauty) {
      bestBeauty = sc;
      bestIdx = i;
    }
  }
  const bestSeq = bestIdx >= 0 ? state.scorers[bestIdx].seq : null;
  const finalScorers = state.scorers.map((s, idx) => ({
    ...s,
    isBestGoal: idx === bestIdx,
  }));
  const finalEvents = state.events.map((ev) => (
    ev.type === 'goal' && bestSeq !== null
      ? { ...ev, isBestGoal: ev.seq === bestSeq }
      : ev
  ));

  return {
    score: [...state.score],
    extraTimeScore: state.extraTimeScore || null,
    penaltyScore: pen,
    winner,
    decidedBy,
    stats: computeStatsView(state),
    events: finalEvents,
    scorers: finalScorers,
    mvp,
    playerStats,
    teams: teamsSnapshot(state),
  };
}

function teamsSnapshot(state) {
  return state.teams.map((t) => ({
    userId: t.userId,
    name: t.name,
    formation: t.formation || '4-3-3',
    customSlots: t.customSlots || null,
    tactic: t.tactic || 'balanced',
    subsMade: t.subsMade,
    onField: t.onField.map((p, idx) => ({
      id: p.id,
      name: p.name,
      position: p.position,
      rating: p.rating,
      slot: Number.isFinite(p.slot) ? p.slot : idx,
      number: p.number || (STARTER_JERSEYS[p.slot] || (idx + 1)),
      isGk: !!p.isGk,
      energy: Math.round(p.energy),
      yellowCards: p.yellowCards,
    })),
    bench: t.bench.map((p, idx) => ({
      id: p.id,
      name: p.name,
      position: p.position,
      rating: p.rating,
      number: p.number || (12 + idx),
    })),
    sentOff: t.sentOff || [],
    used: t.used || [],
  }));
}

/**
 * Bir xil tarkib, seed va zamena rejasi uchun to'liq 90 daqiqalik sinxron simulyatsiya (deterministik).
 */
function simulate(input) {
  const settings = defaultSettings(input.settings);
  const seed = Number(input.seed) || 1;
  const state = createInitialState({ teams: input.teams, settings, seed });
  const subs = Array.isArray(input.plan?.subs) ? input.plan.subs : [];

  const subsByMinute = new Map();
  for (const s of subs) {
    const m = clamp(Math.floor(Number(s.minute) || 0), 0, 90);
    if (!subsByMinute.has(m)) subsByMinute.set(m, []);
    subsByMinute.get(m).push(s);
  }

  for (const s of subsByMinute.get(0) || []) {
    applySubstitution(state, { ...s, minute: 1 }, settings.maxSubs);
  }

  for (let m = 1; m <= 90; m++) {
    simulateMinute(state, m, seed);
    if (m === 45) emitHalftime(state);
    for (const s of subsByMinute.get(m) || []) {
      applySubstitution(state, { ...s, minute: m }, settings.maxSubs);
    }
  }

  if (input.rules && input.rules.allowDraw === false) {
    resolveTiebreaker(state, seed, input.rules);
  }
  emitFulltime(state, state.simulatedMinute > 90 ? state.simulatedMinute : 90);
  return finalizeResult(state);
}

module.exports = {
  MIN_DURATION_MINUTES,
  MAX_DURATION_MINUTES,
  DEFAULT_DURATION_MINUTES,
  SIM_CONFIG,
  defaultSettings,
  validateSettings,
  computeTiming,
  createInitialState,
  applySubstitution,
  simulateMinute,
  emitHalftime,
  emitFulltime,
  resolveTiebreaker,
  computeStatsView,
  finalizeResult,
  teamsSnapshot,
  simulate,
  mulberry32,
  minuteRng,
};
