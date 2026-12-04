// Mini futbol matchi ekrani: maydon, voqealar animatsiyasi, to'xtashda zamena/tactika.
let MM_TIMER = null;
let MM_PLAY = null;
let MM_CURRENT = null;
const MM_SEEN = {}; // matchId -> ko'rsatilgan voqealar soni (qayta ochganda animatsiya takrorlanmasin)
const MM_TACTICS = [['normal', 'Normal'], ['attack', 'Hujum'], ['defense', 'Himoya']];

function mmStop() {
  if (MM_TIMER) clearInterval(MM_TIMER);
  if (MM_PLAY) clearTimeout(MM_PLAY);
  MM_TIMER = null;
  MM_PLAY = null;
}

const ROW_Y = { DEF: 74, MID: 50, FWD: 24, GK: 92 };
const MM_ROLE = {
  GK: 'GK',
  CB: 'DEF', LB: 'DEF', RB: 'DEF',
  DMF: 'MID', CMF: 'MID', AMF: 'MID', LMF: 'MID', RMF: 'MID',
  CF: 'FWD', SS: 'FWD', LWF: 'FWD', RWF: 'FWD',
  LCB: 'DEF', RCB: 'DEF', LWB: 'DEF', RWB: 'DEF',
  CDM: 'MID', CM: 'MID', CAM: 'MID',
  LW: 'FWD', RW: 'FWD', ST: 'FWD',
};
function roleOf(pos) {
  return MM_ROLE[pos] || 'MID';
}

// O'yinchilarni maydon qatorlari bo'yicha joylashtirish. Ikkinchi jamoa ko'zgu tasvirida (yuqorida).
function layoutPlayers(players, away) {
  const rows = { GK: [], DEF: [], MID: [], FWD: [] };
  players.forEach((p) => rows[roleOf(p.position)].push(p));
  const out = [];
  for (const role of ['GK', 'DEF', 'MID', 'FWD']) {
    const list = rows[role];
    list.forEach((p, i) => {
      const x = ((i + 1) * 100) / (list.length + 1);
      let y = ROW_Y[role];
      if (away) y = 100 - y;
      out.push({ ...p, x, y, away });
    });
  }
  return out;
}

function pitchHtml(teams) {
  const home = layoutPlayers(teams[0].onField, false);
  const away = layoutPlayers(teams[1].onField, true);
  const pl = (p) => `<div class="mm-player ${p.away ? 'away' : ''} ${p.position === 'GK' ? 'gk' : ''}" style="left:${p.x}%;top:${p.y}%">
      <div class="dot">${esc(p.position)}</div><div class="nm">${esc(p.name)}</div>
      <div class="en"><i style="width:${p.energy}%"></i></div></div>`;
  return `<div class="mm-pitch" id="mmPitch"><div class="mid-line"></div>${[...home, ...away].map(pl).join('')}<div class="mm-ball" id="mmBall" style="left:50%;top:50%"></div></div>`;
}

function eventText(e, teamNames) {
  const tn = (i) => esc(teamNames[i] || '');
  switch (e.type) {
    case 'kickoff': return '⏱ Boshlanish';
    case 'shot': return `🎯 ${tn(e.team)}: ${esc(e.player)} zarba`;
    case 'goal': return `⚽ GOL! ${tn(e.team)}: ${esc(e.player)}`;
    case 'halftime': return `⏸ Yarim vaqt (${e.score.join(':')})`;
    case 'sub': return `🔁 ${tn(e.team)}: ${esc(e.in)} ↔ ${esc(e.out)}`;
    case 'tactic': return `🧭 ${tn(e.team)}: tactika — ${esc(e.tactic)}`;
    case 'sub_rejected': return `⚠️ Zamena bajarilmadi`;
    case 'extra_time_start': return '➕ Extra vaqt';
    case 'fulltime': return `🏁 Tugadi (${e.score.join(':')})`;
    case 'penalties_start': return '🥅 Penaltilar';
    case 'penalty': return `${e.goal ? '✅' : '❌'} ${tn(e.team)}: ${esc(e.player)}`;
    default: return '';
  }
}

