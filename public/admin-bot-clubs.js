// Admin: Switch Klub — asosiy profil va bot profillar o'rtasida almashish, bot yaratish, aktiv/noaktiv qilish
Object.assign(SECTIONS, { botClubs: 'Switch Klub' });
Object.assign(SECTION_RENDER, { botClubs: secBotClubs });

const ADM_BOT = { selectedId: null, data: null, catalog: null };

function botSlotsLayout(formation, customSlots) {
  const rows = String(formation || '4-3-3').split('-').map(Number);
  const codes = Array.isArray(customSlots) && customSlots.length === 11
    ? customSlots
    : (typeof positionCodes === 'function' ? positionCodes(formation) : ['GK']);
  const out = [{ role: 'GK', code: codes[0] || 'GK', x: 50, y: 90 }];
  let idx = 1;
  rows.forEach((count, r) => {
    const role = r === 0 ? 'DEF' : r === rows.length - 1 ? 'FWD' : 'MID';
    const y = 70 - (r * (70 - 18)) / Math.max(1, rows.length - 1);
    for (let i = 0; i < count; i++) {
      out.push({ role, code: codes[idx++] || role, x: (100 * (i + 1)) / (count + 1), y });
    }
  });
  return out;
}

async function secBotClubs() {
  if (ADM_BOT.selectedId) {
    return renderBotClubDetail(ADM_BOT.selectedId);
  }
  const [res] = await Promise.all([api('/admin/bot-clubs'), refreshMe()]);
  ADM_BOT.data = res;
  const clubs = res.clubs || [];
  const activeBotId = state.me?.actingAsBot ? state.me.id : '';
  const mainName = state.me?.actorClubName || state.me?.club?.name || state.me?.firstName || 'Asosiy profil';

  adminBody().innerHTML = `
    <p class="muted" style="margin-bottom:10px">Bot profiliga kirib xuddi oddiy user kabi bonus packlar oching va tarkib tuzing. Aktiv botlar Online Matchda doim qidiruvda turadi.</p>

    <h4 style="margin-top:4px">👤 Asosiy profil</h4>
    <div class="row-card" style="margin-bottom:12px;border-color:${!activeBotId ? 'rgba(245,197,66,.5)' : 'var(--line)'}">
      <div style="flex:1;min-width:0">
        <b>👤 ${esc(mainName)}</b>
        <small style="color:${!activeBotId ? '#4ade80' : 'var(--muted)'}">${!activeBotId ? '🟢 Hozir faol profil' : 'Bot profilidan chiqib asosiyga qaytish'}</small>
      </div>
      <div class="row-actions">
        ${activeBotId ? `<button class="btn small" data-admin="botSwitchMain">↩️ Qaytish</button>` : '<span class="muted" style="font-size:12px">Faol</span>'}
      </div>
    </div>

    <div class="toolbar" style="justify-content:space-between;align-items:center">
      <h4 style="margin:0">🤖 Bot profillar (${clubs.length})</h4>
      <button class="btn small" data-admin="botClubNew">+ Yangi bot</button>
    </div>
    <div class="list">
      ${clubs.map((c) => {
        const isCurrent = activeBotId === c.id;
        return `
        <div class="row-card" style="border-color:${isCurrent ? 'rgba(245,197,66,.65)' : 'var(--line)'}">
          <div style="flex:1;min-width:0">
            <b>🤖 ${esc(c.name)} ${isCurrent ? '· 🟢 Kirilgan' : ''}</b>
            <small>${esc(c.formation)} · ${c.starterCount}/11 (${c.benchCount} zax.) · 🪙 ${c.coins} · 🥇 ${c.goldCoins}${c.bonusPacksCount ? ` · 🎁 ${c.bonusPacksCount}` : ''}</small>
            <small style="color:${c.botActive ? '#4ade80' : 'var(--muted)'}">
              ${c.botActive ? '🟢 Aktiv (Online Match qidiruvda)' : (c.ready ? '⚪ Noaktiv' : `⚠️ Kamida ${c.minLineup} ta o‘yinchi + GK kerak`)}
            </small>
          </div>
          <div class="row-actions wrap">
            ${isCurrent
              ? `<button class="icon-btn sm" data-admin="botSwitchMain" title="Asosiyga qaytish">↩️</button>`
              : `<button class="btn small" data-admin="botClubSwitch" data-id="${esc(c.id)}" title="Bot profiliga kirish">🚪 Kirish</button>`}
            <button class="icon-btn sm" data-admin="botClubToggle" data-id="${esc(c.id)}" data-active="${c.botActive ? '0' : '1'}" title="${c.botActive ? 'Noaktiv qilish' : 'Aktiv qilish'}">${c.botActive ? '⏸' : '🟢'}</button>
            <button class="icon-btn sm" data-admin="botClubReward" data-id="${esc(c.id)}" title="Coin / Bonus pack berish">🎁</button>
            <button class="icon-btn sm" data-admin="botClubManage" data-id="${esc(c.id)}" title="Tarkib va sozlash">⚙️</button>
            <button class="icon-btn sm" data-admin="botClubDelete" data-id="${esc(c.id)}" title="O'chirish">🗑️</button>
          </div>
        </div>`;
      }).join('') || '<div class="empty">Hozircha Bot profillar yo‘q. "+ Yangi bot" tugmasini bosing.</div>'}
    </div>`;
}

