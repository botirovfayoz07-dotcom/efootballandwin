const mongoose = require('mongoose');
const Tournament = require('../models/Tournament');
const TournamentParticipant = require('../models/TournamentParticipant');
const TournamentMatch = require('../models/TournamentMatch');
const TournamentStat = require('../models/TournamentStat');
const MiniMatch = require('../models/MiniMatch');
const User = require('../models/User');
const { AppError } = require('../errors');
const { broadcast } = require('../realtime/emitter');
const { notifyUser, notifyMany } = require('./notifyService');
const { runIdempotent } = require('./idempotency');
const { saveImage } = require('./photoStore');
const miniMatchService = require('./miniMatchService');

const FORMATS = ['playoff', 'group_playoff', 'league'];
const STATUSES = ['upcoming', 'active', 'paused', 'finished'];
const PLAYOFF_SIZES = [4, 8, 16, 32];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const escHtml = (s = '') => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function roundKey(stage, round) {
  return `${String(stage || 'league')}:${Number(round) || 1}`;
}

function isRoundStarted(tournament, stage, round) {
  if (!tournament?.roundControl) return true;
  const list = Array.isArray(tournament.openRounds) ? tournament.openRounds : [];
  return list.includes(roundKey(stage, round));
}

function roundTitleFor(stage, round, sampleLabel = '') {
  if (stage === 'playoff') return sampleLabel || `${round}-bosqich`;
  if (stage === 'group') return `Guruh · ${round}-tur`;
  return `${round}-tur`;
}

function matchWebAppButton(miniMatchId) {
  const base = process.env.WEBAPP_URL || '';
  if (!/^https:\/\//.test(base)) return {};
  const url = `${base}${base.includes('?') ? '&' : '?'}mm=${miniMatchId}`;
  return { reply_markup: { inline_keyboard: [[{ text: "⚽ O'yinga kirish", web_app: { url } }]] } };
}

function roundLabelFor(roundSize) {
  if (roundSize === 2) return 'Final';
  if (roundSize === 4) return 'Yarim final';
  if (roundSize === 8) return '1/4 final';
  if (roundSize === 16) return '1/8 final';
  if (roundSize === 32) return '1/16 final';
  return `${roundSize} talik bosqich`;
}

function emitUpdate(tournamentId) {
  broadcast('tournament:update', { tournamentId: String(tournamentId) });
}

function normalizeInput(body = {}, existing = null) {
  const name = body.name !== undefined ? String(body.name).trim() : existing?.name;
  if (!name || name.length < 3 || name.length > 80) {
    throw new AppError(400, "Turnir nomi 3–80 belgi bo'lsin");
  }
  const format = body.format !== undefined ? String(body.format) : (existing?.format || 'playoff');
  if (!FORMATS.includes(format)) throw new AppError(400, "Noto'g'ri turnir formati");

  const maxParticipants = Number(body.maxParticipants ?? existing?.maxParticipants ?? 8);
  if (!Number.isInteger(maxParticipants) || maxParticipants < 4 || maxParticipants > 32) {
    throw new AppError(400, "Ishtirokchilar soni 4 dan 32 gacha bo'lishi kerak");
  }
  if (format === 'playoff' && !PLAYOFF_SIZES.includes(maxParticipants)) {
    throw new AppError(400, "Play-off formatida ishtirokchilar soni 4, 8, 16 yoki 32 bo'lishi kerak");
  }

  const status = body.status !== undefined ? String(body.status) : (existing?.status || 'upcoming');
  if (!STATUSES.includes(status)) throw new AppError(400, "Noto'g'ri turnir holati");

  const logoUrl = body.logoUrl !== undefined ? saveImage('tournament', body.logoUrl) : (existing?.logoUrl || '');
  const description = body.description !== undefined ? String(body.description || '').slice(0, 1000) : (existing?.description || '');
  const allowSelfJoin = body.allowSelfJoin !== undefined ? !!body.allowSelfJoin : (existing?.allowSelfJoin !== false);
  const rawDl = body.roundDeadlineHours ?? existing?.roundDeadlineHours ?? 0;
  const roundDeadlineHours = clamp(Math.floor(Number(rawDl) || 0), 0, 168);

  const startAt = body.startAt ? new Date(body.startAt) : (body.startAt === '' ? null : (existing?.startAt || null));
  const endAt = body.endAt ? new Date(body.endAt) : (body.endAt === '' ? null : (existing?.endAt || null));
  if (startAt && Number.isNaN(startAt.getTime())) throw new AppError(400, "Boshlanish vaqti noto'g'ri");
  if (endAt && Number.isNaN(endAt.getTime())) throw new AppError(400, "Tugash vaqti noto'g'ri");

  const fc = body.formatConfig || {};
  const groupSize = clamp(Math.floor(Number(fc.groupSize ?? existing?.formatConfig?.groupSize ?? 4)), 2, 8);
  const advancePerGroup = clamp(Math.floor(Number(fc.advancePerGroup ?? existing?.formatConfig?.advancePerGroup ?? 2)), 1, Math.max(1, groupSize - 1));
  const leagueRounds = Number(fc.leagueRounds ?? existing?.formatConfig?.leagueRounds ?? 1) === 2 ? 2 : 1;

  const ms = body.matchSettings || {};
  const exMs = existing?.matchSettings || {};
  const durationMinutes = clamp(Math.floor(Number(ms.durationMinutes ?? exMs.durationMinutes ?? 3)), 1, 15);
  const maxSubs = clamp(Math.floor(Number(ms.maxSubs ?? exMs.maxSubs ?? 3)), 0, 11);

  const rw = body.rewards || {};
  const exRw = existing?.rewards || {};
  const slotRw = (k) => ({
    coins: Math.max(0, Math.floor(Number(rw[k]?.coins ?? exRw[k]?.coins ?? 0))),
    gold: Math.max(0, Math.floor(Number(rw[k]?.gold ?? exRw[k]?.gold ?? 0))),
    label: String(rw[k]?.label ?? exRw[k]?.label ?? '').slice(0, 80),
  });

  return {
    name,
    logoUrl,
    description,
    format,
    maxParticipants,
    status,
    allowSelfJoin,
    roundDeadlineHours,
    startAt,
    endAt,
    formatConfig: { groupSize, advancePerGroup, leagueRounds },
    matchSettings: {
      durationMinutes,
      maxSubs,
      allowExtraTime: ms.allowExtraTime !== undefined ? !!ms.allowExtraTime : (exMs.allowExtraTime !== false),
      allowPenalties: ms.allowPenalties !== undefined ? !!ms.allowPenalties : (exMs.allowPenalties !== false),
      allowDrawLeague: ms.allowDrawLeague !== undefined ? !!ms.allowDrawLeague : (exMs.allowDrawLeague !== false),
      allowDrawGroup: ms.allowDrawGroup !== undefined ? !!ms.allowDrawGroup : (exMs.allowDrawGroup !== false),
      playoffExtraTime: ms.playoffExtraTime !== undefined ? !!ms.playoffExtraTime : (exMs.playoffExtraTime !== false),
      playoffPenalties: ms.playoffPenalties !== undefined ? !!ms.playoffPenalties : (exMs.playoffPenalties !== false),
    },
    rewards: {
      first: slotRw('first'),
      second: slotRw('second'),
      third: slotRw('third'),
      description: String(rw.description ?? exRw.description ?? '').slice(0, 300),
    },
  };
}

function serializeTournament(t, extra = {}) {
  return {
    id: String(t._id),
    name: t.name,
    logoUrl: t.logoUrl || '',
    description: t.description || '',
    format: t.format,
    maxParticipants: t.maxParticipants,
    status: t.status,
    currentStage: t.currentStage || 'registration',
    roundControl: !!t.roundControl,
    openRounds: Array.isArray(t.openRounds) ? t.openRounds : [],
    roundDeadlineHours: Number(t.roundDeadlineHours) || 0,
    roundDeadlines: t.roundDeadlines && typeof t.roundDeadlines === 'object' ? t.roundDeadlines : {},
    allowSelfJoin: t.allowSelfJoin !== false,
    startAt: t.startAt,
    endAt: t.endAt,
    formatConfig: t.formatConfig,
    matchSettings: t.matchSettings,
    rewards: t.rewards,
    winner: t.winner?.user ? { userId: String(t.winner.user), clubName: t.winner.clubName } : null,
    createdAt: t.createdAt,
    ...extra,
  };
}

function rulesForMatch(tournament, stage) {
  const ms = tournament.matchSettings || {};
  if (stage === 'playoff') {
    return {
      durationMinutes: ms.durationMinutes || 3,
      maxSubs: ms.maxSubs ?? 3,
      allowDraw: false,
      allowExtraTime: ms.playoffExtraTime !== false && ms.allowExtraTime !== false,
      allowPenalties: ms.playoffPenalties !== false && ms.allowPenalties !== false,
    };
  }
  const allowDraw = stage === 'league' ? ms.allowDrawLeague !== false : ms.allowDrawGroup !== false;
  return {
    durationMinutes: ms.durationMinutes || 3,
    maxSubs: ms.maxSubs ?? 3,
    allowDraw,
    allowExtraTime: !allowDraw && ms.allowExtraTime !== false,
    allowPenalties: !allowDraw && ms.allowPenalties !== false,
  };
}

/* ---------- Jadval / Setka generatorlari ---------- */
function generateRoundRobinPairs(userEntries, doubleRound = false) {
  const list = [...userEntries];
  if (list.length % 2 === 1) list.push(null); // bye
  const n = list.length;
  const rounds = [];
  const arr = [...list];

  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      if (a && b) pairs.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    // Birinchi element qoladi, qolganlari aylanadi
    const last = arr.pop();
    arr.splice(1, 0, last);
  }

  if (doubleRound) {
    const secondHalf = rounds.map((pairs) => pairs.map(([a, b]) => [b, a]));
    return [...rounds, ...secondHalf];
  }
  return rounds;
}

