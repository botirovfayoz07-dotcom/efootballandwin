// Mini futbol matchi — serverda hisoblanadi (pure funksiya, baza yo'q). Mini app natijani animatsiya qilib ko'rsatadi.
// Qoidalar:
//  - Zamena va tactika faqat o'yin to'xtaganda qo'llaniladi (gol, yarim vaqt, boshlanish).
//  - Asosiy o'yinchi zamenaga chiqsa, shu o'yinda qayta tushmaydi. Zamena soni cheklangan (maxSubs).
//  - Charchash: energiya o'yin davomida kamayadi; chidamlilik (stamina) qancha yuqori bo'lsa, shuncha sekin tushadi.
//  - Extra vaqt admin sozlamasi bilan yoqiladi/o'chadi. Penaltilar faqat extra vaqt ham durang bo'lsa o'ynaladi.

const TACTICS = ['normal', 'attack', 'defense'];

// O'yin to'xtaganda (stoppage) jarayonni to'xtatish signali. simulate() uni ushlab, holatni qaytaradi.
class PauseSignal {
  constructor(info) {
    this.info = info;
  }
}
const STAT_FALLBACK = (p, k) => (p.stats && Number.isFinite(p.stats[k]) ? p.stats[k] : p.rating);
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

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

function defaultSettings(s = {}) {
  return {
    matchMinutes: clamp(Math.floor(Number(s.matchMinutes) || 6), 3, 90),
    extraTimeEnabled: s.extraTimeEnabled !== false,
    extraMinutes: clamp(Math.floor(Number(s.extraMinutes) || 3), 1, 30),
    maxSubs: clamp(Math.floor(Number(s.maxSubs) || 3), 0, 11),
    decisionSeconds: clamp(Math.floor(Number(s.decisionSeconds) || 30), 10, 300), // to'xtashda qaror uchun vaqt
    rewardWinCoins: clamp(Math.floor(Number(s.rewardWinCoins) || 0), 0, 1000000), // g'alaba uchun coin
    rewardWinGold: clamp(Math.floor(Number(s.rewardWinGold) || 0), 0, 100000), // g'alaba uchun gold
  };
}

// Har bir o'yinchi uchun kerakli ko'rsatkichlar
function playerProfile(p) {
  const isGk = p.position === 'GK';
  return {
    id: String(p.id),
    name: p.name,
    position: p.position,
    isGk,
    finishing: STAT_FALLBACK(p, 'finishing'),
    attack: avg([STAT_FALLBACK(p, 'finishing'), STAT_FALLBACK(p, 'dribbling'), STAT_FALLBACK(p, 'speed'), STAT_FALLBACK(p, 'ballControl')]),
    mid: avg([STAT_FALLBACK(p, 'lowPass'), STAT_FALLBACK(p, 'loftedPass'), STAT_FALLBACK(p, 'tightPossession'), STAT_FALLBACK(p, 'ballControl')]),
    def: avg([STAT_FALLBACK(p, 'tackling'), STAT_FALLBACK(p, 'defAwareness'), STAT_FALLBACK(p, 'defEngage'), STAT_FALLBACK(p, 'physicalContact')]),
    gk: isGk ? avg([STAT_FALLBACK(p, 'gkReflexes'), STAT_FALLBACK(p, 'gkCatching'), STAT_FALLBACK(p, 'gkParrying'), STAT_FALLBACK(p, 'gkReach')]) : 0,
    drain: 0.5 + (99 - clamp(STAT_FALLBACK(p, 'stamina'), 1, 99)) / 200,
  };
}

// Jamoa: { name, players: [...], starters: [id x11] }. Birinchi 11 — boshlang'ich tarkib, qolgani zaxira.
function buildTeam(team, index) {
  const all = (team.players || []).map(playerProfile);
  const byId = new Map(all.map((p) => [p.id, p]));
  const startIds = (team.starters && team.starters.length ? team.starters : all.slice(0, 11).map((p) => p.id)).map(String);
  if (startIds.length !== 11) throw new Error(`Jamoa ${index}: 11 ta boshlang'ich o'yinchi kerak`);
  const starters = startIds.map((id) => {
    const p = byId.get(id);
    if (!p) throw new Error(`Jamoa ${index}: o'yinchi topilmadi (${id})`);
    return p;
  });
  if (starters.filter((p) => p.isGk).length !== 1) throw new Error(`Jamoa ${index}: aynan 1 ta darvozabon kerak`);
  const onField = new Map(starters.map((p) => [p.id, { p, energy: 100 }]));
  const bench = all.filter((p) => !startIds.includes(p.id));
  return { name: team.name || `Jamoa ${index + 1}`, onField, bench, used: new Set(), subsMade: 0, tactic: 'normal' };
}