function botClubCreateSheet() {
  const formations = (ADM_BOT.data?.formations || []).map((f) => f.key);
  if (!formations.length) formations.push('4-3-3', '4-4-2', '4-2-3-1');
  openSheet(`
    <h3>Yangi Bot klub</h3>
    <form class="admin-form" data-admin-form="botClubCreate">
      ${field('name', 'Klub nomi (2–24 belgi)', '')}
      ${select('formation', 'Taktika / Formatsiya', formations, formations[0])}
      <button class="btn full" type="submit">Klub yaratish</button>
    </form>`);
}

async function renderBotClubDetail(id) {
  let detail;
  try {
    detail = await api(`/admin/bot-clubs/${encodeURIComponent(id)}`);
  } catch (err) {
    ADM_BOT.selectedId = null;
    toast(err.message);
    return secBotClubs();
  }

  const c = detail.club;
  const formations = detail.formations || [];
  ADM_BOT.current = detail;
  const fmtObj = formations.find((f) => f.key === c.formation);
  const layout = botSlotsLayout(c.formation, fmtObj?.slots);
  const bySlot = new Map((c.lineup || []).map((item) => [item.slot, item]));

  adminBody().innerHTML = `
    <div class="toolbar" style="justify-content:space-between;gap:8px;flex-wrap:wrap">
      <button class="btn small" data-admin="botClubBack">← Ro'yxat</button>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn small" data-admin="botClubSwitch" data-id="${esc(c.id)}">🚪 Profilga kirish</button>
        <button class="btn small ${c.botActive ? 'danger' : ''}" data-admin="botClubToggle" data-id="${esc(c.id)}" data-active="${c.botActive ? '0' : '1'}">
          ${c.botActive ? '⏸ Noaktiv qilish' : '🟢 Aktiv qilish'}
        </button>
      </div>
    </div>

    <div class="row-card" style="margin-bottom:10px">
      <div>
        <b>🤖 ${esc(c.name)}</b>
        <small>${c.starterCount}/11 asosiy · ${c.benchCount} zaxira · ${c.botActive ? '🟢 Aktiv (qidiruvda)' : '⚪ Noaktiv'}</small>
      </div>
    </div>

    <form class="admin-form inline" data-admin-form="botClubMeta" data-id="${esc(c.id)}">
      ${field('name', 'Klub nomi', c.name)}
      <label class="field"><span>Taktika</span>
        <select name="formation">
          ${formations.map((f) => `<option value="${esc(f.key)}" ${f.key === c.formation ? 'selected' : ''}>${esc(f.name)} (${esc(f.key)})</option>`).join('')}
        </select>
      </label>
      <button class="btn small" type="submit">Saqlash</button>
    </form>

    <div class="toolbar" style="justify-content:space-between;align-items:center;margin:8px 0">
      <h4 style="margin:0">Maydondagi tarkib (${c.starterCount}/11)</h4>
      <button class="btn small" data-admin="botClubAddPick" data-id="${esc(c.id)}">+ O‘yinchi tashlash</button>
    </div>

    <div class="pitch-wrap">
      <div class="pitch">
        <div class="box top"></div>
        <div class="box bottom"></div>
        ${layout.map((s, i) => {
          const item = bySlot.get(i);
          const style = `left:${s.x}%;top:${s.y}%`;
          if (!item) {
            return `<button class="slot-pos" style="${style}" data-admin="botSlotOpen" data-id="${esc(c.id)}" data-slot="${i}">
              <span class="slot-empty">+</span><span class="slot-role">${esc(s.code)}</span></button>`;
          }
          const last = esc(item.player.name.split(' ').slice(-1)[0]);
          const bg = item.penalty >= 10 ? '#b91c1c' : item.penalty >= 5 ? '#d97706' : '#e0533d';
          const oop = item.penalty
            ? `<span class="oop-badge" style="position:absolute;top:-6px;right:-6px;background:${bg};color:#fff;font-size:10px;font-weight:700;border-radius:8px;padding:1px 5px">−${item.penalty}</span>`
            : '';
          const cardHtml = typeof miniCard === 'function' ? miniCard(item.player) : `<b>${last}</b>`;
          return `<button class="slot-pos" style="${style}" data-admin="botSlotOpen" data-id="${esc(c.id)}" data-slot="${i}">
            ${cardHtml}${oop}<span class="slot-role">${last}</span></button>`;
        }).join('')}
      </div>
    </div>

    <h4 style="margin:12px 0 6px">Zaxira (${(c.bench || []).length})</h4>
    <div class="list">
      ${(c.bench || []).map((o) => `
        <div class="row-card">
          <div style="flex:1;min-width:0">
            <b>${esc(o.player.name)}</b>
            <small>${esc(o.player.position)} · Reyting ${o.player.rating}${o.boost ? ` (+${o.boost})` : ''}</small>
          </div>
          <div class="row-actions">
            <button class="icon-btn sm" data-admin="botBenchPlace" data-id="${esc(c.id)}" data-owned="${esc(o.ownedId)}" title="Maydonga qo'yish">⬆️</button>
            <button class="icon-btn sm" data-admin="botPlayerDel" data-id="${esc(c.id)}" data-owned="${esc(o.ownedId)}" title="Klubdan olib tashlash">🗑️</button>
          </div>
        </div>`).join('') || '<div class="empty">Zaxirada o‘yinchi yo‘q</div>'}
    </div>`;
}

