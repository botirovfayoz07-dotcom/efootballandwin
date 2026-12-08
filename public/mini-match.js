// Online Match (90 daqiqalik real-time futbol simulyatori, animatsiya va pauzalarsiz)
const MM = {
  id: null,
  data: null,
  tab: 'events', // 'events' | 'stats' | 'subs' | 'summary'
  renderedSeq: 0,
  teamsSig: '',
  selOut: '',
  selIn: '',
  subBusy: false,
  tickTimer: null,
  pollTimer: null,
  lobbyTimer: null,
  serverOffsetMs: 0,
  lastSocketAt: 0,
};

function mmStopTimers() {
  if (MM.tickTimer) { clearInterval(MM.tickTimer); MM.tickTimer = null; }
  if (MM.pollTimer) { clearInterval(MM.pollTimer); MM.pollTimer = null; }
}

function mmLobbyStop() {
  if (MM.lobbyTimer) { clearInterval(MM.lobbyTimer); MM.lobbyTimer = null; }
}

function mmStopOthers() {
  if (typeof stopMatchTimer === 'function') stopMatchTimer();
  if (typeof stopLivePoll === 'function') stopLivePoll();
}

function mmSocketConnected() {
  return !!(window.realtime && window.realtime.connected);
}

function formatGoalStyle(g = {}) {
  const d = Number(g.distanceM) ? `${g.distanceM} m` : '';
  const src = g.source || 'open_play';
  const st = g.style || '';
  if (src === 'penalty' || st === 'penalty') return `Penaltidan aniq zarba (${d || '11 m'})`;
  if (src === 'free_kick' || st === 'free_kick') return `Jarima zarbasidan (${d || '22 m'})`;
  const pre = src === 'corner' ? "Burchak to'pidan " : src === 'counter' ? 'Qarshi hujumda · ' : '';
  const stMap = {
    long_shot: `uzoqdan kuchli zarba (${d})`,
    header: `bosh bilan (${d})`,
    close_range: `yaqin masofadan (${d})`,
    volley: `havodan zarba (${d})`,
    finesse: `aylantirma zarba (${d})`,
  };
  const body = stMap[st] || (d ? `${d} masofadan zarba` : "o'yindan gol");
  return `${pre}${body}`;
}

function formatAssistTag(g = {}) {
  if (!g.assist) return '';
  if (g.assistType === 'super_pass') return `✨ Super pas: ${esc(g.assist)}`;
  if (g.assistType === 'through_ball') return `Uzatma: ${esc(g.assist)}`;
  if (g.assistType === 'corner_cross') return `Burchakdan: ${esc(g.assist)}`;
  if (g.assistType === 'cross') return `Qanotdan pas: ${esc(g.assist)}`;
  return `Assist: ${esc(g.assist)}`;
}