async function createPlayoffBracket(tournament, seededParticipants) {
  const count = seededParticipants.length;
  let size = 4;
  while (size < count && size < 32) size *= 2;
  if (count <= 2) size = 2;

  const totalRounds = Math.round(Math.log2(size));
  const createdByRound = [];

  // Oxirgi bosqichdan (Final) boshlab 1-bosqichgacha yaratamiz, shunda nextMatch havolalari tayyor bo'ladi
  for (let r = totalRounds; r >= 1; r--) {
    const roundSize = Math.pow(2, totalRounds - r + 1);
    const numMatches = roundSize / 2;
    const roundLabel = roundLabelFor(roundSize);
    const nextRoundMatches = createdByRound[0] || null;
    const roundDocs = [];

    for (let m = 0; m < numMatches; m++) {
      const nextMatchDoc = nextRoundMatches ? nextRoundMatches[Math.floor(m / 2)] : null;
      const nextSlot = nextRoundMatches ? (m % 2 === 0 ? 'home' : 'away') : null;
      const doc = await TournamentMatch.create({
        tournament: tournament._id,
        stage: 'playoff',
        group: '',
        round: r,
        roundSize,
        roundLabel,
        matchIndex: m,
        status: 'tbd',
        nextMatch: nextMatchDoc ? nextMatchDoc._id : null,
        nextSlot,
      });
      roundDocs.push(doc);
    }
    createdByRound.unshift(roundDocs);
  }

  // 1-bosqich juftliklari (1 vs size, 2 vs size-1...)
  const firstRound = createdByRound[0];
  const slots = new Array(size).fill(null);
  for (let i = 0; i < seededParticipants.length; i++) slots[i] = seededParticipants[i];

  for (let m = 0; m < firstRound.length; m++) {
    const matchDoc = firstRound[m];
    const home = slots[m * 2];
    const away = slots[m * 2 + 1];

    if (home && away) {
      await TournamentMatch.updateOne(
        { _id: matchDoc._id },
        {
          $set: {
            homeUser: home.user,
            awayUser: away.user,
            homeName: home.clubName,
            awayName: away.clubName,
            status: 'scheduled',
          },
        }
      );
    } else if (home || away) {
      const adv = home || away;
      const winnerSide = home ? 0 : 1;
      await TournamentMatch.updateOne(
        { _id: matchDoc._id },
        {
          $set: {
            homeUser: home ? home.user : null,
            awayUser: away ? away.user : null,
            homeName: home ? home.clubName : 'BYE',
            awayName: away ? away.clubName : 'BYE',
            status: 'finished',
            winnerSide,
            winnerUser: adv.user,
            decidedBy: 'bye',
            statsProcessed: true,
          },
        }
      );
      if (matchDoc.nextMatch) {
        await advanceWinnerToNextMatch(matchDoc.nextMatch, matchDoc.nextSlot, adv.user, adv.clubName);
      }
    }
  }
}

async function advanceWinnerToNextMatch(nextMatchId, slot, userId, clubName) {
  if (!nextMatchId || !slot || !userId) return;
  const setObj = slot === 'home' ? { homeUser: userId, homeName: clubName } : { awayUser: userId, awayName: clubName };
  const updated = await TournamentMatch.findByIdAndUpdate(nextMatchId, { $set: setObj }, { new: true });
  if (updated && updated.homeUser && updated.awayUser && updated.status === 'tbd') {
    await TournamentMatch.updateOne({ _id: updated._id, status: 'tbd' }, { $set: { status: 'scheduled' } });
  }
}

async function createGroupStageMatches(tournament, participants) {
  const gSize = tournament.formatConfig?.groupSize || 4;
  const numGroups = Math.max(2, Math.ceil(participants.length / gSize));
  const letters = 'ABCDEFGH'.split('');
  const groups = Array.from({ length: numGroups }, () => []);

  participants.forEach((p, idx) => {
    const gi = idx % numGroups;
    groups[gi].push(p);
  });

  for (let gi = 0; gi < groups.length; gi++) {
    const gLetter = letters[gi] || `G${gi + 1}`;
    const members = groups[gi];
    await TournamentParticipant.updateMany(
      { _id: { $in: members.map((m) => m._id) } },
      { $set: { group: gLetter } }
    );
    const rounds = generateRoundRobinPairs(members, false);
    for (let r = 0; r < rounds.length; r++) {
      for (let i = 0; i < rounds[r].length; i++) {
        const [a, b] = rounds[r][i];
        await TournamentMatch.create({
          tournament: tournament._id,
          stage: 'group',
          group: gLetter,
          round: r + 1,
          roundLabel: `${gLetter} guruhi · ${r + 1}-tur`,
          matchIndex: i,
          homeUser: a.user,
          awayUser: b.user,
          homeName: a.clubName,
          awayName: b.clubName,
          status: 'scheduled',
        });
      }
    }
  }
}

async function createLeagueMatches(tournament, participants) {
  const doubleRound = (tournament.formatConfig?.leagueRounds || 1) === 2;
  const rounds = generateRoundRobinPairs(participants, doubleRound);
  for (let r = 0; r < rounds.length; r++) {
    for (let i = 0; i < rounds[r].length; i++) {
      const [a, b] = rounds[r][i];
      await TournamentMatch.create({
        tournament: tournament._id,
        stage: 'league',
        group: '',
        round: r + 1,
        roundLabel: `${r + 1}-tur`,
        matchIndex: i,
        homeUser: a.user,
        awayUser: b.user,
        homeName: a.clubName,
        awayName: b.clubName,
        status: 'scheduled',
      });
    }
  }
}

/* ---------- Mukofotlarni berish (idempotent) ---------- */
async function grantTournamentRewards(tournamentId) {
  const t = await Tournament.findOneAndUpdate(
    { _id: tournamentId, status: 'finished', rewardsGranted: { $ne: true } },
    { $set: { rewardsGranted: true } },
    { new: true }
  ).lean();
  if (!t) return;

  const ranked = await TournamentParticipant.find({ tournament: tournamentId, finalRank: { $in: [1, 2, 3] } })
    .sort({ finalRank: 1 })
    .lean();

  const slots = [null, t.rewards?.first, t.rewards?.second, t.rewards?.third];
  const rankedUsers = typeof User?.find === 'function'
    ? await User.find({ _id: { $in: ranked.map((r) => r.user) } }).select('_id isBot').lean()
    : [];
  const botSet = new Set(rankedUsers.filter((u) => u.isBot).map((u) => String(u._id)));

  for (const p of ranked) {
    if (botSet.has(String(p.user))) continue;
    const rw = slots[p.finalRank];
    if (!rw) continue;
    const coins = Number(rw.coins) || 0;
    const gold = Number(rw.gold) || 0;
    if (!coins && !gold) continue;

    await runIdempotent({
      key: `tournament:${tournamentId}:${p.finalRank}:${p.user}`,
      type: 'tournament_reward',
      userId: p.user,
      run: async (session) => {
        await User.updateOne({ _id: p.user }, { $inc: { coins, goldCoins: gold } }, { session });
        return {
          result: { coins, gold, rank: p.finalRank },
          coinsDelta: coins,
          meta: { tournamentId: String(tournamentId), rank: p.finalRank, gold },
        };
      },
    });
    const parts = [];
    if (coins) parts.push(`${coins} coin`);
    if (gold) parts.push(`${gold} gold`);
    notifyUser(p.user, `🏆 <b>${t.name}</b> turnirida ${p.finalRank}-o'rin! Mukofot: ${parts.join(' va ')}.`);
  }
}