async function ensurePlayerCatalog() {
  if (!ADM_BOT.catalog) {
    ADM_BOT.catalog = await api('/admin/players');
  }
  return ADM_BOT.catalog;
}

function renderCatalogPickList(clubId, slot, query = '', bench = []) {
  const q = String(query || '').trim().toLowerCase();
  const c = ADM_BOT.current?.club;
  const usedNames = new Set(
    [...(c?.lineup || []), ...(c?.bench || [])].map((x) => String(x.player?.name || '').trim().replace(/\s+/g, ' ').toLowerCase())
  );
  const items = (ADM_BOT.catalog || [])
    .filter((p) => !q || p.name.toLowerCase().includes(q) || String(p.position || '').toLowerCase().includes(q))
    .slice(0, 60);

  const benchHtml = slot !== null && bench.length
    ? `<h4 style="margin:8px 0 6px">Zaxiradan qo‘yish</h4>
       <div class="list" style="margin-bottom:10px">
         ${bench.map((o) => `
           <div class="row-card">
             <div style="flex:1;min-width:0"><b>${esc(o.player.name)}</b><small>${esc(o.player.position)} · ${o.player.rating}</small></div>
             <button class="btn small" data-admin="botAssignBench" data-id="${esc(clubId)}" data-owned="${esc(o.ownedId)}" data-slot="${slot}">Qo‘yish</button>
           </div>`).join('')}
       </div>`
    : '';

  return `${benchHtml}
    <h4 style="margin:8px 0 6px">Katalogdan yangi o‘yinchi tashlash</h4>
    <div class="list">
      ${items.map((p) => {
        const key = String(p.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
        const dup = usedNames.has(key);
        return `
          <div class="row-card ${dup ? 'off' : ''}">
            <div style="flex:1;min-width:0">
              <b>${esc(p.name)}</b>
              <small>${esc(p.position)} · Reyting ${p.rating}${p.club ? ` · ${esc(p.club)}` : ''}</small>
            </div>
            <button class="btn small" ${dup ? 'disabled' : ''} data-admin="botAddCatalog" data-id="${esc(clubId)}" data-pid="${esc(p.id)}" data-slot="${slot === null ? '' : slot}">
              ${dup ? 'Bor' : '+ Qo‘shish'}
            </button>
          </div>`;
      }).join('') || '<div class="empty">O‘yinchi topilmadi</div>'}
    </div>`;
}

