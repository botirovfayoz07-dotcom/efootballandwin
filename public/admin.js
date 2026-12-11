// Admin panel — faqat role === 'admin' bo'lganlarga ko'rinadi.
// Barcha amallar serverda ham requireAdmin bilan himoyalangan.

const ADMIN = { section: 'players', data: {} };
const POSITIONS = ['CF', 'SS', 'LWF', 'RWF', 'AMF', 'LMF', 'RMF', 'CMF', 'DMF', 'LB', 'RB', 'CB', 'GK'];
const MOODS = ['Great', 'Good', 'Normal', 'Poor', 'Terrible'];
const SECTIONS = {
  dashboard: 'Statistika',
  players: "O'yinchilar",
  packs: 'Packlar',
  users: 'Foydalanuvchilar',
  market: 'Sotuv',
  news: 'Yangiliklar',
  reset: 'Reset',
  rating: 'Reyting',
  subscription: 'Kanal obunasi',
  miniMatch: 'Online Match',
  botClubs: 'Clubs',
  tournaments: 'Turnirlar boshqaruvi',
};

const adminBody = () => document.getElementById('adminBody');
const reload = () => renderAdmin();
const val = (v) => esc(v ?? '');
const findUser = (id) => ADMIN.data.users?.find((u) => u.id === id);

/* ---------- Form yasovchilar ---------- */
function field(name, label, value = '', type = 'text') {
  return `<label class="field"><span>${label}</span>
    <input name="${name}" type="${type}" value="${val(value)}" ${type === 'number' ? 'step="any"' : ''}></label>`;
}

function textArea(name, label, value = '') {
  return `<label class="field"><span>${label}</span><textarea name="${name}" rows="4">${val(value)}</textarea></label>`;
}

function select(name, label, options, current) {
  return `<label class="field"><span>${label}</span>
    <select name="${name}">${options.map((o) => `<option value="${o}" ${o === current ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
}

function check(name, label, on) {
  return `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}> ${label}</label>`;
}

function userSelect(users) {
  return `<label class="field"><span>Foydalanuvchi / Bot klub</span><select name="userId">
    ${users.map((u) => `<option value="${u.id}">${u.isBot ? `🤖 Bot: ${esc(u.clubName || u.firstName)}` : `${esc(u.firstName)} ${u.username ? '@' + esc(u.username) : ''}`}</option>`).join('')}
  </select></label>`;
}

// Formadagi qiymatlarni obyektga aylantiradi
function readForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'number') out[el.name] = el.value === '' ? null : Number(el.value);
    else out[el.name] = el.value;
  }
  return out;
}

/* ---------- Asosiy ko'rinish ---------- */
// Admin menyusi: asosiy bo'limlar, ichida kichik bo'limlar
const ADMIN_GROUPS = [
  ['Statistika', ['dashboard']],
  ['Database', ['players', 'clubs', 'countries']],
  ['Packlar', ['packs']],
  ['Foydalanuvchilar', ['users', 'reset', 'subscription']],
  ['Shop', ['market', 'coins', 'payments', 'boosts']],
  ['News', ['news']],
  ['Taktics', ['formations', 'managers']],
  ['Online Match', ['miniMatch', 'rating']],
  ['Turnirlar', ['tournaments']],
  ['Switch Klub', ['botClubs']],
  ['Kayfiyat', ['moods']],
  ['Bonuslar', ['referral', 'general', 'hozir', 'dailyBonus']],
  ['Audit log', ['logs']],
];

// Mavjud bo'limlardan iborat guruhlar; ro'yxatda yo'q bo'limlar "Boshqa" ga tushadi
function visibleGroups() {
  const known = new Set(ADMIN_GROUPS.flatMap(([, keys]) => keys));
  const rest = Object.keys(SECTIONS).filter((k) => !known.has(k));
  const all = rest.length ? [...ADMIN_GROUPS, ['Boshqa', rest]] : ADMIN_GROUPS;
  return all.map(([name, keys]) => [name, keys.filter((k) => SECTIONS[k])]).filter(([, keys]) => keys.length);
}

function renderAdmin() {
  const groups = visibleGroups();
  let gi = groups.findIndex(([, keys]) => keys.includes(ADMIN.section));
  if (gi < 0) {
    gi = 0;
    ADMIN.section = groups[0][1][0];
  }
  const subKeys = groups[gi][1];
  setView(`
    <header class="page-head"><h2>Admin</h2></header>
    <nav class="chips">
      ${groups.map(([name], i) => `<button class="chip ${i === gi ? 'on' : ''}" data-admin="group" data-id="${i}">${name}</button>`).join('')}
    </nav>
    ${subKeys.length > 1 ? `<nav class="chips sub-chips">
      ${subKeys.map((k) => `<button class="chip ${ADMIN.section === k ? 'on' : ''}" data-admin="section" data-id="${k}">${SECTIONS[k]}</button>`).join('')}
    </nav>` : ''}
    <div id="adminBody"></div>`);
  return SECTION_RENDER[ADMIN.section]();
}

const SECTION_RENDER = {
  dashboard: secDashboard,
  players: secPlayers,
  packs: secPacks,
  users: () => secUsers(''),
  market: secMarket,
  news: secNews,
  reset: secReset,
};

