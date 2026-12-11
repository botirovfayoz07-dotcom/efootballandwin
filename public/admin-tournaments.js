// Admin: Turnirlar boshqaruvi (yaratish, tahrirlash, ishtirokchilar, matchlar, natijalar, mukofotlar)
Object.assign(SECTION_RENDER, { tournaments: secTournaments });

const ADM_TR = { selectedId: null };

function toLocalInput(d) {
  if (!d) return '';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

async function secTournaments() {
  if (ADM_TR.selectedId) {
    return renderManageTournament(ADM_TR.selectedId);
  }
  const list = await api('/admin/tournaments');
  ADMIN.data.tournaments = list;
  adminBody().innerHTML = `
    <div class="toolbar">
      <button class="btn small" data-admin="trNew">+ Yangi turnir</button>
    </div>
    <div class="list">
      ${list.map((t) => `
        <div class="row-card">
          <div style="flex:1;min-width:0">
            <b>${esc(t.name)}</b>
            <small>${esc(TR_FORMAT_LABEL[t.format] || t.format)} · ${t.participantCount}/${t.maxParticipants} · ${esc(TR_STATUS_LABEL[t.status] || t.status)}</small>
          </div>
          <div class="row-actions">
            <button class="icon-btn sm" data-admin="trManage" data-id="${esc(t.id)}" title="Boshqarish">⚙️</button>
            <button class="icon-btn sm" data-admin="trEdit" data-id="${esc(t.id)}" title="Tahrirlash">✏️</button>
          </div>
        </div>`).join('') || '<div class="empty">Hozircha turnirlar yo‘q</div>'}
    </div>`;
}

function tournamentForm(t = {}) {
  const fc = t.formatConfig || {};
  const ms = t.matchSettings || {};
  const rw = t.rewards || {};
  const isNew = !t.id;

  openSheet(`
    <h3>${isNew ? 'Yangi turnir yaratish' : 'Turnirni tahrirlash'}</h3>
    <form class="admin-form" data-admin-form="tournament" data-id="${esc(t.id || '')}">
      ${field('name', 'Turnir nomi', t.name || '')}
      ${imageField('logoUrl', 'Turnir logotipi / rasmi', t.logoUrl || '')}
      <div class="row">
        <label class="field"><span>Format</span>
          <select name="format" ${!isNew && t.status !== 'upcoming' ? 'disabled' : ''}>
            <option value="playoff" ${(t.format || 'playoff') === 'playoff' ? 'selected' : ''}>Play-off (4/8/16/32)</option>
            <option value="group_playoff" ${t.format === 'group_playoff' ? 'selected' : ''}>Guruh + Play-off</option>
            <option value="league" ${t.format === 'league' ? 'selected' : ''}>Liga</option>
          </select>
        </label>
        ${field('maxParticipants', 'Ishtirokchilar (4–32)', t.maxParticipants ?? 8, 'number')}
      </div>
      ${textArea('description', 'Tavsif', t.description || '')}
      <div class="row">
        ${field('startAt', 'Boshlanish vaqti', toLocalInput(t.startAt), 'datetime-local')}
        ${field('endAt', 'Tugash vaqti', toLocalInput(t.endAt), 'datetime-local')}
      </div>
      <div class="row">
        <label class="field"><span>Holati</span>
          <select name="status">
            <option value="upcoming" ${(t.status || 'upcoming') === 'upcoming' ? 'selected' : ''}>Yaqinda boshlanadi</option>
            <option value="active" ${t.status === 'active' ? 'selected' : ''}>Faol</option>
            <option value="paused" ${t.status === 'paused' ? 'selected' : ''}>Vaqtincha to'xtatilgan</option>
            <option value="finished" ${t.status === 'finished' ? 'selected' : ''}>Yakunlangan</option>
          </select>
        </label>
        ${check('allowSelfJoin', "Foydalanuvchilar o'zi qo'shila olsin", t.id ? t.allowSelfJoin !== false : true)}
      </div>

      <h4>Format sozlamalari</h4>
      <div class="row">
        ${field('groupSize', 'Guruhdagi klublar (2–8)', fc.groupSize ?? 4, 'number')}
        ${field('advancePerGroup', 'Guruhdan chiqish soni', fc.advancePerGroup ?? 2, 'number')}
        <label class="field"><span>Liga davralari</span>
          <select name="leagueRounds">
            <option value="1" ${(fc.leagueRounds ?? 1) === 1 ? 'selected' : ''}>1 davrali</option>
            <option value="2" ${fc.leagueRounds === 2 ? 'selected' : ''}>2 davrali</option>
          </select>
        </label>
      </div>

      <h4>Match sozlamalari</h4>
      <div class="row">
        ${field('durationMinutes', 'Match davomiyligi (daq, 1–15)', ms.durationMinutes ?? 3, 'number')}
        ${field('maxSubs', 'Zamena soni (0–11)', ms.maxSubs ?? 3, 'number')}
      </div>
      ${field('roundDeadlineHours', 'Tur dedlayni (soat, 0 = cheksiz — tugasa avto-simulyatsiya)', t.roundDeadlineHours ?? 0, 'number')}
      ${check('allowExtraTime', "Qo'shimcha vaqt (Extra Time)", ms.allowExtraTime !== false)}
      ${check('allowPenalties', 'Penalti seriyasi', ms.allowPenalties !== false)}
      ${check('allowDrawLeague', 'Ligada durangga ruxsat', ms.allowDrawLeague !== false)}
      ${check('allowDrawGroup', 'Guruh bosqichida durangga ruxsat', ms.allowDrawGroup !== false)}
      ${check('playoffExtraTime', "Play-offda durang bo'lsa qo'shimcha vaqt", ms.playoffExtraTime !== false)}
      ${check('playoffPenalties', "Qo'shimcha vaqtdan keyin penalti", ms.playoffPenalties !== false)}

      <h4>Mukofotlar</h4>
      <div class="row">
        ${field('rw1Coins', '1-o‘rin coin', rw.first?.coins ?? 0, 'number')}
        ${field('rw1Gold', '1-o‘rin gold', rw.first?.gold ?? 0, 'number')}
        ${field('rw1Label', '1-o‘rin matn', rw.first?.label || '')}
      </div>
      <div class="row">
        ${field('rw2Coins', '2-o‘rin coin', rw.second?.coins ?? 0, 'number')}
        ${field('rw2Gold', '2-o‘rin gold', rw.second?.gold ?? 0, 'number')}
        ${field('rw2Label', '2-o‘rin matn', rw.second?.label || '')}
      </div>
      <div class="row">
        ${field('rw3Coins', '3-o‘rin coin', rw.third?.coins ?? 0, 'number')}
        ${field('rw3Gold', '3-o‘rin gold', rw.third?.gold ?? 0, 'number')}
        ${field('rw3Label', '3-o‘rin matn', rw.third?.label || '')}
      </div>
      ${field('rwDesc', 'Mukofot tavsifi', rw.description || '')}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
}

async function renderManageTournament(id) {
  let detail;
  let users;
  try {
    [detail, users] = await Promise.all([
      api('/tournaments/' + encodeURIComponent(id) + '?admin=1'),
      api('/admin/users?includeBots=1'),
    ]);
  } catch (err) {
    ADM_TR.selectedId = null;
    toast(err.message);
    return secTournaments();
  }

  const t = detail.tournament;
  const parts = detail.participants || [];
  const matches = detail.matches || [];
  const partSet = new Set(parts.map((p) => p.userId));
  const availUsers = users.filter((u) => !partSet.has(u.id));

  adminBody().innerHTML = `
    <div class="toolbar" style="justify-content:space-between">
      <button class="btn small" data-admin="trBack">← Ro'yxat</button>
      <button class="btn small" data-admin="trEditObj" data-id="${esc(t.id)}">✏️ Tahrirlash</button>
    </div>

    <div class="row-card">
      <div>
        <b>${esc(t.name)}</b>
        <small>${esc(TR_FORMAT_LABEL[t.format] || t.format)} · ${parts.length}/${t.maxParticipants} klub · ${esc(TR_STATUS_LABEL[t.status] || t.status)}</small>
        ${t.winner ? `<small>👑 Chempion: <b>${esc(t.winner.clubName)}</b></small>` : ''}
      </div>
    </div>

    <div class="row" style="margin:8px 0;flex-wrap:wrap;gap:6px">
      ${t.status === 'upcoming' ? `<button class="btn small" data-admin="trStart" data-id="${esc(t.id)}">▶ Turnirni boshlash</button>` : ''}
      ${t.status === 'active' ? `<button class="btn small" data-admin="trPause" data-id="${esc(t.id)}">⏸ To'xtatish</button>` : ''}
      ${t.status === 'paused' ? `<button class="btn small" data-admin="trResume" data-id="${esc(t.id)}">▶ Davom ettirish</button>` : ''}
      ${t.status === 'active' || t.status === 'paused' ? `<button class="btn small danger" data-admin="trFinish" data-id="${esc(t.id)}">🏁 Yakunlash</button>` : ''}
      <button class="btn small danger" data-admin="trDelete" data-id="${esc(t.id)}">🗑️ O'chirish</button>
    </div>

    <h4>Ishtirokchilar (${parts.length}/${t.maxParticipants})</h4>
    ${t.status === 'upcoming' && availUsers.length ? `
      <form class="admin-form inline" data-admin-form="trAddPart" data-id="${esc(t.id)}">
        <label class="field"><span>Foydalanuvchi qo'shish</span>
          <select name="userId">
            ${availUsers.map((u) => `<option value="${esc(u.id)}">${u.isBot ? `🤖 Bot: ${esc(u.clubName || u.firstName)}` : `${esc(u.firstName)} ${u.username ? '@' + esc(u.username) : ''}`}</option>`).join('')}
          </select>
        </label>
        <button class="btn small" type="submit">+ Qo'shish</button>
      </form>` : ''}
    <div class="list">
      ${parts.map((p, i) => `
        <div class="row-card">
          <div><b>${i + 1}. ${esc(p.clubName)}</b><small>${p.username ? '@' + esc(p.username) : esc(p.firstName)} · ${p.stats.wins}G ${p.stats.draws}D ${p.stats.losses}M · ${p.stats.points} ball</small></div>
          ${t.status === 'upcoming' ? `<button class="icon-btn sm" data-admin="trRemovePart" data-id="${esc(t.id)}" data-uid="${esc(p.userId)}" title="Chiqarish">✖</button>` : ''}
        </div>`).join('') || '<div class="empty">Ishtirokchilar yo‘q</div>'}
    </div>

    <h4>Turlar va Matchlar (${matches.length})</h4>
    ${(() => {
      if (!matches.length) return '<div class="empty">Matchlar turnir boshlanganda yaratiladi</div>';
      const stageOrder = { group: 1, league: 2, playoff: 3 };
      const groups = new Map();
      for (const m of matches) {
        const k = `${m.stage}:${m.round}`;
        if (!groups.has(k)) groups.set(k, { stage: m.stage, round: m.round, rows: [] });
        groups.get(k).rows.push(m);
      }
      const ordered = [...groups.values()].sort((a, b) => (stageOrder[a.stage] || 9) - (stageOrder[b.stage] || 9) || a.round - b.round);
      const openSet = new Set(Array.isArray(t.openRounds) ? t.openRounds : []);
      return ordered.map((g) => {
        const key = `${g.stage}:${g.round}`;
        const started = !t.roundControl || openSet.has(key);
        const prevStarted = g.round === 1 || !t.roundControl || openSet.has(`${g.stage}:${g.round - 1}`);
        const prevGroup = g.round > 1 ? groups.get(`${g.stage}:${g.round - 1}`) : null;
        const prevUnfinished = prevGroup ? prevGroup.rows.filter((x) => x.status !== 'finished').length : 0;
        const finCount = g.rows.filter((x) => x.status === 'finished').length;
        const dlAt = t.roundDeadlines && t.roundDeadlines[key];
        const rTitle = g.stage === 'playoff'
          ? (g.rows[0]?.roundLabel || `${g.round}-bosqich`)
          : g.stage === 'group'
            ? `Guruh · ${g.round}-tur`
            : `${g.round}-tur`;
        return `
          <div class="row-card" style="flex-direction:column;align-items:stretch;gap:8px;margin-bottom:10px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <div>
                <b>${esc(rTitle)}</b>
                <small class="muted" style="margin-left:6px">${finCount}/${g.rows.length} tugagan${dlAt ? ` · ⏰ ${fmtDate(dlAt)}` : ''}</small>
              </div>
              ${started
                ? `<span class="tr-pill active">✓ Start berilgan</span>`
                : t.status === 'active'
                  ? `<button class="btn small" data-admin="trStartRound" data-id="${esc(t.id)}" data-stage="${esc(g.stage)}" data-round="${g.round}" data-label="${esc(rTitle)}" data-prev-unfin="${prevUnfinished}" data-dl-hrs="${Number(t.roundDeadlineHours) || 0}" ${!prevStarted ? 'disabled title="Avval oldingi turga start bering"' : ''}>▶ Start berish</button>`
                  : `<small class="muted">🔒 Kutilmoqda</small>`}
            </div>
            <div class="list" style="margin:0">
              ${g.rows.map((m) => `
                <div class="row-card" style="margin:0">
                  <div style="flex:1;min-width:0">
                    <b>${esc(m.homeName)} ${m.status === 'finished' ? m.score.join(' : ') : m.status === 'live' ? `🔴 ${m.score.join(' : ')}` : 'vs'} ${esc(m.awayName)}</b>
                    <small>${esc(m.roundLabel)} · ${esc(m.status)}${m.scheduledAt ? ` · ${fmtDate(m.scheduledAt)}` : ''}</small>
                  </div>
                  <div class="row-actions">
                    ${m.status !== 'finished' ? `<button class="icon-btn sm" data-admin="trReschedule" data-id="${esc(t.id)}" data-mid="${esc(m.id)}" title="Qayta belgilash">📅</button>` : ''}
                    ${m.status !== 'finished' && m.homeUser && m.awayUser ? `<button class="icon-btn sm" data-admin="trSimulate" data-id="${esc(t.id)}" data-mid="${esc(m.id)}" title="Simulyatsiya">⚡</button>` : ''}
                  </div>
                </div>`).join('')}
            </div>
          </div>`;
      }).join('');
    })()}
  `;
}

Object.assign(ACTIONS, {
  trNew: () => tournamentForm(),
  trEdit: (el, id) => tournamentForm((ADMIN.data.tournaments || []).find((x) => x.id === id) || {}),
  trEditObj: async (el, id) => {
    const list = await api('/admin/tournaments');
    tournamentForm(list.find((x) => x.id === id) || {});
  },
  trManage: (el, id) => { ADM_TR.selectedId = id; return reload(); },
  trBack: () => { ADM_TR.selectedId = null; return reload(); },
  trRemovePart: async (el, id) => {
    await api(`/admin/tournaments/${id}/participants/${el.dataset.uid}`, { method: 'DELETE' });
    toast('Olib tashlandi');
    reload();
  },
  trStart: async (el, id) => {
    if (!(await confirmDialog('Turnir boshlansinmi? Jadval va turlar tuziladi, so‘ng turlarga tartib bilan start berasiz.'))) return;
    await api(`/admin/tournaments/${id}/start`, { method: 'POST' });
    toast('Turnir boshlandi! Endi 1-turga start bering ✅');
    reload();
  },
  trStartRound: async (el, id) => {
    const { stage, round, label, prevUnfin, dlHrs } = el.dataset;
    const warnHtml = Number(prevUnfin) > 0
      ? `<p style="color:#f59e0b;font-size:12px">⚠️ Oldingi turda hali <b>${Number(prevUnfin)}</b> ta tugamagan match bor.</p>`
      : `<p class="muted" style="font-size:12px">Ishtirokchilarga Telegramdan xabar boradi va bu tur matchlari ochiladi.</p>`;
    openSheet(`
      <h3>▶ ${esc(label)} ga start berish</h3>
      ${warnHtml}
      <form class="admin-form" data-admin-form="trStartRoundForm" data-id="${esc(id)}">
        <input type="hidden" name="stage" value="${esc(stage)}">
        <input type="hidden" name="round" value="${esc(round)}">
        <input type="hidden" name="label" value="${esc(label)}">
        ${field('deadlineHours', 'Dedlayn (soat, 0 = cheksiz; tugasa avto-simulyatsiya)', Number(dlHrs) || 0, 'number')}
        <button class="btn full" type="submit">▶ Start berish</button>
      </form>`);
  },
  trPause: async (el, id) => {
    await api(`/admin/tournaments/${id}/pause`, { method: 'POST' });
    toast("Turnir vaqtincha to'xtatildi");
    reload();
  },
  trResume: async (el, id) => {
    await api(`/admin/tournaments/${id}/resume`, { method: 'POST' });
    toast('Turnir davom ettirildi ✅');
    reload();
  },
  trFinish: async (el, id) => {
    if (!(await confirmDialog('Turnir muddatidan oldin yakunlansinmi? Mukofotlar beriladi.'))) return;
    await api(`/admin/tournaments/${id}/finish`, { method: 'POST' });
    toast('Turnir yakunlandi 🏆');
    reload();
  },
  trDelete: async (el, id) => {
    if (!(await confirmDialog("Turnir butunlay o'chirilsinmi?"))) return;
    await api(`/admin/tournaments/${id}`, { method: 'DELETE' });
    ADM_TR.selectedId = null;
    toast("O'chirildi");
    reload();
  },
  trSimulate: async (el, id) => {
    if (!(await confirmDialog('Bu match serverda simulyatsiya qilinsinmi?'))) return;
    await api(`/admin/tournaments/${id}/matches/${el.dataset.mid}/simulate`, { method: 'POST' });
    toast('Match yakunlandi ✅');
    reload();
  },
  trReschedule: (el, id) => {
    const mid = el.dataset.mid;
    openSheet(`
      <h3>Matchni qayta belgilash</h3>
      <form class="admin-form" data-admin-form="trResched" data-id="${esc(id)}">
        <input type="hidden" name="matchId" value="${esc(mid)}">
        ${field('scheduledAt', 'Yangi vaqt', '', 'datetime-local')}
        ${check('reset', "Agar 'live' bo'lib qolgan bo'lsa qayta 'scheduled' qilish", false)}
        <button class="btn full" type="submit">Saqlash</button>
      </form>`);
  },
});

Object.assign(FORMS, {
  async tournament(form, id) {
    const f = readForm(form);
    const flag = (n) => !!form.querySelector(`[name=${n}]`)?.checked;
    const body = {
      name: f.name,
      logoUrl: f.logoUrl,
      format: f.format,
      maxParticipants: f.maxParticipants,
      description: f.description,
      startAt: f.startAt || '',
      endAt: f.endAt || '',
      status: f.status,
      allowSelfJoin: flag('allowSelfJoin'),
      roundDeadlineHours: Math.max(0, Math.floor(Number(f.roundDeadlineHours) || 0)),
      formatConfig: {
        groupSize: f.groupSize,
        advancePerGroup: f.advancePerGroup,
        leagueRounds: Number(f.leagueRounds) || 1,
      },
      matchSettings: {
        durationMinutes: f.durationMinutes,
        maxSubs: f.maxSubs,
        allowExtraTime: flag('allowExtraTime'),
        allowPenalties: flag('allowPenalties'),
        allowDrawLeague: flag('allowDrawLeague'),
        allowDrawGroup: flag('allowDrawGroup'),
        playoffExtraTime: flag('playoffExtraTime'),
        playoffPenalties: flag('playoffPenalties'),
      },
      rewards: {
        first: { coins: f.rw1Coins || 0, gold: f.rw1Gold || 0, label: f.rw1Label || '' },
        second: { coins: f.rw2Coins || 0, gold: f.rw2Gold || 0, label: f.rw2Label || '' },
        third: { coins: f.rw3Coins || 0, gold: f.rw3Gold || 0, label: f.rw3Label || '' },
        description: f.rwDesc || '',
      },
    };
    if (id) await api(`/admin/tournaments/${id}`, { method: 'PUT', body });
    else await api('/admin/tournaments', { method: 'POST', body });
    toast('Turnir saqlandi ✅');
    closeSheet();
    reload();
  },

  async trAddPart(form, id) {
    const f = readForm(form);
    await api(`/admin/tournaments/${id}/participants`, { method: 'POST', body: { userId: f.userId } });
    toast("Ishtirokchi qo'shildi ✅");
    reload();
  },

  async trResched(form, id) {
    const f = readForm(form);
    const reset = !!form.querySelector('[name=reset]')?.checked;
    await api(`/admin/tournaments/${id}/matches/${f.matchId}/reschedule`, {
      method: 'POST',
      body: { scheduledAt: f.scheduledAt || null, reset },
    });
    toast('Match yangilandi ✅');
    closeSheet();
    reload();
  },

  async trStartRoundForm(form, id) {
    const f = readForm(form);
    await api(`/admin/tournaments/${id}/rounds/start`, {
      method: 'POST',
      body: {
        stage: f.stage,
        round: Number(f.round),
        deadlineHours: Math.max(0, Number(f.deadlineHours) || 0),
      },
    });
    toast(`${f.label || 'Tur'} boshlandi ✅`);
    closeSheet();
    reload();
  },
});