async function openBotPlayerModal(clubId, slot = null) {
  await ensurePlayerCatalog();
  const c = ADM_BOT.current?.club;
  const existing = slot !== null ? (c?.lineup || []).find((x) => x.slot === slot) : null;
  const fmtObj = (ADM_BOT.current?.formations || []).find((f) => f.key === c?.formation);
  const layout = botSlotsLayout(c?.formation, fmtObj?.slots);
  const slotCode = slot !== null ? (layout[slot]?.code || `O‘rin ${slot + 1}`) : '';

  openSheet(`
    <h3>${slot !== null ? `${esc(slotCode)} o‘rni uchun o‘yinchi` : 'Klubga o‘yinchi tashlash'}</h3>
    ${existing ? `
      <div class="row-card" style="margin-bottom:10px">
        <div style="flex:1;min-width:0"><b>Hozirgi: ${esc(existing.player.name)}</b><small>${esc(existing.player.position)} · ${existing.player.rating}</small></div>
        <div class="row-actions">
          <button class="btn small" data-admin="botSlotToBench" data-id="${esc(clubId)}" data-owned="${esc(existing.ownedId)}">Zaxiraga</button>
          <button class="btn small danger" data-admin="botPlayerDel" data-id="${esc(clubId)}" data-owned="${esc(existing.ownedId)}">O‘chirish</button>
        </div>
      </div>` : ''}
    <div class="search">
      <input id="botCatalogSearch" placeholder="Ism yoki pozitsiya (masalan: Messi, RMF, GK)">
    </div>
    <div id="botCatalogResults">${renderCatalogPickList(clubId, slot, '', c?.bench || [])}</div>`);

  const inp = document.getElementById('botCatalogSearch');
  const box = document.getElementById('botCatalogResults');
  if (inp && box) {
    inp.addEventListener('input', () => {
      box.innerHTML = renderCatalogPickList(clubId, slot, inp.value, c?.bench || []);
    });
  }
}

