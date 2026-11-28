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
      <button class="btn full" type="submit">Saqlash</button>
    </form>
    <div class="row-card"><div><b>${Number(s.reward).toLocaleString('uz-UZ')} oltin coin</b><small>Joriy bonus · 0 bo'lsa bonus berilmaydi</small></div></div>`;
}

Object.assign(FORMS, {
  async referralSettings(form) {
    const f = readForm(form);
    const r = await api('/admin/referral-settings', { method: 'PUT', body: { reward: f.reward } });
    toast(`Taklif bonusi saqlandi: ${Number(r.reward).toLocaleString('uz-UZ')} coin ✅`);
    reload();
  },
});

/* ---------- Umumiy: yangi user boshlang'ich coini ---------- */
Object.assign(SECTIONS, { general: 'Umumiy' });
Object.assign(SECTION_RENDER, { general: secGeneral });

async function secGeneral() {
  const s = await api('/admin/general-settings');
  adminBody().innerHTML = `
    <h3>Yangi user coini</h3>
    <p class="muted">Botga yangi kirgan (birinchi marta ro'yxatdan o'tgan) foydalanuvchiga beriladigan boshlang'ich coin. Botga birinchi /start uchun alohida bonus ham bor.</p>
    <form class="admin-form" data-admin-form="generalSettings">
      ${field('startCoins', "Boshlang'ich coin", s.startCoins, 'number')}
      ${field('startGoldCoins', "Boshlang'ich oltin coin", s.startGoldCoins, 'number')}
      <button class="btn full" type="submit">Saqlash</button>
    </form>
    <div class="row-card"><div><b>${Number(s.startCoins).toLocaleString('uz-UZ')} coin · ${Number(s.startGoldCoins).toLocaleString('uz-UZ')} oltin</b><small>Joriy boshlang'ich balans</small></div></div>`;
}

/* ---------- Kategoriya tanlash (pack va o'yinchi uchun) ---------- */
const CATEGORY_OPTIONS = [
  ['box', 'Standart'],
  ['icon', 'Icon'],
  ['potw', 'POTW'],
  ['selection', 'Selection'],
];

function categorySelect(name, label, current) {
  return `<label class="field"><span>${label}</span>
    <select name="${name}">${CATEGORY_OPTIONS.map(([v, t]) =>
      `<option value="${v}" ${v === current ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
}

Object.assign(FORMS, {
  async generalSettings(form) {
    const f = readForm(form);
    const r = await api('/admin/general-settings', { method: 'PUT', body: { startCoins: f.startCoins, startGoldCoins: f.startGoldCoins } });
    toast(`Boshlang'ich coin saqlandi: ${Number(r.startCoins).toLocaleString('uz-UZ')} ✅`);
    reload();
  },
});
