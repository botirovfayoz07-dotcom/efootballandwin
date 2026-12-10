// Kuchaytirgichlar: sotuvda sotib olish va o'yinchilarni kuchaytirish
const BOOST_ICON = '⚡';

async function renderBoostShop() {
  await refreshMe();
  const [{ items }, rw] = await Promise.all([api('/boost/shop'), api('/rewards')]);
  setView(`
    <header class="page-head"><h2>Shop</h2>${balancePill()}</header>
    ${marketChips('boosts')}
    <p class="muted">Kuchaytirgichni sotib oling, so'ng "Training" bo'limida o'yinchiga qo'llang.</p>
    <div class="boost-grid">
      <div class="boost-card">
        <div class="boost-ico">📍</div>
        <b>Pozitsiya tokeni</b>
        <small>Yangi pozitsiya ochish</small>
        <span class="price">🪙 ${Number(rw.positionTrainerPrice).toLocaleString('uz-UZ')}</span>
        <small>Sizda: ${rw.positionTrainers}</small>
        <button class="btn small full" data-boost="buyPos" data-price="${rw.positionTrainerPrice}">Sotib olish</button>
      </div>
      ${items.map((b) => `
        <div class="boost-card">
          <div class="boost-ico">${b.imageUrl ? `<img src="${esc(b.imageUrl)}" alt="">` : BOOST_ICON}</div>
          <b>${esc(b.name)}</b>
          <small>+${b.ratingBonus} reyting</small>
          <span class="price">🪙 ${Number(b.price).toLocaleString('uz-UZ')}</span>
          <small>Sizda: ${b.owned}</small>
          <button class="btn small full" data-boost="buy" data-id="${b.id}" data-price="${b.price}" data-name="${esc(b.name)}">Sotib olish</button>
        </div>`).join('')}
    </div>`);
}

async function buyBoost(id, price, name) {
  if (state.me.coins < price) return toast('Coin yetarli emas');
  const ok = await confirmDialog(`${name} — ${Number(price).toLocaleString('uz-UZ')} coin. Sotib olasizmi?`);
  if (!ok) return;
  const r = await api('/boost/buy', { method: 'POST', body: { boostId: id }, key: newKey() });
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
      <h2>Training</h2>
      ${balancePill()}
    </header>
    <h4>Kuchaytirgichlaringiz</h4>
    <div class="inv-row">
      <span class="inv-chip">📍 Poz. token × ${state.me?.positionTrainers || 0}</span>
      ${inv.items.map((i) => `<span class="inv-chip">${BOOST_ICON} +${i.ratingBonus} × ${i.quantity}</span>`).join('')}
    </div>
    <p class="muted">O'yinchini bosing va reyting yoki pozitsiya qo'shing (uzoq bossangiz karta ma'lumoti ochiladi).</p>
    <div class="grid">
      ${club.players.map((o) => `
        <div class="pick" data-boost="pick" data-owned="${o.ownedId}">
          ${miniCard({ ...o.player, _ownedId: o.ownedId, _inLineup: (club.lineup || []).some((l) => l.ownedId === o.ownedId) })}
        </div>`).join('') || '<div class="empty" style="grid-column:1/-1">Sizda o\'yinchi yo\'q</div>'}
    </div>`);
}

async function openApplySheet(ownedId) {
  const [inv, club] = await Promise.all([api('/boost/inventory'), api('/club')]);
  const own = club.players.find((o) => o.ownedId === ownedId);
  if (!own) return;
  const inLineup = (club.lineup || []).some((l) => l.ownedId === ownedId);
  if (typeof LAST_PINFO !== 'undefined') LAST_PINFO = { ...own.player, _ownedId: ownedId, _inLineup: inLineup };
  openSheet(`
    <h3>${esc(own.player.name)} — ${own.player.rating} reyting</h3>
    ${String(own.player.position || '').toUpperCase() !== 'GK'
      ? `<button class="pick-opt" data-action="posTrainPick" data-id="${ownedId}" style="margin-bottom:8px">
          <b>📍</b> <span>Yangi pozitsiya o'rgatish</span> <small>×${state.me?.positionTrainers || 0}</small>
        </button>` : ''}
    ${inv.items.length
      ? inv.items.map((i) => `
        <button class="pick-opt" data-boost="apply" data-owned="${ownedId}" data-id="${i.id}">
          <b>+${i.ratingBonus}</b> <span>${esc(i.name)}</span> <small>×${i.quantity}</small>
        </button>`).join('')
      : '<div class="muted">Reyting kuchaytirgichi yo\'q. Sotuvdan sotib oling.</div>'}`);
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
    if (boost === 'buyPos') {
      if (state.me.coins < Number(price)) return toast('Coin yetarli emas');
      const ok = await confirmDialog(`Pozitsiya tokeni — ${Number(price).toLocaleString('uz-UZ')} coin. Sotib olasizmi?`);
      if (!ok) return;
      const r = await api('/rewards/position-trainer/buy', { method: 'POST', key: newKey() });
      state.me.coins = r.coins;
      state.me.positionTrainers = r.positionTrainers;
      toast('Pozitsiya tokeni olindi ✅');
      return renderBoostShop();
    }
    if (boost === 'pick') return await openApplySheet(owned);
    if (boost === 'apply') return await applyBoost(owned, id);
  } catch (err) {
    toast(err.message);
  }
});
