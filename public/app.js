const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();

const INIT = tg?.initData || '';
const view = document.getElementById('view');
const state = { me: null, avatars: {}, club: null };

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

function miniCard(p) {
  return `<div class="pcard ${tier(p.rating)}">
    <span class="pc-rating">${p.rating}</span>
    <span class="pc-pos">${esc(p.position)}</span>
    <div class="pc-photo">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="">` : letter(p.name)}</div>
    <div class="pc-name">${esc(p.name)}</div>
  </div>`;
}

function bigCard(p) {
  return `<div class="pcard gold">
    <span class="pc-rating">${p.rating}</span>
    <span class="pc-pos">${esc(p.position)}</span>
    <div class="pc-photo">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="">` : letter(p.name)}</div>
    <div class="pc-name">${esc(p.name)}</div>
    <div class="sub">${esc(p.club)} · ${esc(p.country)}</div>
    <div class="sub">#${p.code} · ${esc(p.mood)}</div>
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
        <span class="sec-ico">📦</span><b>Box Draw</b><small>Packlarni oching</small>
      </button>
      <button class="sec-card icons" data-action="section" data-id="icons">
        <span class="sec-ico">⭐</span><b>Icon Players</b><small>Maxsus packlar</small>
      </button>
    </section>
    <section class="stats-row">
      <div><b>${me.coins}</b><span>Coin</span></div>
      <div><b>${me.points}</b><span>Ball</span></div>
      <div><b>${me.ownedCount}</b><span>O'yinchi</span></div>
    </section>`);
}

/* ---------- PACKLAR (Box / Icon) ---------- */
function packCard(p) {
  const free = p.bonusQuantity > 0;
  return `<article class="pack ${p.category}">
    <div class="pack-art">${p.category === 'box' ? '📦' : '⭐'}</div>
    <div class="pack-info">
      <b>${esc(p.name)}</b>
      <small>${p.playerCount} ta o'yinchi${p.description ? ' · ' + esc(p.description) : ''}</small>
      <div class="pack-price">${free ? `🎁 ${p.bonusQuantity} ta bepul` : `🪙 ${p.price}`}</div>
    </div>
    <div class="pack-actions">
      <button class="icon-btn" data-action="preview" data-id="${p.id}" title="Ko'rish">🔍</button>
      <button class="btn small" data-action="open" data-id="${p.id}" data-price="${p.price}" data-bonus="${free}">
        ${free ? 'Bepul' : 'Ochish'}
      </button>
    </div>
  </article>`;
}

async function renderPacks(category) {
  await refreshMe();
  const title = category === 'box' ? 'Box Draw' : 'Icon Players';
  const packs = await api(`/packs?category=${category}`);
  setView(`
    <header class="page-head">
      <button class="back" data-action="back">‹</button>
      <h2>${title}</h2>
      <span class="coin-pill">🪙 ${state.me.coins}</span>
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

async function startOpen(packId, price, useBonus) {
  if (!useBonus && state.me.coins < price) return toast('Coin yetarli emas');

  const pack = await api(`/packs/${packId}`);
  const key = newKey(); // bir xil ochish uchun bir xil kalit — qayta urinishda ikkilanmaydi
  const result = await api(`/packs/${packId}/open`, { method: 'POST', body: { useBonus }, key });

  await playOpening(result.player, pack.players.length ? pack.players : [result.player]);
  state.me.coins = result.coins;
  renderPacks(pack.category);
}

/* ---------- Ochish animatsiyasi ---------- */
function playOpening(won, pool) {
  return new Promise((resolve) => {
    const fx = $('#fx');
    const CARD = 104; // 96px karta + 8px oraliq
    const items = [...Array.from({ length: 28 }, () => pool[Math.floor(Math.random() * pool.length)]), won];

    fx.innerHTML = `
      <div class="opening">
        <div class="reel-wrap">
          <div class="reel-marker"></div>
          <div class="reel" id="reel">${items.map(miniCard).join('')}</div>
        </div>
        <div class="reveal" id="reveal" hidden>
          <div class="reveal-card">${bigCard(won)}</div>
          <p class="reveal-title">Yangi o'yinchi!</p>
          <button class="btn" id="fxClose">Davom etish</button>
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

    setTimeout(() => {
      $('#reveal').hidden = false;
      if (tg?.HapticFeedback) tg.HapticFeedback.notificationOccurred(won.rating >= 90 ? 'success' : 'warning');
    }, 3300);

    $('#fxClose').onclick = () => {
      fx.innerHTML = '';
      resolve();
    };
  });
}

