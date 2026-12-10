// Admin: taktikalar va murabbiylar.

Object.assign(SECTIONS, { formations: 'Taktikalar', managers: 'Murabbiylar' });
Object.assign(SECTION_RENDER, { formations: secFormations, managers: secManagers });

/* ---------- Yordamchilar ---------- */
// Rasmni brauzerda kichraytiradi (eng uzun tomoni max px), JPEG sifatida qaytaradi.
// Shunda bazaga kichik fayl tushadi va sekin internetda tez yuklanadi.
function shrinkImage(file, maxSide = 384) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const src = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * k));
      const h = Math.max(1, Math.round(img.height * k));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; // shaffof fon (PNG) JPEG da oq bo'ladi
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(src);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(src); reject(new Error("Rasmni o'qib bo'lmadi")); };
    img.src = src;
  });
}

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
  if (file.size > 10 * 1024 * 1024) return toast("Rasm 10 MB dan kichik bo'lsin");
  try {
    const url = await shrinkImage(file);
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

/* ---------- Taktikalar va o'rinlar sozlamasi ---------- */
const LINE_POS_OPTIONS = {
  DEF: ['LB', 'CB', 'RB'],
  MID: ['LMF', 'DMF', 'CMF', 'AMF', 'RMF'],
  FWD: ['LWF', 'CF', 'SS', 'RWF'],
};
const ALL_OUTFIELD_POS = ['LWF', 'CF', 'SS', 'RWF', 'AMF', 'LMF', 'CMF', 'RMF', 'DMF', 'LB', 'CB', 'RB'];

function defaultFormationSlots(key) {
  if (!/^[2-5](-[1-5]){2,3}$/.test(String(key || ''))) return null;
  const rows = key.split('-').map(Number);
  if (rows.reduce((a, b) => a + b, 0) !== 10) return null;
  const codes = ['GK'];
  rows.forEach((n, r) => {
    const first = r === 0;
    const last = r === rows.length - 1;
    const isFourRow = rows.length >= 4;
    for (let i = 0; i < n; i++) {
      let c;
      if (first) c = n === 1 ? 'CB' : i === 0 ? 'LB' : i === n - 1 ? 'RB' : 'CB';
      else if (last) c = n <= 2 ? 'CF' : i === 0 ? 'LWF' : i === n - 1 ? 'RWF' : 'CF';
      else if (isFourRow && r === 1) c = n <= 2 ? 'DMF' : i === 0 ? 'LMF' : i === n - 1 ? 'RMF' : 'DMF';
      else if (isFourRow && r === rows.length - 2) c = n === 1 ? 'AMF' : n === 2 ? 'AMF' : i === 0 ? 'LMF' : i === n - 1 ? 'RMF' : 'AMF';
      else c = n === 1 ? 'DMF' : n === 2 ? 'CMF' : i === 0 ? 'LMF' : i === n - 1 ? 'RMF' : 'CMF';
      codes.push(c);
    }
  });
  return codes;
}

function renderSlotConfigHtml(key, existingSlots = null) {
  const cleanKey = String(key || '').trim();
  const def = defaultFormationSlots(cleanKey);
  if (!def) {
    return '<div class="muted" style="font-size:12px">Sxema masalan <b>4-3-3</b> yoki <b>4-2-3-1</b> ko‘rinishida va maydon o‘yinchilari jami <b>10</b> ta bo‘lsin.</div>';
  }
  const rows = cleanKey.split('-').map(Number);
  const current = Array.isArray(existingSlots) && existingSlots.length === 11 ? existingSlots : def;

  // Har bir chiziqning slot indekslari (1..10): rows[0]=Himoya ... rows[last]=Hujum
  const lineBlocks = [];
  let cursor = 1;
  rows.forEach((count, r) => {
    const group = r === 0 ? 'DEF' : r === rows.length - 1 ? 'FWD' : 'MID';
    const label = r === 0 ? `Himoya (${count})` : r === rows.length - 1 ? `Hujum (${count})` : (rows.length >= 4 && r === 1 ? `Tayanch yarim himoya (${count})` : `Yarim himoya (${count})`);
    const cells = [];
    for (let i = 0; i < count; i++) {
      const slotIdx = cursor++;
      const valNow = current[slotIdx] || def[slotIdx];
      const preferred = LINE_POS_OPTIONS[group] || ALL_OUTFIELD_POS;
      const opts = [...preferred, ...ALL_OUTFIELD_POS.filter((p) => !preferred.includes(p))];
      cells.push(`
        <div class="slot-config-cell">
          <select data-slot-idx="${slotIdx}">
            ${opts.map((p) => `<option value="${p}" ${p === valNow ? 'selected' : ''}>${p}</option>`).join('')}
          </select>
        </div>`);
    }
    lineBlocks.push({ label, cells: cells.join('') });
  });

  // Maydon ko'rinishida: tepada Hujum, o'rtada Yarim himoya, pastda Himoya va GK
  const topDown = [...lineBlocks].reverse();
  return `
    <div class="slot-config-wrap">
      <div class="muted" style="font-size:12px;margin-bottom:6px">Har bir chiziqdagi joy pozitsiyasini chapdan o‘ngga tanlang:</div>
      ${topDown.map((b) => `
        <div class="slot-config-line">
          <small>${b.label}</small>
          <div class="slot-config-row">${b.cells}</div>
        </div>`).join('')}
      <div class="slot-config-line">
        <small>Darvozabon</small>
        <div class="slot-config-row"><div class="slot-config-gk">GK (doimiy)</div></div>
      </div>
    </div>`;
}

async function secFormations() {
  const list = await api('/admin/formations');
  ADMIN.data.formations = list;
  adminBody().innerHTML = `
    <div class="toolbar"><button class="btn small" data-admin="formationNew">+ Yangi taktika</button></div>
    <div class="list">${list.map((f) => {
      const slotsTxt = Array.isArray(f.slots) && f.slots.length === 11 ? ` · ${f.slots.slice(1).join('-')}` : '';
      return rowCard(
        `${f.name} (${f.key})`,
        `${f.isActive ? 'faol' : 'nofaol'}${slotsTxt}`,
        `<button class="icon-btn sm" data-admin="formationEdit" data-id="${f._id}">✏️</button>
         <button class="icon-btn sm" data-admin="formationDelete" data-id="${f._id}">🗑️</button>`,
        !f.isActive);
    }).join('') || '<div class="empty">Taktika yo\'q</div>'}</div>`;
}

function formationForm(f = {}) {
  const initKey = f.key || '4-3-3';
  openSheet(`
    <h3>${f._id ? 'Taktikani tahrirlash' : 'Yangi taktika'}</h3>
    <form class="admin-form" data-admin-form="formation" data-id="${f._id || ''}">
      ${field('key', 'Sxema (masalan 4-3-3 yoki 4-2-3-1)', initKey)}
      ${field('name', 'Nomi', f.name || '')}
      <div id="formationSlotsBox">${renderSlotConfigHtml(initKey, f.slots)}</div>
      ${imageField('imageUrl', 'Rasm', f.imageUrl)}
      ${check('isActive', 'Faol', f._id ? f.isActive : true)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
  const keyInput = document.querySelector('#sheet form[data-admin-form="formation"] input[name="key"]');
  const box = document.getElementById('formationSlotsBox');
  if (keyInput && box) {
    keyInput.addEventListener('input', () => {
      const nextKey = keyInput.value.trim();
      box.innerHTML = renderSlotConfigHtml(nextKey, nextKey === f.key ? f.slots : null);
    });
  }
}

/* ---------- Murabbiylar (kanalga rasm + reyting bonusi) ---------- */
async function secManagers() {
  const list = await api('/admin/managers');
  ADMIN.data.managers = list;
  adminBody().innerHTML = `
    <div class="toolbar"><button class="btn small" data-admin="managerNew">+ Yangi murabbiy</button></div>
    <div class="list">${list.map((m) => `
      <div class="row-card ${m.isActive ? '' : 'off'}">
        ${m.imageUrl ? `<img class="flag-thumb" src="${val(m.imageUrl)}" alt="">` : '<span class="flag-thumb none">👔</span>'}
        <div style="flex:1;min-width:0">
          <b>${esc(m.name)}</b>
          <small>Barcha o'yinchilarga +${m.specialBonus ?? 0} reyting · kuch ${m.power ?? 0}</small>
        </div>
        <div class="row-actions">
          <button class="icon-btn sm" data-admin="managerEdit" data-id="${m._id}">✏️</button>
          <button class="icon-btn sm" data-admin="managerDelete" data-id="${m._id}">🗑️</button>
        </div>
      </div>`).join('') || '<div class="empty">Murabbiy yo\'q</div>'}</div>`;
}

function managerForm(m = {}) {
  const sb = Number(m.specialBonus) || 0;
  openSheet(`
    <h3>${m._id ? 'Murabbiyni tahrirlash' : 'Yangi murabbiy'}</h3>
    <form class="admin-form" data-admin-form="manager" data-id="${m._id || ''}">
      ${field('name', 'Murabbiy ismi', m.name)}
      ${select('specialBonus', 'Game Plan bonusi (barcha o\'yinchilar reytingiga, maxdan ham oshadi)', [0, 1, 2, 3], sb)}
      <div class="row">
        ${field('power', 'Umumiy kuch', m.power ?? 80, 'number')}
        ${field('rating', 'Reyting', m.rating ?? 80, 'number')}
      </div>
      ${imageField('imageUrl', 'Rasmi (Telegram kanalga saqlanadi)', m.imageUrl)}
      ${check('isActive', 'Faol', m._id ? m.isActive : true)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
}

/* ---------- Amallar ---------- */
Object.assign(ACTIONS, {
  formationNew: () => formationForm(),
  formationEdit: (el, id) => formationForm(ADMIN.data.formations.find((f) => String(f._id) === id)),
  formationDelete: async (el, id) => {
    if (!(await confirmDialog("Taktika o'chirilsinmi?"))) return;
    await api(`/admin/formations/${id}`, { method: 'DELETE' });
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
});

/* ---------- Formalar ---------- */
Object.assign(FORMS, {
  async formation(form, id) {
    const body = readForm(form);
    const selects = [...form.querySelectorAll('[data-slot-idx]')].sort((a, b) => Number(a.dataset.slotIdx) - Number(b.dataset.slotIdx));
    if (selects.length === 10) {
      body.slots = ['GK', ...selects.map((s) => s.value)];
    }
    if (id) await api(`/admin/formations/${id}`, { method: 'PUT', body });
    else await api('/admin/formations', { method: 'POST', body });
    toast('Taktika saqlandi ✅');
    closeSheet();
    reload();
  },

  async manager(form, id) {
    const body = readForm(form);
    if (id) await api(`/admin/managers/${id}`, { method: 'PUT', body });
    else await api('/admin/managers', { method: 'POST', body });
    toast('Murabbiy saqlandi ✅');
    closeSheet();
    reload();
  },
});
