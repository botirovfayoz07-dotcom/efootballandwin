// Admin: klublar, davlatlar va o'yinchi holatlari (mood).

const MOOD_BONUS = { Great: 2, Good: 1, Normal: 0, Poor: -1, Terrible: -2 };
const MOOD_LIST = ['Great', 'Good', 'Normal', 'Poor', 'Terrible'];
// Bazada eski qiymatlar saqlanadi; adminga spetsifikatsiyadagi nomlar ko'rsatiladi
const MOOD_LABEL = { Great: 'Excellent', Good: 'Good', Normal: 'Normal', Poor: 'Poor', Terrible: 'Bad' };

Object.assign(SECTIONS, { clubs: 'Klublar', countries: 'Davlatlar', moods: "O'yinchi holati" });
Object.assign(SECTION_RENDER, {
  clubs: () => secNameList('clubs'),
  countries: () => secNameList('countries'),
  moods: secMoods,
});

const LIST_META = {
  clubs: { path: 'clubs', title: 'Klub', placeholder: 'Masalan: Real Madrid' },
  countries: { path: 'countries', title: 'Davlat', placeholder: 'Masalan: Ispaniya' },
};

// Ro'yxatdan tanlash (klub yoki davlat). Eski qiymat ro'yxatda bo'lmasa ham ko'rinadi.
function nameSelect(name, label, names, current) {
  const list = [...new Set([...names, ...(current ? [current] : [])])];
  return `<label class="field"><span>${label}</span>
    <select name="${name}">
      <option value="">— tanlang —</option>
      ${list.map((n) => `<option value="${esc(n)}" ${n === current ? 'selected' : ''}>${esc(n)}</option>`).join('')}
    </select></label>`;
}

async function loadNameLists() {
  const [clubs, countries] = await Promise.all([api('/admin/clubs'), api('/admin/countries')]);
  ADMIN.data.clubs = clubs;
  ADMIN.data.countries = countries;
}

// O'yinchi formasi ochilishidan oldin ro'yxatlarni yuklaydi
const _pnNew = ACTIONS.playerNew;
const _pnEdit = ACTIONS.playerEdit;
Object.assign(ACTIONS, {
  playerNew: async (el, id) => {
    await loadNameLists();
    return _pnNew(el, id);
  },
  playerEdit: async (el, id) => {
    await loadNameLists();
    return _pnEdit(el, id);
  },
});

/* ---------- Klublar / davlatlar ---------- */
async function secNameList(kind) {
  const meta = LIST_META[kind];
  const items = await api(`/admin/${meta.path}`);
  ADMIN.data[kind] = items;
  const del = (i) => `<button class="icon-btn sm" data-admin="listDelete" data-kind="${kind}" data-id="${i._id}">🗑️</button>`;
  const rows = kind === 'countries'
    ? items.map((i) => `
      <div class="row-card">
        ${i.flagUrl ? `<img class="flag-thumb" src="${val(i.flagUrl)}" alt="">` : '<span class="flag-thumb none">🏳️</span>'}
        <div style="flex:1;min-width:0"><b>${esc(i.name)}</b><small>${i.flagUrl ? 'Bayroq bor' : 'Bayroq yo\'q'}</small></div>
        <div class="row-actions">
          <button class="icon-btn sm" data-admin="countryFlagEdit" data-id="${i._id}">🖼️</button>
          ${del(i)}
        </div>
      </div>`)
    : items.map((i) => rowCard(i.name, '', del(i)));

  adminBody().innerHTML = `
    ${kind === 'countries' ? '<p class="muted">🖼️ tugmasi orqali davlat bayrog‘ini yuklang. O‘yinchi pack’dan chiqqanda bayroq birinchi bo‘lib ko‘rsatiladi.</p>' : ''}
    <form class="admin-form inline" data-admin-form="listAdd" data-id="${kind}">
      <label class="field"><span>${meta.title} nomi</span><input name="name" placeholder="${meta.placeholder}"></label>
      <button class="btn small" type="submit">Qo'shish</button>
    </form>
    <div class="list">${rows.join('') || '<div class="empty">Ro\'yxat bo\'sh</div>'}</div>`;
}

