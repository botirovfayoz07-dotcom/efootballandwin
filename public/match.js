// Match tab: online match qidiruvi, natija, tarix va statistika
let MATCH_TIMER = null;
const RESULT_LABEL = { win: ['G‘alaba', 'win'], loss: ['Mag‘lubiyat', 'loss'], draw: ['Durang', 'draw'] };

function stopMatchTimer() {
  if (MATCH_TIMER) {
    clearInterval(MATCH_TIMER);
    MATCH_TIMER = null;
  }
}

async function renderMatch() {
  stopMatchTimer();
  await refreshMe();
  const [data, queue] = await Promise.all([api('/match/summary'), api('/match/queue')]);
  const s = data.stats;

  setView(`
    <header class="page-head"><h2>Match</h2></header>
    <section class="match-stats">
      <div><b>${s.played}</b><span>O'yinlar</span></div>
      <div><b>${s.wins}</b><span>G'alaba</span></div>
      <div><b>${s.draws}</b><span>Durang</span></div>
      <div><b>${s.losses}</b><span>Mag'lubiyat</span></div>
    </section>
    <div id="matchHub"></div>
    <h3 class="section-title">Match tarixi</h3>
    <div class="list">
      ${data.history.map(historyRow).join('') || '<div class="empty">Hali o\'yin yo\'q. Birinchi matchni boshlang!</div>'}
    </div>`);

  if (queue.status === 'waiting') startSearching(new Date(Date.now() - 600000).toISOString());
  else showOnlineButton();
}

function showOnlineButton() {
  $('#matchHub').innerHTML = `
    <button class="online-btn" data-match="join">⚡ Online Match</button>
    <p class="online-hint">Klubingizda 11 ta o'yinchi, taktika va darvozabon bo'lishi kerak. Raqib avtomatik topiladi.</p>`;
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
      toast('Raqib topilmadi, qayta urinib ko\'ring');
      return renderMatch();
    }
    try {
      const r = await api(`/match/queue?since=${encodeURIComponent(since)}`);
      if (r.status === 'matched') {
        stopMatchTimer();
        toast('Raqib topildi ⚽');
        await openMatchDetail(r.matchId);
        return renderMatch();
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
  if (r.status === 'matched') {
    toast('Raqib topildi ⚽');
    await openMatchDetail(r.matchId);
    return renderMatch();
  }
  startSearching(since);
}

async function cancelSearch() {
  stopMatchTimer();
  await api('/match/queue', { method: 'DELETE' });
  renderMatch();
}

function historyRow(h) {
  const [label, cls] = RESULT_LABEL[h.result];
  const oppName = h.opponent.username ? '@' + h.opponent.username : h.opponent.firstName;
  return `
    <button class="match-row" data-match="detail" data-id="${h.id}">
      <span class="res ${cls}">${label}</span>
      <span class="match-info">
        <b>${esc(h.opponent.clubName)}</b>
        <small>${esc(oppName)} · ${h.myTotal} : ${h.oppTotal}</small>
        <small>${new Date(h.playedAt).toLocaleString('uz-UZ')}</small>
      </span>
      <span class="fmt">${esc(h.myFormation)}</span>
    </button>`;
}

async function openMatchDetail(id) {
  const m = await api(`/match/${id}`);
  const mineId = state.me?.id;

  const sideCard = (s) => `
    <div class="side ${s.result}">
      <div class="side-head">
        <b>${esc(s.clubName)}</b>
        <small>${esc(s.username ? '@' + s.username : s.firstName)}</small>
      </div>
      <div class="side-meta">
        ${esc(s.formation.key)} · ${esc(s.gameStyle?.name || 'Uslub yo\'q')} · ${esc(s.manager?.name || 'Murabbiy yo\'q')}
      </div>
      <table class="bd">
        <tr><td>Formatsiya</td><td>${s.breakdown.formationPoints}</td></tr>
        <tr><td>O'yinchilar</td><td>${s.breakdown.playerPoints}</td></tr>
        <tr><td>O'yin uslubi</td><td>${s.breakdown.gameStylePoints}</td></tr>
        <tr><td>Moslik bonusi</td><td>${s.breakdown.compatBonus}</td></tr>
        <tr><td>Murabbiy</td><td>${s.breakdown.managerPoints}</td></tr>
        <tr class="total"><td>Jami</td><td>${s.total}</td></tr>
      </table>
      <div class="lineup-mini">
        ${s.lineup.map((p) => `<span>${p.rating} ${esc(p.name.split(' ').slice(-1)[0])}</span>`).join('')}
      </div>
    </div>`;

  const verdict = m.outcome === 'draw'
    ? 'Durang'
    : (m.winner === mineId ? 'Siz g‘alaba qozondingiz 🏆' : 'Mag‘lubiyat');

  openSheet(`
    <h3>Match natijasi</h3>
    <p class="verdict">${verdict}</p>
    <div class="sides">${m.sides.map(sideCard).join('')}</div>
    <p class="muted" style="text-align:center;margin-top:10px">${new Date(m.playedAt).toLocaleString('uz-UZ')}</p>
  `);
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-match]');
  if (!el) return;
  const { match: action, id } = el.dataset;
  try {
    if (action === 'join') return await joinOnline();
    if (action === 'cancel') return await cancelSearch();
    if (action === 'detail') return await openMatchDetail(id);
  } catch (err) {
    toast(err.message);
  }
});
