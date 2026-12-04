// Admin: Online Match sozlamalari, so'nggi matchlar boshqaruvi va Reyting sozlamalari
Object.assign(SECTION_RENDER, { rating: secRating, miniMatch: secMiniMatch });

/* ----- Reyting: Online Matchlar limiti, ballar va reytingni 0 dan boshlash ----- */
async function secRating() {
  const s = await api('/admin/rating-settings');
  const limit = s.matchLimit ?? s.penaltyMatchLimit ?? 0;
  adminBody().innerHTML = `
    <form class="admin-form" data-admin-form="ratingSettings">
      ${field('matchLimit', "Reytingga yoziladigan Online Matchlar limiti (har bir foydalanuvchi uchun, 0 = cheksiz)", limit, 'number')}
      <div class="row">
        ${field('winRankingPoints', "G'alaba ballari", s.winRankingPoints ?? 3, 'number')}
        ${field('drawRankingPoints', "Durang ballari", s.drawRankingPoints ?? 1, 'number')}
        ${field('lossRankingPoints', "Mag'lubiyat ballari", s.lossRankingPoints ?? 0, 'number')}
      </div>
      <button class="btn full" type="submit">Saqlash</button>
    </form>
    <p class="muted">Har bir foydalanuvchining birinchi N ta tasodifiy (navbat) Online Matchi natijasi reytingga yoziladi.
      Limitdan keyingi o'yinlar, do'st bilan o'yinlar va turnir o'yinlari reytingga kirmaydi (o'yin tarixda qoladi).
      Limit faqat reytingni nolga tushirish bilan qayta boshlanadi.</p>
    <div class="admin-form">
      <h3>Reytingni 0 dan boshlash</h3>
      <p class="muted">Barcha foydalanuvchilarning match ballari, g'alaba/durang/mag'lubiyat statistikasi va reytingdagi o'yinlar soni nolga tushadi.</p>
      ${check('keepBonus', "Admin bergan qo'shimcha ballarni saqlab qolish", true)}
      <button class="btn full danger" data-admin="ratingReset">Reytingni nolga tushirish</button>
    </div>`;
}

Object.assign(ACTIONS, {
  ratingReset: async () => {
    const keepBonus = !!document.querySelector('[name=keepBonus]')?.checked;
    if (!(await confirmDialog("Reyting 0 dan boshlansinmi? Bu amalni qaytarib bo'lmaydi."))) return;
    const r = await api('/admin/rating-reset', { method: 'POST', body: { confirm: 'RESET', keepBonus }, key: newKey() });
    toast(`Reyting nolga tushirildi (${r.users} foydalanuvchi)`);
    reload();
  },
});

Object.assign(FORMS, {
  async ratingSettings(form) {
    const f = readForm(form);
    await api('/admin/rating-settings', {
      method: 'PUT',
      body: {
        matchLimit: f.matchLimit,
        winRankingPoints: f.winRankingPoints,
        drawRankingPoints: f.drawRankingPoints,
        lossRankingPoints: f.lossRankingPoints,
      },
    });
    toast('Reyting sozlamalari saqlandi ✅');
    reload();
  },
});

