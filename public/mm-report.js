// MatchReport: O'yin hisoboti (gollar, eng chiroyli gol, MVP, mukofot va yakuniy natija)
(function () {
  function scorerRowHtml(s, names) {
    const styleTxt = typeof formatGoalStyle === 'function' ? formatGoalStyle(s) : '';
    const assistTxt = typeof formatAssistTag === 'function' ? formatAssistTag(s) : '';
    return `<div class="mm-scorer-row${s.isBestGoal ? ' best' : ''}">
      <div class="mm-scorer-top">
        <span>⚽ <b>${s.minute}'</b> · <b>${esc(s.player)}</b> <small class="muted">(${esc(s.teamName || names[s.team] || '')})</small></span>
        ${s.isBestGoal ? '<span class="mm-best-badge">👑 Eng chiroyli gol</span>' : (s.isSuperGoal ? '<span class="mm-super-badge">🔥 Super gol</span>' : '')}
      </div>
      <div class="mm-scorer-sub">${esc(styleTxt)}${assistTxt ? ` · ${assistTxt}` : ''}</div>
    </div>`;
  }

  const MatchReport = {
    render(container, m) {
      if (!container || !m) return;
      const names = m.teamNames && m.teamNames.length === 2 ? m.teamNames : ['Klub 1', 'Klub 2'];

      if (m.status !== 'finished' || !m.result) {
        const goals = (m.events || []).filter((e) => e.type === 'goal');
        const cards = (m.events || []).filter((e) => e.type === 'yellow_card' || e.type === 'red_card');
        const sig = `live|${goals.length}|${cards.length}|${(m.score || []).join(':')}`;
        if (container.dataset.sig === sig) return;
        container.dataset.sig = sig;

        container.innerHTML = `
          <div class="mm-sec-head">
            <span>📝 Match hisoboti</span>
            <span class="muted">Jonli tahlil</span>
          </div>
          <div class="mm-report-live">
            <div class="mm-sub-title">⚽ Hozirgacha urilgan gollar (${goals.length})</div>
            <div class="mm-scorers">
              ${goals.length ? goals.map((g) => scorerRowHtml(g, names)).join('') : '<div class="muted">Hozircha gol urilmadi</div>'}
            </div>
            ${cards.length ? `
              <div class="mm-sub-title" style="margin-top:10px">🟨 Kartochkalar (${cards.length})</div>
              <div class="mm-cards-mini">
                ${cards.map((c) => `<span>${c.type === 'red_card' ? '🟥' : '🟨'} ${c.minute}' <b>${esc(c.player)}</b> <small class="muted">(${esc(c.teamName || names[c.team] || '')})</small></span>`).join('')}
              </div>` : ''}
          </div>`;
        return;
      }

      const sig = `fin|${m.id}|${(m.result.score || []).join(':')}|${m.result.mvp?.id || ''}`;
      if (container.dataset.sig === sig) return;
      container.dataset.sig = sig;

      const r = m.result;
      const winnerText = r.winner === null || r.winner === undefined
        ? '🤝 Durang'
        : `🏆 G‘olib: ${esc(names[r.winner])}`;
      const penText = r.penaltyScore ? ` (pen. ${r.penaltyScore.join(':')})` : '';
      const scorersHtml = (r.scorers || []).length
        ? r.scorers.map((s) => scorerRowHtml(s, names)).join('')
        : '<div class="muted">Gollar urilmadi</div>';

      const mvpHtml = r.mvp
        ? `<div class="mm-mvp-box">
            <div>
              <div style="font-size:11px;color:var(--gold);font-weight:700">⭐ MATCH MVP</div>
              <b>${esc(r.mvp.name)}</b> <small class="muted">(${esc(r.mvp.position || '—')} · ${esc(r.mvp.teamName)})</small>
            </div>
            <div style="text-align:right;font-size:12px">
              <div>Reyting: <b>${r.mvp.rating || '—'}</b></div>
              <small class="muted">${r.mvp.goals ? `⚽ ${r.mvp.goals}` : ''}${r.mvp.assists ? ` 👟 ${r.mvp.assists}` : ''}${r.mvp.saves ? ` 🧤 ${r.mvp.saves}` : ''}</small>
            </div>
          </div>`
        : '';

      const rewardHtml = r.reward && r.winner === m.mySide
        ? `<div class="mm-reward-pill">🎁 Mukofot: ${[
            r.reward.coins ? `${r.reward.coins} coin` : '',
            r.reward.gold ? `${r.reward.gold} gold` : '',
          ].filter(Boolean).join(' + ')}</div>`
        : '';

      const rematchHtml = !m.spectator && !m.tournamentMatch && m.mySide >= 0
        ? `<button type="button" class="mm-btn" id="mmRematchBtn" style="margin-top:6px">🔁 Revanj taklif qilish</button>`
        : '';

      const highlights = (m.events || []).filter((ev) =>
        ['goal', 'penalty', 'red_card', 'yellow_card', 'save', 'halftime', 'fulltime'].includes(ev.type)
      );
      const hlHtml = highlights.length
        ? `<details style="margin-top:10px">
            <summary style="cursor:pointer;font-weight:700;font-size:12px">🎬 Match xronikasi / Muhim lahzalar (${highlights.length})</summary>
            <div class="list" style="margin-top:6px;max-height:220px;overflow:auto">
              ${highlights.map((ev) => {
                const ico = ev.type === 'goal' ? '⚽' : ev.type === 'red_card' ? '🟥' : ev.type === 'yellow_card' ? '🟨' : ev.type === 'save' ? '🧤' : ev.type === 'penalty' ? '🎯' : '⏱';
                const teamLbl = ev.team === 0 || ev.team === 1 ? ` (${esc(names[ev.team] || '')})` : '';
                const text = ev.text || `${ev.player || ''} ${ev.type}`.trim();
                return `<div class="row-card" style="padding:6px 8px;font-size:12px">
                  <span>${ico} <b>${ev.minute || 0}'</b> · ${esc(text)}${teamLbl}</span>
                </div>`;
              }).join('')}
            </div>
          </details>`
        : '';

      container.innerHTML = `
        <div class="mm-sec-head">
          <span>📝 Match hisoboti</span>
          <span class="muted">Yakuniy natija</span>
        </div>
        <div class="mm-summary">
          <div class="mm-winner-box">
            <h3>${winnerText}</h3>
            <div class="muted">${esc(names[0])} ${r.score[0]} : ${r.score[1]} ${esc(names[1])}${penText}</div>
          </div>
          ${rewardHtml}
          ${mvpHtml}
          <div>
            <div class="mm-sub-title">⚽ Gol urgan futbolchilar</div>
            <div class="mm-scorers">${scorersHtml}</div>
          </div>
          ${hlHtml}
          ${rematchHtml}
        </div>`;
    },
  };

  window.MatchReport = MatchReport;
})();
