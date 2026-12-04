// Match tab: Online Match profili, real-time holatlar, tarix va Penalti mosligi
let MATCH_TIMER = null;
let MATCH_HIST_TAB = 'online'; // 'online' | 'penalty'
const RESULT_LABEL = { win: ['G‘alaba', 'win'], loss: ['Mag‘lubiyat', 'loss'], draw: ['Durang', 'draw'] };

const STATUS_BADGE = {
  online: ['🟢 Online', 'online'],
  searching: ['🔎 Match qidirmoqda', 'searching'],
  in_match: ['🎮 Matchda', 'in_match'],
  offline: ['⚫ Offline', 'offline'],
};

function stopMatchTimer() {
  if (MATCH_TIMER) {
    clearInterval(MATCH_TIMER);
    MATCH_TIMER = null;
  }
}

function statusPillHtml(st) {
  const [label, cls] = STATUS_BADGE[st] || STATUS_BADGE.online;
  return `<span class="status-pill ${cls}" id="myMatchStatus">${label}</span>`;
}

function onlineHistoryRow(h) {
  const [label, cls] = RESULT_LABEL[h.outcome] || RESULT_LABEL.draw;
  const names = h.teamNames && h.teamNames.length === 2 ? h.teamNames : ['Klub 1', 'Klub 2'];
  const st = h.stats;
  const statsLine = st
    ? `<div class="match-hist-stats">
        <span>Egalik: ${st.possession?.[h.mySide] ?? 50}%</span>
        <span>Zarba: ${st.shots?.[0] ?? 0}:${st.shots?.[1] ?? 0}</span>
        <span>Aniq: ${st.shotsOnTarget?.[0] ?? 0}:${st.shotsOnTarget?.[1] ?? 0}</span>
        <span>Burchak: ${st.corners?.[0] ?? 0}:${st.corners?.[1] ?? 0}</span>
      </div>`
    : '';
  return `
    <button class="match-row" data-mm-open="${esc(h.id)}">
      <span class="res ${cls}">${label}</span>
      <span class="match-info">
        <b>${esc(names[0])} ${h.score.join(' : ')} ${esc(names[1])}</b>
        <small>Raqib: ${esc(h.opponentName || 'Raqib')} · ${new Date(h.playedAt).toLocaleString('uz-UZ')}</small>
        ${statsLine}
      </span>
    </button>`;
}

