// Training tokenlar: sotib olish, max reytinggacha Avto kuchaytirish va 1 talab qo'llash
const BOOST_ICON = '⚡';

function computeAutoPlan(items, room) {
  let rem = Math.max(0, Number(room) || 0);
  if (!rem || !Array.isArray(items) || !items.length) return { added: 0, tokensUsed: 0, reachesMax: false };
  const sorted = items
    .filter((i) => Number(i.quantity) > 0 && Number(i.ratingBonus) > 0)
    .map((i) => ({ ...i, qty: Number(i.quantity), bonus: Number(i.ratingBonus) }))
    .sort((a, b) => b.bonus - a.bonus);

  let added = 0;
  let tokensUsed = 0;
  for (const e of sorted) {
    if (rem <= 0) break;
    const fit = Math.min(e.qty, Math.floor(rem / e.bonus));
    if (fit > 0) {
      e.qty -= fit;
      const pts = fit * e.bonus;
      added += pts;
      tokensUsed += fit;
      rem -= pts;
    }
  }
  if (rem > 0) {
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      const e = sorted[i];
      if (e.qty > 0) {
        e.qty -= 1;
        const pts = Math.min(rem, e.bonus);
        added += pts;
        tokensUsed += 1;
        rem -= pts;
        break;
      }
    }
  }
  return { added, tokensUsed, reachesMax: rem <= 0 };
}

function goBoostShopTab() {
  closeSheet();
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === 'market'));
  return renderBoostShop();
}

async function renderBoostShop() {
  await refreshMe();
  const { items } = await api('/boost/shop');
  setView(`
    <header class="page-head"><h2>Shop</h2>${balancePill()}</header>
    ${marketChips('boosts')}
    <div class="tr-banner">
      <div class="tr-banner-ico">⚡</div>
      <div>
        <b>Training Tokenlar Do'koni</b>
        <small>O'yinchilaringizni Training bo'limida 1 bosishda Avto bilan maksimal reytingga olib chiqing.</small>
      </div>
    </div>
    <div class="boost-grid">
      ${items.map((b) => {
        const canAfford = (state.me?.coins || 0) >= Number(b.price || 0);
        return `
        <div class="boost-card ${canAfford ? '' : 'is-locked'}">
          <span class="boost-ovr-tag">+${b.ratingBonus} OVR</span>
          <div class="boost-ico">${b.imageUrl ? `<img src="${esc(b.imageUrl)}" alt="">` : BOOST_ICON}</div>
          <b class="boost-name">${esc(b.name)}</b>
          <div class="boost-owned-pill">Zaxirada: <b>${b.owned} ta</b></div>
          <button class="btn small full boost-buy-btn" data-boost="buy" data-id="${b.id}" data-price="${b.price}" data-name="${esc(b.name)}">
            🪙 ${Number(b.price).toLocaleString('uz-UZ')}
          </button>
        </div>`;
      }).join('') || '<div class="empty" style="grid-column:1/-1">Hozircha training tokenlar yo\'q</div>'}
    </div>`);
}

async function buyBoost(id, price, name) {
  if (state.me.coins < price) return toast('Coin yetarli emas');
  const ok = await confirmDialog(`${name} — ${Number(price).toLocaleString('uz-UZ')} coin. Sotib olasizmi?`);
  if (!ok) return;
  const r = await api('/boost/buy', { method: 'POST', body: { boostId: id }, key: newKey() });
  state.me.coins = r.coins;
  state.me.goldCoins = r.goldCoins ?? state.me.goldCoins;
  toast('Training token olindi ✅');
  renderBoostShop();
}

async function renderUpgrade() {
  await refreshMe();
  const [club, inv] = await Promise.all([api('/club'), api('/boost/inventory')]);
  const totalTokens = (inv.items || []).reduce((s, i) => s + (Number(i.quantity) || 0), 0);
  const totalPts = (inv.items || []).reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.ratingBonus) || 0), 0);

  setView(`
    <header class="page-head">
      <button class="back" data-action="back">‹</button>
      <h2>Training</h2>
      ${balancePill()}
    </header>
    <div class="tr-vault">
      <div class="tr-vault-head">
        <div>
          <b>⚡ Training tokenlaringiz</b>
          <small>${totalTokens ? `${totalTokens} ta token · jami +${totalPts} OVR kuch` : 'Token zaxirasi bo\'sh'}</small>
        </div>
        <button class="btn small" data-boost="goShop">+ Shop</button>
      </div>
      <div class="inv-row">
        ${inv.items.length
          ? inv.items.map((i) => `<span class="inv-chip">⚡ <b>+${i.ratingBonus}</b> ${esc(i.name)} <em>×${i.quantity}</em></span>`).join('')
          : `<span class="muted" style="font-size:12px">Kuchaytirish uchun Shop dan training token sotib oling</span>`}
      </div>
    </div>
    <p class="muted" style="margin:0 0 10px">O'yinchini bosing — <b>Avto</b> bilan max reytinggacha ko'taring (uzoq bossangiz karta ma'lumoti ochiladi).</p>
    <div class="grid">
      ${club.players.map((o) => {
        const cur = Number(o.player?.rating) || 0;
        const maxR = Number(o.player?.maxRating) || 120;
        const room = Math.max(0, maxR - cur);
        const pct = Math.min(100, Math.round((cur / Math.max(1, maxR)) * 100));
        return `
        <div class="pick tr-pick-wrap" data-boost="pick" data-owned="${o.ownedId}">
          ${miniCard({ ...o.player, _ownedId: o.ownedId, _inLineup: (club.lineup || []).some((l) => l.ownedId === o.ownedId) })}
          <div class="tr-card-foot ${room === 0 ? 'is-max' : ''}">
            <div class="tr-card-meta">
              <span>${cur}/${maxR}</span>
              <b>${room === 0 ? 'MAX ✓' : `+${room}`}</b>
            </div>
            <div class="tr-prog-track"><i style="width:${pct}%"></i></div>
          </div>
        </div>`;
      }).join('') || '<div class="empty" style="grid-column:1/-1">Sizda o\'yinchi yo\'q</div>'}
    </div>`);
}

