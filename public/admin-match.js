// Admin: taktikalar, o'yin uslublari, murabbiylar, matchlar, o'yinchi moslik bonusi, rasm yuklash.

Object.assign(SECTIONS, { formations: 'Taktikalar', styles: 'Uslublar', managers: 'Murabbiylar', matches: 'Matchlar' });
Object.assign(SECTION_RENDER, { formations: secFormations, styles: secStyles, managers: secManagers, matches: secMatches });

/* ---------- Yordamchilar ---------- */
function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(new Error("Faylni o'qib bo'lmadi"));
    fr.readAsDataURL(file);
  });
}

// Rasm maydoni: fayl tanlanadi, qiymat yashirin inputga data URL bo'lib yoziladi
function imageField(name, label, value = '') {
  return `<div class="field"><span>${label}</span>
    <input type="hidden" name="${name}" value="${val(value)}">
    <input type="file" accept="image/*" class="file-input" data-img-file="${name}">
    ${value ? `<img class="img-preview" src="${val(value)}" alt="">` : ''}
  </div>`;
}

document.addEventListener('change', async (e) => {
  const input = e.target.closest('[data-img-file]');
  if (!input || !input.files[0]) return;
  const file = input.files[0];
  if (!/^image\//.test(file.type)) return toast('Faqat rasm yuboring');
  if (file.size > 1.5 * 1024 * 1024) return toast("Rasm 1.5 MB dan kichik bo'lsin");
  try {
    const url = await readFileAsDataUrl(file);
    const wrap = input.parentElement;
    wrap.querySelector(`input[name="${input.dataset.imgFile}"]`).value = url;
    let img = wrap.querySelector('.img-preview');
    if (!img) {
      img = document.createElement('img');
      img.className = 'img-preview';
      wrap.appendChild(img);
    }
    img.src = url;
  } catch (err) {
    toast(err.message);
  }
});

function rowCard(title, sub, actions, off = false) {
  return `<div class="row-card ${off ? 'off' : ''}">
    <div style="flex:1;min-width:0"><b>${esc(title)}</b><small>${sub}</small></div>
    <div class="row-actions">${actions}</div>
  </div>`;
}

// O'yinchi formasidagi moslik bonuslari (admin.js playerForm ichiga qo'shiladi)
function compatFields(p) {
  const styles = ADMIN.data.gameStyles || [];
  if (!styles.length) return '<small class="muted">O\'yin uslublari yuklanmagan</small>';
  const cur = new Map((p.compat || []).map((c) => [c.styleId, c.bonus]));
  return `<div class="section-sub">O'yin uslubi moslik bonuslari</div>
    <div class="row">${styles.map((s) => `
      <label class="field"><span>${esc(s.name)}</span>
        <input name="cb_${s.id}" type="number" value="${cur.get(s.id) ?? 0}"></label>`).join('')}
    </div>`;
}

async function loadStyles() {
  const list = await api('/admin/game-styles');
  ADMIN.data.gameStyles = list.map((s) => ({ id: String(s._id), name: s.name }));
  return ADMIN.data.gameStyles;
}

// O'yinchi formasi uslublarni oldindan yuklaydi
const _playerNew = ACTIONS.playerNew;
const _playerEdit = ACTIONS.playerEdit;
Object.assign(ACTIONS, {
  playerNew: async (el, id) => {
    await loadStyles();
    return _playerNew(el, id);
  },
  playerEdit: async (el, id) => {
    await loadStyles();
    return _playerEdit(el, id);
  },
});

/* ---------- Taktikalar ---------- */
async function secFormations() {
  const list = await api('/admin/formations');
  ADMIN.data.formations = list;
  adminBody().innerHTML = `
    <div class="toolbar"><button class="btn small" data-admin="formationNew">+ Yangi taktika</button></div>
    <div class="list">${list.map((f) => rowCard(
      `${f.name} (${f.key})`,
      `${f.points} ball`,
      `<button class="icon-btn sm" data-admin="formationEdit" data-id="${f._id}">✏️</button>
       <button class="icon-btn sm" data-admin="formationDelete" data-id="${f._id}">🗑️</button>`,
      !f.isActive)).join('') || '<div class="empty">Taktika yo\'q</div>'}</div>`;
}

function formationForm(f = {}) {
  openSheet(`
    <h3>${f._id ? 'Taktikani tahrirlash' : 'Yangi taktika'}</h3>
    <form class="admin-form" data-admin-form="formation" data-id="${f._id || ''}">
      ${field('key', 'Sxema (masalan 4-3-3)', f.key)}
      ${field('name', 'Nomi', f.name)}
      ${field('points', 'Ball', f.points ?? 0, 'number')}
      ${imageField('imageUrl', 'Rasm', f.imageUrl)}
      ${check('isActive', 'Faol', f._id ? f.isActive : true)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
}

/* ---------- O'yin uslublari ---------- */
async function secStyles() {
  const list = await api('/admin/game-styles');
  ADMIN.data.styles = list;
  adminBody().innerHTML = `
    <div class="toolbar"><button class="btn small" data-admin="styleNew">+ Yangi uslub</button></div>
    <div class="list">${list.map((s) => rowCard(
      s.name,
      `${esc(s.description || '')} · kuch +${s.rating}`,
      `<button class="icon-btn sm" data-admin="styleEdit" data-id="${s._id}">✏️</button>
       <button class="icon-btn sm" data-admin="styleDelete" data-id="${s._id}">🗑️</button>`,
      !s.isActive)).join('') || '<div class="empty">Uslub yo\'q</div>'}</div>`;
}

function styleForm(s = {}) {
  openSheet(`
    <h3>${s._id ? 'Uslubni tahrirlash' : 'Yangi o\'yin uslubi'}</h3>
    <form class="admin-form" data-admin-form="style" data-id="${s._id || ''}">
      ${field('code', 'Kod (masalan possession)', s.code)}
      ${field('name', 'Nomi', s.name)}
      ${textArea('description', 'Tavsif', s.description)}
      ${field('rating', 'Kuch ballari', s.rating ?? 0, 'number')}
      ${imageField('imageUrl', 'Rasm', s.imageUrl)}
      ${check('isActive', 'Faol', s._id ? s.isActive : true)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
}

/* ---------- Murabbiylar ---------- */
async function secManagers() {
  const [list, styles] = await Promise.all([api('/admin/managers'), api('/admin/game-styles')]);
  ADMIN.data.managers = list;
  ADMIN.data.styles = styles;
  adminBody().innerHTML = `
    <div class="toolbar"><button class="btn small" data-admin="managerNew">+ Yangi murabbiy</button></div>
    <div class="list">${list.map((m) => rowCard(
      m.name,
      `reyting ${m.rating} · kuch ${m.power} · maxsus ${m.specialBonus}`,
      `<button class="icon-btn sm" data-admin="managerEdit" data-id="${m._id}">✏️</button>
       <button class="icon-btn sm" data-admin="managerDelete" data-id="${m._id}">🗑️</button>`,
      !m.isActive)).join('') || '<div class="empty">Murabbiy yo\'q</div>'}</div>`;
}

function managerForm(m = {}) {
  const styles = ADMIN.data.styles || [];
  const bonus = new Map((m.styleBonuses || []).map((b) => [b.styleId, b.bonus]));
  openSheet(`
    <h3>${m._id ? 'Murabbiyni tahrirlash' : 'Yangi murabbiy'}</h3>
    <form class="admin-form" data-admin-form="manager" data-id="${m._id || ''}">
      ${field('name', 'Ismi', m.name)}
      <div class="row">
        ${field('rating', 'Reyting', m.rating ?? 0, 'number')}
        ${field('power', 'Umumiy kuch', m.power ?? 0, 'number')}
        ${field('specialBonus', 'Maxsus bonus', m.specialBonus ?? 0, 'number')}
      </div>
      ${imageField('imageUrl', 'Rasm', m.imageUrl)}
      <div class="section-sub">Har bir o'yin uslubi uchun bonus</div>
      <div class="row">${styles.map((s) => `
        <label class="field"><span>${esc(s.name)}</span>
          <input name="sb_${s._id}" type="number" value="${bonus.get(String(s._id)) ?? 0}"></label>`).join('')}
      </div>
      ${check('isActive', 'Faol', m._id ? m.isActive : true)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
}

/* ---------- Matchlar ---------- */
async function secMatches() {
  const [stats, list] = await Promise.all([api('/admin/matches/stats'), api('/admin/matches')]);
  ADMIN.data.matches = list;
  adminBody().innerHTML = `
    <div class="match-stats">
      <div><b>${stats.total}</b><span>Jami</span></div>
      <div><b>${stats.decisive}</b><span>G'olibli</span></div>
      <div><b>${stats.draws}</b><span>Durang</span></div>
      <div><b>${list.length}</b><span>Ko'rsatilgan</span></div>
    </div>
    <form class="search" data-admin-form="matchSearch">
      <input name="q" placeholder="Foydalanuvchi @username bo'yicha">
      <button class="btn small" type="submit">Qidirish</button>
    </form>
    <div class="list" id="matchList">${matchRows(list)}</div>`;
}

function matchRows(list) {
  return list.map((m) => {
    const [a, b] = m.sides;
    const who = (s) => esc(s.username ? '@' + s.username : s.firstName);
    const verdict = m.outcome === 'draw' ? 'Durang' : (m.sides.find((s) => s.result === 'win')?.clubName || '');
    return rowCard(
      `${a.clubName} ${a.breakdown.total} : ${b.breakdown.total} ${b.clubName}`,
      `${who(a)} vs ${who(b)} · ${verdict} · ${new Date(m.playedAt).toLocaleString('uz-UZ')}`,
      `<button class="icon-btn sm" data-admin="matchView" data-id="${m._id}">👁️</button>`
    );
  }).join('') || '<div class="empty">Match yo\'q</div>';
}

async function matchDetailSheet(id) {
  const m = await api(`/admin/matches/${id}`);
  const side = (s) => `
    <div class="side ${s.result}">
      <div class="side-head"><b>${esc(s.clubName)}</b><small>${esc(s.username ? '@' + s.username : s.firstName)}</small></div>
      <div class="side-meta">${esc(s.formation.key)} · ${esc(s.gameStyle?.name || '—')} · ${esc(s.manager?.name || '—')}</div>
      <table class="bd">
        <tr><td>Formatsiya</td><td>${s.breakdown.formationPoints}</td></tr>
        <tr><td>O'yinchilar</td><td>${s.breakdown.playerPoints}</td></tr>
        <tr><td>O'yin uslubi</td><td>${s.breakdown.gameStylePoints}</td></tr>
        <tr><td>Moslik bonusi</td><td>${s.breakdown.compatBonus}</td></tr>
        <tr><td>Murabbiy</td><td>${s.breakdown.managerPoints}</td></tr>
        <tr class="total"><td>Jami</td><td>${s.total}</td></tr>
      </table>
      <div class="lineup-mini">${s.lineup.map((p) => `<span>${p.rating} ${esc(p.name)}</span>`).join('')}</div>
    </div>`;
  openSheet(`
    <h3>Match tafsiloti</h3>
    <p class="verdict">${m.outcome === 'draw' ? 'Durang' : 'G‘olib: ' + esc(m.sides.find((s) => s.result === 'win')?.clubName || '')}</p>
    <div class="sides">${m.sides.map(side).join('')}</div>
    <p class="muted" style="text-align:center;margin-top:10px">${new Date(m.playedAt).toLocaleString('uz-UZ')}</p>`);
}

/* ---------- Amallar ---------- */
const nameOfStyle = (id) => (ADMIN.data.styles || []).find((s) => String(s._id) === String(id))?.name || '';

Object.assign(ACTIONS, {
  formationNew: () => formationForm(),
  formationEdit: (el, id) => formationForm(ADMIN.data.formations.find((f) => String(f._id) === id)),
  formationDelete: async (el, id) => {
    if (!(await confirmDialog("Taktika o'chirilsinmi?"))) return;
    await api(`/admin/formations/${id}`, { method: 'DELETE' });
    toast("O'chirildi");
    reload();
  },

  styleNew: () => styleForm(),
  styleEdit: (el, id) => styleForm(ADMIN.data.styles.find((s) => String(s._id) === id)),
  styleDelete: async (el, id) => {
    if (!(await confirmDialog("Uslub o'chirilsinmi? Undan foydalangan o'yinchi va murabbiy bonuslari ham olib tashlanadi."))) return;
    await api(`/admin/game-styles/${id}`, { method: 'DELETE' });
    toast("O'chirildi");
    reload();
  },

  managerNew: () => managerForm(),
  managerEdit: (el, id) => managerForm(ADMIN.data.managers.find((m) => String(m._id) === id)),
  managerDelete: async (el, id) => {
    if (!(await confirmDialog("Murabbiy o'chirilsinmi?"))) return;
    await api(`/admin/managers/${id}`, { method: 'DELETE' });
    toast("O'chirildi");
    reload();
  },

  matchView: (el, id) => matchDetailSheet(id),
});

/* ---------- Formalar ---------- */
Object.assign(FORMS, {
  async formation(form, id) {
    const body = readForm(form);
    if (id) await api(`/admin/formations/${id}`, { method: 'PUT', body });
    else await api('/admin/formations', { method: 'POST', body });
    toast('Taktika saqlandi ✅');
    closeSheet();
    reload();
  },

  async style(form, id) {
    const body = readForm(form);
    if (id) await api(`/admin/game-styles/${id}`, { method: 'PUT', body });
    else await api('/admin/game-styles', { method: 'POST', body });
    toast('Uslub saqlandi ✅');
    closeSheet();
    reload();
  },

  async manager(form, id) {
    const body = readForm(form);
    const styles = ADMIN.data.styles || [];
    body.styleBonuses = styles.map((s) => ({ styleId: String(s._id), bonus: body[`sb_${s._id}`] || 0 }));
    Object.keys(body).filter((k) => k.startsWith('sb_')).forEach((k) => delete body[k]);
    if (id) await api(`/admin/managers/${id}`, { method: 'PUT', body });
    else await api('/admin/managers', { method: 'POST', body });
    toast('Murabbiy saqlandi ✅');
    closeSheet();
    reload();
  },

  async matchSearch(form) {
    const q = (readForm(form).q || '').replace('@', '').toLowerCase();
    const all = ADMIN.data.matches || [];
    const filtered = q
      ? all.filter((m) => m.sides.some((s) => (s.username || '').toLowerCase().includes(q)))
      : all;
    $('#matchList').innerHTML = matchRows(filtered);
  },
});
