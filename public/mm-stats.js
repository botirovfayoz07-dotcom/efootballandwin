// MatchStats: Online Match statistikasi komponenti
(function () {
  const STAT_ROWS = [
    ['possession', "To'pga egalik (%)", true],
    ['passAccuracy', 'Uzatmalar aniqligi (%)', true],
    ['shots', 'Zarbalar', false],
    ['shotsOnTarget', 'Aniq zarbalar', false],
    ['corners', "Burchak to'plari", false],
    ['offsides', 'Ofsayd', false],
    ['fouls', 'Follar', false],
    ['yellowCards', 'Sariq kartochkalar', false],
    ['redCards', 'Qizil kartochkalar', false],
    ['saves', 'Darvozabon seyflari', false],
    ['attacks', 'Hujumlar', false],
    ['dangerousAttacks', 'Xavfli hujumlar', false],
  ];

  function buildDom(container, teamNames) {
    const names = Array.isArray(teamNames) && teamNames.length === 2 ? teamNames : ['Klub 1', 'Klub 2'];
    container.innerHTML = `
      <div class="mm-sec-head">
        <span>📊 Match statistikasi</span>
        <span class="mm-sec-teams">
          <b class="mm-t0">${esc(names[0])}</b>
          <span class="muted">vs</span>
          <b class="mm-t1">${esc(names[1])}</b>
        </span>
      </div>
      <div class="mm-stat-list">${STAT_ROWS.map(([k, label]) => `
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

  const MatchStats = {
    render(container, stats, teamNames) {
      if (!container || !stats) return;
      if (!container.querySelector('.mm-stat-list')) buildDom(container, teamNames);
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
        if (s0 && s0.textContent !== t0) s0.textContent = t0;
        if (s1 && s1.textContent !== t1) s1.textContent = t1;
        if (bh) bh.style.width = `${w0}%`;
        if (ba) ba.style.width = `${w1}%`;
      }
    },
  };

  window.MatchStats = MatchStats;
})();
