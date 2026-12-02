/* ----- Majburiy kanal obunasi sozlamasi ----- */
Object.assign(SECTION_RENDER, { subscription: secSubscription });

async function secSubscription() {
  const s = await api('/admin/subscription-settings');
  adminBody().innerHTML = `
    <form class="admin-form" data-admin-form="subscription">
      ${check('enabled', 'Kanal obunasi majburiy', s.enabled)}
      ${field('chatId', 'Kanal @username yoki ID (masalan @futbol_kanal yoki -1001234567890)', s.chatId)}
      ${field('link', 'Kanal havolasi (https://t.me/...)', s.link)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>
    <p class="muted">Bot shu kanalda ADMIN bo'lishi shart. Aks holda obuna tekshirilmaydi va hamma kiradi (xato logda chiqadi).
      Obuna bo'lmagan foydalanuvchi botda /start bosganda kanal havolasini ko'radi va ilova ochilmaydi.
      Adminlar bu tekshiruvdan ozod.</p>`;
}

Object.assign(FORMS, {
  async subscription(form) {
    const f = readForm(form);
    const enabled = !!form.querySelector('[name=enabled]')?.checked;
    await api('/admin/subscription-settings', { method: 'PUT', body: { enabled, chatId: f.chatId, link: f.link } });
    toast('Saqlandi ✅');
    reload();
  },
});
