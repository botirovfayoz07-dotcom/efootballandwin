// Penalti stadioni: server hisoblagan natijalar animatsiya bilan ko'rsatiladi.
// Natijani klient o'zgartira olmaydi: zarbalar server vaqtiga qarab ochiladi.
const PEN = { id: null };
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const KICK_ICON = { goal: '⚽', saved: '🧤', missed: '❌' };
const KICK_TEXT = { goal: 'Gol', saved: 'Qaytardi', missed: 'Aut' };
const xFor = (dir) => 50 + dir * 22;

function teamAvatar(s) {
  return `<div class="avatar" data-avatar="${esc(s.user)}">${letter(s.username || s.firstName)}</div>`;
}

// Yakuniy natija (stadion oxirida va tarix tafsilotida)
function summaryHtml(m) {
  const goals = [0, 0];
  const saves = [0, 0];
  m.kicks.forEach((k) => {
    if (k.result === 'goal') goals[k.side]++;
    if (k.result === 'saved') saves[1 - k.side]++;
  });
  const w = m.winnerSide;
  const list = (side) => m.kicks
    .filter((k) => k.side === side)
    .map((k) => `<div class="kick-row"><span>${k.n}. ${esc(k.shooterName)}</span><span class="k-res">${KICK_ICON[k.result]} ${KICK_TEXT[k.result]}</span></div>`)
    .join('');

  return `
    <div class="pen-score">
      <div class="pen-team ${w === 0 ? 'win' : ''}">${teamAvatar(m.sides[0])}<b>${esc(m.sides[0].clubName)}</b>
        <small class="muted">${esc(m.sides[0].username ? '@' + m.sides[0].username : m.sides[0].firstName)}</small></div>
      <div class="pen-num">${goals[0]} : ${goals[1]}</div>
      <div class="pen-team ${w === 1 ? 'win' : ''}">${teamAvatar(m.sides[1])}<b>${esc(m.sides[1].clubName)}</b>
        <small class="muted">${esc(m.sides[1].username ? '@' + m.sides[1].username : m.sides[1].firstName)}</small></div>
    </div>
    <div class="pen-winner">${w == null ? 'Hali aniqlanmagan' : `🏆 G‘olib: ${esc(m.sides[w].clubName)}`}</div>
    ${m.forfeit ? '<div class="gk-note">⚠️ Tepadigan futbolchi qolmagani uchun avtomatik mag‘lubiyat</div>' : ''}
    <div class="gk-note">🧤 ${esc(m.sides[0].gk.name)}: ${saves[0]} ta qaytargan · 🧤 ${esc(m.sides[1].gk.name)}: ${saves[1]} ta qaytargan</div>
    <div class="kick-list">${list(0)}</div>
    <div class="kick-list">${list(1)}</div>`;
}

function setBadge(el, p) {
  const b = el.querySelector('.pl-badge');
  b.style.backgroundImage = p.photoUrl ? `url("${p.photoUrl}")` : '';
  b.textContent = p.photoUrl ? '' : letter(p.name);
  el.querySelector('.pl-label').textContent = p.name.split(' ').slice(-1)[0];
  el.classList.toggle('gk', p.position === 'GK');
}

function resetField() {
  ['#sh', '#gk', '#ball'].forEach((sel) => $(sel)?.getAnimations?.().forEach((a) => a.cancel()));
  $('#sh').style.cssText = 'left:50%;top:92%';
  $('#gk').style.cssText = 'left:50%;top:14%';
  $('#ball').style.cssText = 'left:50%;top:72%;opacity:1';
  $('#banner').className = 'banner';
}

function paintScoreboard(m, count) {
  const goals = [0, 0];
  m.kicks.slice(0, count).forEach((k) => { if (k.result === 'goal') goals[k.side]++; });
  $('#scT0').innerHTML = `${teamAvatar(m.sides[0])}<b>${esc(m.sides[0].clubName)}</b>`;
  $('#scT1').innerHTML = `${teamAvatar(m.sides[1])}<b>${esc(m.sides[1].clubName)}</b>`;
  $('#scScore').textContent = `${goals[0]} : ${goals[1]}`;
  $('#scKick').textContent = count ? `Penalti ${count}/${m.totalKicks}` : 'Seriya boshlanmoqda';
  hydrateAvatars();
}