// Barcha match voqealari: har birida minut, klub nomi va batafsil tavsif ko'rsatiladi
function formatEvent(ev, teamNames) {
  const club = ev.team !== null && ev.team !== undefined
    ? (ev.teamName || teamNames[ev.team] || 'Klub')
    : `${teamNames[0]} — ${teamNames[1]}`;
  const min = `${ev.minute ?? 0}'`;
  let text = '';
  switch (ev.type) {
    case 'goal': {
      const styleTxt = formatGoalStyle(ev);
      const assistTxt = formatAssistTag(ev);
      text = `⚽ GOL! ${esc(ev.player || '')} · ${styleTxt}${assistTxt ? ` · ${assistTxt}` : ''} (${ev.score ? ev.score.join(' : ') : ''})`;
      break;
    }
    case 'extra_time_start':
      text = `➕ Qo'shimcha vaqt boshlandi`;
      break;
    case 'penalties_start':
      text = `🥅 Penaltilar seriyasi`;
      break;
    case 'penalty':
      text = `${ev.goal ? '✅ Gol' : '❌ Qaytarildi'} (pen.) — ${esc(ev.player || '')}`;
      break;
    case 'attack':
      text = ev.passer
        ? `⚡ ${esc(ev.passer)} to'pni ${esc(ev.player || '')}ga uzatdi, hujum rivojlanmoqda`
        : `⚡ Hujum — ${esc(ev.player || '')}`;
      break;
    case 'dangerous_attack':
      if (ev.passer) {
        text = ev.passQuality === 'super_pass'
          ? `🔥 ${esc(ev.passer)} hujumga ${esc(ev.player || '')}ga super pas uzatdi!`
          : `🔥 Xavfli hujum! ${esc(ev.passer)}dan ${esc(ev.player || '')}ga ajoyib uzatma`;
      } else {
        text = `🔥 Xavfli hujum! — ${esc(ev.player || '')}`;
      }
      break;
    case 'tackle':
      text = ev.kind === 'intercept'
        ? `🛡️ ${esc(ev.player || '')} ${esc(ev.opponent || '')}ga yo'llangan to'pni ilib qoldi`
        : `🛡️ ${esc(ev.player || '')} ${esc(ev.opponent || '')}dan osonlik bilan to'pni olib qo'ydi`;
      break;
    case 'corner':
      text = `🚩 Burchak to'pi — ${esc(ev.player || '')}`;
      break;
    case 'yellow_card':
      text = `🟨 Sariq kartochka — ${esc(ev.player || '')}`;
      break;
    case 'red_card':
      text = `🟥 Qizil kartochka${ev.reason === 'second_yellow' ? ' (2-sariq)' : ''} — ${esc(ev.player || '')}`;
      break;
    case 'shot':
      text = `🎯 Zarba (noaniq) — ${esc(ev.player || '')}${ev.distanceM ? ` (${ev.distanceM} m)` : ''}`;
      break;
    case 'save':
      if (ev.source === 'penalty') {
        text = `🧤 PENALTI QAYTARILDI! Darvozabon ${esc(ev.player || '')} ${esc(ev.shooter || '')}ning zarbasini qaytardi!`;
      } else if (ev.source === 'free_kick') {
        text = `🧤 Jarima zarbasidan darvozabon ${esc(ev.player || '')} ${esc(ev.shooter || '')}ning ${ev.distanceM ? `${ev.distanceM}m ` : ''}zarbasini qaytardi!`;
      } else if (ev.source === 'corner') {
        text = `🧤 Burchak to'pidan keyin ${esc(ev.player || '')} ${esc(ev.shooter || '')}ning zarbasini qaytardi!`;
      } else {
        text = `🧤 Darvozabon seyv! ${esc(ev.player || '')} ${esc(ev.shooter || '')}${ev.distanceM ? ` (${ev.distanceM} m)` : ''} zarbasini qaytardi`;
      }
      break;
    case 'throw_in':
      text = `↩️ Aut — ${esc(ev.player || '')}`;
      break;
    case 'offside':
      text = `🏳️ Ofsayd — ${esc(ev.player || '')}`;
      break;
    case 'free_kick':
      text = ev.foulZone === 'penalty_box'
        ? `⚠️ Jarima maydonchasida qo'pollik — PENALTI! (${esc(ev.player || '')}ga qarshi ${esc(ev.foulBy || '')})`
        : `🦵 Jarima zarbasi — ${esc(ev.player || '')}${ev.foulBy ? ` (foul: ${esc(ev.foulBy)})` : ''}`;
      break;
    case 'sub':
      text = `🔁 Zamena: ${esc(ev.in || '')} ⬆ / ${esc(ev.out || '')} ⬇`;
      break;
    case 'halftime':
      text = `⏸ 1-Taym yakuni (${ev.score ? ev.score.join(' : ') : '0 : 0'})`;
      break;
    case 'fulltime':
      text = `🏁 O'yin yakuni (${ev.score ? ev.score.join(' : ') : '0 : 0'})`;
      break;
    default:
      text = esc(ev.type || '');
  }
  return { min, club: esc(club), text, type: ev.type || 'info', seq: ev.seq || 0 };
}

function eventRowHtml(ev, teamNames) {
  const f = formatEvent(ev, teamNames);
  const typeCls = `mm-ev-${esc(f.type)}`;
  if (f.type === 'goal') {
    const sc = ev.score ? ev.score.join(' : ') : '';
    const styleTxt = formatGoalStyle(ev);
    const assistTxt = formatAssistTag(ev);
    const bestCls = ev.isBestGoal ? ' mm-ev-best-goal' : '';
    return `<div class="mm-ev ${typeCls}${bestCls}" data-seq="${f.seq}">
      <div class="mm-ev-min">${f.min}</div>
      <div class="mm-ev-body">
        <div class="mm-goal-head">
          <span class="mm-goal-badge">⚽ GOL!</span>
          ${ev.isSuperGoal ? '<span class="mm-super-badge">🔥 SUPER GOL</span>' : ''}
          ${ev.isBestGoal ? '<span class="mm-best-badge">👑 ENG CHIROYLI</span>' : ''}
          <span class="mm-ev-club">${f.club}</span>
          ${sc ? `<span class="mm-goal-score">${esc(sc)}</span>` : ''}
        </div>
        <div class="mm-goal-scorer">${esc(ev.player || '')}${assistTxt ? ` <small class="muted">· ${assistTxt}</small>` : ''}</div>
        <div class="mm-goal-meta">${esc(styleTxt)}</div>
      </div>
    </div>`;
  }
  if (f.type === 'halftime' && ev.halfStats) {
    const hs = ev.halfStats;
    const hlHtml = Array.isArray(ev.highlights) && ev.highlights.length
      ? `<div class="mm-ht-highlights">${ev.highlights.map((h) => `<div>⭐ <b>${esc(h.name)}</b> <small class="muted">(${esc(h.teamName)})</small> — ${esc(h.summary)}</div>`).join('')}</div>`
      : '';
    return `<div class="mm-ev ${typeCls}" data-seq="${f.seq}">
      <div class="mm-ev-min">${f.min}</div>
      <div class="mm-ev-body">
        <div class="mm-ev-club">${f.club}</div>
        <div class="mm-ev-text"><b>${f.text}</b></div>
        <div class="mm-ht-stats">
          <span>🎯 Aniq uzatma: <b>${hs.passAccuracy?.[0] ?? 0}%</b> — <b>${hs.passAccuracy?.[1] ?? 0}%</b></span>
          <span>🥅 Aniq zarba: <b>${hs.shotAccuracy?.[0] ?? 0}%</b> — <b>${hs.shotAccuracy?.[1] ?? 0}%</b></span>
          <span>🧤 Seyflar: <b>${hs.saves?.[0] ?? 0}</b> — <b>${hs.saves?.[1] ?? 0}</b></span>
        </div>
        ${hlHtml}
      </div>
    </div>`;
  }
  return `<div class="mm-ev ${typeCls}" data-seq="${f.seq}">
    <div class="mm-ev-min">${f.min}</div>
    <div class="mm-ev-body">
      <div class="mm-ev-club">${f.club}</div>
      <div class="mm-ev-text">${f.text}</div>
    </div>
  </div>`;
}

