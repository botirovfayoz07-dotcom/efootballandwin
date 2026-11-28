// Sotuv bo'limi: o'yinchilar va coin sotib olish (karta orqali to'lov)
const COIN_STATUS = { pending: '⏳ Kutilmoqda', approved: '✅ Tasdiqlandi', rejected: '❌ Rad etildi' };
const som = (n) => `${Number(n).toLocaleString('uz-UZ')} so'm`;

function marketChips(active) {
  return `<nav class="chips market-chips">
    <button class="chip ${active === 'players' ? 'on' : ''}" data-coin="tab" data-id="players">O'yinchilar</button>
    <button class="chip ${active === 'coins' ? 'on' : ''}" data-coin="tab" data-id="coins">Coin sotib olish</button>
  </nav>`;
}

async function renderMarket(sub = 'players') {
  if (sub === 'players') return renderMarketPlayers();

  await refreshMe();
  const [packages, mine] = await Promise.all([api('/coins/packages'), api('/coins/requests')]);

  setView(`
    <header class="page-head">
      <h2>Sotuv</h2>
      <span class="coin-pill">🪙 ${state.me.coins}</span>
    </header>
    ${marketChips('coins')}
    <p class="muted">Paketni tanlang va ko'rsatilgan kartaga to'lov qiling. Admin tekshirib, coinlarni hisobingizga qo'shadi.</p>
    <div class="coin-grid">
      ${packages.map((p) => `
        <button class="coin-pack" data-coin="buy" data-id="${p.id}">
          <span class="coin-ico">🪙</span>
          <b>${Number(p.coins).toLocaleString('uz-UZ')}</b>
          <small>${esc(p.title)}</small>
          <span class="price">${som(p.priceUzs)}</span>
        </button>`).join('') || '<div class="empty" style="grid-column:1/-1">Paketlar hali qo\'shilmagan</div>'}
    </div>

    <h3 class="section-title">So'rovlarim</h3>
    <div class="list">
      ${mine.map((r) => `
        <div class="row-card">
          <div><b>${r.coins} coin</b><small>${som(r.amount)} · ${COIN_STATUS[r.status] || r.status}</small></div>
        </div>`).join('') || '<div class="muted">So\'rovlar yo\'q</div>'}
    </div>`);
}

async function buyCoinPackage(id) {
  const pkg = (await api('/coins/packages')).find((p) => p.id === id);
  if (!pkg) return toast('Paket topilmadi');

  const ok = await confirmDialog(`${pkg.coins} coin — ${som(pkg.priceUzs)}. Davom etamizmi?`);
  if (!ok) return;

  const r = await api('/coins/requests', { method: 'POST', body: { packageId: id }, key: newKey() });
  showPaymentSheet(r);
}

function showPaymentSheet(r) {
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
    <p class="muted">To'lovni amalga oshirgach, admin tekshiradi va coinlar hisobingizga tushadi.</p>
    <button class="btn full" data-coin="copy" data-id="${esc(r.cardNumber)}">📋 Karta raqamini nusxalash</button>
  `);
}

// Sotuv bo'limidagi tablar va coin tugmalari
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-coin]');
  if (!el) return;
  const { coin, id } = el.dataset;
  try {
    if (coin === 'tab') return renderMarket(id);
    if (coin === 'buy') return buyCoinPackage(id);
    if (coin === 'copy') {
      await navigator.clipboard.writeText(id);
      return toast('Nusxalandi ✅');
    }
  } catch (err) {
    toast(err.message);
  }
});
