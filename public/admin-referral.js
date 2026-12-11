// Admin: taklif bonusi, yangi user boshlang'ich coini, pack kategoriyalari
Object.assign(SECTIONS, { referral: 'Taklif bonusi' });
Object.assign(SECTION_RENDER, { referral: secReferral });

async function secReferral() {
  const s = await api('/admin/referral-settings');
  ADMIN.data.referral = s;
  adminBody().innerHTML = `
    <h3>Taklif bonusi</h3>
    <p class="muted">Do'stini taklif qilib, botga birinchi marta kirgan har bir yangi user uchun taklif qilgan kishiga beriladigan coin.</p>
    <form class="admin-form" data-admin-form="referralSettings">
      ${field('reward', 'Har bir taklif uchun bonus (oltin coin)', s.reward, 'number')}
      ${field('maxPerUser', 'Bitta foydalanuvchi uchun mukofotli takliflar chegarasi (0 = cheksiz)', s.maxPerUser ?? 0, 'number')}
      <button class="btn full" type="submit">Saqlash</button>
    </form>
    <div class="row-card"><div><b>${Number(s.reward).toLocaleString('uz-UZ')} oltin coin</b><small>Joriy bonus · 0 bo'lsa bonus berilmaydi</small></div></div>`;
}

Object.assign(FORMS, {
  async referralSettings(form) {
    const f = readForm(form);
    const r = await api('/admin/referral-settings', { method: 'PUT', body: { reward: f.reward, maxPerUser: f.maxPerUser ?? 0 } });
    toast(`Taklif bonusi saqlandi: ${Number(r.reward).toLocaleString('uz-UZ')} oltin coin ✅`);
    reload();
  },
});

/* ---------- Umumiy: yangi user boshlang'ich coini ---------- */
Object.assign(SECTIONS, { general: 'Umumiy' });
Object.assign(SECTION_RENDER, { general: secGeneral });