// Mijozda vaqtni hisoblash (faqat ko'rsatish uchun, server vaqti bilan sinxron)
function localClock(m) {
  if (!m) return { minute: 1, phase: 'invited', halftimeLeftSec: 0 };
  if (m.status === 'finished') return { minute: 90, phase: 'finished', halftimeLeftSec: 0 };
  if (!m.timing || !m.timing.startedAt) return m.clock || { minute: 1, phase: 'invited', halftimeLeftSec: 0 };
  const now = Date.now() + MM.serverOffsetMs;
  const { startedAt, halfPlayMs, halftimeMs, totalMs } = m.timing;
  const elapsed = Math.max(0, now - new Date(startedAt).getTime());
  if (elapsed < halfPlayMs) {
    return { minute: Math.min(45, Math.max(1, Math.floor((elapsed / halfPlayMs) * 45) + 1)), phase: 'first_half', halftimeLeftSec: 0 };
  }
  if (elapsed < halfPlayMs + halftimeMs) {
    return { minute: 45, phase: 'halftime', halftimeLeftSec: Math.max(0, Math.ceil((halfPlayMs + halftimeMs - elapsed) / 1000)) };
  }
  if (elapsed < totalMs) {
    const e2 = elapsed - halfPlayMs - halftimeMs;
    return { minute: Math.min(90, Math.max(46, 45 + Math.floor((e2 / halfPlayMs) * 45) + 1)), phase: 'second_half', halftimeLeftSec: 0 };
  }
  return { minute: 90, phase: 'finished', halftimeLeftSec: 0 };
}

function updateClockDom(clock) {
  const minEl = document.getElementById('mmMinute');
  const badgeEl = document.getElementById('mmBadge');
  if (!minEl || !badgeEl) return;

  const minText = `${clock.minute}'`;
  if (minEl.textContent !== minText) minEl.textContent = minText;

  let cls = 'mm-badge';
  let html = '';
  if (clock.phase === 'halftime') {
    cls += ' ht';
    html = `⏸ TANAFFUS · ${clock.halftimeLeftSec}s`;
  } else if (clock.phase === 'finished') {
    cls += ' ft';
    html = '🏁 YAKUNLANDI';
  } else {
    cls += ' live';
    html = '<i class="mm-dot"></i> LIVE';
  }
  if (badgeEl.className !== cls) badgeEl.className = cls;
  if (badgeEl.innerHTML !== html) badgeEl.innerHTML = html;
}

const STAT_ROWS = [
  ['possession', "To'pga egalik (%)", true],
  ['passAccuracy', 'Aniq uzatma (%)', true],
  ['attacks', 'Hujumlar', false],
  ['dangerousAttacks', 'Xavfli hujumlar', false],
  ['shots', 'Jami zarbalar', false],
  ['shotsOnTarget', 'Aniq zarbalar', false],
  ['saves', 'Darvozabon seyflari', false],
  ['tackles', "To'p olib qo'yish", false],
  ['corners', "Burchak to'plari", false],
  ['fouls', 'Foullar', false],
  ['yellowCards', 'Sariq kartochkalar', false],
  ['redCards', 'Qizil kartochkalar', false],
];

function buildStatsDom(container) {
  container.innerHTML = `<div class="mm-stat-list">${STAT_ROWS.map(([k, label]) => `
    <div class="mm-stat-row" data-stat="${k}">
      <div class="mm-stat-nums">
        <b data-s0>0</b>
        <span>${label}</span>
        <b data-s1>0</b>
      </div>
      <div class="mm-bar">
        <div class="mm-bar-h" style="width:50%"></div>
        <div class="mm-bar-a" style="width:50%"></div>
      </div>
    </div>`).join('')}</div>`;
}

function patchStatsDom(stats) {
  const container = document.getElementById('mmStats');
  if (!container || !stats) return;
  if (!container.querySelector('.mm-stat-list')) buildStatsDom(container);
  for (const [k, , isPct] of STAT_ROWS) {
    const row = container.querySelector(`[data-stat="${k}"]`);
    if (!row) continue;
    const v0 = Number(stats[k]?.[0] ?? 0);
    const v1 = Number(stats[k]?.[1] ?? 0);
    const total = v0 + v1;
    const w0 = total > 0 ? Math.round((v0 / total) * 100) : 50;
    const w1 = 100 - w0;
    const s0 = row.querySelector('[data-s0]');
    const s1 = row.querySelector('[data-s1]');
    const bh = row.querySelector('.mm-bar-h');
    const ba = row.querySelector('.mm-bar-a');
    const t0 = isPct ? `${v0}%` : String(v0);
    const t1 = isPct ? `${v1}%` : String(v1);
    if (s0.textContent !== t0) s0.textContent = t0;
    if (s1.textContent !== t1) s1.textContent = t1;
    bh.style.width = `${w0}%`;
    ba.style.width = `${w1}%`;
  }
}