async function renderMatch() {
  stopMatchTimer();
  await refreshMe();
  const [penData, active, queue, activeOnline, mmSummary] = await Promise.all([
    api('/match/summary'),
    api('/match/active'),
    api('/match/queue'),
    api('/mini-match/active').catch(() => ({ status: 'none' })),
    api('/mini-match/summary').catch(() => ({
      stats: { played: 0, wins: 0, losses: 0, draws: 0, goalsFor: 0, goalsAgainst: 0, winRate: 0 },
      status: 'online',
      counts: { online: 0, playing: 0, searching: 0 },
      history: [],
    })),
  ]);

  const ms = mmSummary.stats || { played: 0, wins: 0, losses: 0, draws: 0, goalsFor: 0, goalsAgainst: 0, winRate: 0 };
  const ps = penData.stats || { played: 0, wins: 0, losses: 0 };
  const me = state.me || {};
  const hasPenaltyHist = (penData.history || []).length > 0;

  if (!hasPenaltyHist && MATCH_HIST_TAB === 'penalty') MATCH_HIST_TAB = 'online';

  setView(`
    <header class="page-head">
      <h2>Match</h2>
      <button class="corner-btn" data-go="rankings" title="Reyting">🏆<span class="corner-label">Reyting</span></button>
    </header>

    <section class="match-profile-card">
      <div class="match-profile-top">
        ${avatarSlot(me.id, me.club?.name || me.firstName, 'avatar')}
        <div class="match-profile-info">
          <b>${esc(me.club?.name || me.firstName || 'Klub')}</b>
          <small class="muted">${me.username ? '@' + esc(me.username) : esc(me.firstName || '')}${ps.played ? ` · Penalti: ${ps.wins}G / ${ps.losses}M` : ''}</small>
        </div>
        ${statusPillHtml(mmSummary.status || 'online')}
      </div>
      <div class="match-stats-grid">
        <div><b>${ms.played}</b><span>Jami</span></div>
        <div><b>${ms.wins}</b><span>G'alaba</span></div>
        <div><b>${ms.losses}</b><span>Mag'lubiyat</span></div>
        <div><b>${ms.draws}</b><span>Durang</span></div>
        <div><b>${ms.goalsFor}</b><span>Urilgan gol</span></div>
        <div><b>${ms.goalsAgainst}</b><span>O'tkazilgan</span></div>
        <div><b>${ms.winRate}%</b><span>G'alaba %</span></div>
        <div><b>${ms.goalsFor - ms.goalsAgainst >= 0 ? `+${ms.goalsFor - ms.goalsAgainst}` : ms.goalsFor - ms.goalsAgainst}</b><span>Farq</span></div>
      </div>
    </section>

    <div class="section"><button class="btn full" data-mm-lobby>⚽ Online Match (90')</button></div>
    <div class="online-bar" id="onlineBar">${onlineBarHtml(mmSummary.counts || {})}</div>
    <div id="challengeBox"></div>
    <div id="matchHub"></div>

    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin:14px 0 8px">
      <h3 class="section-title" style="margin:0">Match tarixi</h3>
      ${hasPenaltyHist ? `
        <div style="display:flex;gap:6px">
          <button class="chip ${MATCH_HIST_TAB === 'online' ? 'on' : ''}" data-match="histTab" data-id="online">⚽ Online</button>
          <button class="chip ${MATCH_HIST_TAB === 'penalty' ? 'on' : ''}" data-match="histTab" data-id="penalty">🥅 Penalti</button>
        </div>` : ''}
    </div>
    <div class="list" id="matchHistoryList">
      ${MATCH_HIST_TAB === 'penalty'
        ? (penData.history.map(historyRow).join('') || '<div class="empty">Penalti tarixi bo‘sh</div>')
        : ((mmSummary.history || []).map(onlineHistoryRow).join('') || '<div class="empty">Hali Online Match o‘ynalmagan. Birinchi matchni boshlang!</div>')}
    </div>`);

  if (activeOnline.status === 'active' && typeof openMiniMatch === 'function') return openMiniMatch(activeOnline.matchId);
  if (active.status === 'active') return openStadium(active.matchId);
  startLivePoll();
  if (queue.status === 'waiting') await api('/match/queue', { method: 'DELETE' }).catch(() => {});
  showOnlineButton();
}

/* ---------- Onlayn holat va do'stlardan takliflar ---------- */
let LIVE_POLL = null;

function stopLivePoll() {
  if (LIVE_POLL) {
    clearInterval(LIVE_POLL);
    LIVE_POLL = null;
  }
}

function startLivePoll() {
  stopLivePoll();
  refreshLive();
  LIVE_POLL = setInterval(refreshLive, 6000);
}

// Match tepasidagi hisoblagichlar: online, matchda va qidirmoqda
function onlineBarHtml(on) {
  return `
    <span>🟢 <b>${on.online ?? 0}</b> Online</span>
    <span>🔎 <b>${on.searching ?? 0}</b> Match qidirmoqda</span>
    <span>🎮 <b>${on.playing ?? 0}</b> Matchda</span>`;
}

// Socket.IO orqali kelgan hisoblagichlar va foydalanuvchi holati
window.addEventListener('stats:update', (e) => {
  const bar = document.getElementById('onlineBar');
  if (bar) bar.innerHTML = onlineBarHtml(e.detail);
});

window.addEventListener('mm:status', (e) => {
  const pill = document.getElementById('myMatchStatus');
  if (!pill || !e.detail?.status) return;
  const [label, cls] = STATUS_BADGE[e.detail.status] || STATUS_BADGE.online;
  pill.className = `status-pill ${cls}`;
  pill.textContent = label;
});

