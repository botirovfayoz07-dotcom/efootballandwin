// PitchCanvas: HTML5 Canvas + requestAnimationFrame asosidagi jonli futbol maydoni
// Taktika joylashuvi, o'yinchilar harakati, to'p fizikasi va voqea -> animatsiya navbati
(function () {
  const STARTER_NUMS = [1, 2, 4, 5, 3, 6, 8, 10, 7, 11, 9];

  const HOME_KIT = {
    primary: '#f5c542',
    trim: '#1b1400',
    text: '#111111',
    gkPrimary: '#22d3ee',
    gkText: '#042f36',
    ring: 'rgba(245, 197, 66, 0.55)',
  };
  const AWAY_KIT = {
    primary: '#38bdf8',
    trim: '#082f49',
    text: '#041e2e',
    gkPrimary: '#fb923c',
    gkText: '#2c1102',
    ring: 'rgba(56, 189, 248, 0.55)',
  };

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeOutCubic(t) {
    const u = 1 - clamp(t, 0, 1);
    return 1 - u * u * u;
  }

  function easeInOutQuad(t) {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2;
  }

  function shortName(full) {
    const parts = String(full || '').trim().split(/\s+/);
    if (parts.length <= 1) return parts[0]?.slice(0, 11) || '';
    const last = parts[parts.length - 1];
    return (last.length >= 3 ? last : parts.join(' ')).slice(0, 12);
  }

  // Vertikal taktika (4-3-3, 4-4-2, 4-2-3-1 ...) -> gorizontal maydon [0..100] koordinatalari
  function horizontalFormationAnchors(formation, side) {
    const raw = String(formation || '4-3-3').split('-').map(Number).filter((n) => Number.isFinite(n) && n > 0);
    const rows = raw.length >= 2 ? raw : [4, 3, 3];
    const vert = [{ x: 50, y: 90, role: 'GK' }];
    rows.forEach((count, r) => {
      const role = r === 0 ? 'DEF' : r === rows.length - 1 ? 'FWD' : 'MID';
      const y = 70 - (r * (70 - 18)) / Math.max(1, rows.length - 1);
      for (let i = 0; i < count; i++) {
        vert.push({ role, x: (100 * (i + 1)) / (count + 1), y });
      }
    });

    return vert.map((v) => {
      const progress = (100 - v.y) / 100; // 0.10 (GK) .. 0.82 (FWD)
      const hx = side === 0 ? 4.5 + progress * 46 : 95.5 - progress * 46;
      const hy = side === 0 ? 10 + v.x * 0.80 : 90 - v.x * 0.80;
      return { x: hx, y: hy, role: v.role };
    });
  }

  // Voqea -> animatsiya davomiyligi (ms) — o'yinni bemalol kuzatish va tushunish uchun real temp
  const EVENT_DURATIONS = {
    attack: 2350,
    dangerous_attack: 2650,
    tackle: 2050,
    shot: 2450,
    save: 2550,
    goal: 3450,
    corner: 2450,
    free_kick: 2550,
    penalty: 2700,
    offside: 2250,
    yellow_card: 2150,
    red_card: 2600,
    sub: 2450,
    throw_in: 1900,
    halftime: 2400,
    fulltime: 2600,
    extra_time_start: 2000,
    penalties_start: 2000,
  };

  class PitchCanvas {
    constructor(hostEl, callbacks = {}) {
      this.hostEl = hostEl;
      this.onEventStart = callbacks.onEventStart || (() => {});
      this.onEventEffect = callbacks.onEventEffect || (() => {});
      this.onEventDone = callbacks.onEventDone || (() => {});
      this.onQueueIdle = callbacks.onQueueIdle || (() => {});

      this.speed = 1; // 1 | 2
      this.rafId = null;
      this.destroyed = false;
      this.width = 600;
      this.height = 375;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.teams = [
        { name: 'Klub 1', formation: '4-3-3', kit: HOME_KIT, players: [] },
        { name: 'Klub 2', formation: '4-3-3', kit: AWAY_KIT, players: [] },
      ];
      this.possessionSide = null; // 0 | 1 | null
      this.phaseMode = 'open'; // 'open' | 'halftime' | 'fulltime'

      this.ball = {
        x: 50,
        y: 50,
        z: 0,
        vx: 0,
        vy: 0,
        spin: 0,
        trail: [],
      };

      this.queue = [];
      this.activeAnim = null;
      this.banner = null; // { text, sub, color, expiresAt, kind }
      this.netRipple = [0, 0]; // [leftGoal, rightGoal] 0..1
      this.postFlash = [0, 0];
      this.offsideLine = null; // { x, side, expiresAt }
      this.subSwap = null; // { outPlayer, inPlayer, side, x, y, t }
      this.whistleRing = null; // { x, y, startedAt, duration, color }
      this.lastFrameAt = performance.now();

      this._mount();
    }

    _mount() {
      this.hostEl.innerHTML = `
        <div class="mm-pitch-wrap">
          <div class="mm-pitch-hud">
            <div class="mm-kit-leg">
              <span class="mm-kit-dot" style="background:${HOME_KIT.primary}"></span>
              <span id="mmKitHomeName">Klub 1</span>
              <span class="mm-form-tag" id="mmFormHome">4-3-3</span>
            </div>
            <div class="mm-pitch-controls">
              <span class="mm-action-pill" id="mmPitchAction">⚽ Maydon tayyor</span>
              <button type="button" class="mm-speed-btn" id="mmSpeedBtn" title="Animatsiya tezligi">1x</button>
            </div>
            <div class="mm-kit-leg away">
              <span class="mm-form-tag" id="mmFormAway">4-3-3</span>
              <span id="mmKitAwayName">Klub 2</span>
              <span class="mm-kit-dot" style="background:${AWAY_KIT.primary}"></span>
            </div>
          </div>
          <div class="mm-canvas-box">
            <canvas class="mm-pitch-canvas" id="mmPitchCanvas"></canvas>
          </div>
        </div>`;

      this.canvas = this.hostEl.querySelector('#mmPitchCanvas');
      this.ctx = this.canvas.getContext('2d');
      this.actionPill = this.hostEl.querySelector('#mmPitchAction');
      this.speedBtn = this.hostEl.querySelector('#mmSpeedBtn');

      this.speedBtn?.addEventListener('click', () => {
        this.setSpeed(this.speed === 1 ? 2 : 1);
      });

      this._resize();
      if (typeof ResizeObserver !== 'undefined') {
        this._ro = new ResizeObserver(() => this._resize());
        this._ro.observe(this.canvas.parentElement);
      } else if (typeof window.addEventListener === 'function') {
        this._onWinResize = () => this._resize();
        window.addEventListener('resize', this._onWinResize);
      }

      this._loop(performance.now());
    }

    setSpeed(spd) {
      this.speed = spd === 2 ? 2 : 1;
      if (this.speedBtn) {
        this.speedBtn.textContent = `${this.speed}x`;
        this.speedBtn.classList.toggle('fast', this.speed === 2);
      }
    }

    setActionLabel(text) {
      if (this.actionPill && text && this.actionPill.textContent !== text) {
        this.actionPill.textContent = text;
      }
    }

    _resize() {
      if (!this.canvas || !this.canvas.parentElement) return;
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const w = Math.max(260, Math.round(rect.width));
      const h = Math.max(170, Math.round(rect.height));
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = w;
      this.height = h;
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
    }

    destroy() {
      this.destroyed = true;
      if (this.rafId) cancelAnimationFrame(this.rafId);
      if (this._ro) this._ro.disconnect();
      if (this._onWinResize && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', this._onWinResize);
      }
    }

    // Jamoalar tarkibi va taktikasini yuklash/sinxronlash (sakrashlarsiz)
    syncTeams(teamNames, teamsData) {
      if (!Array.isArray(teamsData) || teamsData.length < 2) return;
      for (let side = 0; side < 2; side++) {
        const td = teamsData[side] || {};
        const name = td.name || teamNames?.[side] || `Klub ${side + 1}`;
        const formation = td.formation || '4-3-3';
        const kit = side === 0 ? HOME_KIT : AWAY_KIT;
        const anchors = horizontalFormationAnchors(formation, side);
        const existingMap = new Map(this.teams[side].players.map((p) => [String(p.id), p]));

        const onField = Array.isArray(td.onField) ? td.onField : [];
        const tactic = td.tactic || 'balanced';
        const tacShift = tactic === 'attacking' ? 4.5 : tactic === 'defensive' ? -4.5 : 0;
        const nextPlayers = onField.map((raw, idx) => {
          const id = String(raw.id);
          const slot = Number.isFinite(raw.slot) ? raw.slot : idx;
          const anchor = anchors[slot] || anchors[idx] || { x: side === 0 ? 28 : 72, y: 50, role: 'MID' };
          const isGk = !!raw.isGk || slot === 0;
          const bx = isGk ? anchor.x : Math.max(8, Math.min(92, anchor.x + (side === 0 ? tacShift : -tacShift)));
          const prev = existingMap.get(id);
          return {
            id,
            name: raw.name || 'Futbolchi',
            short: shortName(raw.name),
            position: raw.position || 'CM',
            role: anchor.role,
            slot,
            number: raw.number || STARTER_NUMS[slot] || (idx + 1),
            isGk,
            energy: raw.energy ?? 100,
            yellowCards: raw.yellowCards ?? 0,
            redCard: false,
            baseX: bx,
            baseY: anchor.y,
            x: prev ? prev.x : bx,
            y: prev ? prev.y : anchor.y,
            targetX: bx,
            targetY: anchor.y,
            cardPopup: prev ? prev.cardPopup : null,
            phaseSeed: ((idx + 1) * 1.37 + side * 2.1),
          };
        });

        this.teams[side].name = name;
        this.teams[side].formation = formation;
        this.teams[side].kit = kit;
        this.teams[side].players = nextPlayers;
        this.teams[side].bench = Array.isArray(td.bench) ? td.bench : [];
      }

      const hNameEl = this.hostEl.querySelector('#mmKitHomeName');
      const aNameEl = this.hostEl.querySelector('#mmKitAwayName');
      const hFormEl = this.hostEl.querySelector('#mmFormHome');
      const aFormEl = this.hostEl.querySelector('#mmFormAway');
      if (hNameEl) hNameEl.textContent = this.teams[0].name;
      if (aNameEl) aNameEl.textContent = this.teams[1].name;
      if (hFormEl) hFormEl.textContent = this.teams[0].formation;
      if (aFormEl) aFormEl.textContent = this.teams[1].formation;
    }

    // Bir nechta eski voqealarni (mid-game kirganda) darhol holatga qo'llash
    fastForwardState(events) {
      if (!Array.isArray(events) || !events.length) return;
      for (const ev of events) {
        if (ev.type === 'yellow_card' && ev.playerId) {
          const found = this._findPlayer(ev.playerId, ev.team);
          if (found) found.player.yellowCards = Math.min(2, (found.player.yellowCards || 0) + 1);
        }
        if (ev.type === 'red_card' && ev.playerId) {
          const found = this._findPlayer(ev.playerId, ev.team);
          if (found) {
            this.teams[found.side].players = this.teams[found.side].players.filter((p) => p.id !== String(ev.playerId));
          }
        }
        if (ev.team === 0 || ev.team === 1) {
          this.possessionSide = ev.team;
        }
      }
      const last = events[events.length - 1];
      if (last?.type === 'halftime') this.phaseMode = 'halftime';
      else if (last?.type === 'fulltime') this.phaseMode = 'fulltime';
      else this.phaseMode = 'open';
    }

    enqueueEvents(events) {
      if (!Array.isArray(events) || !events.length) return;
      for (const ev of events) {
        this.queue.push(ev);
      }
    }

    clearQueue() {
      this.queue = [];
      this.activeAnim = null;
      this.banner = null;
      this.offsideLine = null;
      this.subSwap = null;
    }

    _findPlayer(playerId, sideHint = null, nameHint = '') {
      const sides = sideHint === 0 || sideHint === 1 ? [sideHint, 1 - sideHint] : [0, 1];
      if (playerId) {
        const pid = String(playerId);
        for (const s of sides) {
          const p = this.teams[s].players.find((x) => x.id === pid);
          if (p) return { side: s, player: p };
        }
      }
      if (nameHint) {
        const low = String(nameHint).trim().toLowerCase();
        for (const s of sides) {
          const p = this.teams[s].players.find((x) => x.name.toLowerCase() === low);
          if (p) return { side: s, player: p };
        }
      }
      return null;
    }

    _pickAttacker(side, rolePref = 'FWD') {
      const list = this.teams[side].players.filter((p) => !p.isGk);
      if (!list.length) return this.teams[side].players[0] || null;
      const pref = list.filter((p) => p.role === rolePref);
      return pref[0] || list[list.length - 1];
    }

    _getGk(side) {
      return this.teams[side].players.find((p) => p.isGk) || this.teams[side].players[0] || null;
    }

    _startNextEvent(now) {
      if (this.activeAnim || !this.queue.length) return;
      const ev = this.queue.shift();
      // Oddiy 1-8 ta voqea navbatida tezlik buzilmaydi; faqat katta kechikishda yumshoq tezlashadi
      const backlogBoost = this.queue.length > 14 ? 1.55 : this.queue.length > 8 ? 1.25 : 1;
      const baseDur = EVENT_DURATIONS[ev.type] || 2200;
      const duration = Math.max(850, Math.round(baseDur / (this.speed * backlogBoost)));

      this.activeAnim = this._buildAnim(ev, now, duration);
      this.onEventStart(ev);
    }

    // Zarba masofasi (ev.distanceM / ev.style) bo'yicha real maydon nuqtasi
    _shootOrigin(attSide, shooter, ev) {
      const isPen = ev.source === 'penalty' || ev.style === 'penalty';
      if (isPen) return { x: attSide === 0 ? 89 : 11, y: 50 };
      const distU = clamp((Number(ev.distanceM) || 12) * 0.92, 4.5, 28);
      const isLong = ev.style === 'long_shot' || ev.style === 'free_kick';
      const x = isLong
        ? (attSide === 0 ? clamp(100 - distU, 69, 80) : clamp(distU, 20, 31))
        : (attSide === 0 ? clamp(100 - distU, 82, 95) : clamp(distU, 5, 18));
      const baseY = shooter ? shooter.baseY : 50;
      const y = clamp(50 + (baseY - 50) * (isLong ? 0.55 : 0.42), 28, 72);
      return { x, y };
    }

    // To'p uzoqda bo'lsa, darvozaga sakramasdan yarim himoya / qanot paslari orqali olib boradi
    _buildBuildupPath(attSide, startBall, endX, endY, primaryPlayer, helperPlayer) {
      const pts = [{ x: startBall.x, y: startBall.y, player: null }];
      const dist = Math.hypot(endX - startBall.x, endY - startBall.y);
      const mids = this.teams[attSide].players.filter((p) => !p.isGk && p !== primaryPlayer);
      if (dist > 34 && mids.length >= 2) {
        const midX = lerp(startBall.x, endX, 0.44);
        const midY = clamp(lerp(startBall.y, endY, 0.44) + (endY >= 50 ? -8 : 8), 16, 84);
        const relay = helperPlayer || mids[Math.floor(mids.length / 2)];
        pts.push({ x: midX, y: midY, player: relay });
      }
      if (helperPlayer && (dist > 18 || pts.length === 1)) {
        const hx = lerp(pts[pts.length - 1].x, endX, 0.55);
        const hy = clamp(helperPlayer.y || endY, 16, 84);
        pts.push({ x: hx, y: hy, player: helperPlayer });
      }
      pts.push({ x: endX, y: endY, player: primaryPlayer });
      return pts;
    }

    _samplePath(pts, progress) {
      if (!pts || pts.length === 0) return { x: 50, y: 50, z: 0 };
      if (pts.length === 1) return { x: pts[0].x, y: pts[0].y, z: 0 };
      const p = clamp(progress, 0, 1);
      const segs = pts.length - 1;
      const scaled = p * segs;
      const idx = Math.min(segs - 1, Math.floor(scaled));
      const localT = easeOutCubic(scaled - idx);
      const a = pts[idx];
      const b = pts[idx + 1];
      if (b.player) {
        b.player.targetX = lerp(b.player.x, b.x, 0.55);
        b.player.targetY = lerp(b.player.y, b.y, 0.55);
      }
      return {
        x: lerp(a.x, b.x, localT),
        y: lerp(a.y, b.y, localT),
        z: Math.sin(localT * Math.PI) * 1.35,
      };
    }

    _buildAnim(ev, now, duration) {
      const attSide = ev.team === 0 || ev.team === 1 ? ev.team : (this.possessionSide ?? 0);
      const defSide = 1 - attSide;
      const goalX = attSide === 0 ? 100 : 0; // hujum qilinayotgan darvoza
      const dir = attSide === 0 ? 1 : -1;

      const anim = {
        ev,
        type: ev.type,
        attSide,
        defSide,
        goalX,
        dir,
        startedAt: now,
        duration,
        effectFired: false,
        startBall: { x: this.ball.x, y: this.ball.y },
        meta: {},
      };

      switch (ev.type) {
        case 'attack':
        case 'dangerous_attack': {
          this.phaseMode = 'open';
          this.possessionSide = attSide;
          const isDanger = ev.type === 'dangerous_attack';
          const carrier = this._findPlayer(ev.playerId, attSide, ev.player)?.player || this._pickAttacker(attSide, isDanger ? 'FWD' : 'MID');
          const passer = this._findPlayer(ev.passerId, attSide, ev.passer)?.player || this._pickAttacker(attSide, 'MID');
          const endX = attSide === 0
            ? (isDanger ? clamp(82, 74, 87) : clamp(64, 54, 72))
            : (isDanger ? clamp(18, 13, 26) : clamp(36, 28, 46));
          const endY = carrier ? clamp(50 + (carrier.baseY - 50) * 0.65, 22, 78) : 50;
          const path = this._buildBuildupPath(attSide, anim.startBall, endX - dir * 5, endY, carrier, passer);
          anim.meta = { carrier, passer, isDanger, endX, endY, path };
          this.setActionLabel(isDanger ? `🔥 Xavfli hujum · ${ev.minute}'` : `⚡ Hujum · ${ev.minute}'`);
          break;
        }
        case 'tackle': {
          this.phaseMode = 'open';
          this.possessionSide = ev.team;
          const tackler = this._findPlayer(ev.playerId, ev.team, ev.player)?.player || this._pickAttacker(ev.team, 'DEF');
          const victim = this._findPlayer(ev.opponentId, 1 - ev.team, ev.opponent)?.player || this._pickAttacker(1 - ev.team, 'FWD');
          anim.meta = { tackler, victim };
          this.setActionLabel(`🛡️ To'p olib qo'yildi · ${ev.minute}'`);
          break;
        }
        case 'shot': {
          this.phaseMode = 'open';
          this.possessionSide = attSide;
          const shooter = this._findPlayer(ev.playerId, attSide, ev.player)?.player || this._pickAttacker(attSide, 'FWD');
          const gk = this._getGk(defSide);
          const origin = this._shootOrigin(attSide, shooter, ev);
          const path = this._buildBuildupPath(attSide, anim.startBall, origin.x, origin.y, shooter, this._pickAttacker(attSide, 'MID'));
          // Seeded deterministik ustun/tashqari (server RNG bilan bog'liq emas)
          const hash = ((Number(ev.seq) || 1) * 2654435761) >>> 0;
          const hitPost = (hash % 5) === 0;
          const missSideY = (hash % 2 === 0 ? 35.5 : 64.5);
          anim.meta = { shooter, gk, hitPost, missSideY, origin, path };
          this.setActionLabel(hitPost ? `💥 Ustunga tegdi! · ${ev.minute}'` : `🎯 Zarba (noaniq) · ${ev.minute}'`);
          break;
        }
        case 'save': {
          this.phaseMode = 'open';
          const gkTeam = ev.team === 0 || ev.team === 1 ? ev.team : 1;
          const shootTeam = 1 - gkTeam;
          this.possessionSide = shootTeam;
          const gk = this._findPlayer(ev.playerId, gkTeam, ev.player)?.player || this._getGk(gkTeam);
          const shooter = this._findPlayer(ev.shooterId, shootTeam, ev.shooter)?.player || this._pickAttacker(shootTeam, 'FWD');
          const origin = this._shootOrigin(shootTeam, shooter, ev);
          const path = ev.source === 'penalty'
            ? [{ x: anim.startBall.x, y: anim.startBall.y }, { x: origin.x, y: origin.y }]
            : this._buildBuildupPath(shootTeam, anim.startBall, origin.x, origin.y, shooter, this._pickAttacker(shootTeam, 'MID'));
          const targetGoalX = gkTeam === 0 ? 0 : 100;
          const diveSide = ((Number(ev.seq) || 1) % 2 === 0) ? -1 : 1;
          anim.meta = { gk, shooter, gkTeam, shootTeam, targetGoalX, diveSide, isPenalty: ev.source === 'penalty', origin, path };
          this.setActionLabel(ev.source === 'penalty' ? `🧤 PENALTI QAYTARILDI! · ${ev.minute}'` : `🧤 Darvozabon seyfi! · ${ev.minute}'`);
          break;
        }
        case 'goal': {
          this.phaseMode = 'open';
          this.possessionSide = attSide;
          const scorer = this._findPlayer(ev.playerId, attSide, ev.player)?.player || this._pickAttacker(attSide, 'FWD');
          const assister = this._findPlayer(ev.assistId, attSide, ev.assist)?.player || null;
          const gk = this._getGk(defSide);
          const origin = this._shootOrigin(attSide, scorer, ev);
          const isPenalty = ev.source === 'penalty';
          const path = isPenalty
            ? [{ x: anim.startBall.x, y: anim.startBall.y }, { x: origin.x, y: origin.y }]
            : this._buildBuildupPath(attSide, anim.startBall, origin.x, origin.y, scorer, assister);
          const netY = 42 + (((Number(ev.seq) || 1) * 7) % 16);
          anim.meta = { scorer, assister, gk, netY, isPenalty, origin, path };
          this.setActionLabel(`⚽ GOL! ${scorer ? scorer.short : ev.player || ''} · ${ev.minute}'`);
          break;
        }
        case 'corner': {
          this.phaseMode = 'open';
          this.possessionSide = attSide;
          const taker = this._findPlayer(ev.playerId, attSide, ev.player)?.player || this._pickAttacker(attSide, 'MID');
          const cornerY = ((Number(ev.seq) || 1) % 2 === 0) ? 2.5 : 97.5;
          const cornerX = attSide === 0 ? 98.5 : 1.5;
          anim.meta = { taker, cornerX, cornerY };
          this.setActionLabel(`🚩 Burchak to'pi · ${ev.minute}'`);
          break;
        }
        case 'free_kick': {
          this.phaseMode = 'open';
          this.possessionSide = attSide;
          const taker = this._findPlayer(ev.playerId, attSide, ev.player)?.player || this._pickAttacker(attSide, 'FWD');
          const fouler = this._findPlayer(ev.foulById, defSide, ev.foulBy)?.player || this._pickAttacker(defSide, 'DEF');
          const isPen = ev.foulZone === 'penalty_box';
          const spotX = isPen ? (attSide === 0 ? 89 : 11) : (attSide === 0 ? 74 : 26);
          const spotY = isPen ? 50 : 38 + (((Number(ev.seq) || 1) * 9) % 24);
          anim.meta = { taker, fouler, isPen, spotX, spotY };
          this.setActionLabel(isPen ? `⚠️ PENALTI BELGILANDI! · ${ev.minute}'` : `🦵 Jarima zarbasi · ${ev.minute}'`);
          break;
        }
        case 'penalty': {
          this.phaseMode = 'open';
          this.possessionSide = attSide;
          const kicker = this._findPlayer(ev.playerId, attSide, ev.player)?.player || this._pickAttacker(attSide, 'FWD');
          const gk = this._getGk(defSide);
          const spotX = attSide === 0 ? 89 : 11;
          anim.meta = { kicker, gk, spotX, isGoal: !!ev.goal };
          this.setActionLabel(ev.goal ? `✅ Penalti: GOL! · ${ev.minute}'` : `❌ Penalti qaytarildi · ${ev.minute}'`);
          break;
        }
        case 'offside': {
          this.phaseMode = 'open';
          this.possessionSide = defSide;
          const player = this._findPlayer(ev.playerId, attSide, ev.player)?.player || this._pickAttacker(attSide, 'FWD');
          const lineX = attSide === 0 ? 80 : 20;
          this.offsideLine = { x: lineX, side: attSide, expiresAt: now + duration };
          anim.meta = { player, lineX };
          this.setActionLabel(`🏳️ Ofsayd · ${ev.minute}'`);
          break;
        }
        case 'yellow_card':
        case 'red_card': {
          const isRed = ev.type === 'red_card';
          const found = this._findPlayer(ev.playerId, ev.team, ev.player);
          const player = found?.player || this._pickAttacker(ev.team ?? 0, 'DEF');
          if (player) {
            player.yellowCards = isRed ? player.yellowCards : Math.min(2, (player.yellowCards || 0) + 1);
            player.cardPopup = { type: isRed ? 'red' : 'yellow', startedAt: now, duration };
          }
          anim.meta = { player, side: found?.side ?? (ev.team ?? 0), isRed };
          this.setActionLabel(isRed ? `🟥 Qizil kartochka! · ${ev.minute}'` : `🟨 Sariq kartochka · ${ev.minute}'`);
          break;
        }
        case 'sub': {
          const side = ev.team === 0 || ev.team === 1 ? ev.team : 0;
          const outP = this._findPlayer(ev.outId, side, ev.out)?.player;
          const slot = Number.isFinite(ev.slot) ? ev.slot : (outP?.slot ?? 5);
          const anchors = horizontalFormationAnchors(this.teams[side].formation, side);
          const anchor = anchors[slot] || { x: outP?.baseX ?? 40, y: outP?.baseY ?? 50, role: 'MID' };
          const inP = {
            id: String(ev.inId || `sub_${ev.seq}`),
            name: ev.in || 'Zaxira',
            short: shortName(ev.in),
            position: anchor.role,
            role: anchor.role,
            slot,
            number: ev.inNumber || (12 + (ev.seq % 7)),
            isGk: slot === 0,
            energy: 100,
            yellowCards: 0,
            redCard: false,
            baseX: anchor.x,
            baseY: anchor.y,
            x: outP ? outP.x : anchor.x,
            y: 99,
            targetX: anchor.x,
            targetY: anchor.y,
            cardPopup: null,
            phaseSeed: (ev.seq || 1) * 1.1,
          };
          anim.meta = { side, outP, inP, slot, anchor };
          this.setActionLabel(`🔁 Zamena: ${shortName(ev.in)} ⬆ / ${shortName(ev.out)} ⬇`);
          break;
        }
        case 'throw_in': {
          this.phaseMode = 'open';
          this.possessionSide = attSide;
          const thrower = this._findPlayer(ev.playerId, attSide, ev.player)?.player || this._pickAttacker(attSide, 'DEF');
          const mate = this._pickAttacker(attSide, 'MID');
          const sideY = ((Number(ev.seq) || 1) % 2 === 0) ? 2 : 98;
          const sideX = clamp(thrower ? thrower.baseX + dir * 12 : 50, 18, 82);
          anim.meta = { thrower, mate, sideX, sideY };
          this.setActionLabel(`↩️ Aut · ${ev.minute}'`);
          break;
        }
        case 'halftime':
        case 'fulltime':
        case 'extra_time_start':
        case 'penalties_start': {
          this.possessionSide = null;
          this.phaseMode = ev.type === 'halftime' ? 'halftime' : ev.type === 'fulltime' ? 'fulltime' : 'open';
          this.whistleRing = { x: 50, y: 50, startedAt: now, duration: Math.min(duration, 1200), color: '#f5c542' };
          const labelMap = {
            halftime: '⏸ 1-Taym yakuni',
            fulltime: "🏁 O'yin yakunlandi",
            extra_time_start: "➕ Qo'shimcha vaqt",
            penalties_start: '🥅 Penaltilar seriyasi',
          };
          const title = labelMap[ev.type] || '';
          this.banner = {
            text: title,
            sub: ev.score ? `Hisob ${ev.score.join(' : ')}` : '',
            color: '#f5c542',
            expiresAt: now + duration,
            kind: 'whistle',
          };
          this.setActionLabel(title);
          break;
        }
        default:
          break;
      }

      return anim;
    }

    _stepSimulation(now, dtSec) {
      if (!this.activeAnim && this.queue.length) {
        this._startNextEvent(now);
      }

      // Avval barcha o'yinchilar uchun jamoaviy fazaga qarab bazaviy siljishni hisoblaymiz
      for (let side = 0; side < 2; side++) {
        const dir = side === 0 ? 1 : -1;
        let teamShift = 0;
        if (this.phaseMode === 'open' && this.possessionSide !== null) {
          const isAtt = this.possessionSide === side;
          const isDanger = this.activeAnim && (this.activeAnim.type === 'dangerous_attack' || this.activeAnim.type === 'goal' || this.activeAnim.type === 'shot' || this.activeAnim.type === 'save');
          if (isAtt) teamShift = dir * (isDanger ? 24 : 15);
          else teamShift = dir * (isDanger ? -13 : -7);
        }

        for (const p of this.teams[side].players) {
          const breatheX = Math.sin(now * 0.0018 + p.phaseSeed) * 1.1;
          const breatheY = Math.cos(now * 0.0021 + p.phaseSeed * 1.3) * 1.3;
          if (p.isGk) {
            p.targetX = side === 0 ? 4.2 : 95.8;
            p.targetY = clamp(50 + (this.ball.y - 50) * 0.18, 41, 59);
          } else {
            const roleMul = p.role === 'FWD' ? 1.15 : p.role === 'MID' ? 1.0 : 0.72;
            p.targetX = clamp(p.baseX + teamShift * roleMul + breatheX, 8, 92);
            p.targetY = clamp(p.baseY + breatheY, 6, 94);
          }
        }
      }

      // Faol voqea animatsiyasi
      if (this.activeAnim) {
        const a = this.activeAnim;
        const t = clamp((now - a.startedAt) / a.duration, 0, 1);
        this._applyActiveAnim(a, t, now);

        if (t >= 1) {
          if (!a.effectFired) {
            a.effectFired = true;
            this.onEventEffect(a.ev);
          }
          const finishedEv = a.ev;
          this.activeAnim = null;
          this.onEventDone(finishedEv);
          if (this.queue.length) {
            this._startNextEvent(now);
          } else {
            this.onQueueIdle();
          }
        }
      } else {
        // Bo'sh paytda maydon markazida jamoa to'pni xotirjam nazorat qilib uzatib turadi
        if (this.phaseMode === 'halftime' || this.phaseMode === 'fulltime') {
          this.ball.x = lerp(this.ball.x, 50, clamp(dtSec * 3.5, 0, 1));
          this.ball.y = lerp(this.ball.y, 50, clamp(dtSec * 3.5, 0, 1));
          this.ball.z = lerp(this.ball.z, 0, clamp(dtSec * 5, 0, 1));
        } else if (this.possessionSide !== null) {
          const holders = this.teams[this.possessionSide].players.filter((p) => !p.isGk && (p.role === 'MID' || p.role === 'DEF'));
          if (holders.length) {
            const slotIdx = Math.floor(now / (this.speed === 2 ? 950 : 1850)) % holders.length;
            const holder = holders[slotIdx];
            const dir = this.possessionSide === 0 ? 1 : -1;
            this.ball.x = lerp(this.ball.x, holder.x + dir * 1.4, clamp(dtSec * 3.2, 0, 1));
            this.ball.y = lerp(this.ball.y, holder.y, clamp(dtSec * 3.2, 0, 1));
            this.ball.z = lerp(this.ball.z, 0, clamp(dtSec * 5, 0, 1));
          }
        }
      }

      // O'yinchilar pozitsiyasini yumshoq va real tezlikda interpolyatsiya qilish
      const followRate = clamp(dtSec * (this.speed === 2 ? 6.4 : 3.6), 0, 1);
      for (let side = 0; side < 2; side++) {
        for (const p of this.teams[side].players) {
          p.x = lerp(p.x, p.targetX, followRate);
          p.y = lerp(p.y, p.targetY, followRate);
        }
      }

      // To'r va ustun effektlarini so'ndirish
      for (let i = 0; i < 2; i++) {
        this.netRipple[i] = Math.max(0, this.netRipple[i] - dtSec * 1.4);
        this.postFlash[i] = Math.max(0, this.postFlash[i] - dtSec * 2.2);
      }
      if (this.banner && now > this.banner.expiresAt) this.banner = null;
      if (this.offsideLine && now > this.offsideLine.expiresAt) this.offsideLine = null;
      if (this.whistleRing && now > this.whistleRing.startedAt + this.whistleRing.duration) this.whistleRing = null;
    }

    _moveBall(x, y, z = 0, addTrail = false) {
      const dx = x - this.ball.x;
      const dy = y - this.ball.y;
      const dist = Math.hypot(dx, dy);
      this.ball.spin += dist * 0.25;
      this.ball.x = x;
      this.ball.y = y;
      this.ball.z = z;
      if (addTrail) {
        this.ball.trail.push({ x, y, z, alpha: 0.75 });
        if (this.ball.trail.length > 10) this.ball.trail.shift();
      } else if (this.ball.trail.length) {
        this.ball.trail.shift();
      }
    }

    _applyActiveAnim(a, t, now) {
      const { ev, attSide, defSide, goalX, dir, meta } = a;
      switch (a.type) {
        case 'attack':
        case 'dangerous_attack': {
          const { carrier, isDanger, endX, endY, path } = meta;
          const passEnd = 0.68;
          if (carrier) {
            carrier.targetX = lerp(endX - dir * 6, endX, clamp((t - 0.35) / 0.65, 0, 1));
            carrier.targetY = endY;
          }
          if (t < passEnd) {
            const sample = this._samplePath(path, t / passEnd);
            this._moveBall(sample.x, sample.y, sample.z, isDanger);
          } else {
            const p = easeOutCubic((t - passEnd) / (1 - passEnd));
            const startNode = path[path.length - 1] || { x: endX - dir * 5, y: endY };
            this._moveBall(lerp(startNode.x, endX + dir * 1.5, p), lerp(startNode.y, endY, p), 0, isDanger);
          }
          break;
        }

        case 'tackle': {
          const { tackler, victim } = meta;
          const midX = victim ? clamp(victim.baseX + (attSide === 0 ? -4 : 4), 16, 84) : 50;
          const midY = victim ? victim.baseY : 50;
          if (victim) {
            victim.targetX = midX;
            victim.targetY = midY;
          }
          if (tackler) {
            tackler.targetX = lerp(tackler.baseX, midX, easeOutCubic(Math.min(1, t * 1.6)));
            tackler.targetY = lerp(tackler.baseY, midY, easeOutCubic(Math.min(1, t * 1.6)));
          }
          if (t < 0.5) {
            const p = easeOutCubic(t / 0.5);
            this._moveBall(lerp(a.startBall.x, midX, p), lerp(a.startBall.y, midY, p), 0, false);
          } else {
            if (!a.effectFired) {
              a.effectFired = true;
              this.whistleRing = { x: midX, y: midY, startedAt: now, duration: 600, color: '#64b5f6' };
              this.onEventEffect(ev);
            }
            const p = (t - 0.5) / 0.5;
            const winDir = ev.team === 0 ? 1 : -1;
            this._moveBall(midX + winDir * p * 7, midY + (p - 0.5) * 4, Math.sin(p * Math.PI) * 1.1, false);
          }
          break;
        }

        case 'shot': {
          const { shooter, gk, hitPost, missSideY, origin, path } = meta;
          const buildupEnd = 0.52;
          const shootEnd = 0.84;
          if (shooter) {
            shooter.targetX = origin.x;
            shooter.targetY = origin.y;
          }
          if (t < buildupEnd) {
            const sample = this._samplePath(path, t / buildupEnd);
            this._moveBall(sample.x, sample.y, sample.z, false);
          } else if (t < shootEnd) {
            const p = easeOutCubic((t - buildupEnd) / (shootEnd - buildupEnd));
            const tx = hitPost ? (goalX === 100 ? 99.6 : 0.4) : (goalX === 100 ? 102 : -2);
            const ty = hitPost ? (missSideY < 50 ? 38.2 : 61.8) : missSideY;
            if (gk) gk.targetY = lerp(50, clamp(ty, 41, 59), p);
            this._moveBall(lerp(origin.x, tx, p), lerp(origin.y, ty, p), Math.sin(p * Math.PI) * 3.0, true);
          } else {
            if (!a.effectFired) {
              a.effectFired = true;
              if (hitPost) {
                this.postFlash[defSide] = 1;
                this.banner = { text: '💥 USTUNGA!', sub: ev.player || '', color: '#ffc266', expiresAt: now + 1000, kind: 'shot' };
              }
              this.onEventEffect(ev);
            }
            const p = (t - shootEnd) / (1 - shootEnd);
            if (hitPost) {
              const bx = goalX === 100 ? 99.6 - p * 8 : 0.4 + p * 8;
              const by = (missSideY < 50 ? 38.2 - p * 6 : 61.8 + p * 6);
              this._moveBall(bx, by, (1 - p) * 2, false);
            }
          }
          break;
        }

        case 'save': {
          const { gk, shooter, gkTeam, diveSide, isPenalty, origin, path } = meta;
          const buildupEnd = isPenalty ? 0.25 : 0.48;
          const shootEnd = 0.76;
          if (shooter) {
            shooter.targetX = origin.x;
            shooter.targetY = origin.y;
          }
          const saveX = gkTeam === 0 ? 3.5 : 96.5;
          const saveY = 50 + diveSide * 8;
          if (t < buildupEnd) {
            const sample = this._samplePath(path, t / buildupEnd);
            this._moveBall(sample.x, sample.y, sample.z, false);
          } else if (t < shootEnd) {
            const p = easeOutCubic((t - buildupEnd) / (shootEnd - buildupEnd));
            if (gk) {
              gk.targetX = saveX;
              gk.targetY = lerp(50, saveY, p);
            }
            this._moveBall(lerp(origin.x, saveX, p), lerp(origin.y, saveY, p), Math.sin(p * Math.PI) * 2.5, true);
          } else {
            if (!a.effectFired) {
              a.effectFired = true;
              this.whistleRing = { x: saveX, y: saveY, startedAt: now, duration: 750, color: '#64b5f6' };
              this.banner = {
                text: isPenalty ? '🧤 PENALTI QAYTARILDI!' : '🧤 SEYF!',
                sub: gk ? `${gk.short} (#${gk.number})` : (ev.player || ''),
                color: '#64b5f6',
                expiresAt: now + 1150,
                kind: 'save',
              };
              this.onEventEffect(ev);
            }
            const p = easeOutCubic((t - shootEnd) / (1 - shootEnd));
            const clearX = gkTeam === 0 ? 15 : 85;
            const clearY = clamp(saveY + diveSide * 15, 14, 86);
            this._moveBall(lerp(saveX, clearX, p), lerp(saveY, clearY, p), Math.sin(p * Math.PI) * 2.2, false);
          }
          break;
        }

        case 'goal': {
          const { scorer, gk, netY, isPenalty, origin, path } = meta;
          const passPhase = isPenalty ? 0.20 : 0.48;
          const shootEnd = 0.72;

          if (scorer) {
            if (t < shootEnd) {
              scorer.targetX = origin.x;
              scorer.targetY = origin.y;
            } else {
              // Tantana harakati
              scorer.targetX = lerp(origin.x, origin.x - dir * 10, (t - shootEnd) / (1 - shootEnd));
              scorer.targetY = lerp(origin.y, origin.y < 50 ? 25 : 75, (t - shootEnd) / (1 - shootEnd));
            }
          }

          if (t < passPhase) {
            const sample = this._samplePath(path, t / passPhase);
            this._moveBall(sample.x, sample.y, sample.z, false);
          } else if (t < shootEnd) {
            const p = easeOutCubic((t - passPhase) / (shootEnd - passPhase));
            const netDeepX = goalX === 100 ? 102.3 : -2.3;
            if (gk) {
              gk.targetX = goalX === 100 ? 97 : 3;
              gk.targetY = lerp(50, netY > 50 ? 44 : 56, p * 0.7);
            }
            this._moveBall(lerp(origin.x, netDeepX, p), lerp(origin.y, netY, p), Math.sin(p * Math.PI) * 2.6, true);
          } else {
            if (!a.effectFired) {
              a.effectFired = true;
              this.netRipple[defSide] = 1;
              this.whistleRing = { x: goalX === 100 ? 99 : 1, y: netY, startedAt: now, duration: 1100, color: '#6be58a' };
              const numTxt = scorer?.number ? ` #${scorer.number}` : '';
              this.banner = {
                text: `⚽ GOL!`,
                sub: `${ev.player || scorer?.name || ''}${numTxt}${ev.score ? ` (${ev.score.join(' : ')})` : ''}`,
                color: '#6be58a',
                expiresAt: now + Math.max(1500, a.duration * 0.52),
                kind: 'goal',
              };
              this.onEventEffect(ev);
            }
            const restX = goalX === 100 ? 101.6 : -1.6;
            this._moveBall(restX, netY, 0, false);
          }
          break;
        }

        case 'corner': {
          const { taker, cornerX, cornerY } = meta;
          if (taker) {
            taker.targetX = cornerX;
            taker.targetY = cornerY;
          }
          // Jarima maydonchasida hujumchilar va himoyachilar to'planadi
          const boxX = attSide === 0 ? 88 : 12;
          for (const p of this.teams[attSide].players) {
            if (!p.isGk && p !== taker && (p.role === 'FWD' || p.role === 'MID')) {
              p.targetX = clamp(boxX - dir * ((p.slot % 3) * 3), 8, 92);
              p.targetY = 36 + ((p.slot * 11) % 28);
            }
          }
          for (const p of this.teams[defSide].players) {
            if (!p.isGk && (p.role === 'DEF' || p.role === 'MID')) {
              p.targetX = clamp(boxX + dir * ((p.slot % 2) * 3), 6, 94);
              p.targetY = 34 + ((p.slot * 9) % 32);
            }
          }
          if (t < 0.45) {
            this._moveBall(lerp(a.startBall.x, cornerX, easeOutCubic(t / 0.45)), lerp(a.startBall.y, cornerY, easeOutCubic(t / 0.45)), 0, false);
          } else {
            if (!a.effectFired) {
              a.effectFired = true;
              this.whistleRing = { x: cornerX, y: cornerY, startedAt: now, duration: 700, color: '#f5c542' };
              this.onEventEffect(ev);
            }
            const p = easeInOutQuad((t - 0.45) / 0.55);
            this._moveBall(lerp(cornerX, attSide === 0 ? 89 : 11, p), lerp(cornerY, 50, p), Math.sin(p * Math.PI) * 5.0, true);
          }
          break;
        }

        case 'free_kick': {
          const { taker, isPen, spotX, spotY } = meta;
          if (isPen) {
            // Penalti: hamma jarima maydonchasi tashqarisiga, faqat zarbachi va darvozabon
            const edgeX = attSide === 0 ? 81 : 19;
            for (let s = 0; s < 2; s++) {
              for (const p of this.teams[s].players) {
                if (p.isGk) {
                  p.targetX = s === 0 ? 2.5 : 97.5;
                  p.targetY = 50;
                } else if (p === taker) {
                  p.targetX = spotX - dir * 3;
                  p.targetY = 50;
                } else {
                  p.targetX = edgeX - dir * (2 + (p.slot % 4) * 3);
                  p.targetY = 16 + ((p.slot * 7) % 68);
                }
              }
            }
            if (!a.effectFired && t > 0.25) {
              a.effectFired = true;
              this.banner = { text: '⚠️ PENALTI!', sub: ev.player || '', color: '#ff9800', expiresAt: now + 1100, kind: 'penalty' };
              this.onEventEffect(ev);
            }
          } else {
            // Jarima zarbasi: devor hosil bo'ladi
            if (taker) {
              taker.targetX = spotX - dir * 3;
              taker.targetY = spotY;
            }
            const wallX = clamp(spotX + dir * 9.5, 10, 90);
            const defs = this.teams[defSide].players.filter((p) => !p.isGk).slice(0, 4);
            defs.forEach((d, idx) => {
              d.targetX = wallX;
              d.targetY = clamp(spotY - 4.5 + idx * 3.0, 18, 82);
            });
            if (!a.effectFired && t > 0.45) {
              a.effectFired = true;
              this.whistleRing = { x: spotX, y: spotY, startedAt: now, duration: 750, color: '#f5c542' };
              this.onEventEffect(ev);
            }
          }
          this._moveBall(lerp(a.startBall.x, spotX, easeOutCubic(Math.min(1, t * 2.4))), lerp(a.startBall.y, spotY, easeOutCubic(Math.min(1, t * 2.4))), 0, false);
          break;
        }

        case 'penalty': {
          const { kicker, gk, spotX, isGoal } = meta;
          const penGoalX = attSide === 0 ? 100 : 0;
          for (let s = 0; s < 2; s++) {
            for (const p of this.teams[s].players) {
              if (p.isGk && s === defSide) {
                p.targetX = penGoalX === 100 ? 97.2 : 2.8;
                p.targetY = t > 0.45 ? (isGoal ? 43 : 56) : 50;
              } else if (p === kicker) {
                p.targetX = t < 0.42 ? spotX - dir * lerp(4, 0.8, t / 0.42) : spotX;
                p.targetY = 50;
              } else {
                p.targetX = 50 + (p.slot % 3 - 1) * 4;
                p.targetY = 18 + (p.slot * 6);
              }
            }
          }
          if (t < 0.42) {
            this._moveBall(spotX, 50, 0, false);
          } else {
            const p = easeOutCubic((t - 0.42) / 0.42);
            const destX = isGoal ? (penGoalX === 100 ? 102.2 : -2.2) : (penGoalX === 100 ? 96.8 : 3.2);
            const destY = isGoal ? 57 : 55;
            if (p < 1) {
              this._moveBall(lerp(spotX, destX, p), lerp(50, destY, p), Math.sin(p * Math.PI) * 2.2, true);
            } else if (!a.effectFired) {
              a.effectFired = true;
              if (isGoal) this.netRipple[defSide] = 1;
              this.banner = {
                text: isGoal ? '✅ PENALTI: GOL!' : '🧤 QAYTARILDI!',
                sub: ev.player || '',
                color: isGoal ? '#6be58a' : '#64b5f6',
                expiresAt: now + 1100,
                kind: 'penalty',
              };
              this.onEventEffect(ev);
            }
          }
          break;
        }

        case 'offside': {
          const { player, lineX } = meta;
          if (player) {
            player.targetX = clamp(lineX + dir * 3.5, 10, 90);
            player.targetY = player.baseY;
          }
          if (!a.effectFired && t > 0.25) {
            a.effectFired = true;
            this.banner = { text: '🏳️ OFSAYD!', sub: ev.player || '', color: '#ffe082', expiresAt: now + 1000, kind: 'offside' };
            this.onEventEffect(ev);
          }
          const bx = player ? player.x : lineX;
          const by = player ? player.y : 50;
          this._moveBall(lerp(a.startBall.x, bx, Math.min(1, t * 2)), lerp(a.startBall.y, by, Math.min(1, t * 2)), 0, false);
          break;
        }

        case 'yellow_card':
        case 'red_card': {
          const { player, side, isRed } = meta;
          if (player) {
            if (isRed && t > 0.58) {
              player.targetX = player.x;
              player.targetY = 104;
            } else {
              player.targetX = player.x;
              player.targetY = player.y;
            }
          }
          if (!a.effectFired && t > 0.4) {
            a.effectFired = true;
            this.banner = {
              text: isRed ? '🟥 QIZIL KARTOCHKA!' : '🟨 SARIQ KARTOCHKA',
              sub: ev.player || '',
              color: isRed ? '#ff5b5b' : '#f5c542',
              expiresAt: now + 1150,
              kind: 'card',
            };
            this.onEventEffect(ev);
          }
          if (t >= 0.96 && isRed && player) {
            this.teams[side].players = this.teams[side].players.filter((x) => x.id !== player.id);
          }
          break;
        }

        case 'sub': {
          const { side, outP, inP, anchor } = meta;
          const touchX = clamp(anchor.x, 22, 78);
          if (outP) {
            outP.targetX = touchX - 2;
            outP.targetY = 98;
          }
          this.subSwap = {
            side,
            outName: ev.out || '',
            inName: ev.in || '',
            inNumber: inP.number,
            x: touchX,
            y: 94,
            progress: t,
          };
          if (!a.effectFired && t > 0.5) {
            a.effectFired = true;
            // Maydonda eskisini yangisiga almashtiramiz
            if (outP) {
              this.teams[side].players = this.teams[side].players.filter((x) => x.id !== outP.id);
            }
            if (!this.teams[side].players.some((x) => x.id === inP.id)) {
              this.teams[side].players.push(inP);
            }
            this.banner = {
              text: '🔁 ZAMENA',
              sub: `${shortName(ev.in)} ⬆ · ${shortName(ev.out)} ⬇`,
              color: '#7cc7ff',
              expiresAt: now + 1200,
              kind: 'sub',
            };
            this.onEventEffect(ev);
          }
          if (t >= 0.95) this.subSwap = null;
          break;
        }

        case 'throw_in': {
          const { thrower, mate, sideX, sideY } = meta;
          if (thrower) {
            thrower.targetX = sideX;
            thrower.targetY = sideY;
          }
          if (t < 0.45) {
            this._moveBall(lerp(a.startBall.x, sideX, easeOutCubic(t / 0.45)), lerp(a.startBall.y, sideY, easeOutCubic(t / 0.45)), 0, false);
          } else {
            const p = easeOutCubic((t - 0.45) / 0.55);
            const mx = mate ? mate.x : clamp(sideX + dir * 10, 15, 85);
            const my = mate ? mate.y : 50;
            this._moveBall(lerp(sideX, mx, p), lerp(sideY, my, p), Math.sin(p * Math.PI) * 3.0, false);
          }
          break;
        }

        default:
          break;
      }
    }

    _loop(now) {
      if (this.destroyed) return;
      if (this.hostEl && this.hostEl.isConnected === false) return this.destroy();
      const dtSec = clamp((now - this.lastFrameAt) / 1000, 0.001, 0.06);
      this.lastFrameAt = now;

      this._stepSimulation(now, dtSec);
      this._render(now);

      this.rafId = requestAnimationFrame((ts) => this._loop(ts));
    }

    /* ---------- Chizish (HTML5 Canvas) ---------- */
    _render(now) {
      const ctx = this.ctx;
      if (!ctx) return;
      const W = this.width;
      const H = this.height;
      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      const padX = Math.max(16, Math.round(W * 0.042));
      const padY = Math.max(10, Math.round(H * 0.05));
      const fw = W - padX * 2;
      const fh = H - padY * 2;
      const toPx = (nx, ny) => [padX + (nx / 100) * fw, padY + (ny / 100) * fh];

      // 1. O't qoplamasi (chiziq-chiziq tekstura)
      ctx.fillStyle = '#093418';
      ctx.fillRect(0, 0, W, H);

      const stripes = 12;
      const sw = fw / stripes;
      for (let i = 0; i < stripes; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#12632d' : '#0f5626';
        ctx.fillRect(padX + i * sw, padY, sw + 0.5, fh);
      }

      // 2. Maydon chiziqlari
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.84)';
      ctx.lineWidth = Math.max(1.2, W * 0.0026);
      ctx.strokeRect(padX, padY, fw, fh);

      // Markaziy chiziq va doira
      const [midX, midY] = toPx(50, 50);
      ctx.beginPath();
      ctx.moveTo(midX, padY);
      ctx.lineTo(midX, padY + fh);
      ctx.stroke();

      const centerR = fh * 0.16;
      ctx.beginPath();
      ctx.arc(midX, midY, centerR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(midX, midY, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Ikkala jarima maydonchasi va darvoza maydonchasi
      this._drawBox(ctx, padX, padY, fw, fh, true, this.netRipple[0], this.postFlash[0]);
      this._drawBox(ctx, padX, padY, fw, fh, false, this.netRipple[1], this.postFlash[1]);

      // Burchak yoylari
      const cr = Math.max(5, fh * 0.036);
      const corners = [
        [padX, padY, 0, Math.PI / 2],
        [padX + fw, padY, Math.PI / 2, Math.PI],
        [padX + fw, padY + fh, Math.PI, Math.PI * 1.5],
        [padX, padY + fh, Math.PI * 1.5, Math.PI * 2],
      ];
      for (const [cx, cy, a0, a1] of corners) {
        ctx.beginPath();
        ctx.arc(cx, cy, cr, a0, a1);
        ctx.stroke();
      }

      // 3. Ofsayd chizig'i
      if (this.offsideLine) {
        const [ox] = toPx(this.offsideLine.x, 0);
        ctx.save();
        ctx.strokeStyle = '#ff5b5b';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(ox, padY);
        ctx.lineTo(ox, padY + fh);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Hushtak / to'qnashuv halqasi
      if (this.whistleRing) {
        const wr = this.whistleRing;
        const p = clamp((now - wr.startedAt) / wr.duration, 0, 1);
        const [rx, ry] = toPx(wr.x, wr.y);
        ctx.save();
        ctx.strokeStyle = wr.color || '#f5c542';
        ctx.globalAlpha = 1 - p;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(rx, ry, 8 + p * 26, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 5. To'p izi (trail)
      for (const tr of this.ball.trail) {
        const [tx, ty] = toPx(tr.x, tr.y);
        ctx.save();
        ctx.fillStyle = `rgba(255, 255, 255, ${tr.alpha * 0.28})`;
        ctx.beginPath();
        ctx.arc(tx, ty - tr.z * 2.2, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 6. O'yinchilar (11 + 11)
      const radius = clamp(W * 0.022, 8.5, 13.5);
      for (let side = 0; side < 2; side++) {
        const kit = this.teams[side].kit;
        for (const p of this.teams[side].players) {
          const [px, py] = toPx(p.x, p.y);
          this._drawPlayer(ctx, p, kit, px, py, radius, now);
        }
      }

      // 7. Zamena chet chiziq belgisi
      if (this.subSwap) {
        const [sx, sy] = toPx(this.subSwap.x, this.subSwap.y);
        ctx.save();
        ctx.fillStyle = 'rgba(7, 25, 14, 0.9)';
        ctx.strokeStyle = '#7cc7ff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(sx - 44, sy - 20, 88, 22, 8) : ctx.rect(sx - 44, sy - 20, 88, 22);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.font = '700 10px -apple-system, Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`⬆#${this.subSwap.inNumber} 🔁`, sx, sy - 9);
        ctx.restore();
      }

      // 8. To'p (soya + aylanish effekti)
      const [bx, by] = toPx(this.ball.x, this.ball.y);
      this._drawBall(ctx, bx, by, this.ball.z, this.ball.spin, Math.max(4.6, radius * 0.48));

      // 9. Voqea banneri (GOL!, PENALTI!, OFSAYD!, KARTOCHKA!)
      if (this.banner) {
        this._drawBanner(ctx, W, H, this.banner);
      }

      ctx.restore();
    }

    _drawBox(ctx, padX, padY, fw, fh, isLeft, ripple, postFlash) {
      const boxW = fw * 0.16;
      const boxH = fh * 0.58;
      const boxY = padY + (fh - boxH) / 2;
      const boxX = isLeft ? padX : padX + fw - boxW;
      ctx.strokeRect(boxX, boxY, boxW, boxH);

      const gBoxW = fw * 0.055;
      const gBoxH = fh * 0.28;
      const gBoxY = padY + (fh - gBoxH) / 2;
      const gBoxX = isLeft ? padX : padX + fw - gBoxW;
      ctx.strokeRect(gBoxX, gBoxY, gBoxW, gBoxH);

      // Penalti nuqtasi va yoyi
      const penX = isLeft ? padX + fw * 0.11 : padX + fw * 0.89;
      const penY = padY + fh * 0.5;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(penX, penY, 2.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      const arcR = fh * 0.14;
      if (isLeft) ctx.arc(penX, penY, arcR, -0.65, 0.65);
      else ctx.arc(penX, penY, arcR, Math.PI - 0.65, Math.PI + 0.65);
      ctx.stroke();

      // Darvoza to'ri va ustunlari
      const mouthH = fh * 0.24;
      const mouthY = padY + (fh - mouthH) / 2;
      const netDepth = Math.max(8, padX * 0.72) + ripple * 4.5;
      const gx = isLeft ? padX - netDepth : padX + fw;

      ctx.save();
      ctx.fillStyle = ripple > 0.05 ? `rgba(107, 229, 138, ${0.28 * ripple})` : 'rgba(255, 255, 255, 0.10)';
      ctx.fillRect(gx, mouthY, netDepth, mouthH);

      // To'r kataklari
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 0.8;
      for (let i = 1; i < 4; i++) {
        const x = gx + (netDepth * i) / 4;
        ctx.beginPath();
        ctx.moveTo(x, mouthY);
        ctx.lineTo(x, mouthY + mouthH);
        ctx.stroke();
      }
      for (let j = 1; j < 6; j++) {
        const y = mouthY + (mouthH * j) / 6;
        ctx.beginPath();
        ctx.moveTo(gx, y);
        ctx.lineTo(gx + netDepth, y);
        ctx.stroke();
      }

      // Darvoza ramkasi
      ctx.strokeStyle = postFlash > 0.05 ? '#ff9800' : '#ffffff';
      ctx.lineWidth = postFlash > 0.05 ? 3.0 : 2.0;
      ctx.strokeRect(gx, mouthY, netDepth, mouthH);
      ctx.restore();
    }

    _drawPlayer(ctx, p, kit, px, py, r, now) {
      const fill = p.isGk ? kit.gkPrimary : kit.primary;
      const textCol = p.isGk ? kit.gkText : kit.text;

      ctx.save();
      // Soya
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(px, py + r * 0.92, r * 0.85, r * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();

      // Forma doirasi
      ctx.fillStyle = fill;
      ctx.strokeStyle = kit.trim;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Forma raqami
      ctx.fillStyle = textCol;
      ctx.font = `900 ${Math.round(r * 1.05)}px -apple-system, Segoe UI, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(p.number || ''), px, py + 0.5);

      // Sariq kartochka belgisi
      if (p.yellowCards > 0) {
        ctx.fillStyle = '#facc15';
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 0.8;
        ctx.fillRect(px + r * 0.45, py - r * 1.05, 5, 7);
        ctx.strokeRect(px + r * 0.45, py - r * 1.05, 5, 7);
      }

      // Kartochka ko'tarilish animatsiyasi
      if (p.cardPopup) {
        const age = (now - p.cardPopup.startedAt) / p.cardPopup.duration;
        if (age >= 0 && age <= 1) {
          const lift = Math.sin(Math.min(1, age * 1.4) * Math.PI * 0.5) * 10;
          ctx.fillStyle = p.cardPopup.type === 'red' ? '#ef4444' : '#facc15';
          ctx.strokeStyle = '#000';
          ctx.lineWidth = 1;
          ctx.fillRect(px - 5, py - r - 12 - lift, 10, 14);
          ctx.strokeRect(px - 5, py - r - 12 - lift, 10, 14);
        } else {
          p.cardPopup = null;
        }
      }

      // Qisqa ism ostida (desktop va telefon uchun o'qilishi qulay)
      if (this.width >= 300) {
        ctx.font = `700 ${Math.max(8, Math.round(r * 0.78))}px -apple-system, Segoe UI, sans-serif`;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.fillText(p.short, px + 0.6, py + r + 7.6);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(p.short, px, py + r + 7);
      }
      ctx.restore();
    }

    _drawBall(ctx, bx, by, z, spin, r) {
      ctx.save();
      // Yerda soya (to'p balandlashganda kichrayadi)
      const sScale = clamp(1 - z * 0.08, 0.45, 1);
      ctx.fillStyle = `rgba(0, 0, 0, ${0.42 * sScale})`;
      ctx.beginPath();
      ctx.ellipse(bx, by + r * 0.9, r * 1.05 * sScale, r * 0.45 * sScale, 0, 0, Math.PI * 2);
      ctx.fill();

      const drawY = by - z * 2.5;
      const drawR = r * (1 + z * 0.045);

      ctx.translate(bx, drawY);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, drawR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Aylanish effekti (markaziy bezak chiziqlari)
      ctx.rotate(spin);
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(0, 0, drawR * 0.36, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 3; i++) {
        const ang = (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(ang) * drawR * 0.92, Math.sin(ang) * drawR * 0.92);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawBanner(ctx, W, H, banner) {
      ctx.save();
      const bw = Math.min(W * 0.78, 280);
      const bh = banner.sub ? 46 : 32;
      const bx = (W - bw) / 2;
      const by = H * 0.14;

      ctx.fillStyle = 'rgba(5, 18, 10, 0.88)';
      ctx.strokeStyle = banner.color || '#f5c542';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 12) : ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = banner.color || '#f5c542';
      ctx.font = '900 14px -apple-system, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(banner.text, W / 2, banner.sub ? by + 15 : by + bh / 2);

      if (banner.sub) {
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 11px -apple-system, Segoe UI, sans-serif';
        ctx.fillText(banner.sub, W / 2, by + 33);
      }
      ctx.restore();
    }
  }

  window.PitchCanvas = PitchCanvas;
})();
