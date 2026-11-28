// Admin: taklif havolasi bonusi (do'st taklif qilganda beriladigan coin)
Object.assign(SECTIONS, { referral: 'Taklif bonusi' });
Object.assign(SECTION_RENDER, { referral: secReferral });

async function secReferral() {
  const s = await api('/admin/referral-settings');
  ADMIN.data.referral = s;
  adminBody().innerHTML = `
    <h3>Taklif bonusi</h3>
    <p class="muted">Do'stini taklif qilib, botga birinchi marta kirgan har bir yangi user uchun taklif qilgan kishiga beriladigan coin.</p>
    <form class="admin-form" data-admin-form="referralSettings">
      ${field('reward', 'Har bir taklif uchun bonus (coin)', s.reward, 'number')}
      <button class="btn full" type="submit">Saqlash</button>
    </form>
    <div class="row-card"><div><b>${Number(s.reward).toLocaleString('uz-UZ')} coin</b><small>Joriy bonus · 0 bo'lsa bonus berilmaydi</small></div></div>`;
}

Object.assign(FORMS, {
  async referralSettings(form) {
    const f = readForm(form);
    const r = await api('/admin/referral-settings', { method: 'PUT', body: { reward: f.reward } });
    toast(`Taklif bonusi saqlandi: ${Number(r.reward).toLocaleString('uz-UZ')} coin ✅`);
    reload();
  },
});