async function openApplySheet(ownedId) {
  const [inv, club] = await Promise.all([api('/boost/inventory'), api('/club')]);
  const own = club.players.find((o) => o.ownedId === ownedId);
  if (!own) return;
  const inLineup = (club.lineup || []).some((l) => l.ownedId === ownedId);
  const p = own.player || {};
  if (typeof LAST_PINFO !== 'undefined') LAST_PINFO = { ...p, _ownedId: ownedId, _inLineup: inLineup };

  const cur = Number(p.rating) || 0;
  const maxR = Number(p.maxRating) || 120;
  const room = Math.max(0, maxR - cur);
  const pct = Math.min(100, Math.round((cur / Math.max(1, maxR)) * 100));
  const items = inv.items || [];
  const plan = computeAutoPlan(items, room);

  openSheet(`
    <div class="tr-sheet-head">
      <div class="tr-sheet-art">
        ${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="">` : `<span>${letter(p.name)}</span>`}
      </div>
      <div class="tr-sheet-info">
        <div class="tr-sheet-title">
          <h3>${esc(p.name)}</h3>
          <span class="tr-pos-badge">${esc(p.position || '—')}</span>
        </div>
        <div class="tr-sheet-ovr">
          <b>${cur}</b>
          <span class="muted">→ Max: <b style="color:var(--gold-2)">${maxR}</b></span>
          <span class="tr-room-pill ${room === 0 ? 'is-max' : ''}">${room === 0 ? 'MAX ✓' : `+${room} kerak`}</span>
        </div>
        <div class="tr-prog-track lg"><i style="width:${pct}%"></i></div>
      </div>
    </div>

    ${room === 0
      ? `<div class="tr-max-banner">🏆 Bu o'yinchi allaqachon maksimal reytingiga (${maxR}) yetgan!</div>`
      : items.length
        ? `
          <button class="tr-avto-btn" data-boost="applyAuto" data-owned="${ownedId}">
            <div class="tr-avto-main">
              <span class="tr-avto-ico">⚡</span>
              <div>
                <b>${plan.reachesMax ? `AVTO MAX (${maxR} ga ko'tarish)` : `AVTO (Borini berish: +${plan.added})`}</b>
                <small>${plan.tokensUsed} ta token sarflanadi · ${cur} → ${Math.min(maxR, cur + plan.added)} OVR</small>
              </div>
            </div>
            <span class="tr-avto-badge">+${plan.added}</span>
          </button>
          <div class="tr-manual-label">Yoki bittadan qo'llang</div>
          <div class="tr-token-list">
            ${items.map((i) => `
              <button class="pick-opt tr-token-row" data-boost="apply" data-owned="${ownedId}" data-id="${i.id}">
                <b class="tr-row-plus">+${i.ratingBonus}</b>
                <span>${esc(i.name)}</span>
                <small>×${i.quantity}</small>
              </button>`).join('')}
          </div>`
        : `<div class="tr-empty-box">
            <p>Sizda hozircha training token yo'q.</p>
            <button class="btn full" data-boost="goShop">🛒 Shop dan token sotib olish</button>
          </div>`}`);
}

async function applyBoost(ownedId, boostId) {
  const r = await api('/boost/apply', { method: 'POST', body: { ownedId, boostId }, key: newKey() });
  closeSheet();
  toast(`Reyting +${r.added} ✅`);
  renderUpgrade();
}

async function applyAutoBoost(ownedId) {
  const r = await api('/boost/apply-auto', { method: 'POST', body: { ownedId }, key: newKey() });
  closeSheet();
  toast(r.reachedMax
    ? `⚡ Avto: MAX (${r.rating}) ga ko'tarildi! (+${r.added}, ${r.tokensUsed} token) ✅`
    : `⚡ Avto: +${r.added} reyting berildi (${r.tokensUsed} token) ✅`);
  renderUpgrade();
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-boost]');
  if (!el) return;
  const { boost, id, price, name, owned } = el.dataset;
  try {
    if (boost === 'goShop') return await goBoostShopTab();
    if (boost === 'buy') return await buyBoost(id, Number(price), name);
    if (boost === 'pick') return await openApplySheet(owned);
    if (boost === 'apply') return await applyBoost(owned, id);
    if (boost === 'applyAuto') return await applyAutoBoost(owned);
  } catch (err) {
    toast(err.message);
  }
});
