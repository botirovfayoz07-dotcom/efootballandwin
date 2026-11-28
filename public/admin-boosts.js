// Admin: kuchaytirgichlar (reyting qo'shimchasi va narx)
Object.assign(SECTIONS, { boosts: 'Kuchaytirgichlar' });
Object.assign(SECTION_RENDER, { boosts: secBoosts });

async function secBoosts() {
  const list = await api('/admin/boosts');
  ADMIN.data.boosts = list;
  adminBody().innerHTML = `
    <div class="toolbar"><button class="btn small" data-admin="boostNew">+ Yangi kuchaytirgich</button></div>
    <div class="list">${list.map((b) => rowCard(
      b.name,
      `reyting +${b.ratingBonus} · 🪙 ${Number(b.price).toLocaleString('uz-UZ')}`,
      `<button class="icon-btn sm" data-admin="boostEdit" data-id="${b._id}">✏️</button>
       <button class="icon-btn sm" data-admin="boostDelete" data-id="${b._id}">🗑️</button>`,
      !b.isActive)).join('') || '<div class="empty">Kuchaytirgich yo\'q</div>'}</div>`;
}

function boostForm(b = {}) {
  openSheet(`
    <h3>${b._id ? 'Kuchaytirgichni tahrirlash' : 'Yangi kuchaytirgich'}</h3>
    <form class="admin-form" data-admin-form="boost" data-id="${b._id || ''}">
      ${field('name', 'Nomi', b.name)}
      <div class="row">
        ${field('ratingBonus', 'Reyting qo\'shimchasi (+)', b.ratingBonus ?? 1, 'number')}
        ${field('price', 'Narx (coin)', b.price ?? 1000, 'number')}
      </div>
      ${imageField('imageUrl', 'Rasm', b.imageUrl)}
      ${check('isActive', 'Faol', b._id ? b.isActive : true)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
}

Object.assign(ACTIONS, {
  boostNew: () => boostForm(),
  boostEdit: (el, id) => boostForm(ADMIN.data.boosts.find((b) => String(b._id) === id)),
  boostDelete: async (el, id) => {
    if (!(await confirmDialog("Kuchaytirgich o'chirilsinmi?"))) return;
    await api(`/admin/boosts/${id}`, { method: 'DELETE' });
    toast("O'chirildi");
    reload();
  },
});

Object.assign(FORMS, {
  async boost(form, id) {
    const body = readForm(form);
    if (id) await api(`/admin/boosts/${id}`, { method: 'PUT', body });
    else await api('/admin/boosts', { method: 'POST', body });
    toast('Kuchaytirgich saqlandi ✅');
    closeSheet();
    reload();
  },
});