// Voqealarni ketma-ket ko'rsatish (animatsiya): to'p gol darvozasiga harakat qiladi
function playEvents(events, teamNames, root) {
  const log = root.querySelector('#mmLog');
  const score = root.querySelector('#mmScore');
  const minute = root.querySelector('#mmMinute');
  const ball = root.querySelector('#mmBall');
  let i = 0;
  const step = () => {
    if (!document.getElementById('mmRoot')) return mmStop();
    if (i >= events.length) return;
    const e = events[i++];
    if (e.minute !== undefined) minute.textContent = `${e.minute}'`;
    if (e.score) score.textContent = e.score.join(' : ');
    if (e.type === 'shot' || e.type === 'goal') {
      const toRight = e.team === 0;
      ball.style.left = toRight ? '50%' : '50%';
      ball.style.top = toRight ? '12%' : '88%';
      setTimeout(() => { ball.style.top = toRight ? '6%' : '94%'; }, 200);
      setTimeout(() => { ball.style.top = '50%'; ball.style.left = '50%'; }, 800);
    }
    const txt = eventText(e, teamNames);
    if (txt) log.insertAdjacentHTML('afterbegin', `<div>${txt}</div>`);
    MM_PLAY = setTimeout(step, e.type === 'goal' ? 900 : 450);
  };
  step();
}

function decisionHtml(m, teams) {
  const mine = teams[m.mySide];
  const subsLeft = Math.max(0, m.settings.maxSubs - mine.subsMade);
  const sel = (k) => (window.MM_SEL && window.MM_SEL[k]) || '';
  const outs = mine.onField.filter((p) => p.position !== 'GK');
  return `
    <div class="mm-section"><b>Zamena</b> <small>(qolgan: ${subsLeft})</small>
      <div class="mm-list" id="mmOut">${outs.map((p) => `<button class="mm-opt ${sel('out') === p.id ? 'sel' : ''}" data-out="${p.id}">⬇ ${esc(p.name)}</button>`).join('')}</div>
      <div class="mm-list" id="mmIn" style="margin-top:6px">${mine.bench.map((p) => `<button class="mm-opt ${sel('in') === p.id ? 'sel' : ''}" data-in="${p.id}">⬆ ${esc(p.name)}</button>`).join('') || '<small>Zaxira yo‘q</small>'}</div>
    </div>
    <div class="mm-section"><b>Tactika</b>
      <div class="mm-list">${MM_TACTICS.map(([k, l]) => `<button class="mm-opt ${(window.MM_TAC || mine.tactic) === k ? 'sel' : ''}" data-tac="${k}">${l}</button>`).join('')}</div>
    </div>
    <button class="mm-btn" id="mmReady">✅ Tayyorman</button>`;
}

function renderMatch(m, root) {
  const teams = m.pause ? m.pause.teams : null;
  const names = m.teamNames && m.teamNames.length === 2 ? m.teamNames : ['Uy', 'Mehmon'];
  if (m.status === 'invited') {
    if (m.mySide === 1) {
      root.innerHTML = `<div class="mm-head">⚽ Mini o‘yin taklifi</div>
        <p>Do‘stingiz sizni o‘yinga taklif qildi. Tarkibingiz o‘yin boshlanganda olinadi.</p>
        <button class="mm-btn" id="mmAccept">✅ Qabul qilish</button>
        <button class="mm-btn alt" id="mmDecline">❌ Rad etish</button>`;
    } else {
      root.innerHTML = `<div class="mm-head">⏳ Taklif yuborildi</div><p>Do‘stingiz javobini kutyapmiz.</p>`;
    }
    return;
  }
  const seenKey = m.id;
  const showStatic = (events) => {
    const log = root.querySelector('#mmLog');
    if (log) log.innerHTML = events.slice().reverse().map((e) => eventText(e, names)).filter(Boolean).map((t) => `<div>${t}</div>`).join('');
  };
  if (m.status === 'finished') {
    const r = m.result;
    const seen = MM_SEEN[seenKey] ?? r.events.length;
    MM_SEEN[seenKey] = r.events.length;
    const p = r.penaltyScore ? ` (pen. ${r.penaltyScore.join(':')})` : '';
    root.innerHTML = `
      <div class="mm-head">🏁 Yakun</div>
      <div class="mm-score" id="mmScore">${r.score.join(' : ')}${p}</div>
      <div class="mm-minute" id="mmMinute">${r.decidedBy === 'penalties' ? 'Penaltilar' : r.decidedBy === 'extra_time' ? 'Extra vaqt' : 'Asosiy vaqt'}</div>
      ${teams ? pitchHtml(teams) : ''}
      <div class="mm-log" id="mmLog"></div>`;
    showStatic(r.events.slice(0, seen));
    playEvents(r.events.slice(seen), names, root);
    return;
  }

  // waiting: to'xtash
  const mine = teams[m.mySide];
  const deadlineLeft = m.deadline ? Math.max(0, Math.round((new Date(m.deadline) - Date.now()) / 1000)) : 0;
  root.innerHTML = `
    <div class="mm-head"><span>${esc(names[0])}</span><span id="mmScore" class="mm-score" style="font-size:20px">${m.pause.score.join(' : ')}</span><span>${esc(names[1])}</span></div>
    <div class="mm-minute" id="mmMinute">${m.pause.minute}' — ${m.pause.kind === 'kickoff' ? 'boshlanish' : m.pause.kind === 'goal' ? 'gol' : m.pause.kind === 'halftime' ? 'yarim vaqt' : 'to‘xtash'}</div>
    ${pitchHtml(teams)}
    <div class="mm-timer" id="mmTimer">${m.ready[m.mySide] ? '⏳ Raqib kutilmoqda' : `⏱ Qaror uchun ${deadlineLeft} soniya`}</div>
    ${m.ready[m.mySide] ? '' : decisionHtml(m, teams)}
    <div class="mm-log" id="mmLog"></div>`;
  // Voqealar: yangilari animatsiya bilan, avval ko'rilganlari ro'yxatda turadi
  const all = m.pause.events;
  const seen = MM_SEEN[seenKey] ?? all.length;
  MM_SEEN[seenKey] = all.length;
  showStatic(all.slice(0, seen));
  playEvents(all.slice(seen), names, root);
  if (!m.ready[m.mySide]) bindDecision(m, root);
}