/* ---------- Statistika / Analitika ---------- */
async function secDashboard() {
  const s = await api('/admin/dashboard-stats');
  const fmtN = (n) => Number(n || 0).toLocaleString('uz-UZ');
  adminBody().innerHTML = `
    <div class="toolbar" style="justify-content:space-between">
      <b>📊 Loyiha umumiy ko‘rsatkichlari</b>
      <button class="btn small" data-admin="dashRefresh">🔄 Yangilash</button>
    </div>
    <div class="stats-row" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin-bottom:10px">
      <div><b>${fmtN(s.users.totalHumans)}</b><span>Foydalanuvchilar</span></div>
      <div><b>${fmtN(s.users.active24h)} / ${fmtN(s.users.active7d)}</b><span>Faol (24s / 7k)</span></div>
      <div><b>${fmtN(s.users.bots)}</b><span>Bot klublar</span></div>
      <div><b>${fmtN(s.users.suspended)}</b><span>Bloklangan</span></div>
    </div>
    <div class="stats-row" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin-bottom:10px">
      <div><b>${fmtN(s.users.totalCoins)}</b><span>Jami Coin</span></div>
      <div><b>${fmtN(s.users.totalGold)}</b><span>Jami Gold Coin</span></div>
      <div><b>${fmtN(s.matches.liveNow)}</b><span>Jonli matchlar</span></div>
      <div><b>${fmtN(s.matches.finishedToday)} / ${fmtN(s.matches.finishedTotal)}</b><span>Match (24s / Jami)</span></div>
    </div>
    <div class="stats-row" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin-bottom:10px">
      <div><b>${fmtN(s.packs.openedToday)} / ${fmtN(s.packs.openedTotal)}</b><span>Pack (24s / Jami)</span></div>
      <div><b>${fmtN(s.payments.pending)} / ${fmtN(s.payments.approvedToday)}</b><span>Chek (Kutil. / 24s)</span></div>
      <div><b>${fmtN(s.market.userActive)} / ${fmtN(s.market.userSold)}</b><span>P2P Bozor (Faol / Sot.)</span></div>
      <div><b>${fmtN(s.tournaments.active)} / ${fmtN(s.tournaments.upcoming)}</b><span>Turnir (Faol / Yangi)</span></div>
    </div>
    <div class="row-card">
      <div><b>Katalog</b><small>${fmtN(s.catalog.players)} ta o'yinchi · ${fmtN(s.catalog.packs)} ta pack · Bozor jami faol: ${fmtN(s.market.activeAll)}</small></div>
    </div>`;
}

/* ---------- O'yinchilar ---------- */
async function secPlayers() {
  const list = await api('/admin/players');
  ADMIN.data.players = list;
  adminBody().innerHTML = `
    <div class="toolbar" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn small" data-admin="playerNew">+ Yangi o'yinchi</button>
        <button class="btn small secondary" data-admin="playersResync" ${list.length ? '' : 'disabled'}>🔄 Pozitsiyalarni yangilash</button>
        <button class="btn small secondary" data-admin="playersExportJson" ${list.length ? '' : 'disabled'}>📤 JSON</button>
        <button class="btn small secondary" data-admin="playersExportCsv" ${list.length ? '' : 'disabled'}>📊 CSV</button>
        <button class="btn small secondary" data-admin="playersImportOpen">📥 Import</button>
      </div>
      <button class="btn small danger" data-admin="playersClearAll" ${list.length ? '' : 'disabled'}>🗑️ Bazani tozalash (${list.length})</button>
    </div>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>#</th><th>O'yinchi</th><th>Reyting</th><th>Narx</th><th>Tur</th><th></th></tr></thead>
      <tbody>${list.map((p) => `
        <tr class="${p.isActive ? '' : 'off'}">
          <td>#${p.code}</td>
          <td>${esc(p.name)}<small>${esc(p.club)} · ${esc(p.position)}</small></td>
          <td>${p.rating}</td><td>${p.price}</td><td>${p.category}</td>
          <td><button class="icon-btn sm" data-admin="playerEdit" data-id="${p.id}">✏️</button>
          <button class="icon-btn sm" data-admin="playerDelete" data-id="${p.id}" title="O'chirish">🗑️</button></td>
        </tr>`).join('') || '<tr><td colspan="6">Bo\'sh</td></tr>'}
      </tbody>
    </table></div>`;
}

const STAT_FIELDS = [
  ['attAwareness', 'Hujum ongi (att.awareness)'], ['ballControl', 'To‘pni boshqarish'], ['dribbling', 'Dribbling'],
  ['tightPossession', 'Tight possession'], ['lowPass', 'Past uzatma'], ['loftedPass', 'Baland uzatma'],
  ['finishing', 'Zarba'], ['heading', 'Kallada'], ['setPieceTaking', 'Standart zarba'], ['curl', 'Curl'],
  ['speed', 'Tezlik'], ['acceleration', 'Tezlanish'], ['kickingPower', 'Zarba kuchi'], ['jumping', 'Sakrash'],
  ['physicalContact', 'Jismoniy to‘qnash.'], ['balance', 'Muvozanat'], ['stamina', 'Chidamlilik'],
  ['defAwareness', 'Himoya ongi'], ['defEngage', 'Himoyaga kirish'], ['tackling', 'Tackling'], ['aggression', 'Agressiya'],
  ['gkAwareness', 'GK ong'], ['gkCatching', 'GK ushlash'], ['gkParrying', 'GK qaytarish'], ['gkReflexes', 'GK refleks'], ['gkReach', 'GK yetib olish'],
];

function statsBlock(stats = {}) {
  return `<details class="stats-block"><summary>Statistika (0–99)</summary>
    <div class="row" style="flex-wrap:wrap">
      ${STAT_FIELDS.map(([k, label]) => field(`st_${k}`, label, stats[k] ?? '', 'number')).join('')}
    </div></details>`;
}

