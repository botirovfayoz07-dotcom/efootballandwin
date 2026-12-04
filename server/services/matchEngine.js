// 90 daqiqalik deterministik futbol match simulyatori (pure funksiyalar, baza yo'q).
// Bir xil tarkib, bir xil seed va bir xil zamena rejasi uchun natija 100% deterministik.

const { roleOfPos } = require('../utils/positions');
const { AppError } = require('../errors');

const MIN_DURATION_MINUTES = 3;
const MAX_DURATION_MINUTES = 10;
const DEFAULT_DURATION_MINUTES = 5;

// Markazlashtirilgan match simulyatsiyasi sozlamalari (voqealar balansi va ehtimolliklar)
const SIM_CONFIG = {
  dangerousAttackBaseProb: 0.135, // xavfli hujum (zarba/gol/burchak manbai)
  attackBaseProb: 0.22,           // oddiy hujum (xilma-xil o'yin oqimi)
  foulBaseProb: 0.065,            // foul va jarima zarbasi (cooldown bilan cheklangan)
  offsideBaseProb: 0.038,         // ofsayd
  throwInBaseProb: 0.078,         // aut
  foulCooldownMinutes: 4,         // ketma-ket jarima zarbalarini oldini olish (min daqiqa oralig'i)
  maxFoulsPerMatch: 10,           // bitta o'yindagi maksimal foul chegarasi
  shotFromDangerProb: 0.72,       // xavfli hujumdan zarba chiqishi
  cornerFromDangerProb: 0.16,     // xavfli hujumdan burchak to'pi
  shotFromAttackProb: 0.26,       // oddiy hujumdan zarba chiqishi
  cornerFromAttackProb: 0.14,     // oddiy hujumdan burchak to'pi
  onTargetBaseProb: 0.42,         // darvozaga aniq zarba asosiy ehtimoli
  goalBaseProb: 0.26,             // aniq zarbadan gol bo'lish asosiy ehtimoli
  cornerAfterSaveProb: 0.36,      // seyvdan keyin burchak to'pi
  cornerAfterMissProb: 0.14,      // noaniq zarbadan keyin burchak to'pi
  yellowCardBaseProb: 0.28,       // foul uchun sariq kartochka
  directRedBaseProb: 0.012,       // to'g'ridan-to'g'ri qizil kartochka
  assistProb: 0.80,               // golda assistent qayd etilishi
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
    onField.push({
      id: p.id,
      name: p.name,
      position: p.position,
      role: p.role,
      rating: p.rating,
      isGk: slotIdx === 0,
      slot: slotIdx,
      energy: 100,
      yellowCards: 0,
      redCard: false,
      profile: p,
    });
  });

  const startSet = new Set(startIds);
  const bench = all
    .filter((p) => !startSet.has(p.id))
    .map((p) => ({
      id: p.id,
      name: p.name,
      position: p.position,
      role: p.role,
      rating: p.rating,
      profile: p,
    }));

  return {
    userId: team.userId ? String(team.userId) : '',
    name: team.name || `Klub ${index + 1}`,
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

  // Qizil kartochka o'yinchi sonini kamaytirganda jamoa kuchi pasayadi
  const countFactor = Math.pow(clamp(field.length, 6, 11) / 11, 0.85);
  return {
    att: att * countFactor,
    mid: mid * countFactor,
    def: def * countFactor,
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
      corners: [0, 0],
      fouls: [0, 0],
      yellowCards: [0, 0],
      redCards: [0, 0],
    },
    lastFoulMinute: -99,
    playerPerf,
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
    outId: outPlayer.id,
    out: outPlayer.name,
    inId: entered.id,
    in: entered.name,
  });
  return ev;
}

function sendOffPlayer(state, teamIdx, playerEntry) {
  const t = state.teams[teamIdx];
  const idx = t.onField.findIndex((p) => p.id === playerEntry.id);
  if (idx === -1) return;
  t.onField.splice(idx, 1);
  t.sentOff.push({ id: playerEntry.id, name: playerEntry.name, position: playerEntry.position });
  // Agar GK chetlatilsa, eng himoyachi maydon o'yinchisi vaqtincha darvozaga turadi
  if (playerEntry.isGk && t.onField.length) {
    t.onField[0].isGk = true;
  }
}