/* ---------- Yakunlash va bosqich o'tish ---------- */
async function finishTournamentInternal(tournamentId, championUser = null, secondUser = null) {
  const participants = await TournamentParticipant.find({ tournament: tournamentId })
    .sort({ 'stats.points': -1, 'stats.goalDiff': -1, 'stats.goalsFor': -1, 'stats.wins': -1 })
    .lean();

  if (participants.length) {
    if (championUser) {
      await TournamentParticipant.updateOne({ tournament: tournamentId, user: championUser }, { $set: { finalRank: 1 } });
      if (secondUser) {
        await TournamentParticipant.updateOne({ tournament: tournamentId, user: secondUser }, { $set: { finalRank: 2 } });
      }
      // 3-o'rin yarim finalda yutqazganlardan eng yaxshisiga
      const rest = participants.filter((p) => String(p.user) !== String(championUser) && String(p.user) !== String(secondUser));
      if (rest[0]) {
        await TournamentParticipant.updateOne({ _id: rest[0]._id }, { $set: { finalRank: 3 } });
      }
    } else {
      for (let i = 0; i < Math.min(3, participants.length); i++) {
        await TournamentParticipant.updateOne({ _id: participants[i]._id }, { $set: { finalRank: i + 1 } });
      }
    }
  }

  const champDoc = championUser
    ? participants.find((p) => String(p.user) === String(championUser))
    : participants[0];

  await Tournament.updateOne(
    { _id: tournamentId },
    {
      $set: {
        status: 'finished',
        currentStage: 'finished',
        winner: champDoc ? { user: champDoc.user, clubName: champDoc.clubName } : { user: null, clubName: '' },
      },
    }
  );
  await grantTournamentRewards(tournamentId);

  // Sovrinlar kabinetiga turnir kuboklari va individual mukofotlarni yozish (idempotent)
  if (typeof User?.updateOne === 'function') {
    try {
      const tDoc = await Tournament.findById(tournamentId).select('name').lean();
      const tName = tDoc?.name || 'Turnir';
      const awardTrophy = async (uid, { key, icon, title, subtitle }) => {
        if (!uid) return;
        await User.updateOne(
          { _id: uid, isBot: { $ne: true }, 'trophies.key': { $ne: key } },
          { $push: { trophies: { key, icon, title, subtitle, earnedAt: new Date() } } }
        );
      };
      const finalRanked = await TournamentParticipant.find({ tournament: tournamentId, finalRank: { $in: [1, 2, 3] } }).lean();
      const rankIcons = { 1: ['🏆', 'Chempion'], 2: ['🥈', 'Finalchi (2-o‘rin)'], 3: ['🥉', '3-o‘rin'] };
      for (const r of finalRanked) {
        const meta = rankIcons[r.finalRank];
        if (!meta) continue;
        await awardTrophy(r.user, {
          key: `tr:${tournamentId}:rank:${r.finalRank}`,
          icon: meta[0],
          title: `${tName} — ${meta[1]}`,
          subtitle: 'Turnir sovrini',
        });
      }
      if (typeof TournamentStat?.find === 'function') {
        const statsRows = await TournamentStat.find({ tournament: tournamentId }).lean();
        const bestScorer = [...statsRows].filter((s) => s.goals > 0).sort((a, b) => b.goals - a.goals || b.assists - a.assists)[0];
        if (bestScorer) {
          await awardTrophy(bestScorer.user, {
            key: `tr:${tournamentId}:top_scorer`,
            icon: '👟',
            title: `${tName} — Eng yaxshi to‘purar`,
            subtitle: `${bestScorer.playerName} (${bestScorer.goals} gol)`,
          });
        }
        const bestMvp = [...statsRows].filter((s) => s.mvps > 0).sort((a, b) => b.mvps - a.mvps || b.goals - a.goals)[0];
        if (bestMvp) {
          await awardTrophy(bestMvp.user, {
            key: `tr:${tournamentId}:top_mvp`,
            icon: '⭐',
            title: `${tName} — Turnir MVP`,
            subtitle: `${bestMvp.playerName} (${bestMvp.mvps} MVP)`,
          });
        }
      }
    } catch (e) {
      console.error('awardTournamentTrophies:', e.message);
    }
  }

  emitUpdate(tournamentId);
}

async function checkStageProgression(tournament, finishedMatch) {
  if (finishedMatch.stage === 'playoff') {
    if (finishedMatch.nextMatch && finishedMatch.winnerUser) {
      const winnerName = finishedMatch.winnerSide === 0 ? finishedMatch.homeName : finishedMatch.awayName;
      await advanceWinnerToNextMatch(finishedMatch.nextMatch, finishedMatch.nextSlot, finishedMatch.winnerUser, winnerName);
      await autoStartBotMatches(tournament._id);
    } else if (!finishedMatch.nextMatch) {
      // Final yakunlandi!
      const runnerUp = finishedMatch.winnerSide === 0 ? finishedMatch.awayUser : finishedMatch.homeUser;
      await finishTournamentInternal(tournament._id, finishedMatch.winnerUser, runnerUp);
    }
    return;
  }

  // Guruh yoki Liga bosqichidagi qolgan matchlarni tekshirish
  const remaining = await TournamentMatch.countDocuments({
    tournament: tournament._id,
    stage: finishedMatch.stage,
    status: { $ne: 'finished' },
  });
  if (remaining > 0) {
    await autoStartBotMatches(tournament._id);
    return;
  }

  if (finishedMatch.stage === 'league') {
    await finishTournamentInternal(tournament._id);
    return;
  }

  if (finishedMatch.stage === 'group' && tournament.format === 'group_playoff') {
    // Har bir guruhdan eng yaxshi N klub Play-offga chiqadi
    const allParts = await TournamentParticipant.find({ tournament: tournament._id })
      .sort({ group: 1, 'stats.points': -1, 'stats.goalDiff': -1, 'stats.goalsFor': -1, 'stats.wins': -1 })
      .lean();
    const byGroup = new Map();
    for (const p of allParts) {
      const g = p.group || 'A';
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g).push(p);
    }
    const advPerGroup = tournament.formatConfig?.advancePerGroup || 2;
    const groupKeys = [...byGroup.keys()].sort();
    const qualifiers = [];
    const eliminatedIds = [];

    // Kross-juftlash (A1, B2, B1, A2 ...) uchun tartiblab yig'amiz
    const groupTops = groupKeys.map((g) => byGroup.get(g).slice(0, advPerGroup));
    for (const g of groupKeys) {
      const list = byGroup.get(g);
      list.slice(advPerGroup).forEach((p) => eliminatedIds.push(p._id));
    }
    if (eliminatedIds.length) {
      await TournamentParticipant.updateMany({ _id: { $in: eliminatedIds } }, { $set: { eliminated: true } });
    }
    // Juft guruhlar kross juftligi
    for (let i = 0; i < groupTops.length; i += 2) {
      const gA = groupTops[i] || [];
      const gB = groupTops[i + 1] || [];
      for (let k = 0; k < advPerGroup; k++) {
        if (gA[k]) qualifiers.push(gA[k]);
        if (gB[advPerGroup - 1 - k]) qualifiers.push(gB[advPerGroup - 1 - k]);
      }
    }

    if (qualifiers.length >= 2) {
      await createPlayoffBracket(tournament, qualifiers);
      await Tournament.updateOne({ _id: tournament._id }, { $set: { currentStage: 'playoff' } });
      await autoStartBotMatches(tournament._id);
      emitUpdate(tournament._id);
    } else {
      await finishTournamentInternal(tournament._id);
    }
  }
}