/* ---------- KLUB ---------- */
async function renderClub() {
  const data = await api('/club');
  const sel = new Set(data.lineup);

  const paint = () => {
    const chosen = data.players.filter((o) => sel.has(o.ownedId));
    const ready = sel.size === data.lineupSize;
    setView(`
      <header class="page-head"><h2>Klub</h2></header>
      <form class="name-form" id="nameForm">
        <input id="clubName" maxlength="24" value="${esc(data.club.name)}" />
        <button class="btn small" type="submit">Saqlash</button>
      </form>

      <section class="lineup ${ready ? 'active' : 'inactive'}">
        <div class="lineup-head">
          <b>Startap lineup</b>
          <span>${sel.size}/${data.lineupSize} · ${ready ? '✅ Faol' : 'Faol emas'}</span>
        </div>
        <div class="slots">
          ${Array.from({ length: data.lineupSize }, (_, i) => {
            const o = chosen[i];
            return o
              ? `<div class="slot filled" data-action="toggle" data-id="${o.ownedId}">${miniCard(o.player)}</div>`
              : `<div class="slot">+</div>`;
          }).join('')}
        </div>
        <button class="btn full" data-action="saveLineup" ${ready ? '' : 'disabled'}>Lineupni saqlash</button>
      </section>

      <h3 class="section-title">Mening o'yinchilarim (${data.players.length})</h3>
      <div class="grid">
        ${data.players.map((o) => {
          const on = sel.has(o.ownedId);
          const blocked = !on && sel.size >= data.lineupSize;
          return `<div class="pick ${on ? 'on' : ''} ${blocked ? 'blocked' : ''}" data-action="toggle" data-id="${o.ownedId}">${miniCard(o.player)}</div>`;
        }).join('') || '<div class="empty" style="grid-column:1/-1">Hali o\'yinchi yo\'q. Box Draw dan pack oching.</div>'}
      </div>`);

    $('#nameForm').onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const r = await api('/club/name', { method: 'PUT', body: { name: $('#clubName').value } });
        data.club.name = r.name;
        toast('Klub nomi saqlandi ✅');
      } catch (err) {
        toast(err.message);
      }
    };
  };

  state.club = {
    toggle(ownedId) {
      if (sel.has(ownedId)) sel.delete(ownedId);
      else if (sel.size >= data.lineupSize) return toast(`Faqat ${data.lineupSize} ta o'yinchi tanlash mumkin`);
      else sel.add(ownedId);
      paint();
    },
    async save() {
      await api('/club/lineup', { method: 'PUT', body: { ownedIds: [...sel] } });
      data.lineup = [...sel];
      toast('Lineup faollashtirildi ✅');
      paint();
    },
  };

  paint();
}

/* ---------- SOTUV ---------- */
async function renderMarketPlayers() {
  await refreshMe();
  const items = await api('/market');
  setView(`
    <header class="page-head">
      <h2>Sotuv</h2>
      <span class="coin-pill">🪙 ${state.me.coins}</span>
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
  if (state.me.coins < price) return toast('Coin yetarli emas');
  const ok = await confirmDialog(`${price} coin evaziga sotib olasizmi?`);
  if (!ok) return;
  const r = await api(`/market/${listingId}/buy`, { method: 'POST', key: newKey() });
  state.me.coins = r.coins;
  toast(`Sotib olindi: ${r.player.name} ✅`);
  renderMarket();
}

/* ---------- REYTING ---------- */
async function renderRankings() {
  const list = await api('/rankings');
  setView(`
    <header class="page-head"><h2>Reyting</h2></header>
    <div class="rank-list">
      ${list.map((r) => `
        <button class="rank-row ${r.isMe ? 'me' : ''}" data-action="profile" data-id="${r.id}">
          <span class="rank-no ${r.rank <= 3 ? 'top' : ''}">${r.rank}</span>
          ${avatarSlot(r.id, r.name, 'avatar sm')}
          <span class="rank-name">${esc(r.name)}<small>${r.username ? '@' + esc(r.username) : ''}</small></span>
          <b class="rank-pts">${r.points}</b>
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
  club: renderClub,
  market: () => renderMarket(),
  rankings: renderRankings,
  admin: () => renderAdmin(),
};

async function go(tab) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  state.club = null;
  view.innerHTML = '<div class="loading">Yuklanmoqda…</div>';
  window.scrollTo(0, 0);
  try {
    await RENDER[tab]();
  } catch (err) {
    view.innerHTML = `<div class="empty">⚠️ ${esc(err.message)}</div>`;
  }
}

document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => go(btn.dataset.tab)));

// Barcha tugmalar bitta joyda boshqariladi
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const { action, id, price, bonus } = el.dataset;

  try {
    switch (action) {
      case 'section': return renderPacks(id);
      case 'back': return renderProfile();
      case 'preview': return showPreview(id);
      case 'open': return startOpen(id, Number(price), bonus === 'true');
      case 'buy': return buyListing(id, Number(price));
      case 'profile': return showUserProfile(id);
      case 'link': return openLink(id);
      case 'toggle': return state.club?.toggle(id);
      case 'saveLineup': return state.club?.save();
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
