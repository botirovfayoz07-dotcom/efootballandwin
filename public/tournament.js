// Turnirlar bo'limi: ro'yxat, turnir sahifasi, jadval, play-off setkasi, 7 ta statistika reytingi
const TR = {
  id: null,
  tab: 'overview', // 'overview' | 'participants' | 'matches' | 'standings' | 'bracket' | 'stats'
  statCat: 'topScorers',
  detail: null,
};

const TR_FORMAT_LABEL = {
  playoff: 'Play-off',
  group_playoff: 'Guruh + Play-off',
  league: 'Liga',
};

const TR_STATUS_LABEL = {
  upcoming: 'Yaqinda boshlanadi',
  active: 'Faol',
  paused: "Vaqtincha to'xtatilgan",
  finished: 'Yakunlangan',
};

const TR_STAT_CATS = [
  ['topScorers', '⚽ Gollar', 'gol'],
  ['topAssists', '🎯 Assistlar', 'assist'],
  ['topMvps', '⭐ MVP', 'MVP'],
  ['topWinners', "🏆 G'alabalar", "g'alaba"],
  ['topGoalkeepers', '🧤 Darvozabonlar', ''],
  ['topAttackClubs', '🔥 Klub gollari', 'gol'],
  ['topDefenseClubs', "🛡️ Kam gol o'tkazgan", "o'tkazilgan"],
];

function trLogoHtml(t, lg = false) {
  const cls = lg ? 'tr-logo lg' : 'tr-logo';
  return `<div class="${cls}">${t.logoUrl ? `<img src="${esc(t.logoUrl)}" alt="">` : '🏆'}</div>`;
}