function teamsSignature(m) {
  if (!m.teams) return '';
  const mine = m.teams[m.mySide];
  if (!mine) return '';
  const on = mine.onField.map((p) => `${p.id}:${Math.round(p.energy)}:${p.yellowCards}`).join(',');
  const bn = mine.bench.map((p) => p.id).join(',');
  return `${m.status}|${mine.subsMade}|${on}|${bn}`;
}

function patchSubsDom(m) {
  const container = document.getElementById('mmSubs');
  if (!container) return;
  const sig = teamsSignature(m);
  if (sig === MM.teamsSig && container.childElementCount > 0) return;
  MM.teamsSig = sig;

  if (m.spectator) {
    container.innerHTML = '<div class="muted">Tomoshabin rejimi — zamena mumkin emas.</div>';
    return;
  }

  if (!m.teams || m.status !== 'live') {
    container.innerHTML = `<div class="muted">${m.status === 'finished' ? "O'yin yakunlangan." : 'Zamena hozircha mavjud emas.'}</div>`;
    return;
  }

  const mine = m.teams[m.mySide];
  const maxSubs = m.settings?.maxSubs ?? 3;
  const subsLeft = Math.max(0, maxSubs - mine.subsMade);

  if (MM.selOut && !mine.onField.some((p) => p.id === MM.selOut)) MM.selOut = '';
  if (MM.selIn && !mine.bench.some((p) => p.id === MM.selIn)) MM.selIn = '';

  const tabBtn = document.querySelector('.mm-tab[data-mm-tab="subs"]');
  if (tabBtn) tabBtn.textContent = `🔁 Zamena (${subsLeft})`;

  const disabled = subsLeft <= 0 || MM.subBusy;
  container.innerHTML = `
    <div class="mm-subs-head">
      <b>Zamena qilish</b>
      <span class="muted">Qolgan: <b>${subsLeft}</b> / ${maxSubs}</span>
    </div>
    ${subsLeft <= 0 ? '<div class="muted" style="margin-bottom:8px">Zamenalar limiti tugagan.</div>' : ''}
    <div class="mm-subs-grid">
      <div>
        <div class="mm-sub-title">1. Maydondan chiqadigan futbolchi</div>
        <div class="mm-plist">
          ${mine.onField.map((p) => `
            <button class="mm-popt ${MM.selOut === p.id ? 'sel' : ''}" data-mm-out="${esc(p.id)}" ${subsLeft <= 0 ? 'disabled' : ''}>
              <div class="mm-popt-top">
                <span>${esc(p.position)} · ${esc(p.name)}</span>
                <span>${p.rating}</span>
              </div>
              <div class="mm-popt-sub">
                <span>⚡ ${p.energy}%</span>
                <span>${p.yellowCards ? '🟨' : ''}</span>
              </div>
              <div class="mm-energy"><i style="width:${p.energy}%"></i></div>
            </button>`).join('')}
        </div>
      </div>
      <div>
        <div class="mm-sub-title">2. Zaxiradan tushadigan futbolchi</div>
        <div class="mm-plist">
          ${mine.bench.map((p) => `
            <button class="mm-popt ${MM.selIn === p.id ? 'sel' : ''}" data-mm-in="${esc(p.id)}" ${subsLeft <= 0 ? 'disabled' : ''}>
              <div class="mm-popt-top">
                <span>${esc(p.position)} · ${esc(p.name)}</span>
                <span>${p.rating}</span>
              </div>
              <div class="mm-popt-sub"><span>Zaxira</span><span>100%</span></div>
            </button>`).join('') || '<div class="muted">Zaxirada futbolchi yo‘q</div>'}
        </div>
      </div>
    </div>
    <button class="mm-btn" id="mmConfirmSub" ${disabled || !MM.selOut || !MM.selIn ? 'disabled' : ''}>
      ${MM.subBusy ? 'Bajarilmoqda…' : '✅ Zamenani tasdiqlash'}
    </button>`;
}

