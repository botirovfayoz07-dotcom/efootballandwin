// Match tab: Online Match profili, real-time holatlar va match tarixi
let MATCH_TIMER = null;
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

function onlineBarHtml(on) {
  return `
    <span>🟢 <b>${on.online ?? 0}</b> Online</span>
    <span>🔎 <b>${on.searching ?? 0}</b> Match qidirmoqda</span>
    <span>🎮 <b>${on.playing ?? 0}</b> Matchda</span>`;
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
  const [activeOnline, mmSummary] = await Promise.all([
    api('/mini-match/active').catch(() => ({ status: 'none' })),
    api('/mini-match/summary').catch(() => ({
      stats: { played: 0, wins: 0, losses: 0, draws: 0, goalsFor: 0, goalsAgainst: 0, winRate: 0 },
      status: 'online',
      counts: { online: 0, playing: 0, searching: 0 },
      history: [],
    })),
  ]);

  const ms = mmSummary.stats || { played: 0, wins: 0, losses: 0, draws: 0, goalsFor: 0, goalsAgainst: 0, winRate: 0 };
  const me = state.me || {};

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
          <small class="muted">${me.username ? '@' + esc(me.username) : esc(me.firstName || '')}</small>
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
    </div>
    <div class="list" id="matchHistoryList">
      ${(mmSummary.history || []).map(onlineHistoryRow).join('') || '<div class="empty">Hali Online Match o‘ynalmagan. Birinchi matchni boshlang!</div>'}
    </div>`);

  if (activeOnline.status === 'active' && typeof openMiniMatch === 'function') return openMiniMatch(activeOnline.matchId);
}

// Socket.IO orqali kelgan hisoblagichlar va foydalanuvchi holati
window.addEventListener('stats:update', (e) => {
  const bar = document.getElementById('onlineBar');
  if (bar && e.detail) bar.innerHTML = onlineBarHtml(e.detail);
});

window.addEventListener('mm:status', (e) => {
  const pill = document.getElementById('myMatchStatus');
  if (!pill || !e.detail?.status) return;
  const [label, cls] = STATUS_BADGE[e.detail.status] || STATUS_BADGE.online;
  pill.className = `status-pill ${cls}`;
  pill.textContent = label;
});