function playerForm(p = {}) {
  // Yangi o'yinchi faqat kanal posti havolasi orqali qo'shiladi: barcha ma'lumotlar postdan olinadi
  const isNew = !p.id;
  if (isNew) {
    openSheet(`
      <h3>Yangi o'yinchi (Kanal yoki eFHUB)</h3>
      <form class="admin-form" data-admin-form="player" data-id="">
        <label class="field"><span>Kanal posti yoki eFHUB havolasi (URL)</span>
          <input name="channelUrl" type="text" placeholder="https://efhub.com/players/... yoki https://t.me/...">
        </label>
        <p class="muted" style="font-size:12px"><b>eFHUB linki</b> yuborilsa barcha statlar va rasm avtomatik tortiladi hamda kanalga zaxira post tashlanadi (keyin efhub.com ishlamay qolsa ham kanaldan olinadi).<br><b>Telegram kanal posti</b> bo‘lsa post tartibi: reyting, 26 statistika, ism, pozitsiya, narx, max reyting, klub, davlat va rasm.</p>
        <button class="btn full" type="submit">Qo'shish</button>
      </form>`);
    return;
  }
  openSheet(`
    <h3>O'yinchini tahrirlash</h3>
    <form class="admin-form" data-admin-form="player" data-id="${p.id}">
      ${field('name', 'Ism', p.name)}
      ${nameSelect('club', 'Klub', (ADMIN.data.clubs || []).map((c) => c.name), p.club)}
      ${nameSelect('country', 'Davlat', (ADMIN.data.countries || []).map((c) => c.name), p.country)}
      <div class="row">
        ${select('position', 'Pozitsiya', POSITIONS.includes(p.position) || !p.position ? POSITIONS : [...POSITIONS, p.position], p.position || 'CF')}
        ${categorySelect('category', 'Turi', p.category || 'box')}
      </div>
      <div class="row">
        ${field('rating', 'Reyting', p.rating ?? 80, 'number')}
        ${field('maxRating', 'Maksimal reyting (bo‘sh = 120)', p.maxRating ?? '', 'number')}
        ${field('price', 'Narx', p.price ?? 1000, 'number')}
      </div>
      ${imageField('photoUrl', 'Rasm', p.photoUrl)}
      <div style="margin:6px 0;padding:8px;border-radius:10px;background:rgba(255,255,255,.04)">
        <label class="field"><span>eFHUB havolasi yoki ID (pozitsiya va statlarni yangilash uchun)</span>
          <input name="efhubUrl" type="text" value="${val(p.efhubId || '')}" placeholder="https://efhub.com/players/... yoki ID">
        </label>
        <button type="button" class="btn small secondary" data-admin="playerResyncOne" data-id="${p.id}">🔄 eFHUB dan yangilash</button>
      </div>
      ${Array.isArray(p.additionalPositions) && p.additionalPositions.length
        ? `<div class="muted" style="font-size:12px">Qo'shimcha pozitsiyalar: ${p.additionalPositions.map((a) => `${esc(a.position)} (${Number(a.familiarity) === 1 ? 'qisman' : "to'liq"})`).join(', ')}</div>`
        : ''}
      ${statsBlock(p.stats)}
      ${check('isActive', 'Faol', p.isActive)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
}

/* ---------- Packlar ---------- */
async function secPacks() {
  const [packs, players] = await Promise.all([api('/admin/packs'), api('/admin/players')]);
  ADMIN.data.packs = packs;
  ADMIN.data.players = players;
  adminBody().innerHTML = `
    <div class="toolbar"><button class="btn small" data-admin="packNew">+ Yangi pack</button></div>
    <div class="list">${packs.map((p) => `
      <div class="row-card ${p.isActive ? '' : 'off'}">
        <div><b>${esc(p.name)}</b><small>${p.category} · ${p.entries.length} o'yinchi · 🪙 ${p.price}</small></div>
        <div class="row-actions">
          <button class="icon-btn sm" data-admin="packEdit" data-id="${p.id}">✏️</button>
          <button class="icon-btn sm" data-admin="packGrant" data-id="${p.id}" title="Bonus berish">🎁</button>
          <button class="icon-btn sm" data-admin="packDelete" data-id="${p.id}" title="O'chirish">🗑️</button>
        </div>
      </div>`).join('') || '<div class="empty">Pack yo\'q</div>'}</div>`;
}

const PACK_MIN_PLAYERS = 6;
const PACK_MAX_PLAYERS = 150;

function packForm(pack = {}) {
  const current = new Map((pack.entries || []).map((e) => [e.playerId, e]));
  const players = (ADMIN.data.players || []).filter((p) => p.isActive);
  openSheet(`
    <h3>${pack.id ? 'Packni tahrirlash' : 'Yangi pack'}</h3>
    <form class="admin-form" data-admin-form="pack" data-id="${pack.id || ''}">
      ${field('name', 'Nomi', pack.name)}
      <div class="row">
        ${categorySelect('category', 'Turi', pack.category || 'box')}
        ${field('price', 'Narx: 1x (0 = faqat Free)', pack.price ?? 500, 'number')}
        ${field('openLimit', 'Ochish limiti (har user, 0 = cheksiz)', pack.openLimit ?? 0, 'number')}
      </div>
      <p class="muted">Valyuta: standart (box) packlar — 🪙 coin, qolgan turlar — 🥇 oltin coin. Agar narx <b>0</b> qo'yilsa, sotib olish yopiladi — faqat Free imkoniyat bilan ochiladi.</p>
      ${textArea('description', 'Tavsif', pack.description)}
      ${check('isActive', `Faol (faol packda ${PACK_MIN_PLAYERS}–${PACK_MAX_PLAYERS} o'yinchi bo'lishi kerak)`, pack.id ? pack.isActive : true)}
      <h4>O'yinchilar (tanlangan: <span id="packSelCount">${current.size}</span> / ${PACK_MAX_PLAYERS}) — 1x va 5x vazni ixtiyoriy</h4>
      <div class="search" style="margin-bottom:6px">
        <input id="packPlayerSearch" type="search" placeholder="O'yinchi ismi, kodi yoki pozitsiya…">
      </div>
      ${check('packSelectedOnly', 'Faqat tanlanganlarni ko\'rsatish', false)}
      <div class="pl-head"><span>O'yinchi</span><div class="pl-weights"><small>1x/3x</small><small>5x</small></div></div>
      <div class="pl-list">
        ${players.map((p) => {
          const entry = current.get(p.id);
          const hay = `${p.code} ${p.name} ${p.position} ${p.rating}`.toLowerCase();
          return `<div class="pl-row" data-hay="${esc(hay)}">
            <label class="check"><input type="checkbox" name="pl" value="${p.id}" ${entry ? 'checked' : ''}> #${p.code} ${esc(p.name)} · ${esc(p.position)} · ${p.rating}</label>
            <div class="pl-weights">
              <input class="w" type="number" min="1" name="w_${p.id}" placeholder="1x" title="1x va 3x ochish vazni" value="${entry?.weight ?? ''}">
              <input class="w" type="number" min="1" name="w5_${p.id}" placeholder="5x" title="5x ochish vazni (bo'sh = 1x bilan bir xil)" value="${entry?.weight5x ?? ''}">
            </div>
          </div>`;
        }).join('')}
      </div>
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
  const sheet = document.getElementById('sheet');
  const formEl = sheet?.querySelector('form');
  const applyPackFilter = () => {
    const q = String(document.getElementById('packPlayerSearch')?.value || '').trim().toLowerCase();
    const onlySel = !!formEl?.querySelector('input[name="packSelectedOnly"]')?.checked;
    formEl?.querySelectorAll('.pl-row').forEach((row) => {
      const checked = !!row.querySelector('input[name="pl"]')?.checked;
      const hay = row.dataset.hay || '';
      const show = (!onlySel || checked) && (!q || hay.includes(q));
      row.style.display = show ? '' : 'none';
    });
  };
  document.getElementById('packPlayerSearch')?.addEventListener('input', applyPackFilter);
  formEl?.addEventListener('change', (e) => {
    if (e.target.name === 'packSelectedOnly') return applyPackFilter();
    if (e.target.name !== 'pl') return;
    const cnt = sheet.querySelectorAll('input[name="pl"]:checked').length;
    const el = document.getElementById('packSelCount');
    if (el) el.textContent = String(cnt);
    if (formEl.querySelector('input[name="packSelectedOnly"]')?.checked) applyPackFilter();
  });
}

async function grantForm(packId) {
  const users = await api('/admin/users?includeBots=1');
  ADMIN.data.users = users;
  openSheet(`
    <h3>Bonus pack berish</h3>
    <form class="admin-form" data-admin-form="grant" data-id="${packId}">
      <label class="field"><span>Kimga berilsin</span><select name="userId">
        <option value="__all__">🌍 Hammaga (barcha foydalanuvchilarga)</option>
        ${users.map((u) => `<option value="${u.id}">${u.isBot ? `🤖 Bot: ${esc(u.clubName || u.firstName)}` : `${esc(u.firstName)} ${u.username ? '@' + esc(u.username) : ''}`}</option>`).join('')}
      </select></label>
      ${field('quantity', 'Soni', 1, 'number')}
      ${check('includeBots', 'Hammaga berilganda Bot klublarga ham qo‘shilsin', false)}
      <button class="btn full" type="submit">Berish</button>
    </form>`);
}

/* ---------- Foydalanuvchilar ---------- */
async function secUsers(q = '') {
  const users = await api('/admin/users' + (q ? `?q=${encodeURIComponent(q)}` : ''));
  ADMIN.data.users = users;
  adminBody().innerHTML = `
    <form class="search" data-admin-form="search">
      <input name="q" value="${val(q)}" placeholder="Ism yoki @username">
      <button class="btn small" type="submit">Qidirish</button>
    </form>
    <div class="list">${users.map((u) => `
      <div class="row-card">
        <div><b>${esc(u.firstName)} ${u.role === 'admin' ? '👑' : ''}</b>
          <small>${u.username ? '@' + esc(u.username) : '—'} · 🪙 ${u.coins} · 🥇 ${u.goldCoins ?? 0} · 🏆 ${u.points}${u.suspended ? ' · 🚫 bloklangan' : ''}</small></div>
        <div class="row-actions wrap">
          <button class="icon-btn sm" data-admin="balance" data-id="${u.id}" title="Balans">💰</button>
          <button class="icon-btn sm" data-admin="givePlayer" data-id="${u.id}" title="O'yinchi berish">➕</button>
          <button class="icon-btn sm" data-admin="collection" data-id="${u.id}" title="Kolleksiya">🗂️</button>
          <button class="icon-btn sm" data-admin="resetUser" data-id="${u.id}" title="Tozalash">♻️</button>
          <button class="icon-btn sm" data-admin="userStats" data-id="${u.id}" title="Statistika">📊</button>
          ${u.role === 'admin' ? '' : `<button class="icon-btn sm" data-admin="${u.suspended ? 'reactivate' : 'suspend'}" data-id="${u.id}" title="${u.suspended ? 'Blokdan chiqarish' : 'Bloklash'}">${u.suspended ? '✅' : '🚫'}</button>`}
        </div>
      </div>`).join('') || '<div class="empty">Topilmadi</div>'}</div>`;
}

function balanceForm(u) {
  openSheet(`
    <h3>${esc(u.firstName)} · balans</h3>
    <p class="muted">Joriy: 🪙 ${u.coins} · 🥇 ${u.goldCoins ?? 0} · 🏆 ${u.points}. Manfiy qiymat ayiradi.</p>
    <form class="admin-form" data-admin-form="balance" data-id="${u.id}">
      ${field('coinsDelta', 'Coin (+/−)', 0, 'number')}
      ${field('goldDelta', 'Oltin coin (+/−)', 0, 'number')}
      ${field('pointsDelta', 'Ball (+/−)', 0, 'number')}
      <button class="btn full" type="submit">Qo'llash</button>
    </form>`);
}

async function givePlayerForm(u) {
  const players = (ADMIN.data.players || (await api('/admin/players'))).filter((p) => p.isActive);
  openSheet(`
    <h3>${esc(u.firstName)}ga o'yinchi berish</h3>
    <form class="admin-form" data-admin-form="givePlayer" data-id="${u.id}">
      <label class="field"><span>O'yinchi</span><select name="playerId">
        ${players.map((p) => `<option value="${p.id}">#${p.code} ${esc(p.name)} (${p.rating})</option>`).join('')}
      </select></label>
      <button class="btn full" type="submit">Berish</button>
    </form>`);
}

async function collectionSheet(u) {
  const owned = await api(`/admin/users/${u.id}/players`);
  openSheet(`
    <h3>${esc(u.firstName)} · kolleksiya (${owned.length})</h3>
    <div class="list">${owned.map((o) => `
      <div class="row-card">
        <div><b>${esc(o.player.name)}</b><small>#${o.player.code} · ${o.player.rating} · ${o.source}</small></div>
        <button class="btn small danger" data-admin="revoke" data-id="${u.id}" data-owned="${o.ownedId}">Olib tashlash</button>
      </div>`).join('') || '<div class="empty">Bo\'sh</div>'}</div>`);
}

/* ---------- Sotuv ---------- */
async function secMarket() {
  const [listings, players] = await Promise.all([api('/admin/market'), api('/admin/players')]);
  ADMIN.data.players = players;
  const active = players.filter((p) => p.isActive);
  adminBody().innerHTML = `
    <form class="admin-form inline" data-admin-form="listing">
      <label class="field"><span>O'yinchi</span><select name="playerId">
        ${active.map((p) => `<option value="${p.id}">#${p.code} ${esc(p.name)} (${p.rating})</option>`).join('')}
      </select></label>
      <label class="field"><span>Narx</span><input name="price" type="number" min="0" value="1000"></label>
      <label class="field"><span>Valyuta</span><select name="currency">
        <option value="coin" ${(active[0]?.category || 'box') === 'box' ? 'selected' : ''}>🪙 Coin</option>
        <option value="gold" ${(active[0]?.category || 'box') !== 'box' ? 'selected' : ''}>🥇 Oltin coin</option>
      </select></label>
      <button class="btn small" type="submit">Sotuvga qo'yish</button>
    </form>
    <div class="list">${listings.map((l) => `
      <div class="row-card ${l.status === 'active' ? '' : 'off'}">
        <div><b>${esc(l.player.name)}</b><small>${l.status} · ${l.currency === 'gold' ? '🥇' : '🪙'} ${l.price} · ${l.player.rating}</small></div>
        ${l.status === 'active' ? `<button class="btn small danger" data-admin="cancelListing" data-id="${l.id}">Bekor</button>` : ''}
      </div>`).join('') || '<div class="empty">Sotuvda hech narsa yo\'q</div>'}</div>`;
}

/* ---------- Yangiliklar ---------- */
async function secNews() {
  const [items, catchCfg, players] = await Promise.all([
    api('/admin/news'),
    api('/admin/catch-news-settings'),
    api('/admin/players'),
  ]);
  ADMIN.data.news = items;
  ADMIN.data.catchCfg = catchCfg;
  ADMIN.data.players = players;
  const playerName = (id) => {
    const p = players.find((x) => x.id === id);
    return p ? `${p.name} (${p.position})` : "O'chirilgan o'yinchi";
  };
  const overrides = Object.entries(catchCfg.byPlayer || {});
  adminBody().innerHTML = `
    <div class="catch-box">
      <h3>⚽ Ushlash xabarlari</h3>
      <p class="muted">Faqat shu yerda belgilangan o'yinchilar sotib olinganda yoki packdan ochilganda hammaga yangilik sifatida yuboriladi.
        Placeholderlar: <b>{user}</b> foydalanuvchi, <b>{player}</b> o'yinchi, <b>{position}</b> pozitsiya, <b>{rating}</b> reyting, <b>{club}</b> klub.</p>
      <form class="admin-form" data-admin-form="catchDefault">
        ${textArea('defaultText', 'Umumiy matn (o\'yinchiga maxsus matn bo\'lmasa)', catchCfg.defaultText)}
        <button class="btn small" type="submit">Umumiy matnni saqlash</button>
      </form>
      <div class="toolbar"><button class="btn small" data-admin="catchNew">+ O'yinchi uchun matn</button></div>
      <div class="list">${overrides.map(([pid, text]) => `
        <div class="row-card">
          <div><b>${esc(playerName(pid))}</b><small>${text ? esc(text).slice(0, 90) : 'Umumiy matn ishlatiladi'}</small></div>
          <div class="row-actions">
            <button class="icon-btn sm" data-admin="catchEdit" data-id="${pid}">✏️</button>
            <button class="icon-btn sm" data-admin="catchDelete" data-id="${pid}">🗑️</button>
          </div>
        </div>`).join('') || '<div class="empty">Maxsus matnlar yo\'q (umumiy matn ishlatiladi)</div>'}</div>
    </div>

    <div class="toolbar"><button class="btn small" data-admin="newsNew">+ Yangilik</button></div>
    <div class="list">${items.map((n) => `
      <div class="row-card ${n.isPublished ? '' : 'off'}">
        <div><b>${esc(n.title)}</b><small>${n.isPublished ? 'Chop etilgan' : 'Qoralama'}${n.broadcastedAt ? ' · 📨 yuborilgan' : ''}</small></div>
        <div class="row-actions">
          <button class="icon-btn sm" data-admin="newsEdit" data-id="${n._id}">✏️</button>
          <button class="icon-btn sm" data-admin="newsDelete" data-id="${n._id}">🗑️</button>
        </div>
      </div>`).join('') || '<div class="empty">Yangilik yo\'q</div>'}</div>`;
}

// O'yinchi uchun ushlash matni formasi (pid bo'sh bo'lsa — yangi o'yinchi tanlanadi)
function catchPlayerForm(pid = '', text = '') {
  const players = ADMIN.data.players || [];
  const options = players
    .map((p) => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${esc(p.name)} (${esc(p.position)}, ${p.rating})</option>`)
    .join('');
  openSheet(`
    <h3>${pid ? "Ushlash matnini tahrirlash" : "O'yinchi uchun ushlash matni"}</h3>
    <form class="admin-form" data-admin-form="catchPlayer">
      <label class="field"><span>O'yinchi</span>
        <select name="playerId" ${pid ? 'disabled' : ''}>${options}</select>
      </label>
      ${pid ? `<input type="hidden" name="playerId" value="${pid}">` : ''}
      ${textArea('text', "Matn (bo'sh qoldirilsa umumiy matn ishlatiladi)", text)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
}

async function saveCatchSettings(body) {
  return api('/admin/catch-news-settings', { method: 'PUT', body });
}

function newsForm(n = {}) {
  openSheet(`
    <h3>${n._id ? 'Yangilikni tahrirlash' : 'Yangi yangilik'}</h3>
    <form class="admin-form" data-admin-form="news" data-id="${n._id || ''}">
      ${field('title', 'Sarlavha', n.title)}
      ${textArea('body', 'Matn', n.body)}
      ${field('imageUrl', 'Rasm URL', n.imageUrl)}
      ${check('isPublished', 'Chop etish', !!n.isPublished)}
      ${check('notify', 'Botda foydalanuvchilarga yuborish', !n._id)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>`);
}

/* ---------- Reset ---------- */
function secReset() {
  adminBody().innerHTML = `
    <div class="danger-zone">
      <h3>💸 Coin, Gold va Free larni 0 ga tushirish</h3>
      <p class="muted">Barcha foydalanuvchilarning coin, gold coin va bepul (free) packlari bir vaqtda 0 ga tushiriladi. Qaytarib bo'lmaydi.</p>
      <form class="admin-form" data-admin-form="resetBalances" style="margin-top:8px">
        ${check('includeBots', 'Bot klublarni ham nolga tushirish', false)}
        <div class="row" style="align-items:flex-end">
          <label class="field"><span>Tasdiqlash</span><input name="confirm" placeholder="RESET"></label>
          <button class="btn small danger" type="submit">0 ga tushirish</button>
        </div>
      </form>
    </div>
    <div class="danger-zone" style="margin-top:12px">
      <h3>⚠️ Hammasini tozalash</h3>
      <p class="muted">Barcha foydalanuvchilarning o'yinchilari va lineuplari o'chadi (katalogdagi o'yinchilar qoladi). Qaytarib bo'lmaydi.</p>
      <form class="admin-form inline" data-admin-form="resetAll">
        <label class="field"><span>Tasdiqlash</span><input name="confirm" placeholder="RESET"></label>
        <button class="btn small danger" type="submit">Tozalash</button>
      </form>
    </div>
    <div class="danger-zone" style="margin-top:12px">
      <h3>🗑️ Player databaseni tozalash</h3>
      <p class="muted">Katalogdagi barcha o'yinchilar, userlardagi nusxalari, lineuplar, pack tarkiblari va faol sotuvlar tozalanadi.</p>
      <form class="admin-form inline" data-admin-form="resetPlayersDb">
        <label class="field"><span>Tasdiqlash</span><input name="confirm" placeholder="RESET"></label>
        <button class="btn small danger" type="submit">Player bazani tozalash</button>
      </form>
    </div>`;
}

/* ---------- Amallar (tugmalar) ---------- */
const ACTIONS = {
  section: (el, id) => {
    ADMIN.section = id;
    renderAdmin();
  },
  group: (el, id) => {
    const keys = visibleGroups()[Number(id)]?.[1];
    if (keys?.length) ADMIN.section = keys[0];
    renderAdmin();
  },
  playerNew: () => playerForm(),
  playerEdit: (el, id) => playerForm(ADMIN.data.players.find((p) => p.id === id)),
  playersResync: async (el) => {
    const prev = el.textContent;
    el.disabled = true;
    el.textContent = '⏳ Yuklanmoqda…';
    try {
      const r = await api('/admin/players/resync', { method: 'POST', body: {} });
      toast(`Yangilandi — eFHUB: ${r.efhubUpdated || 0}, Kanal: ${r.channelUpdated || 0}, O'tkazildi: ${r.skipped || 0}${r.failed ? `, Xato: ${r.failed}` : ''} ✅`);
      reload();
    } finally {
      el.disabled = false;
      el.textContent = prev;
    }
  },
  playerResyncOne: async (el, id) => {
    const form = el.closest('form');
    const url = String(form?.querySelector('input[name="efhubUrl"]')?.value || '').trim();
    const prev = el.textContent;
    el.disabled = true;
    el.textContent = '⏳ Tortilmoqda…';
    try {
      const r = await api(`/admin/players/${id}/resync`, { method: 'POST', body: url ? { url } : {} });
      if (r?.summary?.failed) {
        toast(r.summary.errors?.[0] || "eFHUB dan yangilab bo'lmadi");
      } else {
        toast("O'yinchi pozitsiya va statlari yangilandi ✅");
      }
      await reload();
      if (r?.player) playerForm(r.player);
    } finally {
      el.disabled = false;
      el.textContent = prev;
    }
  },
  playersClearAll: async () => {
    const count = (ADMIN.data.players || []).length;
    if (!(await confirmDialog(`DIQQAT! Player bazasidagi barcha ${count} ta o'yinchi, barcha foydalanuvchilardagi nusxalar, pack tarkiblari va faol sotuvlar butunlay o'chiriladi. Davom etasizmi?`))) return;
    if (!(await confirmDialog("Oxirgi tasdiqlash: player databaseni tozalashni tasdiqlaysizmi? Qaytarib bo'lmaydi."))) return;
    const r = await api('/admin/players', { method: 'DELETE', body: { confirm: 'DELETE_ALL' }, key: newKey() });
    toast(`Player bazasi tozalandi: ${r.deleted || 0} ta o'yinchi o'chirildi ✅`);
    reload();
  },
  packNew: () => packForm(),
  packEdit: (el, id) => packForm(ADMIN.data.packs.find((p) => p.id === id)),
  packGrant: (el, id) => grantForm(id),
  balance: (el, id) => balanceForm(findUser(id)),
  givePlayer: (el, id) => givePlayerForm(findUser(id)),
  collection: (el, id) => collectionSheet(findUser(id)),
  revoke: async (el, id) => {
    await api(`/admin/users/${id}/players/${el.dataset.owned}`, { method: 'DELETE', key: newKey() });
    toast('Olib tashlandi');
    collectionSheet(findUser(id));
  },
  userStats: async (el, id) => {
    const u = findUser(id);
    const s = await api(`/admin/users/${id}/stats`);
    openSheet(`
      <h3>${esc(u.firstName)} · statistika</h3>
      <div class="row-card"><div><b>Matchlar: ${s.match.played}</b><small>G'alaba ${s.match.wins} · Mag'lubiyat ${s.match.losses} · ${s.match.winRate}%</small></div></div>
      <div class="row-card"><div><b>Taklif qilganlar: ${s.invited}</b><small>${s.referredBy ? 'Taklif orqali kelgan' : 'To\'g\'ridan-to\'g\'ri kelgan'}</small></div></div>
      <div class="row-card"><div><b>O'yinchilar: ${s.ownedCount} · 🏆 ${s.points}</b><small>${s.suspended ? '🚫 Bloklangan' : 'Faol'}</small></div></div>`);
  },
  suspend: async (el, id) => {
    if (!(await confirmDialog('Foydalanuvchi bloklansinmi?'))) return;
    await api(`/admin/users/${id}/suspend`, { method: 'POST', body: { reason: '' } });
    toast('Bloklandi');
    reload();
  },
  reactivate: async (el, id) => {
    await api(`/admin/users/${id}/reactivate`, { method: 'POST' });
    toast('Blokdan chiqarildi');
    reload();
  },
  resetUser: async (el, id) => {
    if (!(await confirmDialog('Bu foydalanuvchi kolleksiyasi tozalansinmi?'))) return;
    await api(`/admin/users/${id}/reset`, { method: 'POST', key: newKey() });
    toast('Kolleksiya tozalandi');
  },
  cancelListing: async (el, id) => {
    await api(`/admin/market/${id}`, { method: 'DELETE', key: newKey() });
    toast('Listing bekor qilindi');
    reload();
  },
  newsNew: () => newsForm(),
  catchNew: () => catchPlayerForm(),
  catchEdit: (el, pid) => catchPlayerForm(pid, ADMIN.data.catchCfg.byPlayer[pid] || ''),
  catchDelete: async (el, pid) => {
    if (!(await confirmDialog("Bu o'yinchi uchun maxsus matn o'chirilsinmi?"))) return;
    const byPlayer = { ...ADMIN.data.catchCfg.byPlayer };
    delete byPlayer[pid];
    await saveCatchSettings({ defaultText: ADMIN.data.catchCfg.defaultText, byPlayer });
    toast("Maxsus matn o'chirildi");
    reload();
  },
  newsEdit: (el, id) => newsForm(ADMIN.data.news.find((n) => n._id === id)),
  newsDelete: async (el, id) => {
    if (!(await confirmDialog("Yangilik o'chirilsinmi?"))) return;
    await api(`/admin/news/${id}`, { method: 'DELETE' });
    reload();
  },
  dashRefresh: () => secDashboard(),
  playersExportJson: async () => {
    const data = await api('/admin/players/export?format=json');
    const txt = JSON.stringify(data, null, 2);
    try {
      const blob = new Blob([txt], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `players-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast(`Eksport qilindi (${data.count || 0} ta o'yinchi) ✅`);
    } catch {
      openSheet(`<h3>JSON Eksport</h3><textarea rows="12" readonly style="width:100%">${esc(txt)}</textarea>`);
    }
  },
  playersExportCsv: async () => {
    const res = await fetch('/api/admin/players/export?format=csv', {
      headers: { 'x-init-data': window.Telegram?.WebApp?.initData || '' },
    });
    if (!res.ok) throw new Error('CSV eksportda xato');
    const txt = await res.text();
    try {
      const blob = new Blob([txt], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `players-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast('CSV eksport tayyor ✅');
    } catch {
      openSheet(`<h3>CSV Eksport</h3><textarea rows="12" readonly style="width:100%">${esc(txt)}</textarea>`);
    }
  },
  playersImportOpen: () => {
    openSheet(`
      <h3>📥 O'yinchilarni JSON Import</h3>
      <form class="admin-form" data-admin-form="playersImportForm">
        <label class="field"><span>Rejim</span>
          <select name="mode">
            <option value="skip">Bor o'yinchilarni o'tkazib yuborish</option>
            <option value="upsert">Borlarini yangilash (upsert)</option>
          </select>
        </label>
        <label class="field"><span>JSON fayl tanlash</span>
          <input type="file" accept=".json,application/json" id="admImportFile">
        </label>
        <label class="field"><span>Yoki JSON matnini joylashtiring ({ "players": [...] })</span>
          <textarea name="jsonText" id="admImportTxt" rows="7" placeholder='{"players":[{"name":"...","position":"CF","rating":85}]}'></textarea>
        </label>
        <button class="btn full" type="submit">Import qilish</button>
      </form>`);
    const fileEl = document.getElementById('admImportFile');
    if (fileEl) {
      fileEl.onchange = async () => {
        const f = fileEl.files?.[0];
        if (!f) return;
        const txt = await f.text();
        const ta = document.getElementById('admImportTxt');
        if (ta) ta.value = txt;
      };
    }
  },
};

/* ---------- Formalar (saqlash) ---------- */
const FORMS = {
  async player(form, id) {
    const body = readForm(form);
    // Statistika maydonlari (st_<kalit>) bitta obyektga yig'iladi
    const stats = {};
    for (const k of Object.keys(body)) {
      if (k.startsWith('st_')) {
        stats[k.slice(3)] = body[k] === '' ? null : Number(body[k]);
        delete body[k];
      }
    }
    if (id) {
      delete body.efhubUrl;
      if (Object.keys(stats).length) body.stats = stats;
      await api(`/admin/players/${id}`, { method: 'PUT', body });
    }
    else {
      if (!body.channelUrl) return toast("Kanal yoki eFHUB havolasini kiriting");
      const created = await api('/admin/players/from-channel', {
        method: 'POST',
        body: { url: body.channelUrl },
      });
      if (created?.importSource === 'channel_fallback') {
        toast("efhub.com ishlamadi — zaxira sifatida kanaldan olindi ✅");
      } else if (created?.importSource === 'efhub') {
        toast(created.backedUpToChannel ? 'eFHUB dan olindi va kanalga saqlandi ✅' : 'eFHUB dan olindi ✅');
      } else {
        toast('Saqlandi ✅');
      }
      closeSheet();
      reload();
      return;
    }
    toast('Saqlandi ✅');
    closeSheet();
    reload();
  },

  async pack(form, id) {
    const f = readForm(form);
    const entries = [...form.querySelectorAll('input[name="pl"]:checked')].map((cb) => ({
      playerId: cb.value,
      weight: f[`w_${cb.value}`] ?? null,
      weight5x: f[`w5_${cb.value}`] ?? null,
    }));
    if (f.isActive && (entries.length < PACK_MIN_PLAYERS || entries.length > PACK_MAX_PLAYERS)) {
      return toast(`Faol packda ${PACK_MIN_PLAYERS}–${PACK_MAX_PLAYERS} o'yinchi bo'lishi kerak`);
    }
    const body = {
      name: f.name, category: f.category, price: f.price, openLimit: f.openLimit ?? 0,
      description: f.description, isActive: f.isActive, entries,
    };
    if (id) await api(`/admin/packs/${id}`, { method: 'PUT', body });
    else await api('/admin/packs', { method: 'POST', body });
    toast('Pack saqlandi ✅');
    closeSheet();
    reload();
  },

  async grant(form, packId) {
    const f = readForm(form);
    if (f.userId === '__all__') {
      const ok = await confirmDialog(`Barcha foydalanuvchilarga ${Number(f.quantity) || 1} tadan bonus pack berilsinmi?`);
      if (!ok) return;
      const r = await api(`/admin/packs/${packId}/grant`, {
        method: 'POST',
        body: { all: true, includeBots: !!f.includeBots, quantity: f.quantity },
        key: newKey(),
      });
      toast(`Hammaga bonus pack berildi (${r.usersCount || 0} ta hisob) 🎁`);
      closeSheet();
      return;
    }
    await api(`/admin/packs/${packId}/grant`, { method: 'POST', body: { userId: f.userId, quantity: f.quantity }, key: newKey() });
    toast('Bonus pack berildi 🎁');
    closeSheet();
  },

  async search(form) {
    await secUsers(readForm(form).q || '');
  },

  async balance(form, userId) {
    const f = readForm(form);
    await api(`/admin/users/${userId}/balance`, {
      method: 'PATCH',
      body: { coinsDelta: f.coinsDelta || 0, goldDelta: f.goldDelta || 0, pointsDelta: f.pointsDelta || 0 },
      key: newKey(),
    });
    toast('Balans yangilandi ✅');
    closeSheet();
    reload();
  },

  async givePlayer(form, userId) {
    const f = readForm(form);
    await api(`/admin/users/${userId}/players`, { method: 'POST', body: { playerId: f.playerId }, key: newKey() });
    toast("O'yinchi berildi ✅");
    closeSheet();
    reload();
  },

  async listing(form) {
    const f = readForm(form);
    await api('/admin/market', { method: 'POST', body: { playerId: f.playerId, price: f.price, currency: f.currency }, key: newKey() });
    toast("Sotuvga qo'yildi ✅");
    reload();
  },

  async catchDefault(form) {
    const f = readForm(form);
    await saveCatchSettings({ defaultText: f.defaultText, byPlayer: ADMIN.data.catchCfg.byPlayer });
    toast('Umumiy matn saqlandi ✅');
    reload();
  },

  async catchPlayer(form) {
    const f = readForm(form);
    const byPlayer = { ...ADMIN.data.catchCfg.byPlayer, [f.playerId]: f.text };
    await saveCatchSettings({ defaultText: ADMIN.data.catchCfg.defaultText, byPlayer });
    toast("O'yinchi matni saqlandi ✅");
    closeSheet();
    reload();
  },

  async news(form, id) {
    const body = readForm(form);
    if (id) await api(`/admin/news/${id}`, { method: 'PUT', body });
    else await api('/admin/news', { method: 'POST', body });
    toast('Yangilik saqlandi ✅');
    closeSheet();
    reload();
  },

  async resetBalances(form) {
    const f = readForm(form);
    if (f.confirm !== 'RESET') return toast('Tasdiqlash uchun RESET yozing');
    if (!(await confirmDialog("DIQQAT! Barcha userlarning coin, gold coin va free packlari 0 ga tushiriladi. Davom etasizmi?"))) return;
    const r = await api('/admin/reset-balances', {
      method: 'POST',
      body: { confirm: f.confirm, includeBots: !!f.includeBots },
      key: newKey(),
    });
    toast(`Nolga tushirildi: ${r.usersCount || 0} ta hisob ✅`);
    reload();
  },

  async resetAll(form) {
    const f = readForm(form);
    await api('/admin/reset-all', { method: 'POST', body: { confirm: f.confirm }, key: newKey() });
    toast('Hammasi tozalandi');
    reload();
  },

  async resetPlayersDb(form) {
    const f = readForm(form);
    if (f.confirm !== 'RESET') return toast('Tasdiqlash uchun RESET yozing');
    if (!(await confirmDialog("Barcha o'yinchilar katalogi va bog'liq ma'lumotlar o'chiriladi. Davom etasizmi?"))) return;
    const r = await api('/admin/players', { method: 'DELETE', body: { confirm: f.confirm }, key: newKey() });
    toast(`Player bazasi tozalandi (${r.deleted || 0} ta o'yinchi) ✅`);
    reload();
  },

  async playersImportForm(form) {
    const f = readForm(form);
    let parsed;
    try {
      parsed = JSON.parse(String(f.jsonText || '').trim());
    } catch {
      return toast("JSON formati noto'g'ri");
    }
    const players = Array.isArray(parsed) ? parsed : parsed?.players;
    if (!Array.isArray(players) || !players.length) return toast("players[] massivi bo'sh");
    const r = await api('/admin/players/import', {
      method: 'POST',
      body: { players, mode: f.mode || 'skip' },
    });
    toast(`Import: +${r.created} yangi, ${r.updated} yangilandi, ${r.skipped} o'tkazildi ✅`);
    closeSheet();
    reload();
  },
};

/* ---------- Event delegatsiya ---------- */
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-admin]');
  if (!el) return;
  const fn = ACTIONS[el.dataset.admin];
  if (!fn) return;
  try {
    await fn(el, el.dataset.id);
  } catch (err) {
    toast(err.message);
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-admin-form]');
  if (!form) return;
  e.preventDefault();
  const fn = FORMS[form.dataset.adminForm];
  if (!fn) return;
  try {
    await fn(form, form.dataset.id);
  } catch (err) {
    toast(err.message);
  }
});
