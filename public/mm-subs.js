// Substitutions: Zamenalar boshqaruvi va amalga oshirilgan almashtirishlar ro'yxati
(function () {
  function subsLogHtml(m) {
    const names = m.teamNames && m.teamNames.length === 2 ? m.teamNames : ['Klub 1', 'Klub 2'];
    const subEvents = (m.events || []).filter((e) => e.type === 'sub');
    if (!subEvents.length) {
      return '<div class="muted" style="font-size:12px">Hozircha almashtirishlar qilinmagan.</div>';
    }
    return `<div class="mm-sub-log">
      ${subEvents.map((ev) => `
        <div class="mm-sub-log-row">
          <span class="mm-ev-min">${ev.minute}'</span>
          <div class="mm-sub-log-body">
            <small class="muted">${esc(ev.teamName || names[ev.team] || 'Klub')}</small>
            <div class="mm-sub-names">
              <span class="mm-sub-in">⬆ ${esc(ev.in || '')}</span>
              <span class="mm-sub-out">⬇ ${esc(ev.out || '')}</span>
            </div>
          </div>
        </div>`).join('')}
    </div>`;
  }

  const Substitutions = {
    render(container, m, uiState, force = false) {
      if (!container || !m) return;
      const subEvents = (m.events || []).filter((e) => e.type === 'sub');
      const mine = m.teams?.[m.mySide];
      const onSig = mine ? mine.onField.map((p) => `${p.id}:${Math.round(p.energy)}:${p.yellowCards}`).join(',') : '';
      const bnSig = mine ? mine.bench.map((p) => p.id).join(',') : '';
      const sig = `${m.status}|${m.spectator ? 1 : 0}|${mine?.subsMade ?? 0}|${subEvents.length}|${uiState.selOut}|${uiState.selIn}|${uiState.subBusy ? 1 : 0}|${onSig}|${bnSig}`;
      if (!force && container.dataset.sig === sig) return;
      container.dataset.sig = sig;

      let controlHtml = '';
      if (!m.spectator && m.teams && m.status === 'live' && mine) {
        const maxSubs = m.settings?.maxSubs ?? 3;
        const subsLeft = Math.max(0, maxSubs - mine.subsMade);
        if (uiState.selOut && !mine.onField.some((p) => p.id === uiState.selOut)) uiState.selOut = '';
        if (uiState.selIn && !mine.bench.some((p) => p.id === uiState.selIn)) uiState.selIn = '';
        const disabled = subsLeft <= 0 || uiState.subBusy;

        controlHtml = `
          <div class="mm-subs-head" style="margin-top:8px">
            <b>Jonli zamena qilish</b>
            <span class="muted">Qolgan: <b>${subsLeft}</b> / ${maxSubs}</span>
          </div>
          ${subsLeft <= 0 ? '<div class="muted" style="margin-bottom:8px">Zamenalar limiti tugagan.</div>' : ''}
          <div class="mm-subs-grid">
            <div>
              <div class="mm-sub-title">1. Maydondan chiqadigan futbolchi</div>
              <div class="mm-plist">
                ${mine.onField.map((p) => `
                  <button class="mm-popt ${uiState.selOut === p.id ? 'sel' : ''}" data-mm-out="${esc(p.id)}" ${subsLeft <= 0 ? 'disabled' : ''}>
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
                  <button class="mm-popt ${uiState.selIn === p.id ? 'sel' : ''}" data-mm-in="${esc(p.id)}" ${subsLeft <= 0 ? 'disabled' : ''}>
                    <div class="mm-popt-top">
                      <span>${esc(p.position)} · ${esc(p.name)}</span>
                      <span>${p.rating}</span>
                    </div>
                    <div class="mm-popt-sub"><span>Zaxira</span><span>100%</span></div>
                  </button>`).join('') || '<div class="muted">Zaxirada futbolchi yo‘q</div>'}
              </div>
            </div>
          </div>
          <button class="mm-btn" id="mmConfirmSub" ${disabled || !uiState.selOut || !uiState.selIn ? 'disabled' : ''}>
            ${uiState.subBusy ? 'Bajarilmoqda…' : '✅ Zamenani tasdiqlash'}
          </button>`;
      }

      container.innerHTML = `
        <div class="mm-sec-head">
          <span>🔁 Zamenalar (${subEvents.length})</span>
          <span class="muted">${m.status === 'live' ? "O'yin davomida" : "Almashtirishlar ro'yxati"}</span>
        </div>
        ${subsLogHtml(m)}
        ${controlHtml}`;
    },
  };

  window.Substitutions = Substitutions;
})();
