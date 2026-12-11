// Sotuv bo'limi: o'yinchilar va coin sotib olish (karta orqali to'lov + chek)
const COIN_STATUS = { pending: '⏳ Kutilmoqda', approved: '✅ Tasdiqlandi', rejected: '❌ Rad etildi' };
const som = (n) => `${Number(n).toLocaleString('uz-UZ')} so'm`;
const curLabel = (c) => (c === 'gold' ? 'oltin coin' : 'coin');
const curIcon = (c) => (c === 'gold' ? '🥇' : '🪙');

function marketChips(active) {
  return `<nav class="chips market-chips">
    <button class="chip ${active === 'players' ? 'on' : ''}" data-coin="tab" data-id="players">O'yinchilar</button>
    <button class="chip ${active === 'sell' ? 'on' : ''}" data-coin="tab" data-id="sell">Sotuvga qo'yish</button>
    <button class="chip ${active === 'coins' ? 'on' : ''}" data-coin="tab" data-id="coins">Coin sotib olish</button>
    <button class="chip ${active === 'boosts' ? 'on' : ''}" data-coin="tab" data-id="boosts">Training token</button>
  </nav>`;
}

async function renderMarket(sub = 'players') {
  if (sub === 'players') return renderMarketPlayers();
  if (sub === 'sell') return renderMarketSell();
  if (sub === 'boosts') return renderBoostShop();

  await refreshMe();
  const [packages, mine] = await Promise.all([api('/coins/packages'), api('/coins/requests')]);

  setView(`
    <header class="page-head">
      <h2>Shop</h2>
      ${balancePill()}
    </header>
    ${marketChips('coins')}
    <p class="muted">Paketni tanlang, ko'rsatilgan kartaga to'lov qiling va chekni yuboring. Admin tekshirib, coinlarni hisobingizga qo'shadi.</p>
    <div class="coin-grid">
      ${packages.map((p) => `
        <button class="coin-pack" data-coin="buy" data-id="${p.id}">
          <span class="coin-ico">${curIcon(p.currency)}</span>
          <b>${Number(p.coins).toLocaleString('uz-UZ')} ${curLabel(p.currency)}</b>
          <small>${esc(p.title)}</small>
          <span class="price">${som(p.priceUzs)}</span>
        </button>`).join('') || '<div class="empty" style="grid-column:1/-1">Paketlar hali qo\'shilmagan</div>'}
    </div>

    <h3 class="section-title">So'rovlarim</h3>
    <div class="list">
      ${mine.map((r) => `
        <div class="row-card">
          <div>
            <b>${r.coins} ${curLabel(r.currency)}</b>
            <small>${som(r.amount)} · ${COIN_STATUS[r.status] || r.status}${r.status === 'pending' && r.proofAt ? ' · 📷 chek yuborilgan' : ''}</small>
          </div>
          ${r.status === 'pending' && !r.proofAt
            ? `<button class="btn small" data-coin="proof" data-id="${r.id}">Chek yuborish</button>`
            : ''}
        </div>`).join('') || '<div class="muted">So\'rovlar yo\'q</div>'}
    </div>`);
}

async function buyCoinPackage(id) {
  const pkg = (await api('/coins/packages')).find((p) => p.id === id);
  if (!pkg) return toast('Paket topilmadi');

  const ok = await confirmDialog(`${pkg.coins} ${curLabel(pkg.currency)} — ${som(pkg.priceUzs)}. Davom etamizmi?`);
  if (!ok) return;

  const r = await api('/coins/requests', { method: 'POST', body: { packageId: id }, key: newKey() });
  paymentSheet(r);
}

function paymentSheet(r) {
  openSheet(`
    <h3>To'lov ma'lumotlari</h3>
    <div class="pay-box">
      <small>Karta raqami</small>
      <b class="card-no">${esc(r.cardNumber)}</b>
      <small>Karta egasi</small>
      <b>${esc(r.cardHolder)}</b>
      <small>To'lov summasi</small>
      <b class="amount">${som(r.amount)}</b>
      <small>Olinadi</small>
      <b>🪙 ${Number(r.coins).toLocaleString('uz-UZ')} coin</b>
    </div>
    ${r.instructions ? `<p class="muted">${esc(r.instructions)}</p>` : ''}
    <button class="btn full" data-coin="copy" data-id="${esc(r.cardNumber)}">📋 Karta raqamini nusxalash</button>
    ${proofBlock(r.requestId)}
  `);
}

function proofSheet(requestId) {
  openSheet(`
    <h3>Chekni yuborish</h3>
    <p class="muted">To'lovni amalga oshirgach, chek skrinshotini yuboring.</p>
    ${proofBlock(requestId)}
  `);
}

function proofBlock(requestId) {
  return `
    <h4>To'lov cheki</h4>
    <label class="btn full file-btn">📎 Chek rasmini tanlash
      <input type="file" accept="image/*" hidden data-coin-file="${requestId}">
    </label>
    <p class="muted">Admin chekni tekshiradi va coinlar hisobingizga tushadi.</p>`;
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(new Error("Faylni o'qib bo'lmadi"));
    fr.readAsDataURL(file);
  });
}

async function uploadProof(requestId, file) {
  if (!file) return;
  if (!/^image\//.test(file.type)) return toast('Faqat rasm yuboring');
  if (file.size > 2 * 1024 * 1024) return toast("Rasm 2 MB dan kichik bo'lsin");

  const image = await readAsDataUrl(file);
  await api(`/coins/requests/${requestId}/proof`, { method: 'POST', body: { image } });
  toast('Chek yuborildi ✅ Admin tekshiradi');
  closeSheet();
  renderMarket('coins');
}

// Tugmalar va chek yuklash
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-coin]');
  if (!el) return;
  const { coin, id } = el.dataset;
  try {
    if (coin === 'tab') return renderMarket(id);
    if (coin === 'buy') return buyCoinPackage(id);
    if (coin === 'proof') return proofSheet(id);
    if (coin === 'copy') {
      await navigator.clipboard.writeText(id);
      return toast('Nusxalandi ✅');
    }
  } catch (err) {
    toast(err.message);
  }
});

document.addEventListener('change', async (e) => {
  const input = e.target.closest('[data-coin-file]');
  if (!input) return;
  try {
    await uploadProof(input.dataset.coinFile, input.files[0]);
  } catch (err) {
    toast(err.message);
  }
});