function renderSummaryDom(m) {
  const box = document.getElementById('mmSummary');
  if (!box || m.status !== 'finished' || !m.result) return;
  if (box.dataset.done === '1') return;
  box.dataset.done = '1';

  const r = m.result;
  const names = m.teamNames || ['Klub 1', 'Klub 2'];
  const winnerText =
    r.winner === null || r.winner === undefined
      ? '🤝 Durang'
      : `🏆 G‘olib: ${esc(names[r.winner])}`;

  const penText = r.penaltyScore ? ` (pen. ${r.penaltyScore.join(':')})` : '';
  const scorersHtml = (r.scorers || []).length
    ? r.scorers.map((s) => {
        const styleTxt = formatGoalStyle(s);
        const assistTxt = formatAssistTag(s);
        return `<div class="mm-scorer-row${s.isBestGoal ? ' best' : ''}">
          <div class="mm-scorer-top">
            <span>⚽ <b>${s.minute}'</b> · <b>${esc(s.player)}</b> <small class="muted">(${esc(s.teamName || names[s.team])})</small></span>
            ${s.isBestGoal ? '<span class="mm-best-badge">👑 Eng chiroyli gol</span>' : (s.isSuperGoal ? '<span class="mm-super-badge">🔥 Super gol</span>' : '')}
          </div>
          <div class="mm-scorer-sub">${esc(styleTxt)}${assistTxt ? ` · ${assistTxt}` : ''}</div>
        </div>`;
      }).join('')
    : '<div class="muted">Gollar urilmadi</div>';

  const mvpHtml = r.mvp
    ? `<div class="mm-mvp-box">
        <div>
          <div style="font-size:11px;color:var(--gold);font-weight:700">⭐ MATCH MVP</div>
          <b>${esc(r.mvp.name)}</b> <small class="muted">(${esc(r.mvp.position || '—')} · ${esc(r.mvp.teamName)})</small>
        </div>
        <div style="text-align:right;font-size:12px">
          <div>Reyting: <b>${r.mvp.rating || '—'}</b></div>
          <small class="muted">${r.mvp.goals ? `⚽ ${r.mvp.goals}` : ''}${r.mvp.saves ? ` 🧤 ${r.mvp.saves}` : ''}</small>
        </div>
      </div>`
    : '';

  const rewardHtml = r.reward && r.winner === m.mySide
    ? `<div class="mm-reward-pill">🎁 Mukofot: ${[
        r.reward.coins ? `${r.reward.coins} coin` : '',
        r.reward.gold ? `${r.reward.gold} gold` : '',
      ].filter(Boolean).join(' + ')}</div>`
    : '';

  box.innerHTML = `
    <div class="mm-summary">
      <div class="mm-winner-box">
        <h3>${winnerText}</h3>
        <div class="muted">${esc(names[0])} ${r.score[0]} : ${r.score[1]} ${esc(names[1])}${penText}</div>
      </div>
      ${rewardHtml}
      ${mvpHtml}
      <div class="mm-card">
        <div class="mm-sub-title">⚽ Gol urgan futbolchilar</div>
        <div class="mm-scorers">${scorersHtml}</div>
      </div>
    </div>`;
}

function applyTabVisibility() {
  const tabsWrap = document.getElementById('mmTabs');
  if (!tabsWrap) return;
  const isFinished = MM.data?.status === 'finished';
  tabsWrap.classList.toggle('has-summary', isFinished);

  const summaryTab = tabsWrap.querySelector('[data-mm-tab="summary"]');
  if (summaryTab) summaryTab.hidden = !isFinished;
  const subsTab = tabsWrap.querySelector('[data-mm-tab="subs"]');
  if (subsTab) subsTab.hidden = isFinished;

  if (isFinished && MM.tab === 'subs') MM.tab = 'summary';
  if (!isFinished && MM.tab === 'summary') MM.tab = 'events';

  tabsWrap.querySelectorAll('.mm-tab').forEach((b) => {
    b.classList.toggle('on', b.dataset.mmTab === MM.tab);
  });

  ['events', 'stats', 'subs', 'summary'].forEach((name) => {
    const panel = document.getElementById(`mmPanel_${name}`);
    if (panel) panel.hidden = MM.tab !== name;
  });
}

function mountMatchShell(m, root) {
  const names = m.teamNames && m.teamNames.length === 2 ? m.teamNames : ['Klub 1', 'Klub 2'];
  const uids = m.teamUserIds || ['', ''];

  if (m.status === 'invited') {
    if (m.mySide === 1) {
      root.innerHTML = `
        <div class="mm-topbar"><button class="mm-back-btn" data-mm-back>← Orqaga</button></div>
        <div class="mm-card">
          <h3>⚽ Online Match taklifi</h3>
          <p class="muted" style="margin-bottom:10px"><b>${esc(names[0])}</b> sizni 90 daqiqalik Online Matchga taklif qildi.</p>
          <button class="mm-btn" id="mmAccept">✅ Qabul qilish</button>
          <button class="mm-btn alt" id="mmDecline">❌ Rad etish</button>
        </div>`;
    } else {
      root.innerHTML = `
        <div class="mm-topbar"><button class="mm-back-btn" data-mm-back>← Orqaga</button></div>
        <div class="mm-card">
          <h3>⏳ Taklif yuborildi</h3>
          <p class="muted">Raqib javobini kutyapmiz…</p>
        </div>`;
    }
    return;
  }

  if (m.status === 'declined') {
    root.innerHTML = `
      <div class="mm-topbar"><button class="mm-back-btn" data-mm-back>← Orqaga</button></div>
      <div class="mm-card"><div class="empty">Taklif rad etildi.</div></div>`;
    return;
  }

  const dur = m.settings?.durationMinutes || 5;
  const subsLeft = m.teams?.[m.mySide] ? Math.max(0, (m.settings?.maxSubs ?? 3) - m.teams[m.mySide].subsMade) : 0;

  root.innerHTML = `
    <div class="mm-topbar">
      <button class="mm-back-btn" data-mm-back>← Orqaga</button>
      <span class="mm-dur-pill">⏱ 90 daq (${dur} min)</span>
    </div>
    <section class="mm-board">
      <div class="mm-club">
        ${avatarSlot(uids[0], names[0], 'avatar mm-logo')}
        <div class="mm-club-name">${esc(names[0])}</div>
        ${m.mySide === 0 ? '<span class="mm-you">Siz</span>' : ''}
      </div>
      <div class="mm-center">
        <div class="mm-badge live" id="mmBadge"><i class="mm-dot"></i> LIVE</div>
        <div class="mm-score" id="mmScore">${(m.score || [0, 0]).join(' : ')}</div>
        <div class="mm-minute" id="mmMinute">${m.clock?.minute || 1}'</div>
      </div>
      <div class="mm-club">
        ${avatarSlot(uids[1], names[1], 'avatar mm-logo')}
        <div class="mm-club-name">${esc(names[1])}</div>
        ${m.mySide === 1 ? '<span class="mm-you">Siz</span>' : ''}
      </div>
    </section>
    <div class="mm-tabs" id="mmTabs">
      <button class="mm-tab on" data-mm-tab="events">📋 Voqealar</button>
      <button class="mm-tab" data-mm-tab="stats">📊 Statistika</button>
      <button class="mm-tab" data-mm-tab="subs">🔁 Zamena (${subsLeft})</button>
      <button class="mm-tab" data-mm-tab="summary" hidden>🏆 Natija</button>
    </div>
    <div id="mmPanel_events" class="mm-card"><div class="mm-feed" id="mmFeed"></div></div>
    <div id="mmPanel_stats" class="mm-card" hidden><div id="mmStats"></div></div>
    <div id="mmPanel_subs" class="mm-card" hidden><div id="mmSubs"></div></div>
    <div id="mmPanel_summary" hidden><div id="mmSummary"></div></div>`;

  MM.renderedSeq = 0;
  MM.teamsSig = '';
  hydrateAvatars();
}