/* ---------- Match natijasi va statistikani qayta ishlash ---------- */
async function applyFinishedMatch(tMatch, miniMatchDoc) {
  // Bir match statistikasi ikki marta hisoblanmasligi uchun atomik qulf
  const locked = await TournamentMatch.findOneAndUpdate(
    { _id: tMatch._id, statsProcessed: { $ne: true } },
    { $set: { statsProcessed: true } },
    { new: true }
  ).lean();
  if (!locked) return null;

  const r = miniMatchDoc.result || {};
  const score = r.score || [0, 0];
  const winnerSide = r.winner !== undefined ? r.winner : null;
  const winnerUser = winnerSide === 0 ? tMatch.homeUser : winnerSide === 1 ? tMatch.awayUser : null;

  const updatedMatch = await TournamentMatch.findByIdAndUpdate(
    tMatch._id,
    {
      $set: {
        status: 'finished',
        miniMatch: miniMatchDoc._id,
        score,
        extraTimeScore: r.extraTimeScore || null,
        penaltyScore: r.penaltyScore || null,
        winnerSide,
        winnerUser,
        decidedBy: r.decidedBy || (winnerSide === null ? 'draw' : 'regulation'),
        mvp: r.mvp || null,
      },
    },
    { new: true }
  ).lean();

  // Klub jadval statistikasi (guruh, liga va umumiy g'alaba/gol statistikasi)
  const updatePart = async (userId, gf, ga, isWin, isDraw) => {
    const pts = isWin ? 3 : isDraw ? 1 : 0;
    await TournamentParticipant.updateOne(
      { tournament: tMatch.tournament, user: userId },
      {
        $inc: {
          'stats.played': 1,
          'stats.wins': isWin ? 1 : 0,
          'stats.draws': isDraw ? 1 : 0,
          'stats.losses': !isWin && !isDraw ? 1 : 0,
          'stats.goalsFor': gf,
          'stats.goalsAgainst': ga,
          'stats.goalDiff': gf - ga,
          'stats.points': pts,
        },
      }
    );
  };

  await Promise.all([
    updatePart(tMatch.homeUser, score[0], score[1], winnerSide === 0, winnerSide === null),
    updatePart(tMatch.awayUser, score[1], score[0], winnerSide === 1, winnerSide === null),
  ]);

  // Futbolchi va darvozabon statistikalarini jamlash (va yashirin hisobdan chiqarib tashlash uchun delta saqlash)
  const playerStats = Array.isArray(r.playerStats) ? r.playerStats : [];
  const statDeltas = [];
  for (const ps of playerStats) {
    const userId = ps.team === 0 ? tMatch.homeUser : tMatch.awayUser;
    const playerKey = ps.catalogPlayerId || ps.playerId;
    if (!userId || !playerKey) continue;
    const d = {
      user: userId,
      playerKey: String(playerKey),
      goals: ps.goals || 0,
      assists: ps.assists || 0,
      mvps: ps.isMvp ? 1 : 0,
      saves: ps.saves || 0,
      cleanSheets: ps.cleanSheet || 0,
      goalsConceded: ps.goalsConceded || 0,
      matchesPlayed: 1,
    };
    statDeltas.push(d);
    await TournamentStat.updateOne(
      { tournament: tMatch.tournament, user: userId, playerKey },
      {
        $setOnInsert: {
          tournament: tMatch.tournament,
          user: userId,
          playerKey,
          catalogPlayerId: mongoose.isValidObjectId(ps.catalogPlayerId) ? ps.catalogPlayerId : null,
        },
        $set: {
          clubName: ps.teamName || 'Klub',
          playerName: ps.name || 'Futbolchi',
          position: ps.position || 'CM',
          photoUrl: ps.photoUrl || '',
        },
        $inc: {
          goals: d.goals,
          assists: d.assists,
          mvps: d.mvps,
          saves: d.saves,
          cleanSheets: d.cleanSheets,
          goalsConceded: d.goalsConceded,
          matchesPlayed: 1,
        },
      },
      { upsert: true }
    );
  }
  if (statDeltas.length) {
    await TournamentMatch.updateOne({ _id: tMatch._id }, { $set: { playerStatDeltas: statDeltas } });
  }

  const tournament = await Tournament.findById(tMatch.tournament).lean();
  if (tournament && tournament.status !== 'finished') {
    await checkStageProgression(tournament, updatedMatch);
  }
  emitUpdate(tMatch.tournament);
  return updatedMatch;
}

async function onMatchFinished(miniMatchDoc) {
  if (!miniMatchDoc?.tournamentMatch) return null;
  const tMatch = await TournamentMatch.findById(miniMatchDoc.tournamentMatch).lean();
  if (!tMatch || tMatch.statsProcessed) return null;
  return applyFinishedMatch(tMatch, miniMatchDoc);
}

