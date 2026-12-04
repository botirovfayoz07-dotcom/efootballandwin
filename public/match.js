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
  const [data, active, queue, activeOnline] = await Promise.all([
    api('/match/summary'),
    api('/match/active'),
    api('/match/queue'),
    api('/mini-match/active').catch(() => ({ status: 'none' })),
  ]);
  const s = data.stats;

  setView(`
    <header class="page-head">
      <h2>Match</h2>
      <button class="corner-btn" data-go="rankings" title="Reyting">🏆<span class="corner-label">Reyting</span></button>
    </header>
    <div class="section"><button class="btn full" data-mm-lobby>⚽ Online Match (90')</button></div>
    <div class="online-bar" id="onlineBar"></div>
    <div id="challengeBox"></div>
    <div id="matchHub"></div>
    <section class="match-stats">
      <div><b>${s.played}</b><span>O'yinlar</span></div>
      <div><b>${s.wins}</b><span>G'alaba</span></div>
      <div><b>${s.losses}</b><span>Mag'lubiyat</span></div>
      <div><b>${s.played ? Math.round((s.wins / s.played) * 100) : 0}%</b><span>G'alaba %</span></div>
    </section>
    <h3 class="section-title">Match tarixi</h3>
    <div class="list">
      ${data.history.map(historyRow).join('') || '<div class="empty">Hali o\'yin yo\'q. Birinchi penalti matchini boshlang!</div>'}
    </div>`);

  if (activeOnline.status === 'active' && typeof openMiniMatch === 'function') return openMiniMatch(activeOnline.matchId);
  if (active.status === 'active') return openStadium(active.matchId); // uzilib qolgan matchni davom ettirish
  startLivePoll();
  // Eski penalti navbati qolib ketgan bo'lsa, jim bekor qilamiz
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

// Match tepasidagi hisoblagichlar: online, o'ynayotgan va qidirayotganlar
function onlineBarHtml(on) {
  return `
    <span>🟢 <b>${on.online ?? 0}</b> online</span>
    <span>🎮 <b>${on.playing ?? 0}</b> o'ynayapti</span>
    <span>🔎 <b>${on.searching ?? 0}</b> qidirmoqda</span>`;
}

// Socket.IO orqali kelgan yangi hisoblagichlar
window.addEventListener('stats:update', (e) => {
  const bar = document.getElementById('onlineBar');
  if (bar) bar.innerHTML = onlineBarHtml(e.detail);
});

async function refreshLive() {
  if (!$('#onlineBar')) return stopLivePoll(); // boshqa tabga o'tilgan
  if (document.hidden) return; // ilova fonda bo'lsa so'rov yubormaymiz
  try {
    const { online: on, challenges: ch } = await api('/match/live');
    if (!$('#onlineBar')) return stopLivePoll();

    $('#onlineBar').innerHTML = onlineBarHtml(on);

    // Do'stimiz taklifni qabul qildi — lobbyga o'tamiz (stadion ochiq bo'lmasa)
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

// Online Penalty bu yerdan olib tashlangan: faqat mini futbol (online) qoladi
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
