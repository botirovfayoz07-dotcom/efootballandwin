// Match tab: Online Penalty, tarix va statistika
let MATCH_TIMER = null;
const RESULT_LABEL = { win: ['G‘alaba', 'win'], loss: ['Mag‘lubiyat', 'loss'] };

function stopMatchTimer() {
  if (MATCH_TIMER) {
    clearInterval(MATCH_TIMER);
    MATCH_TIMER = null;
  }
}

async function renderMatch() {
  stopMatchTimer();
  await refreshMe();
  const [data, active, queue] = await Promise.all([
    api('/match/summary'),
    api('/match/active'),
    api('/match/queue'),
  ]);
  const s = data.stats;

  setView(`
    <header class="page-head"><h2>Match</h2></header>
    <section class="match-stats">
      <div><b>${s.played}</b><span>O'yinlar</span></div>
      <div><b>${s.wins}</b><span>G'alaba</span></div>
      <div><b>${s.losses}</b><span>Mag'lubiyat</span></div>
      <div><b>${s.played ? Math.round((s.wins / s.played) * 100) : 0}%</b><span>G'alaba %</span></div>
    </section>
    <div id="matchHub"></div>
    <h3 class="section-title">Match tarixi</h3>
    <div class="list">
      ${data.history.map(historyRow).join('') || '<div class="empty">Hali o\'yin yo\'q. Birinchi penalti matchini boshlang!</div>'}
    </div>`);

  if (active.status === 'active') return openStadium(active.matchId); // uzilib qolgan matchni davom ettirish
  if (queue.status === 'waiting') startSearching(new Date(Date.now() - 600000).toISOString());
  else showOnlineButton();
}

function showOnlineButton() {
  $('#matchHub').innerHTML = `
    <button class="online-btn" data-match="join">⚽ Online Penalty</button>
    <p class="online-hint">Klubingizda kamida 6 ta o'yinchi va darvozabon o'rni (1-o'rin) to'ldirilgan bo'lishi kerak. Raqib avtomatik topiladi.</p>`;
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
  const [label, cls] = RESULT_LABEL[h.result];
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
    if (action === 'join') return await joinOnline();
    if (action === 'cancel') return await cancelSearch();
    if (action === 'detail') return await openMatchDetail(id);
  } catch (err) {
    toast(err.message);
  }
});