Object.assign(ACTIONS, {
  botClubNew: () => botClubCreateSheet(),
  botClubSwitch: async (el, id) => {
    setActAsBot(id);
    await refreshMe();
    ADM_BOT.selectedId = null;
    toast(`🤖 ${state.me?.club?.name || 'Bot'} profiliga kirildi`);
    go('profile');
  },
  botSwitchMain: async () => {
    setActAsBot('');
    await refreshMe();
    toast('Asosiy profilga qaytildi 👤');
    reload();
  },
  botClubReward: async (el, id) => {
    const c = (ADM_BOT.data?.clubs || []).find((x) => x.id === id);
    const packs = await api('/admin/packs');
    openSheet(`
      <h3>🎁 ${esc(c?.name || 'Bot')} — balans va bonus pack</h3>
      <form class="admin-form" data-admin-form="botRewardBalance" data-id="${esc(id)}" style="margin-bottom:14px">
        <div class="row">
          ${field('coinsDelta', 'Coin (+/−)', 0, 'number')}
          ${field('goldDelta', 'Oltin coin (+/−)', 0, 'number')}
        </div>
        <button class="btn full" type="submit">Balansni qo'llash</button>
      </form>
      ${packs.length ? `
        <form class="admin-form" data-admin-form="botRewardPack" data-id="${esc(id)}">
          <label class="field"><span>Bonus pack</span>
            <select name="packId">
              ${packs.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.category)})</option>`).join('')}
            </select>
          </label>
          ${field('quantity', 'Soni', 1, 'number')}
          <button class="btn full" type="submit">Bonus pack berish</button>
        </form>` : '<div class="muted">Packlar topilmadi</div>'}`);
  },
  botClubManage: (el, id) => { ADM_BOT.selectedId = id; return reload(); },
  botClubBack: () => { ADM_BOT.selectedId = null; return reload(); },
  botClubToggle: async (el, id) => {
    const want = el.dataset.active === '1';
    await api(`/admin/bot-clubs/${encodeURIComponent(id)}`, { method: 'PUT', body: { botActive: want } });
    toast(want ? 'Bot klub aktivlashtirildi (Online Match qidiruvda) 🟢' : 'Bot klub noaktiv qilindi ⏸');
    reload();
  },
  botClubDelete: async (el, id) => {
    if (!(await confirmDialog("Bot klub butunlay o'chirilsinmi?"))) return;
    await api(`/admin/bot-clubs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (ADM_BOT.selectedId === id) ADM_BOT.selectedId = null;
    toast("Bot klub o'chirildi");
    reload();
  },
  botClubAddPick: (el, id) => openBotPlayerModal(id, null),
  botSlotOpen: (el, id) => openBotPlayerModal(id, Number(el.dataset.slot)),
  botAddCatalog: async (el, id) => {
    const slotVal = el.dataset.slot === '' ? null : Number(el.dataset.slot);
    await api(`/admin/bot-clubs/${encodeURIComponent(id)}/players`, {
      method: 'POST',
      body: { playerId: el.dataset.pid, slot: slotVal },
    });
    toast("O'yinchi klubga qo'shildi ✅");
    closeSheet();
    reload();
  },
  botAssignBench: async (el, id) => {
    const c = ADM_BOT.current?.club;
    const slot = Number(el.dataset.slot);
    const ownedId = el.dataset.owned;
    const nextLineup = (c?.lineup || [])
      .filter((x) => x.slot !== slot && x.ownedId !== ownedId)
      .map((x) => ({ ownedId: x.ownedId, slot: x.slot }));
    nextLineup.push({ ownedId, slot });
    await api(`/admin/bot-clubs/${encodeURIComponent(id)}`, { method: 'PUT', body: { lineup: nextLineup } });
    toast('Tarkib yangilandi ✅');
    closeSheet();
    reload();
  },
  botSlotToBench: async (el, id) => {
    const c = ADM_BOT.current?.club;
    const ownedId = el.dataset.owned;
    const nextLineup = (c?.lineup || [])
      .filter((x) => x.ownedId !== ownedId)
      .map((x) => ({ ownedId: x.ownedId, slot: x.slot }));
    await api(`/admin/bot-clubs/${encodeURIComponent(id)}`, { method: 'PUT', body: { lineup: nextLineup } });
    toast('Zaxiraga olindi');
    closeSheet();
    reload();
  },
  botBenchPlace: async (el, id) => {
    const c = ADM_BOT.current?.club;
    const used = new Set((c?.lineup || []).map((x) => x.slot));
    let free = -1;
    for (let s = 0; s < 11; s++) {
      if (!used.has(s)) { free = s; break; }
    }
    if (free === -1) return toast("Avval maydondagi o'rinlardan birini bo'shating");
    const nextLineup = (c?.lineup || []).map((x) => ({ ownedId: x.ownedId, slot: x.slot }));
    nextLineup.push({ ownedId: el.dataset.owned, slot: free });
    await api(`/admin/bot-clubs/${encodeURIComponent(id)}`, { method: 'PUT', body: { lineup: nextLineup } });
    toast("Maydonga qo'yildi ✅");
    reload();
  },
  botPlayerDel: async (el, id) => {
    await api(`/admin/bot-clubs/${encodeURIComponent(id)}/players/${encodeURIComponent(el.dataset.owned)}`, { method: 'DELETE' });
    toast("O'yinchi olib tashlandi");
    closeSheet();
    reload();
  },
});

Object.assign(FORMS, {
  async botClubCreate(form) {
    const f = readForm(form);
    const created = await api('/admin/bot-clubs', { method: 'POST', body: { name: f.name, formation: f.formation } });
    toast('Bot klub yaratildi ✅');
    closeSheet();
    ADM_BOT.selectedId = created.id;
    reload();
  },
  async botClubMeta(form, id) {
    const f = readForm(form);
    await api(`/admin/bot-clubs/${encodeURIComponent(id)}`, { method: 'PUT', body: { name: f.name, formation: f.formation } });
    toast('Saqlandi ✅');
    reload();
  },
  async botRewardBalance(form, id) {
    const f = readForm(form);
    await api(`/admin/users/${encodeURIComponent(id)}/balance`, {
      method: 'PATCH',
      body: { coinsDelta: f.coinsDelta || 0, goldDelta: f.goldDelta || 0, pointsDelta: 0 },
      key: newKey(),
    });
    toast('Balans yangilandi ✅');
    closeSheet();
    reload();
  },
  async botRewardPack(form, id) {
    const f = readForm(form);
    await api(`/admin/packs/${encodeURIComponent(f.packId)}/grant`, {
      method: 'POST',
      body: { userId: id, quantity: Number(f.quantity) || 1 },
      key: newKey(),
    });
    toast('Bonus pack berildi 🎁');
    closeSheet();
    reload();
  },
});