function fmtDate(d) {
  if (!d) return 'Belgilanmagan';
  return new Date(d).toLocaleString('uz-UZ', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function trCardHtml(t) {
  const stCls = t.status;
  return `<button class="tr-card ${stCls}" data-tr="open" data-id="${esc(t.id)}">
    ${trLogoHtml(t)}
    <div class="tr-card-body">
      <b>${esc(t.name)}</b>
      <small>${TR_FORMAT_LABEL[t.format] || t.format} · ${t.participantCount || 0}/${t.maxParticipants} klub</small>
      <div class="tr-badges">
        <span class="tr-pill ${stCls}">${TR_STATUS_LABEL[t.status] || t.status}</span>
        ${t.joined ? '<span class="tr-pill joined">✓ Qatnashyapman</span>' : ''}
        ${t.winner ? `<span class="tr-pill">👑 ${esc(t.winner.clubName)}</span>` : ''}
      </div>
    </div>
  </button>`;
}

async function renderTournaments() {
  TR.id = null;
  TR.detail = null;
  const list = await api('/tournaments');

  const active = list.filter((t) => t.status === 'active' || t.status === 'paused');
  const upcoming = list.filter((t) => t.status === 'upcoming');
  const finished = list.filter((t) => t.status === 'finished');

  setView(`
    <header class="page-head"><h2>🏆 Turnirlar</h2></header>
    <div class="tr-root">
      <div class="tr-sec-head">🟢 Faol turnirlar (${active.length})</div>
      ${active.map(trCardHtml).join('') || '<div class="empty">Hozircha faol turnir yo‘q</div>'}

      <div class="tr-sec-head">⏳ Yaqinda boshlanadigan turnirlar (${upcoming.length})</div>
      ${upcoming.map(trCardHtml).join('') || '<div class="empty">Yaqinda boshlanadigan turnir yo‘q</div>'}

      <div class="tr-sec-head">🏁 Yakunlangan turnirlar (${finished.length})</div>
      ${finished.map(trCardHtml).join('') || '<div class="empty">Hali yakunlangan turnir yo‘q</div>'}
    </div>`);
}

function rewardSummary(rw = {}) {
  const fmtSlot = (title, s) => {
    if (!s) return '';
    const p = [];
    if (s.coins) p.push(`${s.coins} coin`);
    if (s.gold) p.push(`${s.gold} gold`);
    if (s.label) p.push(esc(s.label));
    return p.length ? `<div><b>${title}:</b> ${p.join(' · ')}</div>` : '';
  };
  const parts = [fmtSlot('🥇 1-o‘rin', rw.first), fmtSlot('🥈 2-o‘rin', rw.second), fmtSlot('🥉 3-o‘rin', rw.third)].filter(Boolean);
  if (rw.description) parts.push(`<div class="muted">${esc(rw.description)}</div>`);
  return parts.join('') || '<div class="muted">Mukofotlar belgilanmagan</div>';
}

function trOverviewHtml(d) {
  const t = d.tournament;
  const ms = t.matchSettings || {};
  const fc = t.formatConfig || {};
  return `
    ${t.winner ? `<div class="mm-winner-box"><h3>👑 Chempion: ${esc(t.winner.clubName)}</h3></div>` : ''}
    <div class="tr-box">
      <div class="tr-kv"><span>Format</span><b>${TR_FORMAT_LABEL[t.format] || t.format}</b></div>
      <div class="tr-kv"><span>Ishtirokchilar</span><b>${t.participantCount} / ${t.maxParticipants}</b></div>
      <div class="tr-kv"><span>Boshlanish</span><b>${fmtDate(t.startAt)}</b></div>
      <div class="tr-kv"><span>Tugash</span><b>${fmtDate(t.endAt)}</b></div>
      <div class="tr-kv"><span>Match davomiyligi</span><b>${ms.durationMinutes || 3} daqiqa</b></div>
      ${t.format === 'group_playoff' ? `<div class="tr-kv"><span>Guruh</span><b>${fc.groupSize || 4} klub · top ${fc.advancePerGroup || 2} chiqadi</b></div>` : ''}
      ${t.format === 'league' ? `<div class="tr-kv"><span>Davralar</span><b>${fc.leagueRounds === 2 ? '2 davrali' : '1 davrali'}</b></div>` : ''}
      <div class="tr-kv"><span>Qo‘shimcha vaqt / Penalti</span><b>${ms.allowExtraTime ? 'Bor' : 'Yo‘q'} / ${ms.allowPenalties ? 'Bor' : 'Yo‘q'}</b></div>
    </div>
    ${t.description ? `<div class="tr-box"><div class="mm-sub-title">Tavsif</div><div style="font-size:13px;white-space:pre-line">${esc(t.description)}</div></div>` : ''}
    <div class="tr-box"><div class="mm-sub-title">🎁 Mukofotlar</div><div style="font-size:13px">${rewardSummary(t.rewards)}</div></div>`;
}

function trParticipantsHtml(d) {
  const list = d.participants || [];
  return `<div class="tr-box">
    ${list.map((p, i) => `
      <div class="tr-stat-row">
        <div class="tr-stat-rank">${i + 1}</div>
        ${avatarSlot(p.userId, p.clubName, 'avatar sm')}
        <div class="tr-stat-info">
          <b>${esc(p.clubName)}${p.group ? ` <small class="tr-pill">${esc(p.group)} guruhi</small>` : ''}</b>
          <small>${p.username ? `@${esc(p.username)}` : esc(p.firstName)}</small>
        </div>
        <button class="btn small" data-tr="gp" data-id="${esc(p.userId)}">🛡️ Tarkib</button>
      </div>`).join('') || '<div class="empty">Hali ishtirokchi yo‘q</div>'}
  </div>`;
}

function trMatchesHtml(d) {
  const matches = d.matches || [];
  if (!matches.length) return '<div class="tr-box"><div class="empty">Matchlar turnir boshlanganda tuziladi</div></div>';
  const meId = state.me?.id;
  const active = d.tournament.status === 'active';

  const groups = new Map();
  for (const m of matches) {
    const label = m.roundLabel || `${m.round}-tur`;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(m);
  }

  return [...groups.entries()].map(([label, rows]) => {
    const roundClosed = rows.every((x) => x.roundOpen === false);
    const first = rows[0];
    const dlKey = first ? `${first.stage}:${first.round}` : '';
    const dlAt = d.tournament.roundDeadlines && dlKey ? d.tournament.roundDeadlines[dlKey] : null;
    return `
    <div class="tr-box">
      <div class="mm-sub-title" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span>${esc(label)}</span>
        ${roundClosed
          ? '<span class="tr-pill">🔒 Boshlanmagan</span>'
          : dlAt ? `<span class="tr-pill">⏰ ${fmtDate(dlAt)}</span>` : ''}
      </div>
      ${rows.map((m) => {
        const isMine = (m.homeUser && m.homeUser === meId) || (m.awayUser && m.awayUser === meId);
        const pen = m.penaltyScore ? ` (${m.penaltyScore[0]}:${m.penaltyScore[1]} p)` : '';
        const scoreTxt = m.status === 'finished' ? `${m.score[0]} : ${m.score[1]}${pen}` : m.status === 'live' ? `🔴 ${m.score[0]} : ${m.score[1]}` : 'vs';
        const statusTxt = m.roundOpen === false
          ? '🔒 Tur boshlanmagan'
          : m.hiddenResult
            ? '⚽ O‘yin tayyor (natija kirganingizda ko‘rinadi)'
            : m.decidedBy === 'bye'
              ? 'Avto-o‘tish'
              : m.status === 'finished'
                ? 'Yakunlangan'
                : m.status === 'live'
                  ? 'Jarayonda'
                  : m.scheduledAt ? fmtDate(m.scheduledAt) : 'Navbatda';
        let actionBtn = '';
        if (active && m.status === 'scheduled' && isMine) {
          if (m.roundOpen === false) {
            actionBtn = `<span class="muted" style="font-size:12px">⏳ Admin startini kutmoqda</span>`;
          } else {
            actionBtn = `<button class="btn small" data-tr="play" data-mid="${esc(m.id)}">${m.hiddenResult ? '⚽ O‘yinga kirish' : '⚽ O‘ynash'}</button>`;
          }
        } else if (m.status === 'live' && m.miniMatchId) {
          actionBtn = `<button class="btn small" data-tr="watch" data-mm="${esc(m.miniMatchId)}">${isMine ? '🔴 Matchga kirish' : '🔴 Kuzatish'}</button>`;
        } else if (m.status === 'finished' && m.miniMatchId) {
          actionBtn = `<button class="btn small" data-tr="watch" data-mm="${esc(m.miniMatchId)}">📊 Natija</button>`;
        }
        return `<div class="tr-match">
          <div class="tr-match-top">
            <span>${statusTxt}</span>
            ${m.mvp ? `<span>⭐ ${esc(m.mvp.name)}</span>` : ''}
          </div>
          <div class="tr-match-row">
            <span class="home ${m.winnerSide === 0 ? 'win' : ''}">${esc(m.homeName)}</span>
            <span class="tr-match-score">${scoreTxt}</span>
            <span class="away ${m.winnerSide === 1 ? 'win' : ''}">${esc(m.awayName)}</span>
          </div>
          ${actionBtn ? `<div style="display:flex;justify-content:flex-end">${actionBtn}</div>` : ''}
        </div>`;
      }).join('')}
    </div>`;
  }).join('');
}

function standingsTable(rows, advCount = 0) {
  return `<div class="tr-table-wrap"><table class="tr-table">
    <thead><tr><th>#</th><th>Klub</th><th>O‘</th><th>G‘</th><th>D</th><th>M</th><th>Gol</th><th>+/-</th><th>Ball</th></tr></thead>
    <tbody>${rows.map((p, i) => `
      <tr class="${advCount && i < advCount ? 'qual' : p.eliminated ? 'elim' : ''}">
        <td>${i + 1}</td>
        <td><b>${esc(p.clubName)}</b></td>
        <td>${p.stats.played}</td>
        <td>${p.stats.wins}</td>
        <td>${p.stats.draws}</td>
        <td>${p.stats.losses}</td>
        <td>${p.stats.goalsFor}:${p.stats.goalsAgainst}</td>
        <td>${p.stats.goalDiff > 0 ? `+${p.stats.goalDiff}` : p.stats.goalDiff}</td>
        <td><b>${p.stats.points}</b></td>
      </tr>`).join('')}</tbody>
  </table></div>`;
}

function trStandingsHtml(d) {
  const t = d.tournament;
  const parts = [...(d.participants || [])].sort((a, b) =>
    (b.stats.points - a.stats.points) || (b.stats.goalDiff - a.stats.goalDiff) || (b.stats.goalsFor - a.stats.goalsFor)
  );
  if (t.format === 'group_playoff') {
    const byGroup = new Map();
    for (const p of parts) {
      const g = p.group || 'A';
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g).push(p);
    }
    const adv = t.formatConfig?.advancePerGroup || 2;
    return [...byGroup.keys()].sort().map((g) => `
      <div class="tr-box">
        <div class="mm-sub-title">${esc(g)} guruhi <small class="muted">(top ${adv} chiqadi)</small></div>
        ${standingsTable(byGroup.get(g), adv)}
      </div>`).join('');
  }
  return `<div class="tr-box">${standingsTable(parts)}</div>`;
}

function trBracketHtml(d) {
  const po = (d.matches || []).filter((m) => m.stage === 'playoff');
  if (!po.length) return '<div class="tr-box"><div class="empty">Play-off setkasi hali shakllanmagan</div></div>';
  const byRound = new Map();
  for (const m of po) {
    if (!byRound.has(m.round)) byRound.set(m.round, []);
    byRound.get(m.round).push(m);
  }
  const rounds = [...byRound.keys()].sort((a, b) => a - b);
  return `<div class="tr-box"><div class="tr-bracket">${rounds.map((r) => {
    const ms = byRound.get(r);
    const title = ms[0]?.roundLabel || `${r}-bosqich`;
    return `<div class="tr-b-col">
      <div class="tr-b-title">${esc(title)}</div>
      ${ms.map((m) => {
        const sc0 = m.status === 'finished' || m.status === 'live' ? m.score[0] : '-';
        const sc1 = m.status === 'finished' || m.status === 'live' ? m.score[1] : '-';
        const pen0 = m.penaltyScore ? ` (${m.penaltyScore[0]})` : '';
        const pen1 = m.penaltyScore ? ` (${m.penaltyScore[1]})` : '';
        return `<div class="tr-b-card">
          <div class="tr-b-line ${m.winnerSide === 0 ? 'win' : ''}"><span>${esc(m.homeName)}</span><b>${sc0}${pen0}</b></div>
          <div class="tr-b-line ${m.winnerSide === 1 ? 'win' : ''}"><span>${esc(m.awayName)}</span><b>${sc1}${pen1}</b></div>
        </div>`;
      }).join('')}
    </div>`;
  }).join('')}</div></div>`;
}

function trStatsHtml(d) {
  const stats = d.statistics || {};
  const rows = stats[TR.statCat] || [];
  const catMeta = TR_STAT_CATS.find((c) => c[0] === TR.statCat) || TR_STAT_CATS[0];
  const isClubOnly = ['topWinners', 'topAttackClubs', 'topDefenseClubs'].includes(TR.statCat);

  return `
    <div class="pos-filter">
      ${TR_STAT_CATS.map(([k, lbl]) => `<button class="chip ${TR.statCat === k ? 'on' : ''}" data-tr="statCat" data-id="${k}">${lbl}</button>`).join('')}
    </div>
    <div class="tr-box">
      ${rows.map((r) => `
        <div class="tr-stat-row">
          <div class="tr-stat-rank">${r.rank}</div>
          ${isClubOnly
            ? avatarSlot(r.userId, r.clubName, 'avatar sm')
            : `<div class="tr-stat-pic">${r.photoUrl ? `<img loading="lazy" src="${esc(r.photoUrl)}" alt="">` : letter(r.playerName)}</div>`}
          <div class="tr-stat-info">
            <b>${esc(isClubOnly ? r.clubName : r.playerName)}</b>
            <small>${isClubOnly ? esc(r.userName || '') : `${esc(r.clubName)}${r.userName ? ` · ${esc(r.userName)}` : ''}`}</small>
          </div>
          <div class="tr-stat-val">${esc(String(r.value))}${catMeta[2] ? ` ${catMeta[2]}` : ''}</div>
        </div>`).join('') || '<div class="empty">Hali statistika yo‘q</div>'}
    </div>`;
}

function paintTournamentDetail() {
  const d = TR.detail;
  if (!d) return;
  const t = d.tournament;

  const tabs = [['overview', 'Umumiy'], ['participants', `Ishtirokchilar (${t.participantCount})`], ['matches', 'Matchlar']];
  if (t.format === 'group_playoff' || t.format === 'league') tabs.push(['standings', 'Turnir jadvali']);
  if (t.format === 'playoff' || t.format === 'group_playoff') tabs.push(['bracket', 'Play-off setkasi']);
  tabs.push(['stats', 'Statistikalar']);

  if (!tabs.some(([k]) => k === TR.tab)) TR.tab = 'overview';

  let body = '';
  if (TR.tab === 'overview') body = trOverviewHtml(d);
  else if (TR.tab === 'participants') body = trParticipantsHtml(d);
  else if (TR.tab === 'matches') body = trMatchesHtml(d);
  else if (TR.tab === 'standings') body = trStandingsHtml(d);
  else if (TR.tab === 'bracket') body = trBracketHtml(d);
  else if (TR.tab === 'stats') body = trStatsHtml(d);

  let joinBtn = '';
  if (t.status === 'upcoming' && t.allowSelfJoin) {
    if (t.joined) joinBtn = `<button class="btn small danger" data-tr="leave" data-id="${esc(t.id)}">Chiqish</button>`;
    else if (t.participantCount < t.maxParticipants) joinBtn = `<button class="btn small" data-tr="join" data-id="${esc(t.id)}">➕ Qatnashish</button>`;
  }

  setView(`
    <header class="page-head">
      <button class="back" data-go="tournament">‹</button>
      <h2>Turnir</h2>
      ${joinBtn}
    </header>
    <div class="tr-root" id="trDetailRoot">
      <section class="tr-hero">
        <div class="tr-hero-top">
          ${trLogoHtml(t, true)}
          <div class="tr-hero-info">
            <h3>${esc(t.name)}</h3>
            <div class="tr-badges">
              <span class="tr-pill ${t.status}">${TR_STATUS_LABEL[t.status] || t.status}</span>
              <span class="tr-pill">${TR_FORMAT_LABEL[t.format] || t.format}</span>
              <span class="tr-pill">${t.participantCount}/${t.maxParticipants}</span>
            </div>
          </div>
        </div>
      </section>
      <nav class="tr-tabs">
        ${tabs.map(([k, lbl]) => `<button class="tr-tab ${TR.tab === k ? 'on' : ''}" data-tr="tab" data-id="${k}">${lbl}</button>`).join('')}
      </nav>
      ${body}
    </div>`);
}

async function openTournament(id, keepTab = false) {
  TR.id = id;
  if (!keepTab) TR.tab = 'overview';
  view.innerHTML = '<div class="loading">Yuklanmoqda…</div>';
  TR.detail = await api(`/tournaments/${encodeURIComponent(id)}`);
  paintTournamentDetail();
}

window.addEventListener('tournament:update', async (e) => {
  const tid = e.detail?.tournamentId;
  if (document.getElementById('trDetailRoot') && TR.id && (!tid || TR.id === tid)) {
    try {
      TR.detail = await api(`/tournaments/${encodeURIComponent(TR.id)}`);
      paintTournamentDetail();
    } catch {}
  } else if (document.querySelector('.tr-root') && !TR.id) {
    try { await renderTournaments(); } catch {}
  }
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-tr]');
  if (!el) return;
  const { tr: action, id } = el.dataset;
  try {
    if (action === 'open') return await openTournament(id);
    if (action === 'tab') { TR.tab = id; return paintTournamentDetail(); }
    if (action === 'statCat') { TR.statCat = id; return paintTournamentDetail(); }
    if (action === 'join') {
      await api(`/tournaments/${encodeURIComponent(id)}/join`, { method: 'POST', key: newKey() });
      toast("Turnirga qo'shildingiz ✅");
      return await openTournament(id, true);
    }
    if (action === 'leave') {
      await api(`/tournaments/${encodeURIComponent(id)}/leave`, { method: 'POST', key: newKey() });
      toast('Turnirdan chiqdingiz');
      return await openTournament(id, true);
    }
    if (action === 'gp') {
      return await renderPublicGamePlan(id, 'tournament');
    }
    if (action === 'play') {
      const r = await api(`/tournaments/${encodeURIComponent(TR.id)}/matches/${encodeURIComponent(el.dataset.mid)}/play`, { method: 'POST', key: newKey() });
      if (r.miniMatchId && typeof openMiniMatch === 'function') return openMiniMatch(r.miniMatchId);
    }
    if (action === 'watch') {
      if (el.dataset.mm && typeof openMiniMatch === 'function') return openMiniMatch(el.dataset.mm);
    }
  } catch (err) {
    toast(err.message);
  }
});
