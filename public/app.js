const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();

const INIT = tg?.initData || '';
const view = ensureEl('view', 'view');
const state = { me: null };
const ACT_AS_KEY = 'agy_act_as_bot';
let ACT_AS_BOT = '';
try { ACT_AS_BOT = localStorage.getItem(ACT_AS_KEY) || ''; } catch (_) {}

function getActAsBot() { return ACT_AS_BOT; }
function setActAsBot(botId) {
  ACT_AS_BOT = botId ? String(botId) : '';
  try {
    if (ACT_AS_BOT) localStorage.setItem(ACT_AS_KEY, ACT_AS_BOT);
    else localStorage.removeItem(ACT_AS_KEY);
  } catch (_) {}
}
window.getActAsBot = getActAsBot;
window.setActAsBot = setActAsBot;

const $ = (sel, root = document) => root.querySelector(sel);

// Kerakli konteyner yo'q bo'lsa, yaratadi (yozish xatosini oldini olish uchun)
function ensureEl(id, cls = '') {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    if (cls) el.className = cls;
    document.body.appendChild(el);
  }
  return el;
}
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const letter = (s) => esc((s || '?').trim().charAt(0).toUpperCase() || '?');
const tier = (r) => (r >= 90 ? 'gold' : r >= 85 ? 'silver' : 'bronze');
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/* ---------- API ---------- */
async function api(path, { method = 'GET', body, key } = {}) {
  const headers = { 'x-init-data': INIT };
  if (ACT_AS_BOT) headers['x-act-as'] = ACT_AS_BOT;
  if (body) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  const res = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && data.code === 'SUBSCRIPTION_REQUIRED') {
    showSubscriptionGate(data.link);
    throw new Error(data.error);
  }
  if (!res.ok) throw new Error(data.error || `Xatolik: ${res.status}`);
  return data;
}

// Kanal obunasi yo'q bo'lsa: ilova ustida to'siq. "Tekshirish" — qayta yuklaydi.
function showSubscriptionGate(link) {
  if (document.getElementById('subGate')) return;
  const gate = document.createElement('div');
  gate.id = 'subGate';
  gate.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;background:rgba(6,20,12,.97);color:#fff;text-align:center;font-family:inherit';
  gate.innerHTML = `
    <div style="font-size:48px">📢</div>
    <div style="font-size:18px;font-weight:700">Ilovadan foydalanish uchun kanalga obuna bo'ling</div>
    <div style="opacity:.8;font-size:14px">Obuna bo'lgach, "Tekshirish" tugmasini bosing.</div>
    <button id="subJoin" style="padding:12px 24px;border-radius:12px;border:0;background:#f5c542;color:#222;font-weight:700;font-size:15px;width:100%;max-width:280px">📢 Kanalga obuna bo'lish</button>
    <button id="subRecheck" style="padding:12px 24px;border-radius:12px;border:1px solid #f5c542;background:transparent;color:#f5c542;font-weight:700;font-size:15px;width:100%;max-width:280px">✅ Tekshirish</button>`;
  document.body.appendChild(gate);
  document.getElementById('subJoin').onclick = () => { if (link) openLink(link); };
  document.getElementById('subRecheck').onclick = () => location.reload();
}

function renderBotModeBar() {
  let bar = document.getElementById('botModeBar');
  const me = state.me;
  if (!me || !me.actingAsBot) {
    if (bar) bar.remove();
    return;
  }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'botModeBar';
    bar.className = 'bot-mode-bar';
    document.body.insertBefore(bar, view);
  }
  const on = !!me.botActive;
  bar.innerHTML = `
    <span class="bot-mode-name">🤖 <b>${esc(me.club?.name || me.firstName || 'Bot')}</b></span>
    <button class="btn small ${on ? '' : 'muted-btn'}" id="botModeToggle" title="Online Match bot qidiruvi holati">${on ? '🟢 Aktiv' : '⚪ Noaktiv'}</button>
    <button class="btn small" id="botModeExit">↩️ Asosiy</button>`;
  bar.querySelector('#botModeToggle').onclick = async () => {
    try {
      const updated = await api(`/admin/bot-clubs/${encodeURIComponent(me.id)}`, {
        method: 'PUT',
        body: { botActive: !me.botActive },
      });
      state.me.botActive = !!updated.botActive;
      renderBotModeBar();
      toast(updated.botActive ? 'Bot aktiv qilindi (qidiruvda) 🟢' : 'Bot noaktiv qilindi ⏸');
    } catch (err) {
      toast(err.message);
    }
  };
  bar.querySelector('#botModeExit').onclick = async () => {
    setActAsBot('');
    await refreshMe();
    toast('Asosiy profilga qaytildi 👤');
    const cur = document.querySelector('.tab.active')?.dataset?.tab || 'profile';
    go(cur);
  };
}
window.renderBotModeBar = renderBotModeBar;

const refreshMe = async () => {
  state.me = await api('/me');
  if (!state.me?.actingAsBot && ACT_AS_BOT) setActAsBot('');
  renderBotModeBar();
  applyDrawBadge();
  return state.me;
};

// Bepul packlar soni kategoriya bo'yicha (Draw tabidagi va bo'limlardagi qizil belgilar)
const bonusCount = (cats) => cats.reduce((n, c) => n + ((state.me?.bonusByCategory || {})[c] || 0), 0);
const bonusDot = (n) => (n > 0 ? `<span class="sec-dot">${n}</span>` : '');
function applyDrawBadge() {
  const n = bonusCount(['box', 'selection', 'potw', 'icon', 'legend', 'epic', 'big_time']) + (state.me?.rewardsClaimable || 0);
  document.querySelectorAll('.draw-badge').forEach((b) => {
    b.textContent = n > 99 ? '99+' : String(n);
    b.hidden = !(n > 0);
  });
}

// Yuqoridagi balans: coin va oltin coin
const balancePill = () => `<span class="coin-pill">🪙 ${state.me.coins} · 🥇 ${state.me.goldCoins ?? 0}</span>`;

// Valyuta belgilari: standart (box) packlar va o'yinchilar — coin; qolganlari — oltin coin
const CUR_ICON_OF = (c) => (c === 'gold' ? '🥇' : '🪙');
const CUR_LABEL_OF = (c) => (c === 'gold' ? 'oltin coin' : 'coin');
const packCur = (p) => p.currency || (p.category === 'box' ? 'coin' : 'gold');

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
  const root = ensureEl('sheet', 'sheet-root');
  root.innerHTML = `<div class="sheet-backdrop" data-action="closeSheet"></div>
    <div class="sheet"><button class="sheet-x" data-action="closeSheet">✕</button>${html}</div>`;
  root.hidden = false;
  hydrateAvatars();
}

