// EventFeed: Online Match voqealari lentasi va matn formatlovchilar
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

function eventRowHtml(ev, teamNames, active = false) {
  const f = formatEvent(ev, teamNames);
  const typeCls = `mm-ev-${esc(f.type)}`;
  const activeCls = active ? ' is-anim' : '';
  if (f.type === 'goal') {
    const sc = ev.score ? ev.score.join(' : ') : '';
    const styleTxt = formatGoalStyle(ev);
    const assistTxt = formatAssistTag(ev);
    const bestCls = ev.isBestGoal ? ' mm-ev-best-goal' : '';
    return `<div class="mm-ev ${typeCls}${bestCls}${activeCls}" data-seq="${f.seq}">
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
    return `<div class="mm-ev ${typeCls}${activeCls}" data-seq="${f.seq}">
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
  return `<div class="mm-ev ${typeCls}${activeCls}" data-seq="${f.seq}">
    <div class="mm-ev-min">${f.min}</div>
    <div class="mm-ev-body">
      <div class="mm-ev-club">${f.club}</div>
      <div class="mm-ev-text">${f.text}</div>
    </div>
  </div>`;
}

const EventFeed = {
  clear(feedEl, emptyText = 'O‘yin boshlandi…') {
    if (!feedEl) return;
    feedEl.innerHTML = `<div class="muted" id="mmFeedEmpty">${esc(emptyText)}</div>`;
  },

  appendBatch(feedEl, events, teamNames, activeSeq = null) {
    if (!feedEl || !Array.isArray(events) || !events.length) return;
    document.getElementById('mmFeedEmpty')?.remove();
    const toAdd = [];
    for (const ev of events) {
      const seq = ev.seq || 0;
      if (seq && feedEl.querySelector(`[data-seq="${seq}"]`)) continue;
      toAdd.push(eventRowHtml(ev, teamNames, activeSeq !== null && seq === activeSeq));
    }
    if (!toAdd.length) return;
    // Yangi voqealar eng yuqorida (reverse)
    feedEl.insertAdjacentHTML('afterbegin', toAdd.reverse().join(''));
    feedEl.scrollTop = 0;
  },

  highlightSeq(feedEl, seq) {
    if (!feedEl) return;
    feedEl.querySelectorAll('.mm-ev.is-anim').forEach((el) => el.classList.remove('is-anim'));
    if (!seq) return;
    const target = feedEl.querySelector(`[data-seq="${seq}"]`);
    if (target) target.classList.add('is-anim');
  },
};

window.EventFeed = EventFeed;