/* ---------- O'yinchi holati (mood) ---------- */
async function secMoods() {
  const players = await api('/admin/players');
  ADMIN.data.players = players;
  adminBody().innerHTML = `
    <p class="muted">Holat reyting va match statistikalariga ta'sir qiladi: Great +2, Good +1, Normal 0, Poor −1, Terrible −2 (Online Match va Turnir o'yinlarida).</p>
    <form class="search" data-admin-form="moodSearch">
      <input name="q" placeholder="O'yinchi ismi">
      <button class="btn small" type="submit">Qidirish</button>
    </form>
    <div class="list" id="moodList">${moodRows(players)}</div>`;
}

function moodRows(list) {
  return list.map((p) => `
    <div class="row-card">
      <div style="flex:1;min-width:0">
        <b>${esc(p.name)}</b>
        <small>#${p.code} · ${esc(p.position)} · reyting ${p.rating} · kayfiyat bilan ${p.rating + (MOOD_BONUS[p.mood || 'Normal'] || 0)}</small>
      </div>
      <select class="mood-select" data-mood-id="${p.id}">
        ${MOOD_LIST.map((m) => `<option value="${m}" ${m === (p.mood || 'Normal') ? 'selected' : ''}>
          ${MOOD_LABEL[m]} (${MOOD_BONUS[m] > 0 ? '+' : ''}${MOOD_BONUS[m]})</option>`).join('')}
      </select>
    </div>`).join('') || '<div class="empty">O\'yinchi yo\'q</div>';
}

document.addEventListener('change', async (e) => {
  const sel = e.target.closest('[data-mood-id]');
  if (!sel) return;
  try {
    await api(`/admin/players/${sel.dataset.moodId}`, { method: 'PUT', body: { mood: sel.value } });
    const p = ADMIN.data.players?.find((x) => x.id === sel.dataset.moodId);
    if (p) p.mood = sel.value;
    toast(`Holat: ${sel.value} ✅`);
  } catch (err) {
    toast(err.message);
  }
});

/* ---------- Amallar va formalar ---------- */
Object.assign(ACTIONS, {
  countryFlagEdit: (el, id) => {
    const c = (ADMIN.data.countries || []).find((x) => x._id === id);
    if (!c) return;
    openSheet(`
      <h3>${esc(c.name)} · bayroq</h3>
      <form class="admin-form" data-admin-form="countryFlag" data-id="${id}">
        ${imageField('flagUrl', 'Bayroq rasmi', c.flagUrl)}
        <button class="btn full" type="submit">Saqlash</button>
      </form>`);
  },

  listDelete: async (el, id) => {
    const kind = el.dataset.kind;
    if (!(await confirmDialog("O'chirilsinmi?"))) return;
    await api(`/admin/${LIST_META[kind].path}/${id}`, { method: 'DELETE' });
    toast("O'chirildi");
    reload();
  },
});

Object.assign(FORMS, {
  async listAdd(form, kind) {
    const name = readForm(form).name || '';
    await api(`/admin/${LIST_META[kind].path}`, { method: 'POST', body: { name } });
    toast('Qo\'shildi ✅');
    reload();
  },

  async countryFlag(form, id) {
    const flagUrl = readForm(form).flagUrl || '';
    await api(`/admin/countries/${id}`, { method: 'PUT', body: { flagUrl } });
    toast('Bayroq saqlandi ✅');
    closeSheet();
    reload();
  },

  async moodSearch(form) {
    const q = (readForm(form).q || '').toLowerCase();
    const all = ADMIN.data.players || [];
    $('#moodList').innerHTML = moodRows(q ? all.filter((p) => p.name.toLowerCase().includes(q)) : all);
  },
});
