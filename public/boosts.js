// Kuchaytirgichlar: sotuvda sotib olish va o'yinchilarni kuchaytirish
const BOOST_ICON = '⚡';

async function renderBoostShop() {
  await refreshMe();
  const { items } = await api('/boost/shop');
  setView(`
    <header class="page-head"><h2>Sotuv</h2>${balancePill()}</header>
    ${marketChips('boosts')}
    <p class="muted">Kuchaytirgichni sotib oling, so'ng "Kuchaytirish" bo'limida o'yinchiga qo'llang.</p>
    <div class="boost-grid">
      ${items.map((b) => `
        <div class="boost-card">
          <div class="boost-ico">${b.imageUrl ? `<img src="${esc(b.imageUrl)}" alt="">` : BOOST_ICON}</div>
          <b>${esc(b.name)}</b>
          <small>+${b.ratingBonus} reyting</small>
          <span class="price">🪙 ${Number(b.price).toLocaleString('uz-UZ')}</span>
          <small>Sizda: ${b.owned}</small>
          <button class="btn small full" data-boost="buy" data-id="${b.id}" data-price="${b.price}" data-name="${esc(b.name)}">Sotib olish</button>
        </div>`).join('') || '<div class="empty" style="grid-column:1/-1">Kuchaytirgichlar hali yo\'q</div>'}
    </div>`);
}

async function buyBoost(id, price, name) {
  const cur = await askCurrency(price);
  if (!cur) return;
  const label = cur === 'gold' ? 'oltin coin' : 'coin';
  const ok = await confirmDialog(`${name} — ${Number(price).toLocaleString('uz-UZ')} ${label}. Sotib olasizmi?`);
  if (!ok) return;
  const r = await api('/boost/buy', { method: 'POST', body: { boostId: id, currency: cur }, key: newKey() });
  state.me.coins = r.coins;
  state.me.goldCoins = r.goldCoins ?? state.me.goldCoins;
  toast('Sotib olindi ✅');
  renderBoostShop();
}

async function renderUpgrade() {
  await refreshMe();
  const [club, inv] = await Promise.all([api('/club'), api('/boost/inventory')]);
  setView(`
    <header class="page-head">
      <button class="back" data-action="back">‹</button>
      <h2>Kuchaytirish</h2>
      ${balancePill()}
    </header>
    <h4>Kuchaytirgichlaringiz</h4>
    <div class="inv-row">
      ${inv.items.map((i) => `<span class="inv-chip">${BOOST_ICON} +${i.ratingBonus} × ${i.quantity}</span>`).join('')
        || '<small class="muted">Kuchaytirgich yo\'q. Sotuvdan sotib oling.</small>'}
    </div>
    <p class="muted">O'yinchini bosing va kuchaytirgichni tanlang.</p>
    <div class="grid">
      ${club.players.map((o) => `
        <div class="pick" data-boost="pick" data-owned="${o.ownedId}">
          ${miniCard(o.player)}
          ${o.boost ? `<span class="boost-badge">+${o.boost}</span>` : ''}
        </div>`).join('') || '<div class="empty" style="grid-column:1/-1">Sizda o\'yinchi yo\'q</div>'}
    </div>`);
}

async function openApplySheet(ownedId) {
  const [inv, club] = await Promise.all([api('/boost/inventory'), api('/club')]);
  const own = club.players.find((o) => o.ownedId === ownedId);
  if (!own) return;
  openSheet(`
    <h3>${esc(own.player.name)} — ${own.player.rating} reyting</h3>
    ${inv.items.length
      ? inv.items.map((i) => `
        <button class="pick-opt" data-boost="apply" data-owned="${ownedId}" data-id="${i.id}">
          <b>+${i.ratingBonus}</b> <span>${esc(i.name)}</span> <small>×${i.quantity}</small>
        </button>`).join('')
      : '<div class="muted">Kuchaytirgich yo\'q. Sotuvdan sotib oling.</div>'}`);
}

async function applyBoost(ownedId, boostId) {
  const r = await api('/boost/apply', { method: 'POST', body: { ownedId, boostId }, key: newKey() });
  closeSheet();
  toast(`Reyting +${r.added} ✅`);
  renderUpgrade();
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-boost]');
  if (!el) return;
  const { boost, id, price, name, owned } = el.dataset;
  try {
    if (boost === 'buy') return await buyBoost(id, Number(price), name);
    if (boost === 'pick') return await openApplySheet(owned);
    if (boost === 'apply') return await applyBoost(owned, id);
  } catch (err) {
    toast(err.message);
  }
});