function resolveShotSequence(state, minute, attIdx, defIdx, A, D, sd, outfieldA, gkD, rnd, newEvents, dangerBonus = 0) {
  const shooter = pickWeighted(
    outfieldA,
    (p) => (p.role === 'FWD' ? 3.2 : p.role === 'MID' ? 1.7 : 0.5) * (0.6 + p.profile.att / 140) * (0.7 + p.energy / 300),
    rnd
  );
  if (!shooter) return;
  state.stats.shots[attIdx] += 1;

  const onTargetProb = clamp(
    SIM_CONFIG.onTargetBaseProb + dangerBonus + (shooter.profile.finishing - sd.def) * 0.0045,
    0.22,
    0.72
  );
  if (rnd() < onTargetProb) {
    state.stats.shotsOnTarget[attIdx] += 1;
    const goalProb = clamp(
      SIM_CONFIG.goalBaseProb + dangerBonus * 0.6 + (shooter.profile.finishing - sd.gk) * 0.0065,
      0.10,
      0.58
    );

    if (rnd() < goalProb) {
      state.score[attIdx] += 1;
      bumpPerf(state, shooter.id, 40);
      const assistCands = outfieldA.filter((p) => p.id !== shooter.id);
      const assister = assistCands.length && rnd() < SIM_CONFIG.assistProb
        ? pickWeighted(assistCands, (p) => (p.role === 'MID' ? 2.8 : p.role === 'FWD' ? 1.8 : 0.8) * (0.6 + p.profile.passing / 140), rnd)
        : null;
      if (assister) bumpPerf(state, assister.id, 22);
      const goalEv = pushEvent(state, {
        minute,
        type: 'goal',
        team: attIdx,
        teamName: A.name,
        playerId: shooter.id,
        player: shooter.name,
        assistId: assister ? assister.id : '',
        assist: assister ? assister.name : '',
        score: [...state.score],
      });
      state.scorers.push({
        team: attIdx,
        teamName: A.name,
        playerId: shooter.id,
        player: shooter.name,
        assistId: assister ? assister.id : '',
        assist: assister ? assister.name : '',
        minute,
      });
      newEvents.push(goalEv);
    } else {
      bumpPerf(state, shooter.id, 6);
      if (gkD) bumpPerf(state, gkD.id, 18);
      newEvents.push(pushEvent(state, {
        minute,
        type: 'save',
        team: defIdx,
        teamName: D.name,
        playerId: gkD ? gkD.id : '',
        player: gkD ? gkD.name : 'Darvozabon',
        shooter: shooter.name,
      }));
      if (rnd() < SIM_CONFIG.cornerAfterSaveProb) {
        state.stats.corners[attIdx] += 1;
        bumpPerf(state, shooter.id, 3);
        newEvents.push(pushEvent(state, {
          minute,
          type: 'corner',
          team: attIdx,
          teamName: A.name,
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
    }));
    if (rnd() < SIM_CONFIG.cornerAfterMissProb) {
      state.stats.corners[attIdx] += 1;
      newEvents.push(pushEvent(state, {
        minute,
        type: 'corner',
        team: attIdx,
        teamName: A.name,
        player: shooter.name,
      }));
    }
  }
}

function simulateMinute(state, minute, seed) {
  if (minute <= state.simulatedMinute || minute > 120) return [];
  const rnd = minuteRng(seed || state.seed, minute);
  const newEvents = [];

  // Charchash: maydondagi har bir o'yinchining energiyasi kamayadi
  for (const t of state.teams) {
    for (const p of t.onField) {
      p.energy = Math.max(25, p.energy - p.profile.drain);
    }
  }

  const s0 = teamStrength(state.teams[0]);
  const s1 = teamStrength(state.teams[1]);
  const midSum = s0.mid + s1.mid || 1;
  const basePoss0 = clamp(s0.mid / midSum, 0.25, 0.75);
  const tickPoss0 = clamp(basePoss0 + (rnd() - 0.5) * 0.14, 0.2, 0.8);
  state.possessionTicks[0] += tickPoss0;
  state.possessionTicks[1] += 1 - tickPoss0;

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
    // 1) Xavfli hujum -> mantiqan zarba (gol/seyv/noaniq) yoki burchak to'pi bilan tugaydi
    const carrier = pickWeighted(outfieldA, (p) => (p.role === 'FWD' ? 3 : p.role === 'MID' ? 2 : 0.6), rnd);
    state.stats.attacks[attIdx] += 1;
    state.stats.dangerousAttacks[attIdx] += 1;
    bumpPerf(state, carrier.id, 3);
    newEvents.push(pushEvent(state, {
      minute,
      type: 'dangerous_attack',
      team: attIdx,
      teamName: A.name,
      playerId: carrier.id,
      player: carrier.name,
    }));

    const follow = rnd();
    const shotCut = clamp(SIM_CONFIG.shotFromDangerProb + (attVsDef - 0.5) * 0.16, 0.55, 0.85);
    if (follow < shotCut) {
      resolveShotSequence(state, minute, attIdx, defIdx, A, D, sd, outfieldA, gkD, rnd, newEvents, 0.05);
    } else if (follow < shotCut + SIM_CONFIG.cornerFromDangerProb) {
      state.stats.corners[attIdx] += 1;
      newEvents.push(pushEvent(state, {
        minute,
        type: 'corner',
        team: attIdx,
        teamName: A.name,
        playerId: carrier.id,
        player: carrier.name,
      }));
    }
  } else if (roll < c2 && outfieldA.length) {
    // 2) Oddiy hujum -> ayrim hollarda zarba yoki burchakka aylanadi
    const carrier = pickWeighted(outfieldA, (p) => (p.role === 'MID' ? 2.4 : p.role === 'FWD' ? 1.8 : 0.9), rnd);
    state.stats.attacks[attIdx] += 1;
    bumpPerf(state, carrier.id, 1.5);
    newEvents.push(pushEvent(state, {
      minute,
      type: 'attack',
      team: attIdx,
      teamName: A.name,
      playerId: carrier.id,
      player: carrier.name,
    }));

    const follow = rnd();
    const shotCut = clamp(SIM_CONFIG.shotFromAttackProb + (attVsDef - 0.5) * 0.12, 0.15, 0.40);
    if (follow < shotCut) {
      resolveShotSequence(state, minute, attIdx, defIdx, A, D, sd, outfieldA, gkD, rnd, newEvents, -0.02);
    } else if (follow < shotCut + SIM_CONFIG.cornerFromAttackProb) {
      state.stats.corners[attIdx] += 1;
      newEvents.push(pushEvent(state, {
        minute,
        type: 'corner',
        team: attIdx,
        teamName: A.name,
        playerId: carrier.id,
        player: carrier.name,
      }));
    }
  } else if (roll < c3 && outfieldD.length && outfieldA.length) {
    // 3) Foul -> Jarima zarbasi + mantiqiy Sariq / Qizil kartochka (ketma-ket emas!)
    state.lastFoulMinute = minute;
    const fouler = pickWeighted(
      outfieldD,
      (p) => (p.role === 'DEF' ? 2.1 : p.role === 'MID' ? 1.5 : 0.7) * (0.7 + p.profile.aggression / 140),
      rnd
    );
    const victim = pickWeighted(outfieldA, (p) => (p.role === 'FWD' ? 2.2 : 1.2), rnd);
    state.stats.fouls[defIdx] += 1;
    bumpPerf(state, fouler.id, -2);
    bumpPerf(state, victim.id, 3);

    newEvents.push(pushEvent(state, {
      minute,
      type: 'free_kick',
      team: attIdx,
      teamName: A.name,
      playerId: victim.id,
      player: victim.name,
      foulBy: fouler.name,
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
  } else if (roll < c4 && outfieldA.length) {
    // 4) Ofsayd
    const offPlayer = pickWeighted(outfieldA, (p) => (p.role === 'FWD' ? 3.5 : p.role === 'MID' ? 0.9 : 0.2), rnd);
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
  return pushEvent(state, {
    minute: 45,
    type: 'halftime',
    team: null,
    teamName: '',
    score: [...state.score],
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
  return {
    possession: [poss0, poss1],
    attacks: [...(state.stats.attacks || [0, 0])],
    dangerousAttacks: [...(state.stats.dangerousAttacks || [0, 0])],
    shots: [...state.stats.shots],
    shotsOnTarget: [...state.stats.shotsOnTarget],
    corners: [...state.stats.corners],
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

  return {
    score: [...state.score],
    extraTimeScore: state.extraTimeScore || null,
    penaltyScore: pen,
    winner,
    decidedBy,
    stats: computeStatsView(state),
    events: state.events,
    scorers: state.scorers,
    mvp,
    playerStats,
  };
}

function teamsSnapshot(state) {
  return state.teams.map((t) => ({
    userId: t.userId,
    name: t.name,
    subsMade: t.subsMade,
    onField: t.onField.map((p) => ({
      id: p.id,
      name: p.name,
      position: p.position,
      rating: p.rating,
      isGk: !!p.isGk,
      energy: Math.round(p.energy),
      yellowCards: p.yellowCards,
    })),
    bench: t.bench.map((p) => ({
      id: p.id,
      name: p.name,
      position: p.position,
      rating: p.rating,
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