/* ---------- Foydalanuvchi va Admin API funksiyalari ---------- */
async function listTournaments(userId) {
  const [all, myParts] = await Promise.all([
    Tournament.find().sort({ startAt: 1, createdAt: -1 }).lean(),
    TournamentParticipant.find({ user: userId }).select('tournament').lean(),
  ]);
  const joinedSet = new Set(myParts.map((p) => String(p.tournament)));
  const counts = await TournamentParticipant.aggregate([
    { $group: { _id: '$tournament', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((c) => [String(c._id), c.count]));

  // Agar foydalanuvchi o'ynagan-u lekin hali kirmagan turnir matchi tugagan bo'lsa, g'olib/statusni ochmaymiz
  const hiddenTrIds = new Set();
  const finIds = all.filter((t) => t.status === 'finished' && joinedSet.has(String(t._id))).map((t) => t._id);
  if (finIds.length && userId && typeof TournamentMatch?.find === 'function') {
    const uid = String(userId);
    const maybeHidden = await TournamentMatch.find({
      tournament: { $in: finIds },
      hideUnenteredScore: true,
      $or: [{ homeUser: userId }, { awayUser: userId }],
    }).select('tournament enteredUsers').lean();
    for (const m of maybeHidden) {
      const ent = Array.isArray(m.enteredUsers) ? m.enteredUsers.map(String) : [];
      if (!ent.includes(uid)) hiddenTrIds.add(String(m.tournament));
    }
  }

  return all.map((t) => {
    const tid = String(t._id);
    const maskTr = hiddenTrIds.has(tid);
    return serializeTournament(
      maskTr ? { ...t, status: 'active', winner: null } : t,
      {
        participantCount: countMap.get(tid) || 0,
        joined: joinedSet.has(tid),
      }
    );
  });
}

async function getTournamentDetail(tournamentId, userId, { isAdminView = false } = {}) {
  if (!mongoose.isValidObjectId(tournamentId)) throw new AppError(404, 'Turnir topilmadi');
  const [t, participants, matches, playerStats] = await Promise.all([
    Tournament.findById(tournamentId).lean(),
    TournamentParticipant.find({ tournament: tournamentId })
      .sort({ group: 1, 'stats.points': -1, 'stats.goalDiff': -1, 'stats.goalsFor': -1, seed: 1 })
      .populate('user', 'firstName username club')
      .lean(),
    TournamentMatch.find({ tournament: tournamentId })
      .sort({ stage: 1, round: 1, matchIndex: 1 })
      .lean(),
    TournamentStat.find({ tournament: tournamentId }).lean(),
  ]);
  if (!t) throw new AppError(404, 'Turnir topilmadi');

  const uid = String(userId || '');
  const hiddenIds = new Set();
  const hiddenMatches = [];
  if (!isAdminView && uid) {
    for (const m of matches) {
      const isPart = (m.homeUser && String(m.homeUser) === uid) || (m.awayUser && String(m.awayUser) === uid);
      const entered = Array.isArray(m.enteredUsers) ? m.enteredUsers.map(String) : [];
      if (isPart && m.hideUnenteredScore && (m.status === 'live' || m.status === 'finished') && !entered.includes(uid)) {
        hiddenIds.add(String(m._id));
        hiddenMatches.push(m);
      }
    }
  }

  // Keyingi play-off bosqichiga o'tgan nomi/natijasi oldindan oshkor bo'lmasligi uchun
  const maskedSlots = new Map();
  if (hiddenIds.size) {
    for (const m of matches) {
      const mid = String(m._id);
      if ((hiddenIds.has(mid) || maskedSlots.has(mid)) && m.nextMatch && m.nextSlot) {
        const nid = String(m.nextMatch);
        if (!maskedSlots.has(nid)) maskedSlots.set(nid, new Set());
        maskedSlots.get(nid).add(m.nextSlot);
      }
    }
  }

  const partList = participants.map((p, idx) => ({
    id: String(p._id),
    userId: String(p.user?._id || p.user),
    username: p.user?.username || '',
    firstName: p.user?.firstName || '',
    clubName: p.clubName || p.user?.club?.name || 'Klub',
    group: p.group || '',
    seed: p.seed,
    stats: {
      played: Number(p.stats?.played) || 0,
      wins: Number(p.stats?.wins) || 0,
      draws: Number(p.stats?.draws) || 0,
      losses: Number(p.stats?.losses) || 0,
      goalsFor: Number(p.stats?.goalsFor) || 0,
      goalsAgainst: Number(p.stats?.goalsAgainst) || 0,
      goalDiff: Number(p.stats?.goalDiff) || 0,
      points: Number(p.stats?.points) || 0,
    },
    eliminated: !!p.eliminated,
    finalRank: p.finalRank || null,
    rank: idx + 1,
  }));

  if (hiddenMatches.length) {
    const partByUser = new Map(partList.map((p) => [p.userId, p]));
    const subStats = (userObjId, gf, ga, isWin, isDraw) => {
      if (!userObjId) return;
      const p = partByUser.get(String(userObjId));
      if (!p) return;
      const pts = isWin ? 3 : isDraw ? 1 : 0;
      p.stats.played = Math.max(0, p.stats.played - 1);
      p.stats.wins = Math.max(0, p.stats.wins - (isWin ? 1 : 0));
      p.stats.draws = Math.max(0, p.stats.draws - (isDraw ? 1 : 0));
      p.stats.losses = Math.max(0, p.stats.losses - (!isWin && !isDraw ? 1 : 0));
      p.stats.goalsFor = Math.max(0, p.stats.goalsFor - gf);
      p.stats.goalsAgainst = Math.max(0, p.stats.goalsAgainst - ga);
      p.stats.goalDiff = p.stats.goalsFor - p.stats.goalsAgainst;
      p.stats.points = Math.max(0, p.stats.points - pts);
    };
    for (const hm of hiddenMatches) {
      if (hm.status !== 'finished' || !hm.statsProcessed || hm.decidedBy === 'bye') continue;
      const sc = Array.isArray(hm.score) ? hm.score : [0, 0];
      const ws = hm.winnerSide;
      subStats(hm.homeUser, Number(sc[0]) || 0, Number(sc[1]) || 0, ws === 0, ws === null || ws === undefined);
      subStats(hm.awayUser, Number(sc[1]) || 0, Number(sc[0]) || 0, ws === 1, ws === null || ws === undefined);
    }
    partList.sort((a, b) =>
      a.group.localeCompare(b.group)
      || (b.stats.points - a.stats.points)
      || (b.stats.goalDiff - a.stats.goalDiff)
      || (b.stats.goalsFor - a.stats.goalsFor)
      || (a.seed - b.seed)
    );
    partList.forEach((p, i) => {
      p.rank = i + 1;
      if (t.status === 'finished') {
        p.finalRank = null;
        p.eliminated = false;
      }
    });
  }

  const userNameById = new Map(partList.map((p) => [p.userId, p.username ? `@${p.username}` : p.firstName || p.clubName]));
  const mapStatRow = (s, valFn) => ({
    userId: String(s.user),
    playerName: s.playerName,
    userName: userNameById.get(String(s.user)) || '',
    clubName: s.clubName,
    position: s.position,
    photoUrl: s.photoUrl || '',
    value: valFn(s),
    goals: s.goals,
    assists: s.assists,
    mvps: s.mvps,
    saves: s.saves,
    cleanSheets: s.cleanSheets,
    goalsConceded: s.goalsConceded,
  });

  const effectivePlayerStats = playerStats.map((s) => ({ ...s }));
  if (hiddenMatches.length) {
    const deltaMap = new Map();
    for (const hm of hiddenMatches) {
      if (hm.status !== 'finished' || !hm.statsProcessed || !Array.isArray(hm.playerStatDeltas)) continue;
      for (const d of hm.playerStatDeltas) {
        const k = `${String(d.user)}:${String(d.playerKey)}`;
        const prev = deltaMap.get(k) || { goals: 0, assists: 0, mvps: 0, saves: 0, cleanSheets: 0, goalsConceded: 0, matchesPlayed: 0 };
        prev.goals += Number(d.goals) || 0;
        prev.assists += Number(d.assists) || 0;
        prev.mvps += Number(d.mvps) || 0;
        prev.saves += Number(d.saves) || 0;
        prev.cleanSheets += Number(d.cleanSheets) || 0;
        prev.goalsConceded += Number(d.goalsConceded) || 0;
        prev.matchesPlayed += Number(d.matchesPlayed) || 1;
        deltaMap.set(k, prev);
      }
    }
    if (deltaMap.size) {
      for (const s of effectivePlayerStats) {
        const sub = deltaMap.get(`${String(s.user)}:${String(s.playerKey)}`);
        if (!sub) continue;
        s.goals = Math.max(0, (Number(s.goals) || 0) - sub.goals);
        s.assists = Math.max(0, (Number(s.assists) || 0) - sub.assists);
        s.mvps = Math.max(0, (Number(s.mvps) || 0) - sub.mvps);
        s.saves = Math.max(0, (Number(s.saves) || 0) - sub.saves);
        s.cleanSheets = Math.max(0, (Number(s.cleanSheets) || 0) - sub.cleanSheets);
        s.goalsConceded = Math.max(0, (Number(s.goalsConceded) || 0) - sub.goalsConceded);
        s.matchesPlayed = Math.max(0, (Number(s.matchesPlayed) || 0) - sub.matchesPlayed);
      }
    }
  }

  const topScorers = [...effectivePlayerStats].filter((s) => s.goals > 0).sort((a, b) => b.goals - a.goals || b.assists - a.assists).slice(0, 20).map((s, i) => ({ rank: i + 1, ...mapStatRow(s, (x) => x.goals) }));
  const topAssists = [...effectivePlayerStats].filter((s) => s.assists > 0).sort((a, b) => b.assists - a.assists || b.goals - a.goals).slice(0, 20).map((s, i) => ({ rank: i + 1, ...mapStatRow(s, (x) => x.assists) }));
  const topMvps = [...effectivePlayerStats].filter((s) => s.mvps > 0).sort((a, b) => b.mvps - a.mvps || b.goals - a.goals).slice(0, 20).map((s, i) => ({ rank: i + 1, ...mapStatRow(s, (x) => x.mvps) }));
  const topGoalkeepers = [...effectivePlayerStats]
    .filter((s) => (s.matchesPlayed === undefined || s.matchesPlayed > 0) && (s.position === 'GK' || s.saves > 0 || s.cleanSheets > 0))
    .sort((a, b) => b.cleanSheets - a.cleanSheets || b.saves - a.saves || a.goalsConceded - b.goalsConceded)
    .slice(0, 20)
    .map((s, i) => ({ rank: i + 1, ...mapStatRow(s, (x) => `${x.cleanSheets} quruq · ${x.saves} seyv`) }));

  const topWinners = [...partList]
    .filter((p) => p.stats.played > 0)
    .sort((a, b) => b.stats.wins - a.stats.wins || b.stats.points - a.stats.points)
    .slice(0, 20)
    .map((p, i) => ({
      rank: i + 1,
      userId: p.userId,
      userName: p.username ? `@${p.username}` : p.firstName,
      clubName: p.clubName,
      value: p.stats.wins,
      played: p.stats.played,
    }));

  const topAttackClubs = [...partList]
    .filter((p) => p.stats.played > 0)
    .sort((a, b) => b.stats.goalsFor - a.stats.goalsFor || b.stats.goalDiff - a.stats.goalDiff)
    .slice(0, 20)
    .map((p, i) => ({
      rank: i + 1,
      userId: p.userId,
      userName: p.username ? `@${p.username}` : p.firstName,
      clubName: p.clubName,
      value: p.stats.goalsFor,
    }));

  const topDefenseClubs = [...partList]
    .filter((p) => p.stats.played > 0)
    .sort((a, b) => a.stats.goalsAgainst - b.stats.goalsAgainst || b.stats.played - a.stats.played)
    .slice(0, 20)
    .map((p, i) => ({
      rank: i + 1,
      userId: p.userId,
      userName: p.username ? `@${p.username}` : p.firstName,
      clubName: p.clubName,
      value: p.stats.goalsAgainst,
    }));

  const liveMmIds = matches
    .filter((m) => m.status === 'live' && m.miniMatch && !hiddenIds.has(String(m._id)))
    .map((m) => m.miniMatch);
  const liveScoreMap = new Map();
  if (liveMmIds.length && typeof MiniMatch?.find === 'function') {
    const liveDocs = await MiniMatch.find({ _id: { $in: liveMmIds } }).select('liveState.score').lean();
    for (const ld of liveDocs) {
      if (ld.liveState?.score) liveScoreMap.set(String(ld._id), ld.liveState.score);
    }
  }

  const joined = partList.some((p) => p.userId === String(userId));
  const maskTournamentEnd = hiddenIds.size > 0 && t.status === 'finished';

  return {
    tournament: serializeTournament(
      maskTournamentEnd ? { ...t, status: 'active', winner: null } : t,
      { participantCount: partList.length, joined }
    ),
    participants: partList,
    matches: matches.map((m) => {
      const mid = String(m._id);
      const isHidden = hiddenIds.has(mid);
      const msMask = maskedSlots.get(mid);
      const roundOpen = isRoundStarted(t, m.stage, m.round);
      if (isHidden) {
        return {
          id: mid,
          stage: m.stage,
          group: m.group || '',
          round: m.round,
          roundSize: m.roundSize || 0,
          roundLabel: m.roundLabel || '',
          matchIndex: m.matchIndex,
          homeUser: m.homeUser ? String(m.homeUser) : null,
          awayUser: m.awayUser ? String(m.awayUser) : null,
          homeName: m.homeName,
          awayName: m.awayName,
          miniMatchId: null,
          scheduledAt: m.scheduledAt,
          status: 'scheduled',
          score: [0, 0],
          extraTimeScore: null,
          penaltyScore: null,
          winnerSide: null,
          winnerUser: null,
          decidedBy: '',
          mvp: null,
          nextMatch: m.nextMatch ? String(m.nextMatch) : null,
          nextSlot: m.nextSlot || null,
          roundOpen,
          hiddenResult: true,
        };
      }
      const hideHome = msMask?.has('home');
      const hideAway = msMask?.has('away');
      const maskedAny = !!(hideHome || hideAway);
      return {
        id: mid,
        stage: m.stage,
        group: m.group || '',
        round: m.round,
        roundSize: m.roundSize || 0,
        roundLabel: m.roundLabel || '',
        matchIndex: m.matchIndex,
        homeUser: hideHome ? null : (m.homeUser ? String(m.homeUser) : null),
        awayUser: hideAway ? null : (m.awayUser ? String(m.awayUser) : null),
        homeName: hideHome ? 'TBD' : m.homeName,
        awayName: hideAway ? 'TBD' : m.awayName,
        miniMatchId: maskedAny ? null : (m.miniMatch ? String(m.miniMatch) : null),
        scheduledAt: m.scheduledAt,
        status: maskedAny ? 'tbd' : m.status,
        score: maskedAny ? [0, 0] : ((m.status === 'live' && m.miniMatch && liveScoreMap.get(String(m.miniMatch))) || m.score || [0, 0]),
        extraTimeScore: maskedAny ? null : (m.extraTimeScore || null),
        penaltyScore: maskedAny ? null : (m.penaltyScore || null),
        winnerSide: maskedAny ? null : m.winnerSide,
        winnerUser: maskedAny ? null : (m.winnerUser ? String(m.winnerUser) : null),
        decidedBy: maskedAny ? '' : (m.decidedBy || ''),
        mvp: maskedAny ? null : (m.mvp || null),
        nextMatch: m.nextMatch ? String(m.nextMatch) : null,
        nextSlot: m.nextSlot || null,
        roundOpen,
        hiddenResult: false,
      };
    }),
    statistics: {
      topScorers,
      topAssists,
      topMvps,
      topWinners,
      topGoalkeepers,
      topAttackClubs,
      topDefenseClubs,
    },
  };
}

async function joinTournament(tournamentId, userId) {
  const t = await Tournament.findById(tournamentId).lean();
  if (!t) throw new AppError(404, 'Turnir topilmadi');
  if (t.status !== 'upcoming') throw new AppError(400, "Bu turnirga ro'yxatdan o'tish yopilgan");
  if (t.allowSelfJoin === false) throw new AppError(403, "Ishtirokchilarni faqat admin qo'shadi");

  const user = await User.findById(userId).select('club lineup').lean();
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  if ((user.lineup || []).length < 6) {
    throw new AppError(400, "Turnirga qo'shilish uchun avval Game Plan bo'limida tarkib tuzing");
  }

  const exists = await TournamentParticipant.exists({ tournament: tournamentId, user: userId });
  if (exists) throw new AppError(409, "Siz allaqachon bu turnirga qo'shilgansiz");

  const count = await TournamentParticipant.countDocuments({ tournament: tournamentId });
  if (count >= t.maxParticipants) throw new AppError(400, "Turnirda bo'sh joy qolmagan");

  try {
    await TournamentParticipant.create({
      tournament: tournamentId,
      user: userId,
      clubName: user.club?.name || 'Klub',
      seed: count + 1,
    });
  } catch (err) {
    if (err.code === 11000) throw new AppError(409, "Siz allaqachon bu turnirga qo'shilgansiz");
    throw err;
  }

  emitUpdate(tournamentId);
  return { joined: true };
}

async function leaveTournament(tournamentId, userId) {
  const t = await Tournament.findById(tournamentId).lean();
  if (!t) throw new AppError(404, 'Turnir topilmadi');
  if (t.status !== 'upcoming') throw new AppError(400, "Boshlangan turnirdan chiqib bo'lmaydi");
  await TournamentParticipant.deleteOne({ tournament: tournamentId, user: userId });
  emitUpdate(tournamentId);
  return { left: true };
}

// Ishtirokchi (yoki admin) turnir matchini real-time rejimda boshlashi / kirishi
// Turnirda ikkala tomoni ham Bot klub bo'lgan tayyor (scheduled) matchlarni avtomatik o'ynatish
async function autoStartBotMatches(tournamentId) {
  const t = await Tournament.findById(tournamentId).lean();
  if (!t || t.status !== 'active') return 0;

  const [scheduled, live] = await Promise.all([
    TournamentMatch.find({ tournament: tournamentId, status: 'scheduled' })
      .sort({ round: 1, matchIndex: 1, _id: 1 })
      .lean(),
    TournamentMatch.find({ tournament: tournamentId, status: 'live' })
      .select('homeUser awayUser')
      .lean(),
  ]);
  if (!scheduled.length) return 0;

  const busyUsers = new Set();
  for (const lm of live) {
    if (lm.homeUser) busyUsers.add(String(lm.homeUser));
    if (lm.awayUser) busyUsers.add(String(lm.awayUser));
  }

  const candidateUserIds = new Set();
  for (const m of scheduled) {
    if (m.homeUser) candidateUserIds.add(String(m.homeUser));
    if (m.awayUser) candidateUserIds.add(String(m.awayUser));
  }
  const botUsers = candidateUserIds.size && typeof User?.find === 'function'
    ? await User.find({ _id: { $in: [...candidateUserIds] }, isBot: true }).select('_id isBot').lean()
    : [];
  const botSet = new Set(botUsers.filter((b) => b.isBot === true).map((b) => String(b._id)));
  if (!botSet.size) return 0;

  let started = 0;
  for (const tm of scheduled) {
    if (!isRoundStarted(t, tm.stage, tm.round)) continue;
    const h = tm.homeUser ? String(tm.homeUser) : '';
    const a = tm.awayUser ? String(tm.awayUser) : '';
    if (!h || !a || !botSet.has(h) || !botSet.has(a)) continue;
    if (busyUsers.has(h) || busyUsers.has(a)) continue;

    const locked = await TournamentMatch.findOneAndUpdate(
      { _id: tm._id, status: 'scheduled', miniMatch: null },
      { $set: { status: 'live' } },
      { new: true }
    ).lean();
    if (!locked) continue;

    try {
      const rules = rulesForMatch(t, tm.stage);
      const mm = await miniMatchService.startTournamentMatch({
        homeUserId: tm.homeUser,
        awayUserId: tm.awayUser,
        tournamentMatchId: tm._id,
        matchRules: rules,
      });
      await TournamentMatch.updateOne({ _id: tm._id }, { $set: { miniMatch: mm._id, status: 'live' } });
      busyUsers.add(h);
      busyUsers.add(a);
      started += 1;
    } catch (err) {
      await TournamentMatch.updateOne({ _id: tm._id, miniMatch: null }, { $set: { status: 'scheduled' } }).catch(() => {});
      console.error(`autoStartBotMatches(${tm._id}):`, err.message);
    }
  }
  if (started > 0) emitUpdate(tournamentId);
  return started;
}

async function sweepBotMatches() {
  if (typeof Tournament?.find !== 'function') return 0;
  const active = await Tournament.find({ status: 'active' }).select('_id').lean();
  let total = 0;
  for (const t of active) {
    total += await autoStartBotMatches(t._id);
  }
  return total;
}

async function playTournamentMatch(tournamentId, matchId, userId, isAdmin = false) {
  const [t, tm] = await Promise.all([
    Tournament.findById(tournamentId).lean(),
    TournamentMatch.findOne({ _id: matchId, tournament: tournamentId }).lean(),
  ]);
  if (!t) throw new AppError(404, 'Turnir topilmadi');
  if (!tm) throw new AppError(404, 'Match topilmadi');

  const isPlayer = String(tm.homeUser) === String(userId) || String(tm.awayUser) === String(userId);
  if (!isPlayer && !isAdmin) throw new AppError(403, 'Faqat match ishtirokchilari boshlay oladi');

  // Agar match allaqachon boshlangan yoki tugagan bo'lsa (masalan, oxirgi matchda 2-o'yinchi endi kirayotgan bo'lsa), kirish va hisobni ochishga ruxsat beramiz
  if (tm.miniMatch && t.status !== 'paused') {
    if (isPlayer) {
      await TournamentMatch.updateOne({ _id: tm._id }, { $addToSet: { enteredUsers: userId } });
      if (tm.status === 'finished') emitUpdate(tournamentId);
    }
    return { miniMatchId: String(tm.miniMatch), status: tm.status };
  }

  if (t.status === 'paused') throw new AppError(400, "Turnir vaqtincha to'xtatilgan");
  if (t.status !== 'active') throw new AppError(400, 'Turnir faol emas');
  if (!isRoundStarted(t, tm.stage, tm.round)) {
    throw new AppError(400, "Bu turga hali admin start bermagan");
  }
  if (tm.status !== 'scheduled' || !tm.homeUser || !tm.awayUser) {
    throw new AppError(400, 'Match hali tayyor emas');
  }

  // Atomik yaratish: ikkala foydalanuvchi bir vaqtda bosganda 2 ta MiniMatch ochilmasligi uchun
  const locked = await TournamentMatch.findOneAndUpdate(
    { _id: tm._id, status: 'scheduled', miniMatch: null },
    { $set: { status: 'live' } },
    { new: true }
  ).lean();
  if (!locked) {
    const again = await TournamentMatch.findById(tm._id).lean();
    if (again?.miniMatch) {
      if (isPlayer) await TournamentMatch.updateOne({ _id: again._id }, { $addToSet: { enteredUsers: userId } });
      return { miniMatchId: String(again.miniMatch), status: again.status };
    }
    throw new AppError(409, 'Match allaqachon boshlanmoqda, qayta urinib ko‘ring');
  }

  try {
    const rules = rulesForMatch(t, tm.stage);
    const mm = await miniMatchService.startTournamentMatch({
      homeUserId: tm.homeUser,
      awayUserId: tm.awayUser,
      tournamentMatchId: tm._id,
      matchRules: rules,
    });
    await TournamentMatch.updateOne(
      { _id: tm._id },
      {
        $set: { miniMatch: mm._id, status: 'live', hideUnenteredScore: true },
        ...(isPlayer ? { $addToSet: { enteredUsers: userId } } : {}),
      }
    );
    if (isPlayer) {
      const isHome = String(tm.homeUser) === String(userId);
      const oppId = isHome ? tm.awayUser : tm.homeUser;
      const myName = isHome ? tm.homeName : tm.awayName;
      if (oppId && typeof User?.findById === 'function') {
        const opp = await User.findById(oppId).select('isBot').lean().catch(() => null);
        if (opp && !opp.isBot) {
          notifyUser(
            oppId,
            `⚽ <b>${escHtml(t.name)}</b> turnirida raqibingiz (<b>${escHtml(myName)}</b>) o‘yinni boshladi!\nNatija ko‘rinishi va o‘ynash uchun o‘yinga kiring.`,
            matchWebAppButton(mm._id)
          );
        }
      }
    }
    emitUpdate(tournamentId);
    return { miniMatchId: String(mm._id), status: 'live' };
  } catch (err) {
    await TournamentMatch.updateOne({ _id: tm._id, miniMatch: null }, { $set: { status: 'scheduled' } });
    throw err;
  }
}

/* ---------- Admin boshqaruvi ---------- */
async function adminListTournaments() {
  const [all, counts] = await Promise.all([
    Tournament.find().sort({ createdAt: -1 }).lean(),
    TournamentParticipant.aggregate([{ $group: { _id: '$tournament', count: { $sum: 1 } } }]),
  ]);
  const countMap = new Map(counts.map((c) => [String(c._id), c.count]));
  return all.map((t) => serializeTournament(t, { participantCount: countMap.get(String(t._id)) || 0 }));
}

async function adminCreateTournament(body, actorId) {
  const data = normalizeInput(body);
  const doc = await Tournament.create({ ...data, createdBy: actorId, currentStage: 'registration', roundControl: true, openRounds: [] });
  emitUpdate(doc._id);
  return serializeTournament(doc.toObject(), { participantCount: 0 });
}

async function adminUpdateTournament(tournamentId, body) {
  const existing = await Tournament.findById(tournamentId).lean();
  if (!existing) throw new AppError(404, 'Turnir topilmadi');
  const data = normalizeInput(body, existing);
  if (existing.status !== 'upcoming' && body.format && body.format !== existing.format) {
    throw new AppError(400, "Boshlangan turnir formatini o'zgartirib bo'lmaydi");
  }
  const updated = await Tournament.findByIdAndUpdate(tournamentId, { $set: data }, { new: true }).lean();
  emitUpdate(tournamentId);
  return serializeTournament(updated);
}

async function adminAddParticipant(tournamentId, userId) {
  const [t, user] = await Promise.all([
    Tournament.findById(tournamentId).lean(),
    User.findById(userId).select('club lineup isBot').lean(),
  ]);
  if (!t) throw new AppError(404, 'Turnir topilmadi');
  if (!user) throw new AppError(404, 'Foydalanuvchi topilmadi');
  if (t.status !== 'upcoming') throw new AppError(400, "Faqat boshlanmagan turnirga ishtirokchi qo'shish mumkin");
  if (user.isBot && ((user.lineup || []).length < 6 || !user.lineup.some((l) => l.slot === 0))) {
    throw new AppError(400, "Bot klubni turnirga qo'shish uchun kamida 6 ta futbolchi va darvozabon (GK) bo'lishi kerak");
  }

  const count = await TournamentParticipant.countDocuments({ tournament: tournamentId });
  if (count >= t.maxParticipants) throw new AppError(400, 'Turnirda joy tugagan');

  try {
    await TournamentParticipant.create({
      tournament: tournamentId,
      user: userId,
      clubName: user.club?.name || 'Klub',
      seed: count + 1,
    });
  } catch (err) {
    if (err.code === 11000) throw new AppError(409, "Bu foydalanuvchi allaqachon turnirga qo'shilgan");
    throw err;
  }
  emitUpdate(tournamentId);
  return { added: true };
}

async function adminRemoveParticipant(tournamentId, userId) {
  const t = await Tournament.findById(tournamentId).lean();
  if (!t) throw new AppError(404, 'Turnir topilmadi');
  if (t.status !== 'upcoming') throw new AppError(400, "Boshlangan turnirdan ishtirokchi olib tashlanmaydi");
  await TournamentParticipant.deleteOne({ tournament: tournamentId, user: userId });
  emitUpdate(tournamentId);
  return { removed: true };
}

async function adminStartTournament(tournamentId) {
  const t = await Tournament.findById(tournamentId).lean();
  if (!t) throw new AppError(404, 'Turnir topilmadi');
  if (t.status !== 'upcoming') throw new AppError(400, 'Turnir allaqachon boshlangan yoki tugagan');

  const participants = await TournamentParticipant.find({ tournament: tournamentId }).sort({ seed: 1, createdAt: 1 }).lean();
  if (participants.length < 2) throw new AppError(400, "Kamida 2 ta ishtirokchi bo'lishi kerak");
  if (t.format === 'group_playoff' && participants.length < 4) {
    throw new AppError(400, "Guruh + Play-off uchun kamida 4 ta ishtirokchi kerak");
  }

  // Oldingi ehtimoliy qoralama matchlarni tozalab, setka/jadval tuzamiz
  await TournamentMatch.deleteMany({ tournament: tournamentId });

  let currentStage = 'playoff';
  if (t.format === 'playoff') {
    await createPlayoffBracket(t, participants);
    currentStage = 'playoff';
  } else if (t.format === 'group_playoff') {
    await createGroupStageMatches(t, participants);
    currentStage = 'group';
  } else {
    await createLeagueMatches(t, participants);
    currentStage = 'league';
  }

  await Tournament.updateOne(
    { _id: tournamentId },
    { $set: { status: 'active', currentStage, startAt: t.startAt || new Date(), roundControl: true, openRounds: [], roundDeadlines: {} } }
  );
  await autoStartBotMatches(tournamentId);
  emitUpdate(tournamentId);
  return { status: 'active', currentStage, openRounds: [] };
}

async function adminStartRound(tournamentId, { stage, round, deadlineHours, deadlineAt } = {}) {
  const st = String(stage || '');
  const rnd = Number(round);
  if (!['group', 'league', 'playoff'].includes(st) || !Number.isInteger(rnd) || rnd < 1) {
    throw new AppError(400, "Bosqich yoki tur noto'g'ri");
  }
  const t = await Tournament.findById(tournamentId).lean();
  if (!t) throw new AppError(404, 'Turnir topilmadi');
  if (t.status !== 'active') throw new AppError(400, "Tur boshlash uchun turnir 'Faol' holatida bo'lishi kerak");

  const roundMatches = await TournamentMatch.find({ tournament: tournamentId, stage: st, round: rnd }).lean();
  if (!roundMatches.length) throw new AppError(404, 'Bu turda matchlar topilmadi');

  if (rnd > 1 && t.roundControl && !isRoundStarted(t, st, rnd - 1)) {
    throw new AppError(400, `Avval ${rnd - 1}-turga start bering`);
  }

  const key = roundKey(st, rnd);
  const prev = Array.isArray(t.openRounds) ? t.openRounds : [];
  const nextOpen = prev.includes(key) ? prev : [...prev, key];

  const nextDeadlines = { ...(t.roundDeadlines && typeof t.roundDeadlines === 'object' ? t.roundDeadlines : {}) };
  let computedDeadline = null;
  if (deadlineAt) {
    const dt = new Date(deadlineAt);
    if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
      throw new AppError(400, "Dedlayn vaqti kelajakda bo'lishi kerak");
    }
    computedDeadline = dt.toISOString();
  } else {
    const hrs = deadlineHours !== undefined ? Number(deadlineHours) : Number(t.roundDeadlineHours || 0);
    if (Number.isFinite(hrs) && hrs > 0) {
      computedDeadline = new Date(Date.now() + clamp(hrs, 0.05, 168) * 3600 * 1000).toISOString();
    }
  }
  if (computedDeadline) nextDeadlines[key] = computedDeadline;

  await Tournament.updateOne(
    { _id: tournamentId },
    { $set: { roundControl: true, openRounds: nextOpen, roundDeadlines: nextDeadlines } }
  );
  const botsStarted = await autoStartBotMatches(tournamentId);

  // Ishtirokchilarga tur boshlangani haqida Telegram xabari
  if (typeof User?.find === 'function') {
    const uidSet = new Set();
    for (const m of roundMatches) {
      if (m.status === 'scheduled' && m.homeUser && m.awayUser) {
        uidSet.add(String(m.homeUser));
        uidSet.add(String(m.awayUser));
      }
    }
    if (uidSet.size) {
      const humans = await User.find({ _id: { $in: [...uidSet] }, isBot: { $ne: true }, telegramId: { $gt: 0 } })
        .select('telegramId')
        .lean();
      if (humans.length && typeof notifyMany === 'function') {
        const rLabel = roundTitleFor(st, rnd, roundMatches[0]?.roundLabel);
        const dlNote = computedDeadline
          ? `\n⏰ Dedlayn: ${new Date(computedDeadline).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' })}`
          : '';
        notifyMany(
          humans.map((u) => u.telegramId),
          `🏆 <b>${escHtml(t.name)}</b> — <b>${escHtml(rLabel)}</b> boshlandi!\nTurnir bo‘limidan o‘yiningizni boshlang.${dlNote}`
        );
      }
    }
  }

  emitUpdate(tournamentId);
  return {
    started: true,
    stage: st,
    round: rnd,
    roundKey: key,
    openRounds: nextOpen,
    deadlineAt: computedDeadline,
    botsStarted,
  };
}

let sweepingRoundDeadlines = false;
async function processExpiredRoundDeadlines(onlyTournamentId = null) {
  if (sweepingRoundDeadlines) return { resolvedMatches: 0 };
  sweepingRoundDeadlines = true;
  try {
    const query = { status: 'active', roundControl: true };
    if (onlyTournamentId) query._id = onlyTournamentId;
    const active = await Tournament.find(query).lean();
    let resolvedMatches = 0;
    const now = Date.now();

    for (const t of active) {
      const deadlines = t.roundDeadlines && typeof t.roundDeadlines === 'object' ? t.roundDeadlines : {};
      const openSet = new Set(Array.isArray(t.openRounds) ? t.openRounds : []);
      const nextDeadlines = { ...deadlines };
      let changed = false;

      for (const [key, rawAt] of Object.entries(deadlines)) {
        if (!openSet.has(key) || !rawAt) continue;
        const ms = new Date(rawAt).getTime();
        if (!Number.isFinite(ms) || ms > now) continue;

        const [stage, rStr] = key.split(':');
        const round = Number(rStr);
        const pending = await TournamentMatch.find({
          tournament: t._id,
          stage,
          round,
          status: 'scheduled',
        }).lean();

        for (const m of pending) {
          if (m.homeUser && m.awayUser) {
            await adminSimulateMatch(t._id, m._id).catch((e) => console.error(`deadline simulate (${m._id}):`, e.message));
            resolvedMatches += 1;
          }
        }
        delete nextDeadlines[key];
        changed = true;
      }

      if (changed) {
        await Tournament.updateOne({ _id: t._id }, { $set: { roundDeadlines: nextDeadlines } });
        emitUpdate(t._id);
      }
    }
    return { resolvedMatches };
  } finally {
    sweepingRoundDeadlines = false;
  }
}

async function adminPauseTournament(tournamentId) {
  const res = await Tournament.updateOne({ _id: tournamentId, status: 'active' }, { $set: { status: 'paused' } });
  if (!res.modifiedCount) throw new AppError(400, 'Faol turnir topilmadi');
  emitUpdate(tournamentId);
  return { status: 'paused' };
}

async function adminResumeTournament(tournamentId) {
  const res = await Tournament.updateOne({ _id: tournamentId, status: 'paused' }, { $set: { status: 'active' } });
  if (!res.modifiedCount) throw new AppError(400, "To'xtatilgan turnir topilmadi");
  await autoStartBotMatches(tournamentId);
  emitUpdate(tournamentId);
  return { status: 'active' };
}

async function adminFinishTournament(tournamentId) {
  const t = await Tournament.findById(tournamentId).lean();
  if (!t) throw new AppError(404, 'Turnir topilmadi');
  if (t.status === 'finished') return { status: 'finished' };
  await finishTournamentInternal(tournamentId);
  return { status: 'finished' };
}

async function adminRescheduleMatch(tournamentId, matchId, body = {}) {
  const tm = await TournamentMatch.findOne({ _id: matchId, tournament: tournamentId }).lean();
  if (!tm) throw new AppError(404, 'Match topilmadi');
  if (tm.status === 'finished') throw new AppError(400, "Tugagan matchni qayta belgilab bo'lmaydi");

  const set = {};
  if (body.scheduledAt !== undefined) {
    const dt = body.scheduledAt ? new Date(body.scheduledAt) : null;
    if (dt && Number.isNaN(dt.getTime())) throw new AppError(400, "Vaqt noto'g'ri");
    set.scheduledAt = dt;
  }
  if (body.reset === true && tm.status === 'live') {
    set.status = tm.homeUser && tm.awayUser ? 'scheduled' : 'tbd';
    set.miniMatch = null;
  }
  await TournamentMatch.updateOne({ _id: tm._id }, { $set: set });
  if (set.status === 'scheduled') await autoStartBotMatches(tournamentId);
  emitUpdate(tournamentId);
  return { updated: true };
}

async function adminSimulateMatch(tournamentId, matchId) {
  const [t, tm] = await Promise.all([
    Tournament.findById(tournamentId).lean(),
    TournamentMatch.findOne({ _id: matchId, tournament: tournamentId }).lean(),
  ]);
  if (!t) throw new AppError(404, 'Turnir topilmadi');
  if (!tm) throw new AppError(404, 'Match topilmadi');
  if (tm.status === 'finished') throw new AppError(400, 'Match allaqachon tugagan');
  if (!tm.homeUser || !tm.awayUser) throw new AppError(400, 'Ikkala tomon ham aniqlanmagan');

  const rules = rulesForMatch(t, tm.stage);
  const mm = await miniMatchService.simulateInstantTournamentMatch({
    homeUserId: tm.homeUser,
    awayUserId: tm.awayUser,
    tournamentMatchId: tm._id,
    matchRules: rules,
  });
  return applyFinishedMatch(tm, mm);
}

async function adminDeleteTournament(tournamentId) {
  await Promise.all([
    Tournament.deleteOne({ _id: tournamentId }),
    TournamentParticipant.deleteMany({ tournament: tournamentId }),
    TournamentMatch.deleteMany({ tournament: tournamentId }),
    TournamentStat.deleteMany({ tournament: tournamentId }),
  ]);
  emitUpdate(tournamentId);
  return { deleted: true };
}

module.exports = {
  listTournaments,
  getTournamentDetail,
  joinTournament,
  leaveTournament,
  playTournamentMatch,
  autoStartBotMatches,
  sweepBotMatches,
  onMatchFinished,
  adminListTournaments,
  adminCreateTournament,
  adminUpdateTournament,
  adminAddParticipant,
  adminRemoveParticipant,
  adminStartTournament,
  adminStartRound,
  processExpiredRoundDeadlines,
  adminPauseTournament,
  adminResumeTournament,
  adminFinishTournament,
  adminRescheduleMatch,
  adminSimulateMatch,
  adminDeleteTournament,
};