// Faqat o'zgargan DOM qismlarini yangilaydi (har soniyada sahifani qayta chizmaydi)
function patchMatchState(m) {
  if (!m) return;
  const root = document.getElementById('mmRoot');
  if (!root || MM.id !== m.id) return;

  if (m.serverTime) {
    MM.serverOffsetMs = m.serverTime - Date.now();
  }

  const prevStatus = MM.data?.status;
  MM.data = m;

  if (!document.getElementById('mmScore') || prevStatus !== m.status && (prevStatus === 'invited' || m.status === 'invited' || m.status === 'declined')) {
    mountMatchShell(m, root);
    if (m.status === 'finished') MM.tab = 'summary';
  }

  if (m.status === 'invited' || m.status === 'declined') return;

  // 1. Hisob
  const scoreEl = document.getElementById('mmScore');
  const scoreTxt = (m.score || [0, 0]).join(' : ');
  if (scoreEl && scoreEl.textContent !== scoreTxt) scoreEl.textContent = scoreTxt;

  // 2. Minut va holat belgisi
  updateClockDom(m.clock || localClock(m));

  // 3. Voqealar lentasiga faqat yangi voqealarni qo'shish (dublikatsiz)
  const feed = document.getElementById('mmFeed');
  const names = m.teamNames || ['Klub 1', 'Klub 2'];
  if (feed && Array.isArray(m.events)) {
    const fresh = m.events.filter((ev) => (ev.seq || 0) > MM.renderedSeq);
    if (fresh.length) {
      const html = fresh.slice().reverse().map((ev) => eventRowHtml(ev, names)).join('');
      feed.insertAdjacentHTML('afterbegin', html);
      MM.renderedSeq = fresh[fresh.length - 1].seq || MM.renderedSeq;
    } else if (m.events.length === 0 && feed.childElementCount === 0) {
      feed.innerHTML = '<div class="muted" id="mmFeedEmpty">O‘yin boshlandi…</div>';
    }
    if (fresh.length) {
      document.getElementById('mmFeedEmpty')?.remove();
    }
  }

  // 4. Statistika (faqat qiymatlar yangilanadi)
  patchStatsDom(m.stats);

  // 5. Zamena paneli (faqat tarkib/limit o'zgarganda)
  patchSubsDom(m);

  // 6. Yakuniy natija
  if (m.status === 'finished') {
    renderSummaryDom(m);
    if (prevStatus === 'live') MM.tab = 'summary';
    mmStopTimers();
  }

  applyTabVisibility();
}

function startMatchLoops(id) {
  mmStopTimers();
  // Faqat soat/tanaffus taymer matnini yangilash (DOM qayta chizilmaydi, serverga so'rov yuborilmaydi)
  MM.tickTimer = setInterval(() => {
    if (!document.getElementById('mmRoot') || MM.id !== id) return mmStopTimers();
    if (!MM.data || MM.data.status !== 'live') return;
    const clock = localClock(MM.data);
    updateClockDom(clock);
    // Agar o'yin tugagan bo'lsa, yakuniy natijani olish uchun bir marta so'raymiz
    if (clock.phase === 'finished' && Date.now() - MM.lastSocketAt > 1500) {
      fetchMatchSync(id);
    }
  }, 1000);

  // Fallback polling: faqat Socket.IO uzilganda yoki uzoq vaqt xabar kelmaganda
  MM.pollTimer = setInterval(() => {
    if (!document.getElementById('mmRoot') || MM.id !== id) return mmStopTimers();
    if (!MM.data || MM.data.status === 'finished' || MM.data.status === 'declined') return mmStopTimers();
    if (mmSocketConnected() && Date.now() - MM.lastSocketAt < 12000) return;
    fetchMatchSync(id);
  }, 3500);
}

async function fetchMatchSync(id) {
  try {
    const m = await api(`/mini-match/${id}`);
    m.id = id;
    if (MM.id === id) patchMatchState(m);
  } catch (err) {
    // Tarmoq xatosida keyingi siklda qayta uriniladi
  }
}