function bindDecision(m, root) {
  window.MM_SEL = window.MM_SEL || {};
  root.querySelectorAll('[data-out]').forEach((b) => b.addEventListener('click', () => {
    window.MM_SEL.out = window.MM_SEL.out === b.dataset.out ? '' : b.dataset.out;
    openMiniMatch(m.id);
  }));
  root.querySelectorAll('[data-in]').forEach((b) => b.addEventListener('click', () => {
    window.MM_SEL.in = window.MM_SEL.in === b.dataset.in ? '' : b.dataset.in;
    openMiniMatch(m.id);
  }));
  root.querySelectorAll('[data-tac]').forEach((b) => b.addEventListener('click', () => {
    window.MM_TAC = b.dataset.tac;
    openMiniMatch(m.id);
  }));
  root.querySelector('#mmReady')?.addEventListener('click', async () => {
    const subs = window.MM_SEL.out && window.MM_SEL.in ? [{ outId: window.MM_SEL.out, inId: window.MM_SEL.in }] : [];
    const body = { subs, tactic: window.MM_TAC };
    window.MM_SEL = {};
    window.MM_TAC = undefined;
    try {
      await api(`/mini-match/${m.id}/decide`, { method: 'POST', body, key: newKey() });
    } catch (err) {
      toast(err.message);
    }
    openMiniMatch(m.id);
  });
}

// Boshqa ekranlarning (Match tab) taymerlari mini o'yin ekranini bosib ketmasin
function mmStopOthers() {
  if (typeof stopMatchTimer === 'function') stopMatchTimer();
  if (typeof stopLivePoll === 'function') stopLivePoll();
}

async function openMiniMatch(id) {
  mmStopOthers();
  mmStop();
  window.MM_SEL = {};
  window.MM_TAC = undefined;
  view.innerHTML = '<div class="mm-root" id="mmRoot"></div>';
  const root = document.getElementById('mmRoot');
  const load = async () => {
    if (!document.getElementById('mmRoot')) return mmStop();
    let m;
    try {
      m = await api(`/mini-match/${id}`);
    } catch (err) {
      root.innerHTML = `<div class="empty">⚠️ ${esc(err.message)}</div>`;
      return mmStop();
    }
    m.id = id;
    try {
      renderMatch(m, root);
    } catch (err) {
      console.error('Mini o‘yin ekrani:', err);
      root.innerHTML = `<div class="empty">⚠️ Ekranni ko‘rsatishda xato: ${esc(err.message)}</div>`;
      return mmStop();
    }
    if (m.status === 'waiting' || m.status === 'invited') {
      // Har sekundda taymer, har 2 sekundda holat yangilanadi (raqib qarori yoki vaqt tugashi)
      let tick = 0;
      MM_TIMER = setInterval(() => {
        if (!document.getElementById('mmRoot')) return mmStop();
        const t = document.getElementById('mmTimer');
        if (t && m.deadline && !m.ready[m.mySide]) {
          const left = Math.max(0, Math.round((new Date(m.deadline) - Date.now()) / 1000));
          t.textContent = `⏱ Qaror uchun ${left} soniya`;
        }
        tick += 1;
        if (tick % 2 === 0) {
          mmStop();
          load();
        }
      }, 1000);
    }
  };
  root.innerHTML = '<div class="loading">Yuklanmoqda…</div>';
  MM_CURRENT = id;
  await load();
}
window.openMiniMatch = openMiniMatch;