/* ----- Online Match: davomiylik (3–10 daqiqa), zamena limiti, mukofot ----- */
async function secMiniMatch() {
  const [s, matches] = await Promise.all([api('/admin/mini-match-settings'), api('/admin/mini-matches')]);
  const dur = s.durationMinutes ?? 5;
  const rows = matches.map((m) => `
    <div class="row-card">
      <label class="check" style="flex:1;min-width:0;cursor:pointer">
        <input type="checkbox" name="mmPick" value="${esc(m.id)}">
        <div style="min-width:0;display:flex;flex-direction:column">
          <b>${esc((m.teamNames || []).join(' — ') || "Noma'lum")}</b>
          <small>${esc(m.status)} · ${m.score ? esc(m.score.join(' : ')) : '-'} · ${m.minute ? `${m.minute}'` : ''} · ${m.durationMinutes || 5} daq</small>
        </div>
      </label>
      <button class="icon-btn sm" data-admin="mmDeleteOne" data-id="${esc(m.id)}" title="O'chirish">🗑️</button>
    </div>`).join('') || '<div class="empty">O‘yinlar yo‘q</div>';

  adminBody().innerHTML = `
    <form class="admin-form" data-admin-form="miniMatch">
      <label class="field"><span>Match davomiyligi (3–10 daqiqa)</span>
        <input name="durationMinutes" type="number" min="3" max="10" step="1" required value="${val(dur)}"></label>
      ${field('maxSubs', 'Zamena soni (har bir jamoa uchun, 0–11)', s.maxSubs ?? 3, 'number')}
      ${field('rewardWinCoins', "G'alaba uchun coin (0 = yo'q)", s.rewardWinCoins ?? 0, 'number')}
      ${field('rewardWinGold', "G'alaba uchun gold (0 = yo'q)", s.rewardWinGold ?? 0, 'number')}
      <button class="btn full" type="submit">Saqlash</button>
    </form>
    <p class="muted">Standart qiymat: 5 daqiqa (min: 3, max: 10). Sozlamalar faqat yangi boshlanadigan Online Matchlarga tatbiq etiladi.</p>
    <h3>So'nggi Online Matchlar (${matches.length})</h3>
    ${matches.length ? `
      <div class="toolbar" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
        <label class="check" style="cursor:pointer"><input type="checkbox" id="mmPickAll"> Hammasini tanlash</label>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn small danger" id="mmDelSelBtn" data-admin="mmDeleteSelected" disabled>🗑️ Tanlanganlarni o'chirish</button>
          <button class="btn small danger" data-admin="mmDeleteAll">🧹 Hammasini tozalash</button>
        </div>
      </div>` : ''}
    <div class="list" id="mmAdminList">${rows}</div>`;
}

function updateMmSelectCount() {
  const btn = document.getElementById('mmDelSelBtn');
  if (!btn) return;
  const checked = document.querySelectorAll('#mmAdminList input[name="mmPick"]:checked').length;
  btn.disabled = checked === 0;
  btn.textContent = checked ? `🗑️ Tanlanganlarni (${checked})` : "🗑️ Tanlanganlarni o'chirish";
}

document.addEventListener('change', (e) => {
  if (e.target.id === 'mmPickAll') {
    const on = e.target.checked;
    document.querySelectorAll('#mmAdminList input[name="mmPick"]').forEach((cb) => { cb.checked = on; });
    updateMmSelectCount();
  } else if (e.target.closest('#mmAdminList') && e.target.name === 'mmPick') {
    const all = document.querySelectorAll('#mmAdminList input[name="mmPick"]');
    const checked = document.querySelectorAll('#mmAdminList input[name="mmPick"]:checked');
    const master = document.getElementById('mmPickAll');
    if (master) master.checked = all.length > 0 && all.length === checked.length;
    updateMmSelectCount();
  }
});

Object.assign(ACTIONS, {
  mmDeleteOne: async (el, id) => {
    if (!(await confirmDialog("Bu Online Match o'chirilsinmi?"))) return;
    const r = await api('/admin/mini-matches', { method: 'DELETE', body: { ids: [id] } });
    toast(`${r.deleted} ta match o'chirildi`);
    reload();
  },
  mmDeleteSelected: async () => {
    const ids = [...document.querySelectorAll('#mmAdminList input[name="mmPick"]:checked')].map((cb) => cb.value);
    if (!ids.length) return toast("Avval matchlarni tanlang");
    if (!(await confirmDialog(`Tanlangan ${ids.length} ta Online Match o'chirilsinmi? Qaytarib bo'lmaydi.`))) return;
    const r = await api('/admin/mini-matches', { method: 'DELETE', body: { ids } });
    toast(`${r.deleted} ta match o'chirildi`);
    reload();
  },
  mmDeleteAll: async () => {
    if (!(await confirmDialog("Barcha Online Matchlar o'chirilsinmi? Qaytarib bo'lmaydi."))) return;
    const r = await api('/admin/mini-matches?all=1', { method: 'DELETE', body: { all: true } });
    toast(`${r.deleted} ta match tozalandi`);
    reload();
  },
});

Object.assign(FORMS, {
  async miniMatch(form) {
    const f = readForm(form);
    const dur = Number(f.durationMinutes);
    if (!Number.isInteger(dur) || dur < 3 || dur > 10) {
      return toast("Match davomiyligi 3 dan 10 daqiqagacha bo'lishi kerak");
    }
    await api('/admin/mini-match-settings', {
      method: 'PUT',
      body: {
        durationMinutes: dur,
        maxSubs: f.maxSubs,
        rewardWinCoins: f.rewardWinCoins,
        rewardWinGold: f.rewardWinGold,
      },
    });
    toast('Saqlandi ✅');
    reload();
  },
});