async function openMiniMatch(id) {
  mmStopOthers();
  mmStopTimers();
  mmLobbyStop();
  MM.id = id;
  MM.data = null;
  MM.tab = 'events';
  MM.renderedSeq = 0;
  MM.teamsSig = '';
  MM.selOut = '';
  MM.selIn = '';
  MM.subBusy = false;
  MM.lastSocketAt = 0;

  view.innerHTML = '<div class="mm-root" id="mmRoot"><div class="loading">Yuklanmoqda…</div></div>';
  const root = document.getElementById('mmRoot');

  try {
    const m = await api(`/mini-match/${id}`);
    m.id = id;
    if (!document.getElementById('mmRoot') || MM.id !== id) return;
    patchMatchState(m);
    if (m.status === 'live' || m.status === 'invited') {
      startMatchLoops(id);
    }
  } catch (err) {
    root.innerHTML = `<div class="empty">⚠️ ${esc(err.message)}</div>`;
  }
}
window.openMiniMatch = openMiniMatch;

/* ----- Socket.IO real-time hodisalari ----- */
window.addEventListener('mm:update', (e) => {
  const m = e.detail;
  if (!m || !m.id) return;
  MM.lastSocketAt = Date.now();
  if (MM.id === m.id && document.getElementById('mmRoot')) {
    patchMatchState(m);
  } else if (m.status === 'live' && document.getElementById('mmLobby')) {
    openMiniMatch(m.id);
  }
});

window.addEventListener('mm:tick', (e) => {
  const t = e.detail;
  if (!t || MM.id !== t.id || !document.getElementById('mmRoot')) return;
  MM.lastSocketAt = Date.now();
  if (t.serverTime) MM.serverOffsetMs = t.serverTime - Date.now();
  updateClockDom({ minute: t.minute, phase: t.phase, halftimeLeftSec: t.halftimeLeftSec || 0 });
});

window.addEventListener('mm:matched', (e) => {
  const d = e.detail;
  if (d?.matchId && document.getElementById('mmLobby')) {
    mmLobbyStop();
    openMiniMatch(d.matchId);
  }
});

window.addEventListener('mm:challenge', () => {
  if (document.getElementById('mmLobby')) openMiniMatchLobby();
});

window.addEventListener('mm:active', (e) => {
  const matchId = e.detail?.matchId;
  if (!matchId) return;
  if (MM.id === matchId && document.getElementById('mmRoot')) {
    fetchMatchSync(matchId);
  } else if (!MM.id && (document.getElementById('mmLobby') || document.getElementById('onlineBar'))) {
    openMiniMatch(matchId);
  }
});

/* ----- Zamena va ichki tab hodisalari ----- */
document.addEventListener('click', async (e) => {
  const tabEl = e.target.closest('[data-mm-tab]');
  if (tabEl && document.getElementById('mmRoot')) {
    MM.tab = tabEl.dataset.mmTab;
    applyTabVisibility();
    return;
  }

  const outEl = e.target.closest('[data-mm-out]');
  if (outEl && !outEl.disabled) {
    MM.selOut = MM.selOut === outEl.dataset.mmOut ? '' : outEl.dataset.mmOut;
    MM.teamsSig = '';
    if (MM.data) patchSubsDom(MM.data);
    return;
  }

  const inEl = e.target.closest('[data-mm-in]');
  if (inEl && !inEl.disabled) {
    MM.selIn = MM.selIn === inEl.dataset.mmIn ? '' : inEl.dataset.mmIn;
    MM.teamsSig = '';
    if (MM.data) patchSubsDom(MM.data);
    return;
  }

  const subBtn = e.target.closest('#mmConfirmSub');
  if (subBtn && !subBtn.disabled && MM.id && !MM.subBusy) {
    if (!MM.selOut || !MM.selIn) return;
    MM.subBusy = true;
    MM.teamsSig = '';
    if (MM.data) patchSubsDom(MM.data);
    try {
      const m = await api(`/mini-match/${MM.id}/sub`, {
        method: 'POST',
        body: { outId: MM.selOut, inId: MM.selIn },
        key: newKey(),
      });
      MM.selOut = '';
      MM.selIn = '';
      MM.subBusy = false;
      patchMatchState(m);
      toast('Zamena bajarildi ✅');
    } catch (err) {
      MM.subBusy = false;
      MM.teamsSig = '';
      if (MM.data) patchSubsDom(MM.data);
      toast(err.message);
    }
    return;
  }

  const acc = e.target.closest('#mmAccept');
  const dec = e.target.closest('#mmDecline');
  if ((acc || dec) && MM.id) {
    try {
      const r = await api(`/mini-match/${MM.id}/${acc ? 'accept' : 'decline'}`, { method: 'POST', key: newKey() });
      if (acc) patchMatchState(r);
      else go('match');
    } catch (err) {
      toast(err.message);
    }
  }
});

