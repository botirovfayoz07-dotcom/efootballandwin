// Admin: to'lovlar (chek bilan), coin paketlari, karta sozlamalari, o'chirish amallari.
// admin.js dagi jadval va amallarga qo'shimcha ravishda ulanadi.

Object.assign(SECTIONS, { payments: "To'lovlar", coins: 'Coinlar' });
Object.assign(SECTION_RENDER, { payments: secPayments, coins: secCoins });

/* ---------- To'lovlar ---------- */
async function secPayments() {
  const list = await api('/admin/payments?status=pending');
  ADMIN.data.payments = list;
  adminBody().innerHTML = `
    <h3>Kutilayotgan to'lovlar (${list.length})</h3>
    <div class="list">
      ${list.map((r) => `
        <div class="row-card">
          <div style="flex:1;min-width:0">
            <b>${esc(r.user.firstName)} ${r.user.username ? '@' + esc(r.user.username) : ''}</b>
            <small>${r.coins} ${r.currency === 'gold' ? 'oltin coin' : 'coin'} · ${Number(r.amount).toLocaleString('uz-UZ')} so'm · ${new Date(r.createdAt).toLocaleString('uz-UZ')}</small>
            <small>${r.proof ? '📷 chek bor' : '⚠️ chek yuborilmagan'}</small>
          </div>
          ${r.proof ? `<img class="proof-thumb" src="${r.proof}" alt="chek" data-admin="proofView" data-id="${r.id}">` : ''}
          <div class="row-actions">
            <button class="btn small" data-admin="payApprove" data-id="${r.id}">✅</button>
            <button class="btn small danger" data-admin="payReject" data-id="${r.id}">❌</button>
          </div>
        </div>`).join('') || '<div class="empty">Kutilayotgan to\'lov yo\'q</div>'}
    </div>`;
}

/* ---------- Coinlar: karta va paketlar ---------- */
async function secCoins() {
  const [packs, settings] = await Promise.all([api('/admin/coin-packages'), api('/admin/settings')]);
  ADMIN.data.coinPacks = packs;
  adminBody().innerHTML = `
    <h3>To'lov karta sozlamalari</h3>
    <form class="admin-form" data-admin-form="cardSettings">
      ${field('cardNumber', 'Karta raqami', settings.cardNumber)}
      ${field('cardHolder', 'Karta egasi', settings.cardHolder)}
      ${textArea('instructions', "Yo'riqnoma (ixtiyoriy)", settings.instructions)}
      <button class="btn small" type="submit">Saqlash</button>
    </form>

    <h3 class="section-title">Coin paketlari</h3>
    <div class="toolbar"><button class="btn small" data-admin="coinPackNew">+ Yangi paket</button></div>
    <div class="list">
      ${packs.map((p) => `
        <div class="row-card ${p.isActive ? '' : 'off'}">
          <div><b>${p.currency === 'gold' ? '🥇' : '🪙'} ${p.coins} ${p.currency === 'gold' ? 'oltin coin' : 'coin'}</b><small>${esc(p.title)} · ${Number(p.priceUzs).toLocaleString('uz-UZ')} so'm</small></div>
          <div class="row-actions">
            <button class="icon-btn sm" data-admin="coinPackEdit" data-id="${p.id}">✏️</button>
            <button class="icon-btn sm" data-admin="coinPackDelete" data-id="${p.id}">🗑️</button>
          </div>
        </div>`).join('') || '<div class="empty">Paket yo\'q</div>'}
    </div>`;
}

function coinPackForm(p = {}) {
  openSheet(`
    <h3>${p.id ? 'Paketni tahrirlash' : 'Yangi coin paketi'}</h3>
    <form class="admin-form" data-admin-form="coinPack" data-id="${p.id || ''}">
      ${field('title', 'Nomi', p.title)}
      <div class="row">
        <label class="field"><span>Valyuta</span>
          <select name="currency">
            <option value="coin" ${p.currency !== 'gold' ? 'selected' : ''}>🪙 Coin</option>
            <option value="gold" ${p.currency === 'gold' ? 'selected' : ''}>🥇 Oltin coin</option>
          </select></label>
      </div>
      <div class="row">
        ${field('coins', 'Coin soni', p.coins ?? 1000, 'number')}
        ${field('priceUzs', "Narx (so'm)", p.priceUzs ?? 10000, 'number')}
      </div>
      ${check('isActive', 'Faol', p.id ? p.isActive : true)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
}

/* ---------- Amallar ---------- */
Object.assign(ACTIONS, {
  proofView: (el, id) => {
    const r = ADMIN.data.payments.find((x) => x.id === id);
    if (!r?.proof) return;
    openSheet(`<h3>Chek — ${esc(r.user.firstName)}</h3><img class="proof-full" src="${r.proof}" alt="chek">`);
  },

  payApprove: async (el, id) => {
    await api(`/admin/payments/${id}/approve`, { method: 'POST', key: newKey() });
    toast("Tasdiqlandi, coinlar qo'shildi ✅");
    reload();
  },

  payReject: async (el, id) => {
    if (!(await confirmDialog("To'lov rad etilsinmi?"))) return;
    await api(`/admin/payments/${id}/reject`, { method: 'POST', key: newKey() });
    toast('Rad etildi');
    reload();
  },

  coinPackNew: () => coinPackForm(),

  coinPackEdit: (el, id) => coinPackForm(ADMIN.data.coinPacks.find((p) => p.id === id)),

  coinPackDelete: async (el, id) => {
    if (!(await confirmDialog("Paket o'chirilsinmi?"))) return;
    await api(`/admin/coin-packages/${id}`, { method: 'DELETE' });
    toast("O'chirildi");
    reload();
  },

  playerDelete: async (el, id) => {
    if (!(await confirmDialog("O'yinchi butunlay o'chadi va barcha egalaridan olib tashlanadi. Davom etasizmi?"))) return;
    await api(`/admin/players/${id}`, { method: 'DELETE', key: newKey() });
    toast("O'yinchi o'chirildi");
    reload();
  },

  packDelete: async (el, id) => {
    if (!(await confirmDialog("Pack o'chirilsinmi?"))) return;
    await api(`/admin/packs/${id}`, { method: 'DELETE' });
    toast("Pack o'chirildi");
    reload();
  },
});

/* ---------- Formalar ---------- */
Object.assign(FORMS, {
  async coinPack(form, id) {
    const body = readForm(form);
    if (id) await api(`/admin/coin-packages/${id}`, { method: 'PUT', body });
    else await api('/admin/coin-packages', { method: 'POST', body });
    toast('Paket saqlandi ✅');
    closeSheet();
    reload();
  },

  async cardSettings(form) {
    const f = readForm(form);
    await api('/admin/settings', {
      method: 'PUT',
      body: { cardNumber: f.cardNumber, cardHolder: f.cardHolder, instructions: f.instructions },
    });
    toast('Karta sozlamalari saqlandi ✅');
  },
});
