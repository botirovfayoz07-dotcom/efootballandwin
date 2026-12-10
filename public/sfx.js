// Web Audio API yordamida tashqi fayllarsiz engil ovoz effektlari (Pack va Match uchun)
(function () {
  const KEY = 'agy_sfx';
  let ctx = null;

  function enabled() {
    try { return localStorage.getItem(KEY) !== '0'; } catch (_) { return true; }
  }

  function setEnabled(v) {
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (_) {}
    return enabled();
  }

  function toggle() {
    return setEnabled(!enabled());
  }

  function audioCtx() {
    if (!enabled()) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      try { ctx = new AC(); } catch (_) { return null; }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(c, freq, endFreq, dur, type = 'sine', gainVal = 0.08, delay = 0) {
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gainVal, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function play(kind, extra = '') {
    const c = audioCtx();
    if (!c) return;
    try {
      switch (kind) {
        case 'scan':
          tone(c, 580, 660, 0.045, 'sine', 0.035);
          break;
        case 'lock':
          tone(c, 740, 1180, 0.14, 'triangle', 0.09);
          tone(c, 1180, 1480, 0.16, 'sine', 0.07, 0.08);
          break;
        case 'flip':
          if (extra === 'big_time') {
            tone(c, 523.25, 523.25, 0.28, 'triangle', 0.1, 0);
            tone(c, 659.25, 659.25, 0.3, 'triangle', 0.09, 0.05);
            tone(c, 783.99, 783.99, 0.34, 'triangle', 0.1, 0.1);
            tone(c, 1046.5, 1046.5, 0.44, 'sine', 0.1, 0.15);
            tone(c, 1318.5, 1318.5, 0.52, 'sine', 0.09, 0.21);
          } else if (extra === 'legend') {
            tone(c, 440, 440, 0.28, 'triangle', 0.095, 0);
            tone(c, 554.37, 554.37, 0.3, 'triangle', 0.09, 0.05);
            tone(c, 659.25, 659.25, 0.36, 'sine', 0.095, 0.11);
            tone(c, 880, 880, 0.45, 'sine', 0.09, 0.16);
          } else if (extra === 'epic') {
            tone(c, 493.88, 493.88, 0.24, 'triangle', 0.09, 0);
            tone(c, 659.25, 659.25, 0.28, 'sine', 0.09, 0.06);
            tone(c, 987.77, 987.77, 0.4, 'sine', 0.09, 0.12);
          } else if (extra === 'icon') {
            tone(c, 523.25, 523.25, 0.28, 'triangle', 0.09, 0);
            tone(c, 659.25, 659.25, 0.3, 'triangle', 0.08, 0.05);
            tone(c, 783.99, 783.99, 0.34, 'sine', 0.09, 0.1);
            tone(c, 1046.5, 1046.5, 0.42, 'sine', 0.08, 0.15);
          } else if (extra === 'special') {
            tone(c, 587.33, 587.33, 0.22, 'triangle', 0.08, 0);
            tone(c, 880, 880, 0.28, 'sine', 0.08, 0.07);
          } else {
            tone(c, 420, 620, 0.09, 'sine', 0.055);
          }
          break;
        case 'kick':
          tone(c, 130, 48, 0.075, 'sine', 0.08);
          break;
        case 'card':
          tone(c, 820, 620, 0.13, 'square', 0.045);
          break;
        case 'whistle':
          tone(c, 2650, 2780, 0.11, 'sine', 0.045, 0);
          tone(c, 2720, 2580, 0.16, 'sine', 0.045, 0.12);
          break;
        case 'goal':
          tone(c, 392, 392, 0.22, 'triangle', 0.09, 0);
          tone(c, 493.88, 493.88, 0.25, 'triangle', 0.09, 0.08);
          tone(c, 587.33, 587.33, 0.35, 'triangle', 0.1, 0.16);
          tone(c, 783.99, 783.99, 0.5, 'sine', 0.09, 0.24);
          break;
      }
    } catch (_) {}
  }

  window.SFX = {
    enabled,
    setEnabled,
    toggle,
    play,
    icon: () => (enabled() ? '🔊' : '🔇'),
  };
})();
