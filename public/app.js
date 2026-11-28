const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();

const INIT = tg?.initData || '';
const view = document.getElementById('view');
const state = { me: null };

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const letter = (s) => esc((s || '?').trim().charAt(0).toUpperCase() || '?');
const tier = (r) => (r >= 90 ? 'gold' : r >= 85 ? 'silver' : 'bronze');
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/* ---------- API ---------- */
async function api(path, { method = 'GET', body, key } = {}) {
  const headers = { 'x-init-data': INIT };
  if (body) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  const res = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Xatolik: ${res.status}`);
  return data;
}

const refreshMe = async () => (state.me = await api('/me'));

// Yuqoridagi balans: coin va oltin coin
const balancePill = () => `<span class="coin-pill">🪙 ${state.me.coins} · 🥇 ${state.me.goldCoins ?? 0}</span>`;

// To'lov valyutasini tanlash oynasi. Javob: 'coin' | 'gold' | null (bekor)
let CUR_RESOLVE = null;
function askCurrency(price) {
  return new Promise((resolve) => {
    CUR_RESOLVE = resolve;
    const price$ = Number(price).toLocaleString('uz-UZ');
    const opt = (cur, icon, name, bal) => {
      const enough = bal >= price;
      return `<button class="pick-opt" data-action="curPick" data-cur="${cur}" ${enough ? '' : 'disabled'}>
        <b>${icon} ${name}</b><span>${enough ? '🪙 ' + price$ : 'Yetarli emas'} · balans ${Number(bal).toLocaleString('uz-UZ')}</span></button>`;
    };
    openSheet(`
      <h3>To'lov valyutasi</h3>
      <p class="muted">Narx: ${price$}. Qaysi valyuta bilan to'laysiz?</p>
      <div class="pick-list">
        ${opt('coin', '🪙', 'Coin', state.me.coins)}
        ${opt('gold', '🥇', 'Oltin coin', state.me.goldCoins ?? 0)}
      </div>`);
  });
}

// Tanlangan valyuta bilan xarid: sheet yopiladi, javob resolve qilinadi
function pickCurrencyDone(cur) {
  const r = CUR_RESOLVE;
  CUR_RESOLVE = null;
  closeSheet();
  if (r) r(cur);
}

/* ---------- Yordamchilar ---------- */
function toast(msg) {
  if (tg?.showPopup) tg.showPopup({ message: msg });
  else alert(msg);
}

function confirmDialog(msg) {
  if (tg?.showConfirm) return new Promise((res) => tg.showConfirm(msg, res));
  return Promise.resolve(confirm(msg));
}

function openLink(url) {
  if (tg?.openTelegramLink) tg.openTelegramLink(url);
  else window.open(url, '_blank');
}

function setView(html) {
  view.innerHTML = html;
  hydrateAvatars();
}

function openSheet(html) {
  const root = $('#sheet');
  root.innerHTML = `<div class="sheet-backdrop" data-action="closeSheet"></div>
    <div class="sheet"><button class="sheet-x" data-action="closeSheet">✕</button>${html}</div>`;
  root.hidden = false;
  hydrateAvatars();
}

function closeSheet() {
  const root = $('#sheet');
  root.hidden = true;
  root.innerHTML = '';
}

function avatarSlot(userId, name, cls = 'avatar') {
  return `<div class="${cls}" data-avatar="${esc(userId)}">${letter(name)}</div>`;
}

// Telegram avatarlarini bir marta yuklab, keshlaydi
const avatarCache = {};
function loadAvatar(id) {
  if (!avatarCache[id]) {
    avatarCache[id] = fetch(`/api/users/${id}/avatar`, { headers: { 'x-init-data': INIT } })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => (b ? URL.createObjectURL(b) : null))
      .catch(() => null);
  }
  return avatarCache[id];
}

async function hydrateAvatars() {
  const els = [...document.querySelectorAll('[data-avatar]')];
  await Promise.all(
    els.map(async (el) => {
      const url = await loadAvatar(el.dataset.avatar);
      if (url && el.isConnected) el.innerHTML = `<img src="${url}" alt="">`;
    })
  );
}

// O'yinchi kartasi: rasm butun kartani egallaydi
function miniCard(p) {
  return `<div class="pcard ${tier(p.rating)}">
    <div class="pc-art">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="">` : letter(p.name)}</div>
    <span class="pc-rating">${p.rating}</span>
    <span class="pc-pos">${esc(p.position)}</span>
    <div class="pc-info"><div class="pc-name">${esc(p.name)}</div></div>
  </div>`;
}