const anim = (el, frames, opts = {}) =>
  el.animate(frames, { fill: 'forwards', easing: 'ease-in-out', ...opts }).finished;

// Bitta penalti: yugurish → zarba → to'p uchishi → darvozabon → natija
async function playKick(m, k, idx) {
  const shooterSide = m.sides[k.side];
  const shooter = shooterSide.kickers[k.shooter];
  const keeper = m.sides[1 - k.side].gk;
  const sh = $('#sh');
  const gk = $('#gk');
  const ball = $('#ball');
  const banner = $('#banner');

  resetField();
  setBadge(sh, shooter);
  setBadge(gk, keeper);
  $('#caption').textContent = `${shooter.name} — ${shooterSide.clubName}`;
  paintScoreboard(m, idx);

  if (!m.animationsEnabled) {
    banner.textContent = k.result === 'goal' ? 'GOAL!' : k.result === 'saved' ? 'SAVED!' : 'MISSED';
    banner.className = `banner show ${k.result}`;
    await sleep(900);
    paintScoreboard(m, idx + 1);
    return;
  }

  // 1. Futbolchi o'z joyidan yugurib keladi, darvozabon tayyor turadi
  await Promise.all([
    anim(sh, [{ left: '50%', top: '92%' }, { left: '50%', top: '72%' }], { duration: 900 }),
    anim(gk, [{ top: '14%' }, { top: '16%' }, { top: '14%' }], { duration: 900, easing: 'linear' }),
  ]);

  // 2. Zarba: futbolchi oldinga engashadi
  await anim(sh.querySelector('.pl-badge'), [{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 230 });

  // 3. To'p darvoza tomon uchadi, darvozabon sakraydi / ketadi
  const tx = k.result === 'missed' ? xFor(k.dir) * 1.25 - 12 : k.result === 'saved' ? xFor(k.gkDir) * 0.92 : xFor(k.dir);
  const ty = k.result === 'missed' ? 2 : k.result === 'saved' ? 20 : 11;
  const gkX = 50 + k.gkDir * 20;
  const gkY = k.result === 'goal' && k.gkDir === 0 ? 8 : 16;

  await Promise.all([
    anim(ball, [
      { left: '50%', top: '72%', transform: 'translate(-50%,-50%) scale(1)' },
      { left: `${tx}%`, top: `${ty}%`, transform: 'translate(-50%,-50%) scale(0.55)' },
    ], { duration: 620, easing: 'cubic-bezier(.25,.6,.35,1)' }),
    anim(gk, [{ top: '16%', left: '50%' }, { top: `${gkY}%`, left: `${gkX}%` }], { duration: 430, delay: 130, easing: 'ease-out' }),
  ]);

  // 4. Natija
  if (k.result === 'goal') {
    anim($('.net'), [{ transform: 'translate(0,0)' }, { transform: 'translate(0,5px)' }, { transform: 'translate(0,0)' }], { duration: 260 });
  }
  if (k.result === 'saved') {
    anim(ball, [{ transform: 'translate(-50%,-50%) scale(.55)' }, { transform: 'translate(-50%,-80%) scale(.55)' }, { transform: 'translate(-50%,-50%) scale(.55)' }], { duration: 300 });
  }
  banner.textContent = k.result === 'goal' ? 'GOAL!' : k.result === 'saved' ? 'SAVED!' : 'MISSED';
  banner.className = `banner show ${k.result}`;
  $('#caption').textContent = `${shooter.name}: ${KICK_TEXT[k.result]}`;
  if (k.result === 'goal' && navigator.vibrate) navigator.vibrate(60);
  if (tg?.HapticFeedback) tg.HapticFeedback.notificationOccurred(k.result === 'goal' ? 'success' : 'warning');

  await sleep(1100);
  paintScoreboard(m, idx + 1);
}

async function runStadium(matchId) {
  let m = await api(`/match/${matchId}`);
  const offset = m.serverTime - Date.now(); // server vaqti − klient vaqti
  const start = Date.parse(m.startAt);
  const dur = m.kickDurationMs;
  const serverNow = () => Date.now() + offset;
  const alive = () => PEN.id === matchId;

  paintScoreboard(m, 0);

  // Sanoq
  let t = start - serverNow();
  while (t > 0 && alive()) {
    $('#caption').innerHTML = `<span class="countdown">${Math.ceil(t / 1000)}</span>`;
    await sleep(Math.min(250, t));
    t = start - serverNow();
  }
  $('#caption').textContent = '';

  for (let k = 0; k < m.totalKicks && alive(); k++) {
    const slotStart = start + k * dur;
    if (serverNow() < slotStart) await sleep(slotStart - serverNow());
    if (!alive()) return;

    // Natija hali ochilmagan bo'lsa, kutamiz (tarmoq kechikishi)
    while (m.kicks.length <= k && !m.finished && alive()) {
      await sleep(250);
      m = await api(`/match/${matchId}`);
    }
    if (!alive()) return;

    if (serverNow() >= slotStart + dur) { // uzilishdan keyin: o'tib ketgan zarbalarni shunchaki ko'rsatish
      paintScoreboard(m, k + 1);
      continue;
    }
    await playKick(m, m.kicks[k], k);
  }

  if (!alive()) return;
  const finalView = await api(`/match/${matchId}`);
  showFinal(finalView);
}

function showFinal(m) {
  const box = document.querySelector('.stadium');
  if (!box) return;
  box.innerHTML = `
    <div class="final">
      ${summaryHtml(m)}
      <button class="btn full" id="finClose">Yopish</button>
    </div>`;
  $('#finClose').onclick = closeStadium;
  hydrateAvatars();
}

function stadiumShell() {
  return `<div class="stadium">
    <div class="sc">
      <div class="sc-team" id="scT0"></div>
      <div class="sc-mid"><small id="scKick">Penalti seriyasi</small><b id="scScore">0 : 0</b></div>
      <div class="sc-team" id="scT1"></div>
    </div>
    <div class="pitch-field">
      <div class="box-area"></div>
      <div class="goal"><div class="net"></div></div>
      <div class="spot"></div>
      <div class="pl gk" id="gk"><div class="pl-badge"></div><span class="pl-label"></span></div>
      <div class="pl" id="sh"><div class="pl-badge"></div><span class="pl-label"></span></div>
      <div class="ball" id="ball">⚽</div>
      <div class="banner" id="banner"></div>
    </div>
    <div class="caption" id="caption"></div>
    <button class="sk-close" id="skClose">✕</button>
  </div>`;
}

// Tayyorgarlik ekrani (lobby): raqibni ko'rish, zarba tartibi va tahlil
function lobbyShell() {
  return `<div class="stadium lobby">
    <div class="lobby-body" id="lobbyBody"><div class="loading">Yuklanmoqda…</div></div>
    <button class="sk-close" id="skClose">✕</button>
  </div>`;
}

let LOBBY = null; // oxirgi tayyorgarlik ko'rinishi

function lobbyTeam(s, i, editable, matchId) {
  return `<div class="lobby-team">
    <div class="avatar" data-avatar="${esc(s.user)}">${letter(s.username || s.firstName)}</div>
    <b>${esc(s.clubName)}</b>
    <small class="muted">${esc(s.username ? '@' + s.username : s.firstName)}</small>
    <ol class="order">${s.kickers.map((k, j) => {
      const isGk = j === s.kickers.length - 1;
      const attrs = editable && !isGk ? `data-pen="pick" data-index="${j}" data-id="${matchId}" class="editable"` : '';
      return `<li ${attrs}>
        <span class="kn">${i === 0 ? 2 * j + 1 : 2 * j + 2}</span>
        <span class="kname">${esc(k.name)}</span>
        <small>${esc(k.position)} · ${k.rating}</small></li>`;
    }).join('')}
    </ol>
  </div>`;
}

function paintLobby(v, matchId) {
  LOBBY = v;
  const body = $('#lobbyBody');
  if (!body) return;
  const offset = v.serverTime - Date.now();
  const left = Math.max(0, Math.ceil((Date.parse(v.lobbyEndsAt) - (Date.now() + offset)) / 1000));
  const readyCount = v.ready.filter(Boolean).length;
  const myReady = v.ready[v.myIndex];

  body.innerHTML = `
    <h3>Match tayyorgarligi</h3>
    <div class="lobby-teams">${v.sides.map((s, i) => lobbyTeam(s, i, i === v.myIndex, matchId)).join('')}</div>
    <p class="muted" style="text-align:center">O'zingizning futbolchingizni bosib, zarba tartibini o'zgartiring</p>
    <div class="lobby-status">⏱ <b>${left}</b> soniya · tayyor: ${readyCount}/2</div>
    ${myReady
      ? '<button class="btn full" disabled>⏳ Raqib kutilmoqda…</button>'
      : `<button class="btn full" data-pen="ready" data-id="${matchId}">✅ Tayyorman</button>`}
    <h4>Zarbalar tahlili (birinchi raundlar)</h4>
    <div class="pairs">${v.pairings.map((p) => `
      <div class="pair">
        <span class="pn">${p.n}-chi</span>
        <span class="pt">${esc(p.shooter)} (${p.shooterRating}) → ${esc(p.gk)} (${p.gkRating})</span>
      </div>`).join('')}
    </div>`;
  hydrateAvatars();
}

function openPickSheet(index, matchId) {
  const v = LOBBY;
  const mine = v.sides[v.myIndex];
  const n = mine.kickers.length;
  const last = n - 2; // GK dan oldingi o'rin
  const numberOf = (j) => (v.myIndex === 0 ? 2 * j + 1 : 2 * j + 2);
  openSheet(`
    <h3>${esc(mine.kickers[index].name)} — qaysi zarbada tepadi?</h3>
    <div class="pick-list">
      ${Array.from({ length: last + 1 }, (_, j) => `
        <button class="pick-opt ${j === index ? 'on' : ''}" data-pen="swap" data-id="${matchId}" data-from="${index}" data-to="${j}">
          <b>${numberOf(j)}-chi zarba</b> <span>${esc(mine.kickers[j].name)}</span>
        </button>`).join('')}
    </div>`);
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-pen]');
  if (!el) return;
  const { pen, id } = el.dataset;
  try {
    if (pen === 'ready') {
      const v = await api(`/match/${id}/ready`, { method: 'POST' });
      paintLobby(v, id);
      if (v.ready.every(Boolean)) toast('Ikkalasi tayyor, match boshlanmoqda ⚽');
    } else if (pen === 'pick') {
      openPickSheet(Number(el.dataset.index), id);
    } else if (pen === 'swap') {
      const v = await api(`/match/${id}/order`, {
        method: 'POST',
        body: { from: Number(el.dataset.from), to: Number(el.dataset.to) },
      });
      closeSheet();
      paintLobby(v, id);
      toast("Zarba tartibi o'zgardi ✅");
    }
  } catch (err) {
    toast(err.message);
  }
});

async function openStadium(matchId) {
  PEN.id = matchId;
  $('#fx').innerHTML = lobbyShell();
  $('#skClose').onclick = closeStadium;
  try {
    while (PEN.id === matchId) {
      const v = await api(`/match/${matchId}`);
      if (v.status === 'live') {
        $('#fx').innerHTML = stadiumShell();
        $('#skClose').onclick = closeStadium;
        return await runStadium(matchId);
      }
      paintLobby(v, matchId);
      await sleep(1000);
    }
  } catch (err) {
    if (PEN.id === matchId) toast(err.message);
    closeStadium();
  }
}

function closeStadium() {
  PEN.id = null;
  $('#fx').innerHTML = '';
  if (typeof renderMatch === 'function' && state.tab !== 'admin') renderMatch();
}
