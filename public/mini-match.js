// Online Match: tepadan pastga tuzilgan jonli match ekrani va komponentlar orkestratori
// Tartib: 1) Klublar va hisob  2) Futbol maydoni (PitchCanvas)  3) Voqealar lentasi (EventFeed)
//         4) Statistika (MatchStats)  5) Match hisoboti (MatchReport) va Zamenalar (Substitutions)
const MM = {
  id: null,
  data: null,
  pitch: null,
  queuedSeq: 0,
  replaying: false,
  displayedScore: [0, 0],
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

function mmDestroyPitch() {
  if (MM.pitch) {
    MM.pitch.destroy();
    MM.pitch = null;
  }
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

// Tugagan yoki zaxira/qizil karta bo'lgan o'yinda boshlang'ich 11 tarkibni qayta tiklash (Replay uchun)
function reconstructInitialTeams(teams, events) {
  if (!Array.isArray(teams)) return teams;
  const cloned = teams.map((t) => ({
    ...t,
    onField: Array.isArray(t.onField) ? t.onField.map((p) => ({ ...p })) : [],
    bench: Array.isArray(t.bench) ? t.bench.map((p) => ({ ...p })) : [],
    sentOff: Array.isArray(t.sentOff) ? t.sentOff.map((p) => ({ ...p })) : [],
  }));

  const evList = Array.isArray(events) ? events : [];
  for (let i = evList.length - 1; i >= 0; i--) {
    const ev = evList[i];
    if (ev.type === 'red_card' && (ev.team === 0 || ev.team === 1) && ev.playerId) {
      const t = cloned[ev.team];
      if (!t.onField.some((p) => p.id === String(ev.playerId))) {
        const sp = t.sentOff.find((p) => p.id === String(ev.playerId));
        t.onField.push({
          id: String(ev.playerId),
          name: sp?.name || ev.player || 'Futbolchi',
          position: sp?.position || 'DEF',
          rating: 75,
          slot: Number.isFinite(sp?.slot) ? sp.slot : t.onField.length,
          number: sp?.number || (t.onField.length + 1),
          isGk: sp?.slot === 0,
          energy: 100,
          yellowCards: 0,
        });
      }
    } else if (ev.type === 'sub' && (ev.team === 0 || ev.team === 1) && ev.outId && ev.inId) {
      const t = cloned[ev.team];
      const inIdx = t.onField.findIndex((p) => p.id === String(ev.inId));
      const slot = inIdx >= 0 ? t.onField[inIdx].slot : (ev.slot ?? t.onField.length);
      if (inIdx >= 0) t.onField.splice(inIdx, 1);
      if (!t.onField.some((p) => p.id === String(ev.outId))) {
        t.onField.push({
          id: String(ev.outId),
          name: ev.out || 'Futbolchi',
          position: 'MID',
          rating: 75,
          slot,
          number: ev.outNumber || (slot + 1),
          isGk: slot === 0,
          energy: 100,
          yellowCards: 0,
        });
      }
    }
  }
  return cloned;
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

function setScoreDom(score) {
  const scoreEl = document.getElementById('mmScore');
  if (!scoreEl || !Array.isArray(score)) return;
  const txt = `${score[0] ?? 0} : ${score[1] ?? 0}`;
  if (scoreEl.textContent !== txt) scoreEl.textContent = txt;
}

function mountMatchShell(m, root) {
  mmDestroyPitch();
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

  // Tepadan pastga aniq tartib:
  // 1) Klublar + hisob + minut
  // 2) Futbol maydoni (PitchCanvas) va yonida/ostida Voqealar lentasi (EventFeed)
  // 3) Match statistikasi (MatchStats)
  // 4) Match hisoboti (MatchReport) va Zamenalar (Substitutions)
  root.innerHTML = `
    <div class="mm-topbar">
      <button class="mm-back-btn" data-mm-back>← Orqaga</button>
      <div class="mm-top-right">
        <button type="button" class="mm-sfx-btn" id="mmSfxBtn" title="Ovoz">${window.SFX ? SFX.icon() : '🔊'}</button>
        <span class="mm-dur-pill">⏱ 90 daq (${dur} min)</span>
      </div>
    </div>

    <section class="mm-board" style="position:relative">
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
      <div id="mmEmotePop" style="display:none;position:absolute;left:50%;bottom:4px;transform:translateX(-50%);background:rgba(15,23,42,.92);border:1px solid rgba(255,255,255,.22);border-radius:999px;padding:4px 12px;font-size:13px;font-weight:700;z-index:5;pointer-events:none;white-space:nowrap"></div>
    </section>

    <div id="mmEmoteBar" hidden style="display:flex;justify-content:center;gap:8px;margin:-4px 0 8px;flex-wrap:wrap">
      ${['⚽', '👏', '🔥', '😅', '🤝', '😤'].map((em) => `<button type="button" class="btn small" data-mm-emote="${em}" style="padding:4px 10px;font-size:15px">${em}</button>`).join('')}
    </div>

    <div class="mm-stage">
      <section class="mm-card mm-pitch-card">
        <div id="mmPitch"></div>
      </section>

      <section class="mm-card mm-feed-card">
        <div class="mm-sec-head">
          <span>📋 Voqealar lentasi</span>
          <button type="button" class="mm-replay-btn" id="mmReplayBtn" hidden>▶ Replay</button>
        </div>
        <div class="mm-feed" id="mmFeed"></div>
      </section>
    </div>

    <section class="mm-card" id="mmTacticWrap" hidden></section>
    <section class="mm-card" id="mmStats"></section>
    <section class="mm-card" id="mmSummary"></section>
    <section class="mm-card" id="mmSubs"></section>`;

  MM.queuedSeq = 0;
  MM.replaying = false;
  MM.displayedScore = [...(m.score || [0, 0])];
  hydrateAvatars();

  const pitchHost = document.getElementById('mmPitch');
  if (pitchHost && typeof PitchCanvas === 'function') {
    MM.pitch = new PitchCanvas(pitchHost, {
      onEventStart(ev) {
        const curNames = MM.data?.teamNames || names;
        const feedEl = document.getElementById('mmFeed');
        if (window.EventFeed) {
          EventFeed.appendBatch(feedEl, [ev], curNames, ev.seq);
          EventFeed.highlightSeq(feedEl, ev.seq);
        }
        if (window.SFX && !MM.replaying) {
          if (ev.type === 'halftime' || ev.type === 'fulltime') SFX.play('whistle');
          else if (ev.type === 'yellow_card' || ev.type === 'red_card') SFX.play('card');
          else if (ev.type === 'shot' || ev.type === 'free_kick' || ev.type === 'penalty' || ev.type === 'corner') SFX.play('kick');
        }
        if (MM.replaying && ev.minute) {
          const minEl = document.getElementById('mmMinute');
          if (minEl) minEl.textContent = `${ev.minute}'`;
        }
      },
      onEventEffect(ev) {
        if (ev.type === 'goal' && Array.isArray(ev.score)) {
          if (window.SFX) SFX.play('goal');
          MM.displayedScore = [...ev.score];
          setScoreDom(MM.displayedScore);
          const scoreBox = document.getElementById('mmScore');
          if (scoreBox) {
            scoreBox.classList.remove('pop');
            void scoreBox.offsetWidth;
            scoreBox.classList.add('pop');
          }
        }
      },
      onQueueIdle() {
        const feedEl = document.getElementById('mmFeed');
        if (window.EventFeed) EventFeed.highlightSeq(feedEl, null);
        if (MM.replaying) {
          MM.replaying = false;
          const btn = document.getElementById('mmReplayBtn');
          if (btn) btn.textContent = '▶ Replay';
        }
        if (MM.data) {
          MM.displayedScore = [...(MM.data.score || [0, 0])];
          setScoreDom(MM.displayedScore);
          updateClockDom(MM.data.clock || localClock(MM.data));
          if (MM.data.status === 'finished' && window.MatchReport) {
            MatchReport.render(document.getElementById('mmSummary'), MM.data);
          }
        }
      },
    });
  }
}

function scoreBeforeTail(allEvents, tailCount) {
  const cut = Math.max(0, allEvents.length - tailCount);
  let lastScore = [0, 0];
  for (let i = 0; i < cut; i++) {
    if (allEvents[i].type === 'goal' && Array.isArray(allEvents[i].score)) {
      lastScore = [...allEvents[i].score];
    }
  }
  return lastScore;
}

// Faqat o'zgargan qismlarni yangilaydi va yangi voqealarni animatsiya navbatiga uzatadi
function patchMatchState(m) {
  if (!m) return;
  const root = document.getElementById('mmRoot');
  if (!root || MM.id !== m.id) return;

  if (m.serverTime) MM.serverOffsetMs = m.serverTime - Date.now();

  const prevStatus = MM.data?.status;
  MM.data = m;

  if (!document.getElementById('mmScore') || (prevStatus !== m.status && (prevStatus === 'invited' || m.status === 'invited' || m.status === 'declined'))) {
    mountMatchShell(m, root);
  }
  if (m.status === 'invited' || m.status === 'declined') return;

  const names = m.teamNames || ['Klub 1', 'Klub 2'];
  const feedEl = document.getElementById('mmFeed');
  const events = Array.isArray(m.events) ? m.events : [];

  // Maydon tarkibi va taktikasini yangilash (sub hodisalar animatsiya ichida ko'rsatilayotgan bo'lsa ham boshlang'ich yuklashda moslaymiz)
  if (MM.pitch && m.teams) {
    if (MM.queuedSeq === 0 && m.status === 'live' && events.length > 0) {
      // Mid-game kirganda boshlang'ich pozitsiyalarni qurib, faqat oxirgi 2 ta voqeani jonli o'ynatamiz
      const splitIdx = Math.max(0, events.length - 2);
      const past = events.slice(0, splitIdx);
      const tail = events.slice(splitIdx);
      MM.pitch.syncTeams(names, m.teams);
      MM.pitch.fastForwardState(past);
      if (past.length && window.EventFeed) {
        EventFeed.appendBatch(feedEl, past, names, null);
      }
      if (tail.length) {
        MM.displayedScore = scoreBeforeTail(events, tail.length);
        setScoreDom(MM.displayedScore);
        MM.pitch.enqueueEvents(tail);
      } else {
        setScoreDom(m.score || [0, 0]);
      }
      MM.queuedSeq = events[events.length - 1]?.seq || 0;
    } else if (MM.queuedSeq === 0 && m.status === 'finished') {
      // Tugagan match ochilganda barcha voqealar darhol chiqadi, Replay tugmasi ko'rinadi
      MM.pitch.syncTeams(names, m.teams);
      MM.pitch.fastForwardState(events);
      if (window.EventFeed) {
        if (events.length) EventFeed.appendBatch(feedEl, events, names, null);
        else EventFeed.clear(feedEl, "Voqealar qayd etilmagan.");
      }
      MM.displayedScore = [...(m.score || [0, 0])];
      setScoreDom(MM.displayedScore);
      MM.queuedSeq = events.length ? (events[events.length - 1].seq || 0) : -1;
    } else {
      // Jonli yangilanish: yangi kelgan voqealarni navbatga qo'shamiz
      const fresh = events.filter((ev) => (ev.seq || 0) > MM.queuedSeq);
      if (fresh.length && MM.pitch && !MM.replaying) {
        MM.pitch.enqueueEvents(fresh);
        MM.queuedSeq = fresh[fresh.length - 1].seq || MM.queuedSeq;
      } else if (!events.length && feedEl && feedEl.childElementCount === 0 && window.EventFeed) {
        EventFeed.clear(feedEl, 'O‘yin boshlandi…');
      }
      // Agar navbat bo'sh bo'lsa va replaying ketmayotgan bo'lsa hisobni server bilan tenglaymiz
      if (!MM.replaying && MM.pitch && !MM.pitch.activeAnim && !MM.pitch.queue.length) {
        MM.pitch.syncTeams(names, m.teams);
        setScoreDom(m.score || [0, 0]);
      }
    }
  } else {
    setScoreDom(m.score || [0, 0]);
    if (feedEl && events.length && window.EventFeed) {
      EventFeed.appendBatch(feedEl, events, names, null);
    }
  }

  // Soat va holat
  updateClockDom(m.clock || localClock(m));

  // Replay tugmasi faqat tugagan o'yinlarda ko'rinadi
  const replayBtn = document.getElementById('mmReplayBtn');
  if (replayBtn) replayBtn.hidden = m.status !== 'finished' || !events.length;

  const emoteBar = document.getElementById('mmEmoteBar');
  if (emoteBar) emoteBar.hidden = m.spectator || m.mySide < 0 || !['live', 'finished'].includes(m.status);

  // Statistika, Hisobot, Taktika va Zamenalar
  const tacWrap = document.getElementById('mmTacticWrap');
  if (tacWrap) {
    const mine = m.teams?.[m.mySide];
    if (!m.spectator && m.status === 'live' && mine) {
      const curTac = mine.tactic || 'balanced';
      tacWrap.hidden = false;
      tacWrap.innerHTML = `
        <div class="mm-sec-head" style="margin-bottom:6px"><span>🎯 Jonli taktika</span><small class="muted">${curTac === 'attacking' ? 'Hujum +10% · Himoya -10%' : curTac === 'defensive' ? 'Himoya +12% · Hujum -10%' : 'Muvozanat'}</small></div>
        <div class="mm-tactic-bar">
          <button type="button" class="mm-tac-btn ${curTac === 'defensive' ? 'on' : ''}" data-mm-tactic="defensive">🛡 Himoya</button>
          <button type="button" class="mm-tac-btn ${curTac === 'balanced' ? 'on' : ''}" data-mm-tactic="balanced">⚖️ Muvozanat</button>
          <button type="button" class="mm-tac-btn ${curTac === 'attacking' ? 'on' : ''}" data-mm-tactic="attacking">⚔️ Hujum</button>
        </div>`;
    } else {
      tacWrap.hidden = true;
    }
  }
  if (window.MatchStats && m.stats) {
    MatchStats.render(document.getElementById('mmStats'), m.stats, names);
  }
  if (window.MatchReport) {
    MatchReport.render(document.getElementById('mmSummary'), m);
  }
  if (window.Substitutions) {
    Substitutions.render(document.getElementById('mmSubs'), m, MM, false);
  }

  if (m.status === 'finished') {
    mmStopTimers();
    if (prevStatus === 'live' && typeof refreshMe === 'function') {
      const prevRw = Number(state.me?.rewardsClaimable) || 0;
      refreshMe().then((me) => {
        if ((Number(me?.rewardsClaimable) || 0) > prevRw) {
          toast('🎁 Yangi kunlik topshiriq bajarildi! Draw → Kunlik bonuslar dan oling');
        }
      }).catch(() => {});
    }
  }
}

function startReplay() {
  const m = MM.data;
  if (!m || !MM.pitch || !Array.isArray(m.events) || !m.events.length) return;
  const feedEl = document.getElementById('mmFeed');
  const btn = document.getElementById('mmReplayBtn');
  if (MM.replaying) {
    // Qayta boshlash / to'xtatib yakuniga qaytish
    MM.replaying = false;
    MM.pitch.clearQueue();
    MM.pitch.syncTeams(m.teamNames, m.teams);
    MM.pitch.fastForwardState(m.events);
    if (window.EventFeed) {
      EventFeed.clear(feedEl);
      EventFeed.appendBatch(feedEl, m.events, m.teamNames, null);
    }
    setScoreDom(m.score || [0, 0]);
    updateClockDom(m.clock || localClock(m));
    if (btn) btn.textContent = '▶ Replay';
    return;
  }

  MM.replaying = true;
  if (btn) btn.textContent = '⏹ To‘xtatish';
  MM.displayedScore = [0, 0];
  setScoreDom([0, 0]);
  const initialTeams = reconstructInitialTeams(m.teams, m.events);
  MM.pitch.clearQueue();
  MM.pitch.syncTeams(m.teamNames, initialTeams);
  MM.pitch.phaseMode = 'open';
  if (window.EventFeed) EventFeed.clear(feedEl, 'Replay boshlanmoqda…');
  MM.pitch.enqueueEvents(m.events);
}

function startMatchLoops(id) {
  mmStopTimers();
  MM.tickTimer = setInterval(() => {
    if (!document.getElementById('mmRoot') || MM.id !== id) return mmStopTimers();
    if (!MM.data || MM.data.status !== 'live') return;
    const clock = localClock(MM.data);
    updateClockDom(clock);
    if (clock.phase === 'finished' && Date.now() - MM.lastSocketAt > 1500) {
      fetchMatchSync(id);
    }
  }, 1000);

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
    // Keyingi siklda qayta uriniladi
  }
}

async function openMiniMatch(id) {
  mmStopOthers();
  mmStopTimers();
  mmDestroyPitch();
  mmLobbyStop();
  MM.id = id;
  MM.data = null;
  MM.queuedSeq = 0;
  MM.replaying = false;
  MM.displayedScore = [0, 0];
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
  if (!MM.replaying) {
    updateClockDom({ minute: t.minute, phase: t.phase, halftimeLeftSec: t.halftimeLeftSec || 0 });
  }
});

let emoteHideTimer = null;
function showMatchEmoteBubble(d) {
  const pop = document.getElementById('mmEmotePop');
  if (!pop || !d?.emoji) return;
  pop.textContent = `${d.emoji} ${d.senderName || ''}`.trim();
  pop.style.display = 'block';
  if (emoteHideTimer) clearTimeout(emoteHideTimer);
  emoteHideTimer = setTimeout(() => {
    const el = document.getElementById('mmEmotePop');
    if (el) el.style.display = 'none';
  }, 2600);
}

window.addEventListener('mm:emote', (e) => {
  const d = e.detail;
  if (!d || MM.id !== d.id || !document.getElementById('mmRoot')) return;
  showMatchEmoteBubble(d);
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

/* ----- Zamena, Replay va taklif hodisalari ----- */
document.addEventListener('click', async (e) => {
  const replay = e.target.closest('#mmReplayBtn');
  if (replay && MM.data) {
    startReplay();
    return;
  }

  const outEl = e.target.closest('[data-mm-out]');
  if (outEl && !outEl.disabled) {
    MM.selOut = MM.selOut === outEl.dataset.mmOut ? '' : outEl.dataset.mmOut;
    if (MM.data && window.Substitutions) Substitutions.render(document.getElementById('mmSubs'), MM.data, MM, true);
    return;
  }

  const inEl = e.target.closest('[data-mm-in]');
  if (inEl && !inEl.disabled) {
    MM.selIn = MM.selIn === inEl.dataset.mmIn ? '' : inEl.dataset.mmIn;
    if (MM.data && window.Substitutions) Substitutions.render(document.getElementById('mmSubs'), MM.data, MM, true);
    return;
  }

  const subBtn = e.target.closest('#mmConfirmSub');
  if (subBtn && !subBtn.disabled && MM.id && !MM.subBusy) {
    if (!MM.selOut || !MM.selIn) return;
    MM.subBusy = true;
    if (MM.data && window.Substitutions) Substitutions.render(document.getElementById('mmSubs'), MM.data, MM, true);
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
      if (MM.data && window.Substitutions) Substitutions.render(document.getElementById('mmSubs'), MM.data, MM, true);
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
    return;
  }

  const sfxBtn = e.target.closest('#mmSfxBtn');
  if (sfxBtn && window.SFX) {
    SFX.toggle();
    sfxBtn.textContent = SFX.icon();
    return;
  }

  const tacBtn = e.target.closest('[data-mm-tactic]');
  if (tacBtn && MM.id) {
    try {
      const m = await api(`/mini-match/${MM.id}/tactic`, {
        method: 'POST',
        body: { tactic: tacBtn.dataset.mmTactic },
      });
      patchMatchState(m);
      toast('Taktika yangilandi ✅');
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  const emBtn = e.target.closest('[data-mm-emote]');
  if (emBtn && MM.id) {
    try {
      const res = await api(`/mini-match/${MM.id}/emote`, {
        method: 'POST',
        body: { emoji: emBtn.dataset.mmEmote },
      });
      showMatchEmoteBubble(res);
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  const rematchBtn = e.target.closest('#mmRematchBtn');
  if (rematchBtn && MM.id) {
    rematchBtn.disabled = true;
    try {
      const next = await api(`/mini-match/${MM.id}/rematch`, { method: 'POST', key: newKey() });
      toast(next.status === 'live' ? 'Revanj boshlandi! ⚽' : 'Revanj taklifi yuborildi 🔁');
      await openMiniMatch(next.id);
    } catch (err) {
      rematchBtn.disabled = false;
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
        <p class="muted" style="margin-bottom:4px">90 daqiqalik real-time futbol matchi. Maydonda jonli animatsiya, tarkib kuchi va zamena natijaga ta’sir qiladi.</p>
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
  mmDestroyPitch();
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
    mmDestroyPitch();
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