function bigCard(p) {
  return `<div class="pcard gold">
    <div class="pc-art">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="">` : letter(p.name)}</div>
    <span class="pc-rating">${p.rating}</span>
    <span class="pc-pos">${esc(p.position)}</span>
    <div class="pc-info">
      <div class="pc-name">${esc(p.name)}</div>
      <div class="pc-sub">${esc(p.club)} · #${p.code}</div>
    </div>
  </div>`;
}

/* ---------- PROFIL ---------- */
async function renderProfile() {
  await refreshMe();
  const me = state.me;
  const name = [me.firstName, me.lastName].filter(Boolean).join(' ') || 'Futbolchi';
  setView(`
    <section class="hero">
      ${avatarSlot(me.id, name, 'avatar xl')}
      <h2 class="hero-name">${esc(name)}</h2>
      ${me.username ? `<button class="username" data-action="link" data-id="https://t.me/${esc(me.username)}">@${esc(me.username)}</button>` : ''}
    </section>
    <section class="sections">
      <button class="sec-card" data-action="section" data-id="box">
        <span class="sec-ico">📦</span><b>Standart</b><small>Packlarni oching</small>
      </button>
      <button class="sec-card icons" data-action="section" data-id="icons">
        <span class="sec-ico">⭐</span><b>Icon Players</b><small>Maxsus packlar</small>
      </button>
      <button class="sec-card" data-action="section" data-id="potw">
        <span class="sec-ico">🏆</span><b>POTW</b><small>Haftaning eng yaxshisi</small>
      </button>
      <button class="sec-card" data-action="section" data-id="selection">
        <span class="sec-ico">🎯</span><b>Selection</b><small>Tanlangan o'yinchilar</small>
      </button>
      <button class="sec-card upgrade" data-action="section" data-id="upgrade">
        <span class="sec-ico">🔧</span><b>Kuchaytirish</b><small>O'yinchilarni kuchaytiring</small>
      </button>
    </section>
    <section class="stats-row">
      <div><b>${me.coins}</b><span>Coin</span></div>
      <div><b>${me.goldCoins ?? 0}</b><span>Oltin coin</span></div>
      <div><b>${me.points}</b><span>Ball</span></div>
      <div><b>${me.ownedCount}</b><span>O'yinchi</span></div>
      <div><b>${me.invited || 0}</b><span>Taklif</span></div>
    </section>`);
}

/* ---------- PACKLAR (Box / Icon) ---------- */
const PACK_ICON = { box: '📦', icon: '⭐', potw: '🏆', selection: '🎯' };
const PACK_TITLE = { box: 'Standart', icon: 'Icon Players', potw: 'POTW', selection: 'Selection' };

// Pack ro'yxati (ochish tanlash oynasi uchun)
let PACK_CACHE = {};

// Ochish turlari: 1x, 5x, 10x (narxi bor bo'lsa)
function packOpenOptions(p) {
  return [
    { count: 1, price: p.price },
    { count: 5, price: p.price5 },
    { count: 10, price: p.price10 },
  ].filter((o) => o.price != null);
}

function packCard(p) {
  const free = p.bonusQuantity > 0;
  return `<article class="pack ${p.category}">
    <div class="pack-art">${PACK_ICON[p.category] || '⭐'}</div>
    <div class="pack-info">
      <b>${esc(p.name)}</b>
      <small>${p.playerCount} ta o'yinchi${p.description ? ' · ' + esc(p.description) : ''}</small>
      ${free ? `<div class="pack-price">🎁 ${p.bonusQuantity} ta bepul</div>` : ''}
    </div>
    <div class="pack-actions">
      <button class="icon-btn" data-action="preview" data-id="${p.id}" title="Ko'rish">🔍</button>
      <button class="btn small" data-action="openMenu" data-id="${p.id}">Ochish</button>
    </div>
  </article>`;
}

// "Ochish" bosilganda: 1x, 5x yoki 10x tanlash
function openPackMenu(packId) {
  const p = PACK_CACHE[packId];
  if (!p) return toast("Pack topilmadi, qayta urinib ko'ring");
  const opts = packOpenOptions(p);
  if (!opts.length) return toast("Bu pack hozircha ochilmaydi");
  openSheet(`
    <h3>${esc(p.name)}</h3>
    <p class="muted">Nechta pack ochishni tanlang</p>
    <div class="pick-list">
      ${opts.map((o) => {
        const free = (p.bonusQuantity || 0) >= o.count;
        const enough = (p.availableCount ?? Infinity) >= o.count;
        return `<button class="pick-opt" data-action="${free ? 'open' : 'payOpen'}" data-id="${p.id}" data-count="${o.count}" data-price="${o.price}" data-bonus="${free}" ${enough ? '' : 'disabled'}>
          <b>${o.count}x</b><span>${!enough ? 'Yetarli yangi o‘yinchi yo‘q' : free ? `🎁 ${o.count} ta bepul` : `🪙 ${o.price}`}</span>
        </button>`;
      }).join('')}
    </div>
    <p class="muted">Sizda yo‘q yangi o‘yinchilar: ${p.availableCount ?? 0} ta</p>`);
}

async function renderPacks(section) {
  // "icons" — bo'lim nomi (menyu kartasi); serverda pack turi "icon"
  const category = section === 'icons' ? 'icon' : section;
  await refreshMe();
  const title = PACK_TITLE[category] || 'Packlar';
  const packs = await api(`/packs?category=${category}`);
  PACK_CACHE = Object.fromEntries(packs.map((p) => [p.id, p]));
  setView(`
    <header class="page-head">
      <button class="back" data-action="back">‹</button>
      <h2>${title}</h2>
      ${balancePill()}
    </header>
    <div class="pack-list">${packs.map(packCard).join('') || '<div class="empty">Hozircha pack yo\'q</div>'}</div>`);
}

async function showPreview(packId) {
  const pack = await api(`/packs/${packId}`);
  openSheet(`
    <h3>${esc(pack.name)}</h3>
    <p class="muted">Har bir o'yinchi tushish ehtimoli bilan</p>
    <div class="preview-grid">
      ${pack.players.map((p) => `<div class="mini">${miniCard(p)}<span class="chance">${p.chance}%</span></div>`).join('')}
    </div>`);
}

// Pullik ochish: avval valyuta tanlanadi
async function payAndOpen(packId, count, price) {
  const cur = await askCurrency(price);
  if (!cur) return;
  return startOpen(packId, count, price, false, cur);
}

async function startOpen(packId, count, price, useBonus, currency = 'coin') {
  const bal = currency === 'gold' ? state.me.goldCoins ?? 0 : state.me.coins;
  if (!useBonus && bal < price) return toast(currency === 'gold' ? 'Oltin coin yetarli emas' : 'Coin yetarli emas');
  closeSheet();

  const pack = await api(`/packs/${packId}`);
  const key = newKey();
  const result = await api(`/packs/${packId}/open`, { method: 'POST', body: { useBonus, count, currency }, key });

  await playOpening(result.players, pack.players.length ? pack.players : result.players, { ...pack.flags, ...result.flags });
  state.me.coins = result.coins;
  state.me.goldCoins = result.goldCoins ?? state.me.goldCoins;
  renderPacks(pack.category);
}

/* ---------- Ochish animatsiyasi ---------- */
// Davlat bayrog'i: o'yinchi yoki davlat nomi bo'yicha
const flagOf = (p, flags) => p.flagUrl || flags[p.country] || '';

function flagTile(p, flags) {
  const url = flagOf(p, flags);
  return `<div class="reel-flag">
    ${url ? `<img src="${esc(url)}" alt="">` : '<div class="rf-none">🏳️</div>'}
    <span>${esc(p.country || '—')}</span>
  </div>`;
}

// Katta bayroq (bosqich ko'rinishi)
function rvFlagBig(p, flags) {
  const url = flagOf(p, flags);
  return url
    ? `<img class="rv-flag" src="${esc(url)}" alt="">`
    : `<div class="rv-flag rv-flag-none">🏳️</div>`;
}

// Bosqichlar (eng yuqori reytingli o'yinchi uchun). Oxirgi bosqichda qolgan o'yinchilar ham chiqadi.
function openingSteps(won, flags, rest) {
  const restHtml = rest.length
    ? `<div class="rv-rest">${rest.map((p) => miniCard(p)).join('')}</div>`
    : '';
  return [
    `<div class="rv-label">Davlat</div>${rvFlagBig(won, flags)}<div class="rv-country">${esc(won.country || '—')}</div>`,
    `<div class="rv-label">Klub</div><div class="rv-chip">${esc(won.club || '—')}</div>`,
    `<div class="rv-label">Pozitsiya</div><div class="rv-pos-badge">${esc(won.position)}</div>`,
    `<div class="rv-card">${bigCard(won)}</div>${restHtml}`,
  ];
}

// players — ochilgan o'yinchilar (reyting bo'yicha, birinchisi animatsiyada)
function playOpening(players, pool, flags = {}) {
  return new Promise((resolve) => {
    const fx = $('#fx');
    const won = players[0];
    const rest = players.slice(1);
    const CARD = 104; // 96px tayl + 8px oraliq
    const items = [...Array.from({ length: 28 }, () => pool[Math.floor(Math.random() * pool.length)]), won];

    fx.innerHTML = `
      <div class="opening">
        <div class="reel-wrap">
          <div class="reel-marker"></div>
          <div class="reel" id="reel">${items.map((p) => flagTile(p, flags)).join('')}</div>
        </div>
        <div class="reveal" id="reveal" hidden>
          <div class="rv-steps" id="rvSteps"></div>
          <p class="reveal-title" id="rvTitle" hidden>${players.length > 1 ? `${players.length} ta yangi o'yinchi!` : "Yangi o'yinchi!"}</p>
          <button class="btn" id="fxNext">Davom etish</button>
        </div>
      </div>`;

    const reel = $('#reel');
    const wrapWidth = reel.parentElement.clientWidth;
    const offset = (items.length - 1) * CARD + CARD / 2 - wrapWidth / 2;

    reel.style.transition = 'transform 3.2s cubic-bezier(.12,.7,.08,1)';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      reel.style.transform = `translateX(${-offset}px)`;
    }));

    if (tg?.HapticFeedback) tg.HapticFeedback.impactOccurred('medium');

    const steps = openingSteps(won, flags, rest);
    let idx = 0;
    const show = (i) => {
      const box = $('#rvSteps');
      if (!box) return;
      box.innerHTML = `<div class="rv-step">${steps[i]}</div>`;
      const last = i === steps.length - 1;
      $('#rvTitle').hidden = !last;
      $('#fxNext').textContent = last ? 'Qabul qilish' : 'Davom etish';
      if (tg?.HapticFeedback) {
        if (last) tg.HapticFeedback.notificationOccurred(won.rating >= 90 ? 'success' : 'warning');
        else tg.HapticFeedback.impactOccurred('light');
      }
    };

    // Reel to'xtagach birinchi bosqich (davlat bayrog'i) chiqadi
    setTimeout(() => {
      if (!$('#reveal')) return;
      $('#reveal').hidden = false;
      show(0);
    }, 3300);

    $('#fxNext').onclick = () => {
      if (idx < steps.length - 1) {
        idx++;
        show(idx);
        return;
      }
      fx.innerHTML = '';
      resolve();
    };
  });
}

/* ---------- SOTUV: o'yinchilar ---------- */
// renderMarket (coins.js) sub-tab tanlaganda shu funksiyani chaqiradi
async function renderMarketPlayers() {
  await refreshMe();
  const items = await api('/market');
  setView(`
    <header class="page-head">
      <h2>Sotuv</h2>
      ${balancePill()}
    </header>
    ${marketChips('players')}
    <div class="grid">
      ${items.map((l) => `
        <div class="market-item">
          ${miniCard(l.player)}
          <button class="btn small full" data-action="buy" data-id="${l.id}" data-price="${l.price}">🪙 ${l.price}</button>
        </div>`).join('') || '<div class="empty" style="grid-column:1/-1">Hozircha sotuvda o\'yinchi yo\'q</div>'}
    </div>`);
}

async function buyListing(listingId, price) {
  const cur = await askCurrency(price);
  if (!cur) return;
  const label = cur === 'gold' ? 'oltin coin' : 'coin';
  const ok = await confirmDialog(`${Number(price).toLocaleString('uz-UZ')} ${label} evaziga sotib olasizmi?`);
  if (!ok) return;
  const r = await api(`/market/${listingId}/buy`, { method: 'POST', body: { currency: cur }, key: newKey() });
  state.me.coins = r.coins;
  state.me.goldCoins = r.goldCoins ?? state.me.goldCoins;
  toast(`Sotib olindi: ${r.player.name} ✅`);
  renderMarket('players');
}

/* ---------- REYTING ---------- */
async function renderRankings() {
  const [list, fr] = await Promise.all([api('/rankings'), api('/friends')]);
  setView(`
    <header class="page-head"><h2>Reyting</h2></header>
    ${friendsBlockHtml(fr)}
    <h3 class="section-title">Top klublar</h3>
    <div class="rank-list">
      ${list.map((r) => `
        <button class="rank-row ${r.isMe ? 'me' : ''}" data-action="profile" data-id="${r.id}">
          <span class="rank-no ${r.rank <= 3 ? 'top' : ''}">${r.rank}</span>
          ${avatarSlot(r.id, r.name, 'avatar sm')}
          <span class="rank-name">${esc(r.name)}<small>${r.username ? '@' + esc(r.username) : ''}</small></span>
          <b class="rank-pts">${r.points}</b>
          ${rankRelBtn(fr, r)}
        </button>`).join('') || '<div class="empty">Hozircha klublar yo\'q</div>'}
    </div>`);
}

async function showUserProfile(userId) {
  const p = await api(`/users/${userId}/profile`);
  openSheet(`
    <div class="sheet-head">
      ${avatarSlot(p.id, p.firstName, 'avatar lg')}
      <h3>${esc(p.club.name)}</h3>
      ${p.telegramLink ? `<button class="username" data-action="link" data-id="${p.telegramLink}">@${esc(p.username)}</button>` : ''}
      <span class="muted">🏆 ${p.points} ball</span>
    </div>
    <h4>Oxirgi o'yinchilar</h4>
    <div class="grid5">
      ${p.lastPlayers.map(miniCard).join('') || '<div class="muted">Hali o\'yinchi yo\'q</div>'}
    </div>`);
}

/* ---------- Navigatsiya ---------- */
const RENDER = {
  profile: renderProfile,
  club: () => renderClub(),
  market: () => renderMarket(),
  rankings: renderRankings,
  match: () => renderMatch(),
  news: () => renderNews(),
  admin: () => renderAdmin(),
};

async function go(tab) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  view.innerHTML = '<div class="loading">Yuklanmoqda…</div>';
  window.scrollTo(0, 0);
  try {
    await RENDER[tab]();
  } catch (err) {
    view.innerHTML = `<div class="empty">⚠️ ${esc(err.message)}</div>`;
  }
}

document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => go(btn.dataset.tab)));

// Umumiy tugmalar (profil, paketlar, reyting, sheet)
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-friend]')) return; // do'st tugmalari friends.js da
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const { action, id, price, bonus } = el.dataset;

  try {
    switch (action) {
      case 'section': return id === 'upgrade' ? renderUpgrade() : renderPacks(id);
      case 'back': return renderProfile();
      case 'preview': return showPreview(id);
      case 'openMenu': return openPackMenu(id);
      case 'payOpen': return payAndOpen(id, Number(el.dataset.count) || 1, Number(price));
      case 'curPick': return pickCurrencyDone(el.dataset.cur);
      case 'open': return startOpen(id, Number(el.dataset.count) || 1, Number(price), bonus === 'true');
      case 'buy': return buyListing(id, Number(price));
      case 'profile': return showUserProfile(id);
      case 'link': return openLink(id);
      case 'closeSheet': return closeSheet();
    }
  } catch (err) {
    toast(err.message);
  }
});

/* ---------- Ishga tushirish ---------- */
refreshMe()
  .then((me) => {
    if (me.role === 'admin') document.querySelector('.tab[data-tab="admin"]').hidden = false;
  })
  .catch(() => {});

go('profile').catch(() => {
  view.innerHTML = '<div class="empty">🔒 Ruxsat yo\'q<br><small>Ilovani Telegram ichidan oching</small></div>';
});