async function refreshLive() {
  if (!$('#onlineBar')) return stopLivePoll();
  if (document.hidden) return;
  try {
    const { online: on, challenges: ch } = await api('/match/live');
    if (!$('#onlineBar')) return stopLivePoll();

    $('#onlineBar').innerHTML = onlineBarHtml(on);

    const acc = ch.accepted.find((a) => a.matchId);
    if (acc && PEN.id === null) return openStadium(acc.matchId);

    const incoming = ch.incoming.map((c) => `
      <div class="challenge-card">
        <div>⚔️ <b>${esc(c.fromName)}</b> sizni penaltiga taklif qildi
          <small class="muted">· ${Math.max(0, Math.ceil((Date.parse(c.expiresAt) - Date.now()) / 1000))} s</small></div>
        <div class="challenge-actions">
          <button class="btn small" data-match="accept" data-id="${c.id}">✅ Qabul qilish</button>
          <button class="btn small danger" data-match="decline" data-id="${c.id}">✖ Rad</button>
        </div>
      </div>`).join('');
    const outgoing = ch.outgoing.map((c) => `
      <div class="challenge-card">
        <div>⏳ <b>${esc(c.toName)}</b> javobini kutilmoqda…
          <small class="muted">· ${Math.max(0, Math.ceil((Date.parse(c.expiresAt) - Date.now()) / 1000))} s</small></div>
        <div class="challenge-actions">
          <button class="btn small danger" data-match="decline" data-id="${c.id}">Bekor qilish</button>
        </div>
      </div>`).join('');
    const box = $('#challengeBox');
    if (box) box.innerHTML = incoming + outgoing;
  } catch (err) {
    // tarmoq xatosi: keyingi tsiklda qayta urinamiz
  }
}

function showOnlineButton() {
  const hub = $('#matchHub');
  if (hub) hub.innerHTML = '';
}

function startSearching(since) {
  $('#matchHub').innerHTML = `
    <div class="search-box">
      <div class="spinner"></div>
      <b>Raqib qidirilmoqda…</b>
      <small>Boshqa o'yinchi kirishini kuting</small>
      <button class="btn small danger" data-match="cancel">Bekor qilish</button>
    </div>`;

  const started = Date.now();
  MATCH_TIMER = setInterval(async () => {
    if (Date.now() - started > 180000) {
      stopMatchTimer();
      await api('/match/queue', { method: 'DELETE' }).catch(() => {});
      toast("Raqib topilmadi, qayta urinib ko'ring");
      return renderMatch();
    }
    try {
      const r = await api(`/match/queue?since=${encodeURIComponent(since)}`);
      if (r.status === 'matched') {
        stopMatchTimer();
        toast('Raqib topildi ⚽');
        return openStadium(r.matchId);
      }
      if (r.status === 'idle') {
        stopMatchTimer();
        return renderMatch();
      }
    } catch (err) {
      stopMatchTimer();
      toast(err.message);
      renderMatch();
    }
  }, 2000);
}

async function joinOnline() {
  const since = new Date(Date.now() - 2000).toISOString();
  const r = await api('/match/queue', { method: 'POST' });
  if (r.status === 'matched') return openStadium(r.matchId);
  startSearching(since);
}

async function cancelSearch() {
  stopMatchTimer();
  await api('/match/queue', { method: 'DELETE' });
  renderMatch();
}

function historyRow(h) {
  const [label, cls] = RESULT_LABEL[h.result] || RESULT_LABEL.draw;
  const oppName = h.opponent.username ? '@' + h.opponent.username : h.opponent.firstName;
  return `
    <button class="match-row" data-match="detail" data-id="${h.id}">
      <span class="res ${cls}">${label}</span>
      <span class="match-info">
        <b>${esc(h.opponent.clubName)}</b>
        <small>${esc(oppName)} · ${h.myScore} : ${h.oppScore}</small>
        <small>${new Date(h.playedAt).toLocaleString('uz-UZ')}</small>
      </span>
    </button>`;
}

async function openMatchDetail(id) {
  const m = await api(`/match/${id}`);
  openSheet(`<h3>Penalti matchi</h3>${summaryHtml(m)}`);
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-match]');
  if (!el) return;
  const { match: action, id } = el.dataset;
  try {
    if (action === 'histTab') {
      MATCH_HIST_TAB = id;
      return renderMatch();
    }
    if (action === 'join') return await joinOnline();
    if (action === 'accept') {
      const r = await api(`/match/challenges/${id}/accept`, { method: 'POST' });
      return openStadium(r.matchId);
    }
    if (action === 'decline') {
      await api(`/match/challenges/${id}`, { method: 'DELETE' });
      return refreshLive();
    }
    if (action === 'cancel') return await cancelSearch();
    if (action === 'detail') return await openMatchDetail(id);
  } catch (err) {
    toast(err.message);
  }
});