// Taklif tugmalari (bir marta, hujjat darajasida)
document.addEventListener('click', async (e) => {
  const acc = e.target.closest('#mmAccept');
  const dec = e.target.closest('#mmDecline');
  if (!acc && !dec) return;
  try {
    await api(`/mini-match/${MM_CURRENT}/${acc ? 'accept' : 'decline'}`, { method: 'POST', key: newKey() });
  } catch (err) {
    toast(err.message);
  }
  openMiniMatch(MM_CURRENT);
});

/* ----- Online lobbi: tasodifiy raqib bilan mini futbol ----- */
let MM_LOBBY_TIMER = null;
function mmLobbyStop() {
  if (MM_LOBBY_TIMER) clearInterval(MM_LOBBY_TIMER);
  MM_LOBBY_TIMER = null;
}

function renderLobby(state) {
  const root = document.getElementById('mmLobby');
  if (!root) return;
  if (state.status === 'idle' && state.lineupReady === false) {
    root.innerHTML = `
      <div class="mm-head">🌐 Online o‘yin</div>
      <p>Online o‘yin uchun Game Plan bo‘limida 11 ta o‘yinchili tarkib tuzing.</p>
      <button class="mm-btn" disabled>🔎 Raqib qidirish</button>
      <button class="mm-btn alt" data-mm-back>← Orqaga</button>`;
    return;
  }
  if (state.status === 'searching') {
    root.innerHTML = `
      <div class="mm-head">🌐 Online o‘yin</div>
      <div class="mm-timer">🔎 Raqib qidirilmoqda…</div>
      <button class="mm-btn alt" id="mmLeave">✖ Qidiruvni to‘xtatish</button>`;
  } else {
    root.innerHTML = `
      <div class="mm-head">🌐 Online o‘yin</div>
      <p>Tasodifiy raqib bilan mini futbol o‘ynang. Tayyor bo‘lganda qidiruvni boshlang.</p>
      <button class="mm-btn" id="mmJoin">🔎 Raqib qidirish</button>
      <button class="mm-btn alt" data-mm-back>← Orqaga</button>`;
  }
}

async function openMiniMatchLobby() {
  mmStopOthers();
  mmStop();
  mmLobbyStop();
  view.innerHTML = '<div class="mm-root" id="mmLobby"></div>';
  MM_CURRENT = null;
  const st = await api('/mini-match/online');
  if (st.status === 'matched') return openMiniMatch(st.matchId);
  renderLobby(st);
  if (st.status === 'searching') startLobbyPoll();
}

function startLobbyPoll() {
  mmLobbyStop();
  MM_LOBBY_TIMER = setInterval(async () => {
    if (!document.getElementById('mmLobby')) return mmLobbyStop();
    try {
      const st = await api('/mini-match/online');
      if (st.status === 'matched') {
        mmLobbyStop();
        return openMiniMatch(st.matchId);
      }
      if (st.status === 'idle') {
        mmLobbyStop();
        renderLobby(st);
      }
    } catch (err) {
      mmLobbyStop();
      toast(err.message);
    }
  }, 2000);
}

document.addEventListener('click', async (e) => {
  const lobby = e.target.closest('[data-mm-lobby]');
  if (lobby) return openMiniMatchLobby();
  const join = e.target.closest('#mmJoin');
  const leave = e.target.closest('#mmLeave');
  const back = e.target.closest('[data-mm-back]');
  if (back) { mmLobbyStop(); return go('match'); }
  if (join) {
    try {
      const st = await api('/mini-match/online/join', { method: 'POST', key: newKey() });
      if (st.status === 'matched') return openMiniMatch(st.matchId);
      renderLobby(st);
      startLobbyPoll();
    } catch (err) { toast(err.message); }
  }
  if (leave) {
    try {
      const st = await api('/mini-match/online/leave', { method: 'POST', key: newKey() });
      mmLobbyStop();
      renderLobby(st);
    } catch (err) { toast(err.message); }
  }
});