/* ----- Online Match lobbisi va tarix ----- */
function renderLobby(state, challenges = [], history = []) {
  const root = document.getElementById('mmLobby');
  if (!root) return;

  const chHtml = challenges.length
    ? `<div class="mm-card">
        <div class="mm-sub-title">📩 Kiruvchi takliflar</div>
        ${challenges.map((c) => `
          <div class="challenge-card">
            <div>⚔️ <b>${esc(c.fromName)}</b> Online Matchga taklif qildi</div>
            <div class="challenge-actions">
              <button class="btn small" data-mm-open="${esc(c.id)}">Ko‘rish</button>
            </div>
          </div>`).join('')}
      </div>`
    : '';

  const histHtml = `
    <h3 class="section-title">Online Match tarixi</h3>
    <div class="list">
      ${history.map((h) => {
        const cls = h.outcome === 'win' ? 'win' : h.outcome === 'loss' ? 'loss' : 'draw';
        const lbl = h.outcome === 'win' ? 'G‘alaba' : h.outcome === 'loss' ? 'Mag‘lubiyat' : 'Durang';
        const names = h.teamNames || ['Klub 1', 'Klub 2'];
        return `<button class="mm-hist-row" data-mm-open="${esc(h.id)}">
          <span class="res ${cls}">${lbl}</span>
          <span class="mm-hist-info">
            <b>${esc(names[0])} ${h.score.join(' : ')} ${esc(names[1])}</b>
            <small>${h.mvp ? `⭐ MVP: ${esc(h.mvp.name)} · ` : ''}${new Date(h.playedAt).toLocaleString('uz-UZ')}</small>
          </span>
        </button>`;
      }).join('') || '<div class="empty">Hali Online Match o‘ynalmagan</div>'}
    </div>`;

  let mainCard = '';
  if (state.status === 'idle' && state.lineupReady === false) {
    mainCard = `
      <div class="mm-card">
        <p class="muted">Online Match uchun Game Plan bo‘limida 11 ta o‘yinchili tarkib tuzing.</p>
        <button class="mm-btn" disabled>🔎 Raqib qidirish</button>
      </div>`;
  } else if (state.status === 'searching') {
    mainCard = `
      <div class="search-box">
        <div class="spinner"></div>
        <b>Raqib qidirilmoqda…</b>
        <small class="muted">Boshqa o‘yinchi qo‘shilishi kutilmoqda</small>
        <button class="mm-btn alt" id="mmLeave">✖ Qidiruvni to‘xtatish</button>
      </div>`;
  } else {
    mainCard = `
      <div class="mm-card">
        <p class="muted" style="margin-bottom:4px">90 daqiqalik real-time futbol matchi. Tarkib kuchi, statistika va jonli zamena natijaga ta’sir qiladi.</p>
        <button class="mm-btn" id="mmJoin">🔎 Raqib qidirish</button>
      </div>`;
  }

  root.innerHTML = `
    <div class="mm-lobby-head">
      <h2>⚽ Online Match</h2>
      <button class="mm-back-btn" data-mm-back>← Orqaga</button>
    </div>
    ${mainCard}
    ${chHtml}
    ${histHtml}`;
}

async function openMiniMatchLobby() {
  mmStopOthers();
  mmStopTimers();
  mmLobbyStop();
  MM.id = null;
  MM.data = null;
  view.innerHTML = '<div class="mm-root" id="mmLobby"><div class="loading">Yuklanmoqda…</div></div>';

  const [st, challenges, hist] = await Promise.all([
    api('/mini-match/online'),
    api('/mini-match/pending').catch(() => []),
    api('/mini-match/history').catch(() => []),
  ]);
  if (st.status === 'matched') return openMiniMatch(st.matchId);
  renderLobby(st, challenges, hist);
  if (st.status === 'searching') startLobbyPoll();
}

function startLobbyPoll() {
  mmLobbyStop();
  MM.lobbyTimer = setInterval(async () => {
    if (!document.getElementById('mmLobby')) return mmLobbyStop();
    try {
      const st = await api('/mini-match/online');
      if (st.status === 'matched') {
        mmLobbyStop();
        return openMiniMatch(st.matchId);
      }
      if (st.status === 'idle') {
        mmLobbyStop();
        openMiniMatchLobby();
      }
    } catch (err) {
      mmLobbyStop();
      toast(err.message);
    }
  }, 2500);
}

document.addEventListener('click', async (e) => {
  const lobby = e.target.closest('[data-mm-lobby]');
  if (lobby) return openMiniMatchLobby();

  const openId = e.target.closest('[data-mm-open]');
  if (openId) return openMiniMatch(openId.dataset.mmOpen);

  const back = e.target.closest('[data-mm-back]');
  if (back) {
    mmStopTimers();
    mmLobbyStop();
    MM.id = null;
    MM.data = null;
    return go('match');
  }

  const join = e.target.closest('#mmJoin');
  if (join) {
    try {
      const st = await api('/mini-match/online/join', { method: 'POST', key: newKey() });
      if (st.status === 'matched') return openMiniMatch(st.matchId);
      const [challenges, hist] = await Promise.all([
        api('/mini-match/pending').catch(() => []),
        api('/mini-match/history').catch(() => []),
      ]);
      renderLobby(st, challenges, hist);
      startLobbyPoll();
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  const leave = e.target.closest('#mmLeave');
  if (leave) {
    try {
      const st = await api('/mini-match/online/leave', { method: 'POST', key: newKey() });
      mmLobbyStop();
      const [challenges, hist] = await Promise.all([
        api('/mini-match/pending').catch(() => []),
        api('/mini-match/history').catch(() => []),
      ]);
      renderLobby(st, challenges, hist);
    } catch (err) {
      toast(err.message);
    }
  }
});