function teamStrength(t) {
  const field = [...t.onField.values()];
  const factor = (e) => 0.75 + (0.25 * e.energy) / 100;
  const mult = t.tactic === 'attack' ? { a: 1.15, d: 0.9 } : t.tactic === 'defense' ? { a: 0.9, d: 1.15 } : { a: 1, d: 1 };
  const outfield = field.filter((e) => !e.p.isGk);
  const gk = field.find((e) => e.p.isGk);
  return {
    att: avg(outfield.map((e) => e.p.attack * factor(e))) * mult.a,
    mid: avg(outfield.map((e) => e.p.mid * factor(e))),
    def: avg(outfield.map((e) => e.p.def * factor(e))) * mult.d,
    gk: gk ? gk.p.gk * factor(gk) : 0,
  };
}

function pickScorer(t, rnd) {
  const cands = [...t.onField.values()].filter((e) => !e.p.isGk);
  const weights = cands.map((e) => Math.max(1, e.p.attack * (0.6 + e.energy / 250)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  for (let i = 0; i < cands.length; i++) {
    r -= weights[i];
    if (r <= 0) return cands[i].p;
  }
  return cands[cands.length - 1].p;
}

function applyStoppage(state, minute, plan, events) {
  // Zamenalar (rejalashtirilgan minutdan keyin, birinchi to'xtashda)
  for (const s of plan.subs) {
    if (s.done || s.minute > minute) continue;
    s.done = true;
    const t = state.teams[s.team];
    const out = t.onField.get(String(s.outId));
    const inn = t.bench.find((p) => p.id === String(s.inId));
    if (!out || !inn || t.used.has(inn.id) || t.subsMade >= state.settings.maxSubs) {
      events.push({ minute, type: 'sub_rejected', team: s.team, detail: 'Zamena bajarilmadi (qoida buzilgan yoki limit tugagan)' });
      continue;
    }
    t.onField.delete(out.p.id);
    t.used.add(out.p.id);
    t.onField.set(inn.id, { p: inn, energy: 100 });
    t.bench = t.bench.filter((p) => p.id !== inn.id);
    t.subsMade += 1;
    events.push({ minute, type: 'sub', team: s.team, out: out.p.name, in: inn.name });
  }
  // Tactika (o'yin to'xtaganda qo'llaniladi)
  for (const tc of plan.tactics) {
    if (tc.done || tc.minute > minute) continue;
    tc.done = true;
    state.teams[tc.team].tactic = TACTICS.includes(tc.tactic) ? tc.tactic : 'normal';
    events.push({ minute, type: 'tactic', team: tc.team, tactic: state.teams[tc.team].tactic });
  }
}

// Har bir to'xtashda: avval pauza tekshiriladi (qaror berish uchun), keyin rejalashtirilgan zamena/tactika qo'llanadi.
function stop(state, minute, kind, plan, events) {
  const idx = state.stopIndex++;
  if (state.stopAt !== undefined && idx === state.stopAt) {
    throw new PauseSignal({ index: idx, minute, kind });
  }
  applyStoppage(state, minute, plan, events);
}

function stopOrPause(state, minute, kind, plan, events) {
  try {
    stop(state, minute, kind, plan, events);
  } catch (e) {
    if (e instanceof PauseSignal) {
      e.info.events = events;
      e.info.score = [...state.score];
      e.info.teams = snapshot(state);
    }
    throw e;
  }
}

function playMinutes(state, fromMinute, toMinute, plan, rnd, events, half) {
  for (let m = fromMinute; m < toMinute; m++) {
    const minute = m + 1;
    // Charchash
    for (const t of state.teams) for (const e of t.onField.values()) e.energy = Math.max(0, e.energy - e.p.drain);

    const sA = teamStrength(state.teams[0]);
    const sB = teamStrength(state.teams[1]);
    const possA = sA.mid / (sA.mid + sB.mid || 1);
    // Har daqiqada ikkala jamoa ham hujum qilishi mumkin; egalik va hujum/himoya nisbati imkoniyatni belgilaydi
    let scored = false;
    for (const attIdx of [0, 1]) {
      const A = state.teams[attIdx], D = state.teams[1 - attIdx];
      const sa = attIdx === 0 ? sA : sB, sd = attIdx === 0 ? sB : sA;
      const poss = attIdx === 0 ? possA : 1 - possA;
      const shotChance = clamp(0.35 * (poss * 2) * ((2 * sa.att) / (sa.att + sd.def || 1)), 0.02, 0.6);
      if (rnd() < shotChance) {
        const shooter = pickScorer(A, rnd);
        const goalChance = clamp(0.25 + 0.25 * (shooter.finishing / 99) - 0.2 * (sd.gk / 99), 0.05, 0.7);
        const isGoal = rnd() < goalChance;
        events.push({ minute, type: isGoal ? 'goal' : 'shot', team: attIdx, player: shooter.name });
        if (isGoal) {
          state.score[attIdx] += 1;
          scored = true;
        }
      }
    }
    if (scored) stopOrPause(state, minute, 'goal', plan, events);
    if (half && minute === half) {
      events.push({ minute, type: 'halftime', score: [...state.score] });
      stopOrPause(state, minute, 'halftime', plan, events);
    }
  }
}

function takePenalties(state, rnd, events) {
  const kickers = (t) => [...t.onField.values()].map((e) => e.p).filter((p) => !p.isGk).sort((a, b) => b.finishing - a.finishing);
  const ka = kickers(state.teams[0]), kb = kickers(state.teams[1]);
  const gkA = [...state.teams[0].onField.values()].find((e) => e.p.isGk).p;
  const gkB = [...state.teams[1].onField.values()].find((e) => e.p.isGk).p;
  const score = [0, 0];
  const kick = (team, shooter, gk) => {
    const chance = clamp(0.75 + 0.2 * (shooter.finishing / 99) - 0.25 * (gk.gk / 99), 0.1, 0.95);
    const ok = rnd() < chance;
    if (ok) score[team] += 1;
    events.push({ type: 'penalty', team, player: shooter.name, goal: ok });
  };
  for (let r = 0; r < 5; r++) {
    kick(0, ka[r % ka.length], gkB);
    kick(1, kb[r % kb.length], gkA);
  }
  let round = 5;
  while (score[0] === score[1] && round < 25) {
    kick(0, ka[round % ka.length], gkB);
    kick(1, kb[round % kb.length], gkA);
    round += 1;
  }
  return score;
}

/**
 * simulate(input) → { events, score, winner, decidedBy, penaltyScore? }
 * input = {
 *   teams: [ {name, players:[{id,name,position,rating,stats}], starters:[11 id]} , ... ],
 *   settings: {matchMinutes, extraTimeEnabled, extraMinutes, penaltiesEnabled, maxSubs},
 *   plan: { subs: [{team, minute, outId, inId}], tactics: [{team, minute, tactic}] },
 *   seed: number
 * }
 */
function snapshot(state) {
  return state.teams.map((t) => ({
    name: t.name,
    tactic: t.tactic,
    subsMade: t.subsMade,
    onField: [...t.onField.values()].map((e) => ({ id: e.p.id, name: e.p.name, position: e.p.position, energy: Math.round(e.energy) })),
    bench: t.bench.map((p) => ({ id: p.id, name: p.name, position: p.position })),
    used: [...t.used],
  }));
}

function simulate(input, opts = {}) {
  try {
    return runMatch(input, opts);
  } catch (e) {
    if (!(e instanceof PauseSignal)) throw e;
    return { paused: true, stoppage: e.info, events: e.info.events || [], score: e.info.score, teams: e.info.teams };
  }
}

function runMatch(input, opts) {
  const settings = defaultSettings(input.settings);
  const rnd = mulberry32(Number(input.seed) || 1);
  const plan = {
    subs: (input.plan?.subs || []).map((s) => ({ ...s, team: Number(s.team), minute: Number(s.minute) })),
    tactics: (input.plan?.tactics || []).map((t) => ({ ...t, team: Number(t.team), minute: Number(t.minute) })),
  };
  const state = {
    settings,
    teams: [buildTeam(input.teams[0], 0), buildTeam(input.teams[1], 1)],
    score: [0, 0],
    stopIndex: 0,
    stopAt: opts.stopAt,
  };
  const events = [{ minute: 0, type: 'kickoff' }];
  try {
    stop(state, 0, 'kickoff', plan, events);
  } catch (e) {
    if (e instanceof PauseSignal) {
      e.info.events = events;
      e.info.score = [...state.score];
      e.info.teams = snapshot(state);
    }
    throw e;
  }

  const half = Math.floor(settings.matchMinutes / 2);
  playMinutes(state, 0, settings.matchMinutes, plan, rnd, events, half);
  events.push({ minute: settings.matchMinutes, type: 'fulltime', score: [...state.score] });

  let decidedBy = 'regulation';
  if (state.score[0] === state.score[1] && settings.extraTimeEnabled) {
    events.push({ minute: settings.matchMinutes, type: 'extra_time_start' });
    stopOrPause(state, settings.matchMinutes, 'extra_time', plan, events);
    const etHalf = settings.matchMinutes + Math.floor(settings.extraMinutes / 2);
    playMinutes(state, settings.matchMinutes, settings.matchMinutes + settings.extraMinutes, plan, rnd, events, etHalf);
    decidedBy = 'extra_time';
  }

  // Penaltilar faqat extra vaqt o'ynalgandan keyin durang bo'lsa
  let penaltyScore;
  if (state.score[0] === state.score[1] && decidedBy === 'extra_time') {
    events.push({ type: 'penalties_start' });
    penaltyScore = takePenalties(state, rnd, events);
    decidedBy = 'penalties';
  }

  const winner =
    state.score[0] !== state.score[1] ? (state.score[0] > state.score[1] ? 0 : 1)
    : penaltyScore && penaltyScore[0] !== penaltyScore[1] ? (penaltyScore[0] > penaltyScore[1] ? 0 : 1)
    : null;

  return {
    paused: false,
    events,
    score: state.score,
    penaltyScore: penaltyScore || null,
    winner,
    decidedBy: winner === null ? 'draw' : decidedBy,
    teams: state.teams.map((t) => ({ name: t.name, subsMade: t.subsMade })),
  };
}

module.exports = { simulate, defaultSettings, mulberry32, TACTICS, PauseSignal };
