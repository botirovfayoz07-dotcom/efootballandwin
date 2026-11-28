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

// Rasm maydoni: fayl tanlanadi, serverga yuklanadi, qiymat yashirin inputga yo'l bo'lib yoziladi
function imageField(name, label, value = '') {
  return `<div class="field"><span>${label}</span>
    <input type="hidden" name="${name}" value="${val(value)}">
    <input type="file" accept="image/*" class="file-input" data-img-file="${name}">
    ${value ? `<img class="img-preview" src="${val(value)}" alt="">` : ''}
  </div>`;
}

// Maydon nomi → photos/ ichidagi papka
const PHOTO_FOLDER = { photoUrl: 'players', flagUrl: 'flags' };

// Tanlangan rasm serverga yuboriladi va photos/ papkasiga tushadi; maydonga faqat yo'l ("/photos/...") yoziladi
document.addEventListener('change', async (e) => {
  const input = e.target.closest('[data-img-file]');
  if (!input || !input.files[0]) return;
  const file = input.files[0];
  if (!/^image\//.test(file.type)) return toast('Faqat rasm yuboring');
  if (file.size > 10 * 1024 * 1024) return toast("Rasm 10 MB dan kichik bo'lsin");
  input.disabled = true;
  try {
    const dataUrl = await shrinkImage(file);
    const name = input.dataset.imgFile;
    const { url } = await api('/admin/upload', {
      method: 'POST',
      body: { image: dataUrl, folder: PHOTO_FOLDER[name] || 'other' },
    });
    const wrap = input.parentElement;
    wrap.querySelector(`input[name="${name}"]`).value = url;
    let img = wrap.querySelector('.img-preview');
    if (!img) {
      img = document.createElement('img');
      img.className = 'img-preview';
      wrap.appendChild(img);
    }
    img.src = url;
  } catch (err) {
    toast(err.message);
  } finally {
    input.disabled = false;
  }
});

function rowCard(title, sub, actions, off = false) {
  return `<div class="row-card ${off ? 'off' : ''}">
    <div style="flex:1;min-width:0"><b>${esc(title)}</b><small>${sub}</small></div>
    <div class="row-actions">${actions}</div>
  </div>`;
}

/* ---------- Taktikalar (ball yo'q) ---------- */
async function secFormations() {
  const list = await api('/admin/formations');
  ADMIN.data.formations = list;
  adminBody().innerHTML = `
    <div class="toolbar"><button class="btn small" data-admin="formationNew">+ Yangi taktika</button></div>
    <div class="list">${list.map((f) => rowCard(
      `${f.name} (${f.key})`,
      f.isActive ? 'faol' : 'nofaol',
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
      ${imageField('imageUrl', 'Rasm', f.imageUrl)}
      ${check('isActive', 'Faol', f._id ? f.isActive : true)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
}

/* ---------- Murabbiylar (uslub bonusi yo'q) ---------- */
async function secManagers() {
  const list = await api('/admin/managers');
  ADMIN.data.managers = list;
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