async function secGeneral() {
  const [s, packs] = await Promise.all([api('/admin/general-settings'), api('/admin/packs')]);
  adminBody().innerHTML = `
    <h3>Yangi user sovg'alari</h3>
    <p class="muted">Botga birinchi marta kirgan foydalanuvchiga beriladigan boshlang'ich balans va bepul pack ochishlar.</p>
    <form class="admin-form" data-admin-form="generalSettings">
      ${field('startCoins', "Boshlang'ich coin", s.startCoins, 'number')}
      ${field('startGoldCoins', "Boshlang'ich oltin coin", s.startGoldCoins, 'number')}
      <label class="field"><span>Bepul ochish uchun pack</span>
        <select name="startPackId">
          <option value="">— yo'q —</option>
          ${packs.map((p) => `<option value="${p.id}" ${p.id === s.startPackId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select></label>
      ${field('startPackCount', 'Bepul ochishlar soni', s.startPackCount, 'number')}
      <button class="btn full" type="submit">Saqlash</button>
    </form>
    <div class="row-card"><div><b>${Number(s.startCoins).toLocaleString('uz-UZ')} coin · ${Number(s.startGoldCoins).toLocaleString('uz-UZ')} oltin</b><small>Joriy boshlang'ich balans</small></div></div>
    <div class="row-card"><div><b>${s.startPackId ? s.startPackCount + ' ta bepul ochish' : 'Bepul ochish yo\'q'}</b><small>${s.startPackId ? esc((packs.find((p) => p.id === s.startPackId) || {}).name || '') : ''}</small></div></div>`;
}

/* ---------- Kategoriya tanlash (pack va o'yinchi uchun) ---------- */
const CATEGORY_OPTIONS = [
  ['box', 'Standart'],
  ['selection', 'Selection'],
  ['potw', 'POTW'],
  ['icon', 'Icon'],
  ['legend', 'Legend'],
  ['epic', 'Epic'],
  ['big_time', 'Big Time'],
];

function categorySelect(name, label, current) {
  return `<label class="field"><span>${label}</span>
    <select name="${name}">${CATEGORY_OPTIONS.map(([v, t]) =>
      `<option value="${v}" ${v === current ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
}

Object.assign(FORMS, {
  async generalSettings(form) {
    const f = readForm(form);
    const r = await api('/admin/general-settings', {
      method: 'PUT',
      body: { startCoins: f.startCoins, startGoldCoins: f.startGoldCoins, startPackId: f.startPackId || '', startPackCount: f.startPackCount ?? 0 },
    });
    toast(`Boshlang'ich coin saqlandi: ${Number(r.startCoins).toLocaleString('uz-UZ')} ✅`);
    reload();
  },
});

/* ---------- Hozir: barcha userlarga darhol coin, oltin coin yoki futbolchi berish ---------- */
Object.assign(SECTIONS, { hozir: 'Hozir' });
Object.assign(SECTION_RENDER, { hozir: secHozir });

let HOZIR_PLAYERS = [];

function renderHozirPlayerOptions(q = '') {
  const sel = document.getElementById('hozirPlayerSelect');
  if (!sel) return;
  const term = String(q || '').trim().toLowerCase();
  const list = term
    ? HOZIR_PLAYERS.filter((p) => `${p.name} ${p.position} ${p.clubName || ''}`.toLowerCase().includes(term))
    : HOZIR_PLAYERS;
  const prev = sel.value;
  sel.innerHTML = list.length
    ? list.map((p) => `<option value="${p.id}" ${p.id === prev ? 'selected' : ''}>${esc(p.name)} (${esc(p.position)} · ${p.rating})</option>`).join('')
    : '<option value="">Mos futbolchi topilmadi</option>';
}

async function secHozir() {
  const players = await api('/admin/players');
  HOZIR_PLAYERS = [...players].sort((a, b) => (b.rating || 0) - (a.rating || 0) || String(a.name).localeCompare(String(b.name)));
  adminBody().innerHTML = `
    <h3>Hozir — barcha foydalanuvchilarga darhol sovg'a</h3>
    <p class="muted">Quyidagi amallar bir vaqtning o'zida barcha foydalanuvchilarga balans yoki futbolchi beradi va bot orqali xabar yuboradi.</p>

    <form class="admin-form" data-admin-form="hozirBalance">
      <h4>💰 Hammaga Coin / Oltin Coin berish</h4>
      <div class="row">
        ${field('coins', 'Coin miqdori', 0, 'number')}
        ${field('gold', 'Oltin coin miqdori', 0, 'number')}
      </div>
      ${check('includeBots', 'Bot klublarga ham berilsin', false)}
      <button class="btn full" type="submit">🎁 Hammaga Coin / Oltin berish</button>
    </form>

    <form class="admin-form" data-admin-form="hozirPlayer">
      <h4>🃏 Hammaga Futbolchi berish</h4>
      <label class="field"><span>Futbolchi qidirish</span>
        <input type="text" id="hozirPlayerSearch" placeholder="Ism yoki pozitsiya yozing..." autocomplete="off">
      </label>
      <label class="field"><span>Futbolchini tanlang (${HOZIR_PLAYERS.length} ta)</span>
        <select name="playerId" id="hozirPlayerSelect" required></select>
      </label>
      ${check('includeBots', 'Bot klublarga ham berilsin', false)}
      <p class="muted" style="margin:0">Eslatma: futbolchi allaqachon bor foydalanuvchilarga qayta berilmaydi (o'tkazib yuboriladi).</p>
      <button class="btn full" type="submit">🎁 Futbolchini hammaga berish</button>
    </form>`;
  renderHozirPlayerOptions('');
}

document.addEventListener('input', (e) => {
  if (e.target.id === 'hozirPlayerSearch') renderHozirPlayerOptions(e.target.value);
});

Object.assign(FORMS, {
  async hozirBalance(form) {
    const f = readForm(form);
    const coins = Math.max(0, Math.floor(Number(f.coins) || 0));
    const gold = Math.max(0, Math.floor(Number(f.gold) || 0));
    if (coins === 0 && gold === 0) return toast('Coin yoki oltin coin miqdorini kiriting');
    const parts = [];
    if (coins > 0) parts.push(`${coins.toLocaleString('uz-UZ')} coin`);
    if (gold > 0) parts.push(`${gold.toLocaleString('uz-UZ')} oltin coin`);
    if (!(await confirmDialog(`Barcha foydalanuvchilarga ${parts.join(' va ')} berilsinmi?`))) return;
    const r = await api('/admin/bonus/now/balance', {
      method: 'POST',
      body: { coins, gold, includeBots: !!f.includeBots },
      key: newKey(),
    });
    toast(`Hammaga berildi (${r.usersCount || 0} ta hisob) ✅`);
    reload();
  },

  async hozirPlayer(form) {
    const f = readForm(form);
    if (!f.playerId) return toast("Avval futbolchini tanlang");
    const p = HOZIR_PLAYERS.find((x) => x.id === f.playerId);
    const label = p ? `${p.name} (${p.position} · ${p.rating})` : 'tanlangan futbolchi';
    if (!(await confirmDialog(`Barcha foydalanuvchilarga "${label}" berilsinmi?`))) return;
    const r = await api('/admin/bonus/now/player', {
      method: 'POST',
      body: { playerId: f.playerId, includeBots: !!f.includeBots },
      key: newKey(),
    });
    toast(`${r.playerName || 'Futbolchi'}: ${r.grantedCount || 0} ta foydalanuvchiga berildi (${r.skippedCount || 0} tasida bor edi) ✅`);
    reload();
  },
});