function closeSheet() {
  const root = ensureEl('sheet', 'sheet-root');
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
// Karta ma'lumoti: uzoq bosilganda ochiladi (oddiy bosish tanlash tugmalariga tegmaydi)
const PCACHE = new Map();
let pseq = 0;
function cacheCard(p) {
  if (PCACHE.size > 500) PCACHE.clear();
  const k = `p${++pseq}`;
  PCACHE.set(k, p);
  return k;
}

const cardCatCls = (p) => (p?.category && p.category !== 'box' ? ` cat-${String(p.category).toLowerCase()}` : '');

function miniCard(p) {
  return `<div class="pcard ${tier(p.rating)}${cardCatCls(p)}" data-pkey="${cacheCard(p)}">
    <div class="pc-art">${p.photoUrl ? `<img loading="lazy" src="${esc(p.photoUrl)}" alt="">` : letter(p.name)}</div>
    ${p.boost ? `<span class="pc-boost">+${p.boost}</span>` : ''}
  </div>`;
}

let LAST_PINFO = null;

const RELEASE_CAT_MULT = { big_time: 2.6, epic: 2.4, legend: 2.2, icon: 2.2, selection: 1.5, potw: 1.5 };

function estimateReleaseCoins(p) {
  const rating = Number(p?.rating) || 70;
  const cat = String(p?.category || 'box').toLowerCase();
  const base = Math.max(250, Math.round((rating - 58) * 60));
  const mult = RELEASE_CAT_MULT[cat] || 1;
  return Math.round(base * mult);
}

function statBarsHtml(p) {
  const st = p?.stats;
  if (!st || typeof st !== 'object') return '';
  const avgK = (keys) => {
    const vals = keys.map((k) => Number(st[k])).filter((n) => Number.isFinite(n) && n > 0);
    return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  };
  const isGk = String(p.position || '').toUpperCase() === 'GK';
  const rows = (isGk
    ? [
        ['Refleks', avgK(['gkReflexes'])],
        ['Tutish', avgK(['gkCatching'])],
        ['Qaytarish', avgK(['gkParrying'])],
        ['Pozitsiya', avgK(['gkAwareness'])],
        ['Yetish', avgK(['gkReach'])],
        ['Sakrash', avgK(['jumping', 'kickingPower'])],
      ]
    : [
        ['Tezlik', avgK(['speed', 'acceleration'])],
        ['Zarba', avgK(['finishing', 'kickingPower', 'attAwareness'])],
        ['Pas', avgK(['lowPass', 'loftedPass', 'curl'])],
        ['Dribling', avgK(['ballControl', 'dribbling', 'tightPossession'])],
        ['Himoya', avgK(['defAwareness', 'tackling', 'defEngage', 'aggression'])],
        ['Jismoniy', avgK(['physicalContact', 'stamina', 'jumping', 'balance'])],
      ]
  ).filter(([, v]) => v !== null);
  if (!rows.length) return '';
  return `<div class="pinfo-stats">
    <small class="muted" style="display:block;margin-bottom:6px">Asosiy ko'rsatkichlar</small>
    <div class="pstat-grid">
      ${rows.map(([lbl, val]) => {
        const col = val >= 88 ? '#22c55e' : val >= 78 ? '#eab308' : '#64748b';
        return `<div class="pstat-row">
          <div class="pstat-head"><span>${lbl}</span><b>${val}</b></div>
          <div class="pstat-track"><i style="width:${Math.min(100, val)}%;background:${col}"></i></div>
        </div>`;
      }).join('')}
    </div>
  </div>`;
}

function openPlayerInfo(p) {
  LAST_PINFO = p;
  const addList = Array.isArray(p.additionalPositions) ? p.additionalPositions : [];
  const pRatings = p.positionRatings && typeof p.positionRatings === 'object' ? p.positionRatings : null;
  let addHtml = '';
  if (pRatings) {
    const canonMap = { LCB: 'CB', RCB: 'CB', LWB: 'LB', RWB: 'RB', CDM: 'DMF', CM: 'CMF', CAM: 'AMF', LM: 'LMF', RM: 'RMF', LW: 'LWF', RW: 'RWF', ST: 'CF' };
    const norm = (pos) => { const u = String(pos || '').toUpperCase(); return canonMap[u] || u; };
    const pCanon = norm(p.position);
    const famMap = new Map();
    addList.forEach((ap) => { famMap.set(norm(ap.position || ap), Number(ap.familiarity) === 1 ? 'low' : 'high'); });
    const rows = [
      ['LWF', 'CF', 'RWF'],
      ['', 'SS', ''],
      ['LMF', 'AMF', 'RMF'],
      ['', 'CMF', ''],
      ['', 'DMF', ''],
      ['LB', 'CB', 'RB'],
      ['', 'GK', ''],
    ];
    const cell = (pos) => {
      if (!pos) return '<span></span>';
      const ovr = pRatings[pos] ?? p.rating ?? '—';
      const isPrim = pos === pCanon;
      const fam = isPrim ? 'primary' : (famMap.get(pos) || 'none');
      const bg = fam === 'primary' ? '#16a34a' : fam === 'high' ? '#15803d' : fam === 'low' ? '#0f766e' : 'rgba(255,255,255,.08)';
      const border = fam === 'primary' ? '1px solid #4ade80' : '1px solid rgba(255,255,255,.1)';
      const col = fam === 'none' ? '#cbd5e1' : '#fff';
      return `<div style="background:${bg};border:${border};color:${col};border-radius:7px;padding:4px 7px;display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:700"><span>${pos}</span><b>${ovr}</b></div>`;
    };
    addHtml = `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line)">
      <small class="muted" style="display:block;margin-bottom:6px">Pozitsiyalar bo'yicha reyting (eFHUB)</small>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px">
        ${rows.flat().map(cell).join('')}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;font-size:10px;color:var(--muted)">
        <span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#16a34a;margin-right:3px"></i>Asosiy</span>
        <span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#15803d;margin-right:3px"></i>To'liq</span>
        <span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#0f766e;margin-right:3px"></i>Qisman</span>
        <span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:rgba(255,255,255,.2);margin-right:3px"></i>Qolgan</span>
      </div>
    </div>`;
  } else if (addList.length) {
    addHtml = `<div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--line)">
      <small class="muted" style="display:block;margin-bottom:6px">Qo'shimcha pozitsiyalar</small>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        ${addList.map((ap) => {
          const pos = String(ap.position || ap).toUpperCase();
          const col = Number(ap.familiarity) === 1 ? '#0f766e' : '#15803d';
          return `<span style="background:${col};color:#fff;font-size:11px;font-weight:800;padding:3px 8px;border-radius:8px">${esc(pos)}</span>`;
        }).join('')}
      </div>
    </div>`;
  }
  const ownedActions = p._ownedId && !p._inLineup
    ? `<div class="pinfo-actions">
        <button class="btn small danger full" data-action="releasePlayer" data-id="${esc(p._ownedId)}">💸 Chiqarish (+${estimateReleaseCoins(p).toLocaleString('uz-UZ')} 🪙)</button>
      </div>`
    : '';
  openSheet(`<div class="sheet-head">
      <div class="pinfo-art">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="">` : `<div class="pinfo-letter">${letter(p.name)}</div>`}</div>
      <h3>${esc(p.name)}</h3>
    </div>
    <div class="pinfo-grid">
      <div><small>Reyting</small><b>${p.boost ? `${p.baseRating ?? p.rating - p.boost}+${p.boost}` : p.rating}</b>${p.managerBoost ? `<small style="color:#6be58a">Murabbiy +${p.managerBoost} (maxdan oshadi)</small>` : ''}</div>
      <div><small>Maks. reyting</small><b>${p.maxRating ?? 120}</b></div>
      <div><small>Pozitsiya</small><b>${esc(p.position || '—')}</b></div>
      <div><small>Klub</small><b>${esc(p.club || '—')}</b></div>
      <div><small>Davlat</small><b>${esc(p.country || '—')}</b></div>
      <div><small>Kod</small><b>#${esc(String(p.code || '—'))}</b></div>
      <div><small>Kategoriya</small><b>${esc(p.category || '—')}</b></div>
    </div>${statBarsHtml(p)}${addHtml}${ownedActions}`);
}

async function releaseOwnedPlayer(ownedId) {
  const p = LAST_PINFO && LAST_PINFO._ownedId === ownedId ? LAST_PINFO : null;
  const est = p ? estimateReleaseCoins(p) : 300;
  const ok = await confirmDialog(`${p ? p.name : "O'yinchini"} klubdan chiqarib +${est.toLocaleString('uz-UZ')} coin olasizmi?`);
  if (!ok) return;
  const r = await api('/rewards/release', { method: 'POST', body: { ownedId }, key: newKey() });
  await refreshMe();
  closeSheet();
  toast(`Chiqarildi · +${Number(r.earnedCoins).toLocaleString('uz-UZ')} coin ✅`);
  const activeTab = document.querySelector('.tab.active')?.dataset?.tab;
  if (activeTab === 'club' && typeof renderClub === 'function') renderClub();
  else if (typeof renderUpgrade === 'function') renderUpgrade();
}

// Uzoq bosish (~0.45 s): karta ma'lumoti ochiladi, keyingi "click" e'tiborsiz qoldiriladi
let pressTimer = null;
let pressFired = false;
document.addEventListener('pointerdown', (e) => {
  pressFired = false;
  clearTimeout(pressTimer);
  const card = e.target.closest?.('.pcard[data-pkey]');
  if (!card) return;
  pressTimer = setTimeout(() => {
    const p = PCACHE.get(card.dataset.pkey);
    if (!p) return;
    pressFired = true;
    tg?.HapticFeedback?.impactOccurred?.('medium');
    openPlayerInfo(p);
  }, 450);
}, true);
['pointerup', 'pointermove', 'pointerleave', 'pointercancel'].forEach((ev) =>
  document.addEventListener(ev, () => clearTimeout(pressTimer), true));
document.addEventListener('click', (e) => {
  if (!pressFired) return;
  pressFired = false;
  e.stopPropagation();
  e.preventDefault();
}, true);

function bigCard(p) {
  return `<div class="pcard ${tier(p.rating)}${cardCatCls(p)}" data-pkey="${cacheCard(p)}">
    <div class="pc-art">${p.photoUrl ? `<img loading="lazy" src="${esc(p.photoUrl)}" alt="">` : letter(p.name)}</div>
    ${p.boost ? `<span class="pc-boost">+${p.boost}</span>` : ''}
    <div class="pc-info">
      <div class="pc-name">${esc(p.name)}</div>
      <div class="pc-sub">${esc(p.club)} · #${p.code}</div>
    </div>
  </div>`;
}

/* ---------- DRAW ---------- */
async function renderProfile() {
  await refreshMe();
  const me = state.me;
  setView(`
    <header class="page-head"><h2>Draw</h2></header>
    <section class="stats-row draw-stats">
      <div><b>${me.coins}</b><span>Coin</span></div>
      <div><b>${me.goldCoins ?? 0}</b><span>Gold coin</span></div>
      <div><b>${me.ownedCount}</b><span>O'yinchilar</span></div>
      <div><b>${me.invited || 0}</b><span>Taklif qilgan</span></div>
    </section>
    <section class="sections">
      <button class="sec-card" data-action="section" data-id="box">${bonusDot(bonusCount(['box']))}
        <span class="sec-ico">📦</span><b>Standard Players Pack</b><small>Coin bilan oching</small>
      </button>
      <button class="sec-card icons" data-action="special">${bonusDot(bonusCount(['selection', 'potw', 'icon', 'legend', 'epic', 'big_time']))}
        <span class="sec-ico">⭐</span><b>Special Players Pack</b><small>Gold coin bilan oching</small>
      </button>
      <button class="sec-card upgrade" data-action="section" data-id="upgrade">
        <span class="sec-ico">🔧</span><b>Training</b><small>Reytingni max darajaga oshiring</small>
      </button>
      <button class="sec-card" data-action="rewards">${bonusDot(me.rewardsClaimable || 0)}
        <span class="sec-ico">🎁</span><b>Kunlik bonus va Topshiriqlar</b><small>7 kunlik seriya · vazifalar</small>
      </button>
    </section>
    ${trophiesHtml(me.trophies)}`);
}

function trophiesHtml(list) {
  const arr = Array.isArray(list) ? list : [];
  if (!arr.length) return '';
  return `
    <section class="rw-card" style="margin-top:12px">
      <div class="rw-head"><b>🏆 Sovrinlar kabineti (${arr.length})</b></div>
      <div class="list" style="margin-top:8px">
        ${arr.slice().reverse().slice(0, 12).map((tr) => `
          <div class="row-card" style="padding:8px 10px">
            <div style="display:flex;align-items:center;gap:8px;min-width:0">
              <span style="font-size:20px">${esc(tr.icon || '🏆')}</span>
              <div style="min-width:0">
                <b style="font-size:13px">${esc(tr.title)}</b>
                <small class="muted">${esc(tr.subtitle || '')}${tr.earnedAt ? ` · ${new Date(tr.earnedAt).toLocaleDateString('uz-UZ')}` : ''}</small>
              </div>
            </div>
          </div>`).join('')}
      </div>
    </section>`;
}

const WEEKDAY_UZ = ['', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];

async function renderRewards() {
  await refreshMe();
  const rw = await api('/rewards');
  const { daily, quests } = rw;
  const totalDays = daily.totalDays || daily.days?.length || 7;
  const wStart = WEEKDAY_UZ[daily.startWeekday || 1] || 'Dushanba';
  const wEnd = WEEKDAY_UZ[daily.endWeekday || 7] || 'Yakshanba';
  const tStart = daily.windowStartTime || '00:00';
  const tEnd = daily.windowEndTime || '23:59';
  const timeInfo = tStart === tEnd ? `har kuni soat ${tEnd} gacha` : `${tStart} – ${tEnd} gacha`;
  const claimDisabled = daily.claimedToday || daily.enabled === false || daily.weekActive === false || daily.weekCompleted || daily.inWeekdayRange === false || daily.inTimeWindow === false;
  let btnLabel;
  if (daily.enabled === false) btnLabel = "⏸ Haftalik bonus vaqtincha o'chirilgan";
  else if (daily.weekActive === false) btnLabel = "⏳ Yangi hafta bonuslari tez orada qo'yiladi";
  else if (daily.weekCompleted) btnLabel = `🏆 Barcha ${totalDays} ta bonus olindi!`;
  else if (daily.claimedToday) btnLabel = '✅ Bugungi bonus olingan';
  else if (daily.inWeekdayRange === false) btnLabel = `📅 Bonus kunlari: ${wStart} – ${wEnd}`;
  else if (daily.inTimeWindow === false) {
    btnLabel = daily.windowStatus === 'before_start'
      ? `⏰ Soat ${tStart} da boshlanadi`
      : `⏰ Bugungi bonus vaqti (${tEnd}) tugadi`;
  } else {
    btnLabel = `🎁 ${daily.nextDay}-kun bonusini olish`;
  }

  setView(`
    <header class="page-head">
      <button class="back" data-action="back">‹</button>
      <h2>Kunlik bonuslar</h2>
      ${balancePill()}
    </header>

    <div class="rw-card">
      <div class="rw-head">
        <b>🔥 Haftalik bonus (${daily.streakCount}/${totalDays} kun)</b>
      </div>
      <div class="muted" style="font-size:11px;margin-bottom:8px">📅 ${wStart}–${wEnd} · ⏰ ${timeInfo} · 1 kun kirmasangiz oxirgi kunga yetilmaydi (maks: ${daily.maxReachableDay || totalDays}-kun)</div>
      <div class="rw-days">
        ${daily.days.map((d) => {
          const isCur = d.day === daily.nextDay && !daily.weekCompleted;
          const isDone = d.day <= (daily.streakCount || 0);
          const lockedOut = !isDone && daily.maxReachableDay && d.day > daily.maxReachableDay;
          return `<div class="rw-day ${isDone ? 'done' : ''} ${isCur && daily.canClaimNow ? 'cur' : ''}" ${lockedOut ? 'style="opacity:.45" title="O\'tkazib yuborilgan kun sabab bu hafta yetib bo\'lmaydi"' : ''}>
            <small>${d.day}-kun</small>
            <b>${d.goldCoins ? `🥇${d.goldCoins}` : d.coins ? `🪙${d.coins}` : d.pack ? '🎁Free' : '—'}</b>
            ${d.goldCoins && d.coins ? `<span>🪙${d.coins}</span>` : ''}
            ${d.pack ? `<span style="color:#38bdf8;font-weight:700">🎁 ${esc(d.pack.name)} ×${d.packQty || 1}</span>` : ''}
            ${d.player ? `<span style="color:#6be58a;font-weight:700">⚽ ${esc(d.player.name.split(' ').slice(-1)[0])} (${d.player.rating})</span>` : ''}
          </div>`;
        }).join('')}
      </div>
      <button class="btn full" data-action="claimDaily" ${claimDisabled ? 'disabled' : ''}>
        ${btnLabel}
      </button>
    </div>

    <h3 class="section-title">📋 Kunlik topshiriqlar</h3>
    <div class="muted" style="font-size:11px;margin:-4px 0 8px">⏰ Har kuni soat <b>${esc(rw.questResetTime || '00:00')}</b> da avtomatik yangilanadi</div>
    ${rw.questsEnabled === false
      ? '<div class="empty">Kunlik topshiriqlar vaqtincha o\'chirilgan</div>'
      : `<div class="list">
      ${quests.map((q) => {
        const pct = Math.min(100, Math.round((q.progress / q.target) * 100));
        const rewTxt = [
          q.coins ? `🪙 ${q.coins}` : '',
          q.goldCoins ? `🥇 ${q.goldCoins}` : '',
          q.pack ? `🎁 ${esc(q.pack.name)} ×${q.packQty || 1}` : '',
          q.player ? `⚽ ${esc(q.player.name)} (${q.player.rating})` : '',
        ].filter(Boolean).join(' · ');
        return `<div class="rw-quest">
          <div class="rw-q-top">
            <b>${esc(q.title)}</b>
            <span>${q.progress}/${q.target}</span>
          </div>
          <div class="pstat-track" style="margin:6px 0"><i style="width:${pct}%;background:${q.done ? '#22c55e' : '#eab308'}"></i></div>
          <div class="rw-q-bot">
            <small class="muted">Mukofot: ${rewTxt}</small>
            <button class="btn small" data-action="claimQuest" data-id="${esc(q.id)}" ${!q.done || q.claimed ? 'disabled' : ''}>
              ${q.claimed ? 'Olingan ✅' : q.done ? 'Olish 🎁' : 'Jarayonda'}
            </button>
          </div>
        </div>`;
      }).join('')}
    </div>`}`);
}

let PACK_RETURN_MODE = 'packs';

// Special pack: gold coin bilan ochiladigan barcha turlar (Big Time, Epic, Legend, Icon, POTW, Selection)
async function renderSpecial() {
  PACK_RETURN_MODE = 'special';
  await refreshMe();
  const cats = ['big_time', 'epic', 'legend', 'icon', 'potw', 'selection'];
  const lists = await Promise.all(cats.map((c) => api(`/packs?category=${c}`)));
  PACK_CACHE = Object.fromEntries(lists.flat().map((p) => [p.id, p]));
  const body = cats
    .map((c, i) => (lists[i].length
      ? `<h3 class="section-title">${PACK_ICON[c]} ${PACK_TITLE[c]}</h3><div class="pack-list">${lists[i].map(packCard).join('')}</div>`
      : ''))
    .join('');
  setView(`
    <header class="page-head">
      <button class="back" data-action="back">‹</button>
      <h2>Special Players Pack</h2>
      ${balancePill()}
    </header>
    ${body || '<div class="empty">Hozircha special pack yo\'q</div>'}`);
}

/* ---------- PACKLAR (Box / Icon / Legend / Epic / Big Time) ---------- */
const PACK_ICON = { box: '📦', selection: '🎯', potw: '🏆', icon: '⭐', legend: '👑', epic: '💚', big_time: '💎' };
const PACK_TITLE = {
  box: 'Standart',
  selection: 'Selection',
  potw: 'POTW',
  icon: 'Icon Players',
  legend: 'Legend',
  epic: 'Epic',
  big_time: 'Big Time',
};

// Pack ro'yxati (ochish uchun narx va valyuta ma'lumoti)
let PACK_CACHE = {};

// Pack kartasi: 1x, 3x va 5x ochish tugmalari (narx = 0 bo'lsa faqat Free bilan ochiladi)
function packCard(p) {
  const freeQty = p.bonusQuantity || 0;
  const free = freeQty >= 1;
  const isFreeOnly = p.freeOnly || !(Number(p.price) > 0);
  const price = Number(p.price).toLocaleString('uz-UZ');
  const limitDone = p.remainingOpens === 0;
  const limitText = p.remainingOpens != null && !limitDone ? ` · qoldi: ${p.remainingOpens}` : '';
  const avail = typeof p.availableCount === 'number' ? p.availableCount : Infinity;
  const blockedFreeOnly = isFreeOnly && !free;
  const btnText = limitDone
    ? 'Limit tugagan'
    : free
      ? '🎁 Ochish (Free)'
      : blockedFreeOnly
        ? '🔒 Faqat Free bilan'
        : `${CUR_ICON_OF(packCur(p))} ${price} · Ochish`;
  // 3x / 5x: narx = 0 bo'lsa faqat Free yetganda ochiladi; aks holda sotib olish mumkin
  const can3 = !limitDone && avail >= 3 && (free ? freeQty >= 3 : (!isFreeOnly && (p.remainingOpens == null || p.remainingOpens >= 3)));
  const can5 = !limitDone && avail >= 5 && (free ? freeQty >= 5 : (!isFreeOnly && (p.remainingOpens == null || p.remainingOpens >= 5)));
  const icon = CUR_ICON_OF(packCur(p));
  return `<article class="pack ${p.category}">
    <div class="pack-art">${PACK_ICON[p.category] || '⭐'}</div>
    <div class="pack-info">
      <b>${esc(p.name)}</b>
      <small>${p.playerCount} ta o'yinchi${p.description ? ' · ' + esc(p.description) : ''}${limitText}</small>
      ${free ? `<div class="pack-price">🎁 ${freeQty} ta bepul</div>` : isFreeOnly ? '<div class="pack-price muted">🔒 Faqat Free imkoniyat bilan</div>' : ''}
    </div>
    <div class="pack-actions">
      <button class="icon-btn" data-action="preview" data-id="${p.id}" title="Ko'rish">🔍</button>
      <button class="btn small" data-action="open" data-id="${p.id}" data-count="1" data-price="${p.price}" data-bonus="${free}" ${limitDone || blockedFreeOnly ? 'disabled' : ''}>
        ${btnText}</button>
      ${can3 ? `<button class="btn small" data-action="open3" data-id="${p.id}" data-price="${p.price}" data-bonus="${free}">${free ? '🎁 3x' : `${icon} ${(Number(p.price) * 3).toLocaleString('uz-UZ')} · 3x`}</button>` : ''}
      ${can5 ? `<button class="btn small" data-action="open5" data-id="${p.id}" data-price="${p.price}" data-bonus="${free}">${free ? '🎁 5x' : `${icon} ${(Number(p.price) * 5).toLocaleString('uz-UZ')} · 5x`}</button>` : ''}
    </div>
  </article>`;
}

async function renderPacks(section) {
  PACK_RETURN_MODE = 'packs';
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
  const show5 = !!pack.hasCustom5x;
  openSheet(`
    <h3>${esc(pack.name)}</h3>
    <p class="muted">Har bir o'yinchi tushish ehtimoli bilan${show5 ? ' (1x / 5x)' : ''}</p>
    <div class="preview-grid">
      ${pack.players.map((p) => {
        const pct = show5 && p.chance5x != null ? `${p.chance}% · 5x: ${p.chance5x}%` : `${p.chance}%`;
        return `<div class="mini ${p.owned ? 'owned-dim' : ''}">${miniCard(p)}<span class="chance">${p.owned ? '✓ Sizda bor · ' : ''}${pct}</span></div>`;
      }).join('')}
    </div>`);
}

async function startOpen(packId, count, unitPrice, useBonus) {
  const cachedPack = PACK_CACHE[packId] || {};
  if (cachedPack.remainingOpens === 0) return toast('Bu packdan ochish limiti tugagan');
  const isFreeOnly = cachedPack.freeOnly || !(Number(unitPrice) > 0);
  if (!useBonus && isFreeOnly) return toast("Bu pack faqat Free (bepul imkoniyat) bilan ochiladi");
  const price = unitPrice * count; // jami narx
  const currency = packCur(PACK_CACHE[packId] || {});
  const bal = currency === 'gold' ? state.me.goldCoins ?? 0 : state.me.coins;
  if (useBonus && (PACK_CACHE[packId]?.bonusQuantity || 0) < count) return toast('Bonus pack yetarli emas');
  if (!useBonus && bal < price) return toast(`${CUR_LABEL_OF(currency)} yetarli emas`);
  closeSheet();

  let step = 'pack ma\'lumoti';
  const prevClaimable = Number(state.me?.rewardsClaimable) || 0;
  try {
    const pack = await api(`/packs/${packId}`);
    step = 'ochish so\'rovi';
    const key = newKey();
    const result = await api(`/packs/${packId}/open`, { method: 'POST', body: { useBonus, count }, key });
    step = 'animatsiya';
    await playOpening(result.players, pack.players.length ? pack.players : result.players, { ...pack.flags, ...result.flags });
    state.me.coins = result.coins;
    state.me.goldCoins = result.goldCoins ?? state.me.goldCoins;
    if (PACK_RETURN_MODE === 'special' && pack.category !== 'box') await renderSpecial();
    else await renderPacks(pack.category);
    if ((Number(state.me?.rewardsClaimable) || 0) > prevClaimable) {
      toast('🎁 Yangi kunlik topshiriq bajarildi! Draw → Kunlik bonuslar dan oling');
    }
  } catch (err) {
    ensureEl('fx').innerHTML = '';
    toast(`Ochishda xato (${step}): ${err.message}`);
    console.error('Pack ochish xatosi:', step, err);
  }
}

/* ---------- Ochish animatsiyasi ---------- */
// Davlat bayrog'i: o'yinchi yoki davlat nomi bo'yicha
const flagOf = (p, flags) => p.flagUrl || flags[p.country] || '';

function flagTile(p, flags) {
  const url = flagOf(p, flags);
  return `<div class="reel-flag">
    <div class="sticker">${url ? `<img loading="lazy" src="${esc(url)}" alt="">` : '<div class="rf-none">🏳️</div>'}</div>
    <span>${esc(p.country || '—')}</span>
  </div>`;
}

// Katta bayroq (bosqich ko'rinishi)
function rvFlagBig(p, flags) {
  const url = flagOf(p, flags);
  return url
    ? `<div class="rv-sticker"><img src="${esc(url)}" alt=""></div>`
    : `<div class="rv-sticker rv-flag-none">🏳️</div>`;
}

// Bosqichlar va karta turlari bo'yicha 7 darajali rarity dizayni:
// big_time (yorqin prism) > epic (yashil) > legend (tillarang) > icon > selection/potw > 80+ > <80
const TIER_PRIORITY = { big_time: 7, epic: 6, legend: 5, icon: 4, special: 3, high: 2, low: 1 };
const TIER_META = {
  big_time: { label: '💎 BIG TIME WALKOUT 💎', emblem: '💎', tag: 'BIG TIME', sparks: 34 },
  epic: { label: '💚 EPIC WALKOUT 💚', emblem: '🛡️', tag: 'EPIC', sparks: 26 },
  legend: { label: '👑 LEGEND WALKOUT 👑', emblem: '👑', tag: 'LEGEND', sparks: 28 },
  icon: { label: '★ ICON WALKOUT ★', emblem: '⭐', tag: 'ICON', sparks: 22 },
  special: { label: '⚡ SPECIAL PLAYER ⚡', emblem: '⚡', tag: 'SPECIAL', sparks: 14 },
  high: { label: '⭐ GOLD STANDARD 80+ ⭐', emblem: '🌟', tag: '80+', sparks: 8 },
  low: { label: '⚽ STANDARD PACK', emblem: '⚽', tag: 'STANDARD', sparks: 0 },
};

function packRarityTier(p) {
  const cat = String(p?.category || '').toLowerCase();
  const rat = Number(p?.rating) || 0;
  if (cat === 'big_time') return 'big_time';
  if (cat === 'epic') return 'epic';
  if (cat === 'legend') return 'legend';
  if (cat === 'icon') return 'icon';
  if (cat === 'selection' || cat === 'potw') return 'special';
  if (rat >= 80) return 'high';
  return 'low';
}

function sortOpeningPlayers(players) {
  return [...(players || [])].sort(
    (a, b) => (TIER_PRIORITY[packRarityTier(b)] - TIER_PRIORITY[packRarityTier(a)]) || ((Number(b.rating) || 0) - (Number(a.rating) || 0))
  );
}

function flipCardHtml(p, idx, isSingle = false) {
  const t = packRarityTier(p);
  const meta = TIER_META[t];
  const cat = String(p?.category || '').toLowerCase();
  const tag = t === 'special' ? (cat === 'potw' ? 'POTW' : 'SELECTION') : meta.tag;
  const cardBody = isSingle ? bigCard(p) : miniCard(p);
  return `<div class="flip-card card-${t}" data-flip="${idx}" data-tier="${t}">
    <div class="flip-inner">
      <div class="flip-face flip-front">
        <span class="flip-emblem">${meta.emblem}</span>
        <span class="flip-tag">${tag}</span>
        <span class="flip-tap">Ochish</span>
      </div>
      <div class="flip-face flip-back">${cardBody}</div>
    </div>
  </div>`;
}

const PITCH_POS_COORDS = {
  GK: [10, 50],
  LB: [24, 20], CB: [23, 50], RB: [24, 80],
  DMF: [38, 50],
  LMF: [50, 17], CMF: [50, 50], RMF: [50, 83],
  AMF: [65, 50],
  LWF: [78, 19], SS: [78, 50], RWF: [78, 81],
  CF: [89, 50],
};
const PITCH_POS_ALIASES = {
  LCB: 'CB', RCB: 'CB', LWB: 'LB', RWB: 'RB',
  CDM: 'DMF', CM: 'CMF', CAM: 'AMF', LM: 'LMF', RM: 'RMF',
  LW: 'LWF', RW: 'RWF', ST: 'CF',
};
function pitchCanonPos(pos) {
  const up = String(pos || 'CMF').trim().toUpperCase();
  return PITCH_POS_ALIASES[up] || (PITCH_POS_COORDS[up] ? up : 'CMF');
}

// Bosqichlar: maydon skaneri pozitsiyani topgach -> Davlat -> Klub -> 1x/3x/5x 3D card flip.
function openingSteps(won, flags, all) {
  const isMulti = all.length > 1;
  const finalHtml = isMulti
    ? `<div class="flip-hint">Kartalarni bosing yoki hammasini birdan oching</div>
       <div class="flip-grid ${all.length >= 5 ? 'is-five' : ''}">${all.map((p, i) => flipCardHtml(p, i, false)).join('')}</div>`
    : `<div class="flip-grid is-single">${flipCardHtml(won, 0, true)}</div>`;
  return [
    `<div class="rv-label">Davlat</div>${rvFlagBig(won, flags)}<div class="rv-country">${esc(won.country || '—')}</div>`,
    `<div class="rv-label">Klub</div><div class="rv-club">${esc(won.club || '—')}</div>`,
    finalHtml,
  ];
}

// players — ochilgan o'yinchilar (rarity va reyting bo'yicha eng yaxshisi maydon skanerini boshqaradi)
function playOpening(players, pool, flags = {}) {
  return new Promise((resolve) => {
    const fx = ensureEl('fx');
    const sorted = sortOpeningPlayers(players);
    const won = sorted[0];
    const tierKey = packRarityTier(won);
    const meta = TIER_META[tierKey];
    const cat = String(won?.category || '').toLowerCase();
    const badgeText = tierKey === 'special'
      ? (cat === 'potw' ? '⚡ POTW WALKOUT ⚡' : '⚡ SELECTION WALKOUT ⚡')
      : meta.label;
    const sparksHtml = Array.from({ length: meta.sparks }, (_, i) => {
      const left = ((i * 37 + 11) % 92) + 4;
      const dur = (2.1 + ((i * 7) % 14) * 0.1).toFixed(2);
      const del = ((i % 9) * 0.22).toFixed(2);
      return `<i class="op-spark" style="left:${left}%;--sd:${dur}s;--sdel:${del}s"></i>`;
    }).join('');

    const targetPos = pitchCanonPos(won.position);
    const allPosKeys = Object.keys(PITCH_POS_COORDS);
    const nodesHtml = allPosKeys.map((pos) => {
      const [x, y] = PITCH_POS_COORDS[pos];
      return `<span class="ps-node" data-pos="${pos}" style="left:${x}%;top:${y}%">${pos}</span>`;
    }).join('');

    fx.innerHTML = `
      <div class="opening tier-${tierKey}">
        <div class="op-tunnel">
          <div class="op-starburst"></div>
          <div class="op-beam left"></div>
          <div class="op-beam right"></div>
          <div class="op-ring r1"></div>
          <div class="op-ring r2"></div>
        </div>
        <div class="op-flash"></div>
        ${meta.sparks ? `<div class="op-sparks">${sparksHtml}</div>` : ''}
        <div class="op-top-bar">
          <span class="op-tier-pill">${badgeText}</span>
          <div style="display:flex;gap:6px;align-items:center">
            <button class="op-skip-btn" id="fxSfx" title="Ovoz">${window.SFX ? SFX.icon() : '🔊'}</button>
            <button class="op-skip-btn" id="fxSkip">O'tkazish ›</button>
          </div>
        </div>
        <div class="pitch-scan-wrap" id="pitchScanWrap">
          <div class="ps-field">
            <div class="ps-lines">
              <div class="ps-midline"></div>
              <div class="ps-circle"></div>
              <div class="ps-box left"></div>
              <div class="ps-box right"></div>
            </div>
            <div class="ps-sweep"></div>
            ${nodesHtml}
            <div class="ps-scanner" id="psScanner"></div>
          </div>
          <div class="ps-status" id="psStatus">🔍 Maydon bo'ylab izlanmoqda…</div>
        </div>
        <div class="reveal" id="reveal" hidden>
          <div class="rv-steps" id="rvSteps"></div>
          <p class="reveal-title" id="rvTitle" hidden>${sorted.length > 1 ? `${sorted.length} ta yangi o'yinchi!` : "Yangi o'yinchi!"}</p>
          <button class="btn" id="fxNext">Davom etish</button>
        </div>
      </div>`;

    if (tg?.HapticFeedback) {
      const heavyTiers = new Set(['big_time', 'epic', 'legend', 'icon', 'special']);
      tg.HapticFeedback.impactOccurred(heavyTiers.has(tierKey) ? 'heavy' : 'medium');
    }

    const steps = openingSteps(won, flags, sorted);
    let idx = 0;
    const isMulti = sorted.length > 1;

    const allFlipped = () => {
      const cards = Array.from(fx.querySelectorAll('.flip-card'));
      return !cards.length || cards.every((c) => c.classList.contains('flipped'));
    };

    const syncFinalBtn = () => {
      const btn = $('#fxNext');
      if (!btn) return;
      if (idx < steps.length - 1) {
        btn.textContent = 'Davom etish';
      } else if (isMulti && !allFlipped()) {
        btn.textContent = 'Hammasini ochish ✨';
      } else {
        btn.textContent = 'Qabul qilish ✅';
      }
    };

    const flipOne = (card) => {
      if (!card || card.classList.contains('flipped')) return;
      card.classList.add('flipped');
      const t = card.dataset.tier || 'low';
      if (window.SFX) SFX.play('flip', t);
      if (tg?.HapticFeedback) {
        if (t === 'big_time' || t === 'epic' || t === 'legend' || t === 'icon' || t === 'special') {
          tg.HapticFeedback.notificationOccurred('success');
        } else if (t === 'high') tg.HapticFeedback.impactOccurred('medium');
        else tg.HapticFeedback.impactOccurred('light');
      }
      syncFinalBtn();
    };

    const show = (i) => {
      const box = $('#rvSteps');
      if (!box) return;
      idx = i;
      box.innerHTML = `<div class="rv-step">${steps[i]}</div>`;
      const last = i === steps.length - 1;
      $('#rvTitle').hidden = !last;
      if ($('#fxSkip')) $('#fxSkip').hidden = last;
      if ($('#pitchScanWrap')) $('#pitchScanWrap').hidden = last;
      if (last) {
        if (isMulti) {
          box.querySelectorAll('.flip-card').forEach((card) => {
            card.addEventListener('click', () => flipOne(card));
          });
        } else {
          const single = box.querySelector('.flip-card');
          setTimeout(() => flipOne(single), 140);
        }
      } else if (tg?.HapticFeedback) {
        tg.HapticFeedback.impactOccurred('light');
      }
      syncFinalBtn();
    };

    let revealTimer = null;
    const startReveal = (jumpToEnd = false) => {
      if (!$('#reveal')) return;
      $('#reveal').hidden = false;
      if (jumpToEnd && $('#pitchScanWrap')) $('#pitchScanWrap').hidden = true;
      show(jumpToEnd ? steps.length - 1 : 0);
    };

    // Pozitsiyalar bo'ylab radar skaneri: 7 ta nuqtadan o'tib o'yinchining pozitsiyasida to'xtaydi
    const otherPos = allPosKeys.filter((k) => k !== targetPos);
    const route = Array.from({ length: 7 }, (_, stepIdx) => {
      const pick = otherPos[(stepIdx * 5 + Math.floor(Math.random() * otherPos.length)) % otherPos.length];
      return pick;
    });
    route.push(targetPos);

    let hop = 0;
    const scanStep = () => {
      const wrap = $('#pitchScanWrap');
      const scanner = $('#psScanner');
      const status = $('#psStatus');
      if (!wrap || !scanner) return;
      wrap.querySelectorAll('.ps-node.ping').forEach((n) => n.classList.remove('ping'));
      const pos = route[hop];
      const [x, y] = PITCH_POS_COORDS[pos] || [50, 50];
      scanner.style.left = `${x}%`;
      scanner.style.top = `${y}%`;
      const node = wrap.querySelector(`.ps-node[data-pos="${pos}"]`);
      const isFinalHop = hop === route.length - 1;
      if (isFinalHop) {
        clearInterval(scanInterval);
        wrap.classList.add('locked');
        if (node) {
          node.textContent = String(won.position || pos).toUpperCase();
          node.classList.add('found');
        }
        if (status) status.textContent = `📍 Pozitsiya aniqlandi: ${won.position || pos}`;
        if (window.SFX) SFX.play('lock');
        if (tg?.HapticFeedback) tg.HapticFeedback.impactOccurred('medium');
        revealTimer = setTimeout(() => startReveal(false), 520);
      } else {
        if (node) node.classList.add('ping');
        if (status) status.textContent = `🔍 Qidirilmoqda: ${pos}…`;
        if (window.SFX) SFX.play('scan');
        hop += 1;
      }
    };

    requestAnimationFrame(() => scanStep());
    const scanInterval = setInterval(scanStep, 195);

    if ($('#fxSfx')) {
      $('#fxSfx').onclick = () => {
        if (!window.SFX) return;
        SFX.toggle();
        $('#fxSfx').textContent = SFX.icon();
      };
    }

    $('#fxSkip').onclick = () => {
      clearInterval(scanInterval);
      clearTimeout(revealTimer);
      startReveal(true);
    };

    $('#fxNext').onclick = () => {
      if (idx < steps.length - 1) {
        show(idx + 1);
        return;
      }
      if (isMulti && !allFlipped()) {
        const unflipped = Array.from(fx.querySelectorAll('.flip-card:not(.flipped)'));
        unflipped.forEach((card, k) => setTimeout(() => flipOne(card), k * 75));
        return;
      }
      clearInterval(scanInterval);
      clearTimeout(revealTimer);
      fx.innerHTML = '';
      resolve();
    };
  });
}

/* ---------- SOTUV: o'yinchilar ---------- */
// renderMarket (coins.js) sub-tab tanlaganda shu funksiyani chaqiradi
// O'yinchilar tabidagi pozitsiya filtri
let MARKET_POS = 'ALL';
let MARKET_PAGE = 1;
let MARKET_SORT = 'new';
let MARKET_Q = '';
const MARKET_POS_LIST = ['ALL', 'GK', 'CB', 'LCB', 'RCB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'AMF', 'LMF', 'RMF', 'LW', 'RW', 'LWF', 'RWF', 'SS', 'ST', 'CF']
const MARKET_SORTS = [['new', 'Yangi'], ['price_asc', 'Narx ↑'], ['price_desc', 'Narx ↓'], ['rating_desc', 'Reyting ↓']];

async function renderMarketPlayers() {
  await refreshMe();
  const qs = new URLSearchParams({ page: MARKET_PAGE, sort: MARKET_SORT });
  if (MARKET_POS !== 'ALL') qs.set('position', MARKET_POS);
  if (MARKET_Q.trim()) qs.set('q', MARKET_Q.trim());
  const data = await api(`/market?${qs}`); // server 20 tadan sahifalab, filtrlab beradi
  if (data.page > data.pages) { MARKET_PAGE = data.pages; return renderMarketPlayers(); }
  const items = data.items;
  setView(`
    <header class="page-head">
      <h2>Shop</h2>
      ${balancePill()}
    </header>
    ${marketChips('players')}
    <form class="friend-search" id="marketSearchForm">
      <input id="marketSearchInput" placeholder="O'yinchi ismini qidiring…" value="${esc(MARKET_Q)}" maxlength="40" />
      <button class="btn small" type="submit">🔎</button>
      ${MARKET_Q ? '<button class="btn small" type="button" id="marketSearchClear">✕</button>' : ''}
    </form>
    <div class="pos-filter">
      ${MARKET_POS_LIST.map((p) => `<button class="chip ${MARKET_POS === p ? 'on' : ''}" data-action="posFilter" data-id="${p}">${p === 'ALL' ? 'Hammasi' : p}</button>`).join('')}
    </div>
    <div class="pos-filter">
      ${MARKET_SORTS.map(([k, t]) => `<button class="chip ${MARKET_SORT === k ? 'on' : ''}" data-action="marketSort" data-id="${k}">${t}</button>`).join('')}
    </div>
    <div class="grid">
      ${items.map((l) => `
        <div class="market-item" style="${l.owned && !l.isMine ? 'opacity:.65' : ''}">
          ${miniCard(l.player)}
          ${l.isUserListing ? `<small class="muted" style="font-size:10px;display:block;text-align:center;margin:2px 0">👤 ${esc(l.isMine ? 'Sizniki' : (l.sellerName || "O'yinchi"))}</small>` : ''}
          ${l.isMine
            ? `<button class="btn small danger full" data-action="cancelListing" data-id="${esc(l.id)}">✖ Olib tashlash</button>`
            : `<button class="btn small full" data-action="buy" data-id="${esc(l.id)}" data-price="${Number(l.price)}" data-currency="${esc(l.currency || 'coin')}" ${l.owned ? 'disabled' : ''}>
                ${l.owned ? '✓ Menda bor' : `${CUR_ICON_OF(l.currency)} ${Number(l.price).toLocaleString('uz-UZ')}`}
              </button>`}
        </div>`).join('') || '<div class="empty" style="grid-column:1/-1">Hozircha sotuvda o\'yinchi yo\'q</div>'}
    </div>
    ${data.pages > 1 ? `<div class="pager">
      <button class="btn small" data-action="marketPage" data-id="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>‹</button>
      <span class="muted">${data.page} / ${data.pages}</span>
      <button class="btn small" data-action="marketPage" data-id="${data.page + 1}" ${data.page >= data.pages ? 'disabled' : ''}>›</button>
    </div>` : ''}`);

  const sf = $('#marketSearchForm');
  if (sf) {
    sf.onsubmit = (ev) => {
      ev.preventDefault();
      MARKET_Q = ($('#marketSearchInput')?.value || '').trim();
      MARKET_PAGE = 1;
      renderMarketPlayers();
    };
  }
  const clr = $('#marketSearchClear');
  if (clr) {
    clr.onclick = () => {
      MARKET_Q = '';
      MARKET_PAGE = 1;
      renderMarketPlayers();
    };
  }
}

// Ikki marta bosishdan himoya: bitta xarid tugamaguncha yangisi yuborilmaydi
let BUYING = false;
async function buyListing(listingId, price, currency = 'coin') {
  if (BUYING) return;
  const bal = currency === 'gold' ? state.me.goldCoins ?? 0 : state.me.coins;
  if (bal < price) return toast(`${CUR_LABEL_OF(currency)} yetarli emas`);
  const ok = await confirmDialog(`${Number(price).toLocaleString('uz-UZ')} ${CUR_LABEL_OF(currency)} evaziga sotib olasizmi?`);
  if (!ok) return;
  BUYING = true;
  try {
    const r = await api(`/market/${listingId}/buy`, { method: 'POST', key: newKey() });
    state.me.coins = r.coins;
    state.me.goldCoins = r.goldCoins ?? state.me.goldCoins;
    toast(`Sotib olindi: ${r.player.name} ✅`);
    renderMarket('players');
  } finally {
    BUYING = false;
  }
}

async function cancelUserListingAction(listingId) {
  await api(`/market/${encodeURIComponent(listingId)}`, { method: 'DELETE' });
  toast("Sotuvdan olindi ✅");
  if (document.getElementById('sellBenchList')) return renderMarketSell();
  return renderMarketPlayers();
}

async function renderMarketSell() {
  const [players, club, mine] = await Promise.all([
    api('/club/players'),
    api('/club'),
    api('/market/mine'),
  ]);
  const lineupSet = new Set((club.lineup || []).map((l) => String(l.ownedId)));
  const activeOwnedSet = new Set(mine.filter((m) => m.status === 'active' && m.ownedId).map((m) => String(m.ownedId)));
  const sellable = players.filter((o) => !lineupSet.has(o.ownedId) && !activeOwnedSet.has(o.ownedId));
  const activeMine = mine.filter((m) => m.status === 'active');
  const soldMine = mine.filter((m) => m.status === 'sold').slice(0, 10);

  setView(`
    <header class="page-head">
      <h2>Shop</h2>
      ${balancePill()}
    </header>
    ${marketChips('sell')}
    <p class="muted" style="font-size:12px">Zaxiradagi o'yinchilaringizni boshqa o'yinchilarga coin yoki gold coin evaziga soting (bozor komissiyasi: 5%).</p>

    <h3 class="section-title">Faol sotuvlarim (${activeMine.length}/20)</h3>
    <div class="list">
      ${activeMine.map((m) => `
        <div class="row-card">
          <div>
            <b>${esc(m.player.name)} (${m.player.rating}${m.boost ? ` +${m.boost}` : ''})</b>
            <small>${esc(m.player.position)} · ${CUR_ICON_OF(m.currency)} ${Number(m.price).toLocaleString('uz-UZ')} (sof: ${Number(m.netPrice).toLocaleString('uz-UZ')})</small>
          </div>
          <button class="btn small danger" data-action="cancelListing" data-id="${esc(m.id)}">✖ Olish</button>
        </div>`).join('') || '<div class="empty">Faol sotuvlaringiz yo‘q</div>'}
    </div>

    <h3 class="section-title">Zaxiradagi o'yinchilar (${sellable.length})</h3>
    <div class="grid" id="sellBenchList">
      ${sellable.map((o) => `
        <div class="market-item">
          ${miniCard(o.player)}
          <button class="btn small full" data-action="openSellSheet" data-id="${esc(o.ownedId)}" data-name="${esc(o.player.name)}" data-rating="${Number(o.player.rating) || 70}">🏷️ Sotish</button>
        </div>`).join('') || '<div class="empty" style="grid-column:1/-1">Sotish uchun zaxirada o‘yinchi yo‘q (asosiy tarkibdagilarni avval zaxiraga oling)</div>'}
    </div>

    ${soldMine.length ? `
      <h3 class="section-title">So'nggi sotilganlar</h3>
      <div class="list">
        ${soldMine.map((m) => `
          <div class="row-card">
            <div><b>${esc(m.player.name)}</b><small>Sotildi · +${Number(m.netPrice).toLocaleString('uz-UZ')} ${CUR_LABEL_OF(m.currency)}</small></div>
            <span class="tr-pill active">✓ Sotildi</span>
          </div>`).join('')}
      </div>` : ''}`);
}

function openSellListingSheet(ownedId, playerName, rating) {
  const recCoin = Math.max(500, Math.round((rating - 60) * 200));
  openSheet(`
    <h3>🏷️ ${esc(playerName)} ni sotuvga qo'yish</h3>
    <form class="admin-form" id="p2pSellForm">
      <label class="field"><span>Valyuta</span>
        <select name="currency" id="p2pSellCur">
          <option value="coin">🪙 Coin</option>
          <option value="gold">🥇 Gold coin</option>
        </select>
      </label>
      <label class="field"><span>Narxi</span>
        <input type="number" name="price" id="p2pSellPrice" value="${recCoin}" min="1" required>
      </label>
      <small class="muted" id="p2pSellPreview">5% komissiya bilan sizga: ${Math.floor(recCoin * 0.95).toLocaleString('uz-UZ')} coin tushadi</small>
      <button class="btn full" type="submit">Bozorga joylash</button>
    </form>`);
  const curEl = $('#p2pSellCur');
  const priceEl = $('#p2pSellPrice');
  const prevEl = $('#p2pSellPreview');
  const updatePrev = () => {
    const c = curEl?.value || 'coin';
    const p = Math.max(0, Math.floor(Number(priceEl?.value) || 0));
    const net = Math.max(0, p - Math.floor(p * 0.05));
    if (prevEl) prevEl.textContent = `5% komissiya bilan sizga: ${net.toLocaleString('uz-UZ')} ${c === 'gold' ? 'oltin coin' : 'coin'} tushadi`;
  };
  curEl?.addEventListener('change', () => {
    if (curEl.value === 'gold' && Number(priceEl.value) > 500) priceEl.value = 10;
    else if (curEl.value === 'coin' && Number(priceEl.value) < 100) priceEl.value = recCoin;
    updatePrev();
  });
  priceEl?.addEventListener('input', updatePrev);
  const form = $('#p2pSellForm');
  if (form) {
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        await api('/market/sell', {
          method: 'POST',
          body: { ownedId, currency: curEl.value, price: Number(priceEl.value) },
          key: newKey(),
        });
        toast("O'yinchi bozorga joylandi ✅");
        closeSheet();
        renderMarketSell();
      } catch (err) {
        toast(err.message);
      }
    };
  }
}

/* ---------- REYTING ---------- */
async function renderRankings() {
  const [list, fr] = await Promise.all([api('/rankings'), api('/friends')]);
  setView(`
    <header class="page-head"><button class="back" data-go="match">‹</button><h2>Reyting</h2></header>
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
      ${avatarSlot(p.id, p.club?.name || p.firstName, 'avatar lg')}
      <h3>${esc(p.club?.name || p.firstName || 'Klub')}</h3>
      ${p.telegramLink ? `<button class="username" data-action="link" data-id="${p.telegramLink}">@${esc(p.username)}</button>` : ''}
      <span class="muted">🏆 ${p.points} ball</span>
    </div>
    ${trophiesHtml(p.trophies)}
    <div style="margin-top:14px">
      <button class="btn full" data-action="viewGamePlan" data-id="${esc(p.id)}">🛡️ GAME PLAN</button>
    </div>`);
}

/* ---------- Navigatsiya ---------- */
const RENDER = {
  profile: renderProfile,
  club: () => renderClub(),
  market: () => renderMarket(),
  rankings: renderRankings,
  match: () => renderMatch(),
  tournament: () => renderTournaments(),
  news: () => renderNews(),
  admin: () => renderAdmin(),
};

// Yangiliklar Game Plan ichida, Reyting Match ichida: pastki menyuda ota tab belgilanadi
const PARENT_TAB = { news: 'club', rankings: 'match' };

async function go(tab) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === (PARENT_TAB[tab] || tab)));
  view.innerHTML = '<div class="loading">Yuklanmoqda…</div>';
  window.scrollTo(0, 0);
  try {
    await RENDER[tab]();
    if (typeof applyNewsBadge === 'function') applyNewsBadge();
  } catch (err) {
    view.innerHTML = `<div class="empty">⚠️ ${esc(err.message)}</div>`;
  }
}

document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => go(btn.dataset.tab)));
// Burchakdagi tugmalar (Game Plan: News, Match: Reyting)
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-go]');
  if (el) go(el.dataset.go);
});

// Umumiy tugmalar (profil, paketlar, reyting, sheet)
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-friend]')) return; // do'st tugmalari friends.js da
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const { action, id, price, bonus } = el.dataset;

  try {
    switch (action) {
      case 'special': return renderSpecial();
      case 'rewards': return renderRewards();
      case 'claimDaily': {
        const r = await api('/rewards/daily/claim', { method: 'POST', key: newKey() });
        const extra = [
          r.grantedPack ? `🎁 ${r.grantedPack.name} ×${r.grantedPack.quantity} Free` : '',
          r.grantedPlayer ? `⚽ ${r.grantedPlayer.name} (${r.grantedPlayer.rating})` : '',
          r.duplicateCoins ? `${r.duplicateCoins} Coin (takroriy o'yinchi)` : '',
        ].filter(Boolean).join(' + ');
        toast(`+${r.reward?.label || 'Bonus'}${extra ? ` + ${extra}` : ''} olindi ✅`);
        return renderRewards();
      }
      case 'claimQuest': {
        const r = await api(`/rewards/quests/${encodeURIComponent(id)}/claim`, { method: 'POST', key: newKey() });
        const extra = [
          r.grantedPack ? `🎁 ${r.grantedPack.name} ×${r.grantedPack.quantity}` : '',
          r.grantedPlayer ? `⚽ ${r.grantedPlayer.name} (${r.grantedPlayer.rating})` : '',
          r.duplicateCoins ? `+${r.duplicateCoins} Coin` : '',
        ].filter(Boolean).join(' · ');
        toast(`Topshiriq mukofoti olindi${extra ? ` · ${extra}` : ''} ✅`);
        return renderRewards();
      }
      case 'releasePlayer': return releaseOwnedPlayer(id);
      case 'section': return id === 'upgrade' ? renderUpgrade() : renderPacks(id);
      case 'back': return renderProfile();
      case 'preview': return showPreview(id);
      case 'open': return startOpen(id, 1, Number(price), bonus === 'true');
      case 'open3': return startOpen(id, 3, Number(price), bonus === 'true');
      case 'open5': return startOpen(id, 5, Number(price), bonus === 'true');
      case 'posFilter': MARKET_POS = id; MARKET_PAGE = 1; return renderMarketPlayers();
      case 'marketSort': MARKET_SORT = id; MARKET_PAGE = 1; return renderMarketPlayers();
      case 'marketPage': MARKET_PAGE = Math.max(1, Number(id) || 1); return renderMarketPlayers();
      case 'cancelListing': return cancelUserListingAction(id);
      case 'openSellSheet': return openSellListingSheet(id, el.dataset.name || "O'yinchi", Number(el.dataset.rating) || 70);
      case 'buy': return buyListing(id, Number(price), el.dataset.currency || 'coin');
      case 'profile': return showUserProfile(id);
      case 'viewGamePlan': closeSheet(); return renderPublicGamePlan(id);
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

// Ishga tushirish: ?mm=ID bilan ochilsa — mini o'yin ekrani, aks holda profil (barcha skriptlar yuklangach)
window.addEventListener('load', () => {
  const mm = new URLSearchParams(location.search).get('mm');
  const start = mm && window.openMiniMatch ? window.openMiniMatch(mm) : go('profile');
  Promise.resolve(start).catch(() => {
    view.innerHTML = '<div class="empty">🔒 Ruxsat yo\'q<br><small>Ilovani Telegram ichidan oching</small></div>';
  });
});
