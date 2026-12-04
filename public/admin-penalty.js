// Admin: penalti sozlamalari, penalti matchlari (admin-match.js dagi bo'limlarni almashtiradi)

Object.assign(SECTIONS, { matches: "Penalti matchlari", penalty: 'Penalti sozlamalari' });
Object.assign(SECTION_RENDER, { matches: secPenaltyMatches, penalty: secPenaltySettings, rating: secRating, miniMatch: secMiniMatch });

const PENALTY_FIELDS = [
  ['base', 'Asosiy foiz (%)', 'Qaytarish = asosiy + farq × koeffitsient'],
  ['multiplier', 'Koeffitsient', 'Har 1 ball farq uchun foiz'],
  ['minSave', 'Minimal qaytarish (%)', 'Pastki chegara'],
  ['maxSave', 'Maksimal qaytarish (%)', 'Yuqori chegara'],
  ['missChance', 'Ramkadan tashqari (%)', 'Zarba aut ketishi ehtimoli'],
  ['regularKicks', 'Asosiy penaltilar soni', '1–11'],
  ['kickDurationMs', 'Bitta penalti vaqti (ms)', 'Animatsiya oralig‘i'],
  ['countdownMs', 'Boshlanish sanog‘i (ms)', ''],
  ['winRankingPoints', "G'alaba reyting ballari", 'G‘alaba uchun'],
  ['lossRankingPoints', "Mag'lubiyat reyting ballari", 'Mag‘lubiyat uchun'],
  ['lobbyMs', 'Tayyorgarlik vaqti (ms)', '60000 = 60 soniya'],
];

// Jadval: foizlar namunasi (joriy sozlamalar bo'yicha)
function chancePreview(s) {
  const pairs = [[85, 80], [84, 80], [80, 80], [80, 85], [90, 80], [75, 85]];
  const calc = (gk, pl) => Math.min(s.maxSave, Math.max(s.minSave, s.base + (gk - pl) * s.multiplier));
  return `<div class="section-sub">Hisob-kitob namunasi</div>
    <div class="list">${pairs.map(([g, p]) => {
      const sv = calc(g, p);
      return `<div class="row-card"><div><b>GK ${g} · Futbolchi ${p}</b><small>Qaytarish ${sv}% · Gol ${100 - sv}%</small></div></div>`;
    }).join('')}</div>`;
}

async function secPenaltySettings() {
  const s = await api('/admin/penalty-settings');
  ADMIN.data.penalty = s;
  adminBody().innerHTML = `
    <form class="admin-form" data-admin-form="penaltySettings">
      <div class="row">
        ${PENALTY_FIELDS.slice(0, 3).map(([k, l]) => field(k, l, s[k], 'number')).join('')}
      </div>
      <div class="row">
        ${PENALTY_FIELDS.slice(3, 6).map(([k, l]) => field(k, l, s[k], 'number')).join('')}
      </div>
      <div class="row">
        ${PENALTY_FIELDS.slice(6, 11).map(([k, l]) => field(k, l, s[k], 'number')).join('')}
      </div>
      ${check('animationsEnabled', 'Animatsiyalar yoqilgan', s.animationsEnabled)}
      <button class="btn full" type="submit">Saqlash</button>
    </form>
    ${chancePreview(s)}
    <p class="muted">Formula: SAVE CHANCE = asosiy + (GK reytingi − futbolchi reytingi) × koeffitsient, chegarada. Gol = 100 − qaytarish.</p>`;
}

async function secPenaltyMatches() {
  const [stats, list] = await Promise.all([api('/admin/penalty-matches/stats'), api('/admin/penalty-matches')]);
  ADMIN.data.penaltyMatches = list;
  adminBody().innerHTML = `
    <div class="match-stats">
      <div><b>${stats.total}</b><span>Matchlar</span></div>
      <div><b>${stats.kicks}</b><span>Penaltilar</span></div>
      <div><b>${stats.goals}</b><span>Gollar</span></div>
      <div><b>${stats.kicks ? Math.round((stats.goals / stats.kicks) * 100) : 0}%</b><span>Gol %</span></div>
    </div>
    <div class="toolbar"><button class="btn small danger" data-admin="matchesClear">🧹 Eski o'yinlarni tozalash</button></div>
    <form class="search" data-admin-form="matchSearch">
      <input name="q" placeholder="Foydalanuvchi @username bo'yicha">
      <button class="btn small" type="submit">Qidirish</button>
    </form>
    <div class="list" id="matchList">${penaltyRows(list)}</div>`;
}

function penaltyRows(list) {
  return list.map((m) => {
    const [a, b] = m.sides;
    const goals = [0, 0];
    m.kicks.forEach((k) => { if (k.result === 'goal') goals[k.side]++; });
    const who = (s) => esc(s.username ? '@' + s.username : s.firstName);
    return rowCard(
      `${a.clubName} ${goals[0]} : ${goals[1]} ${b.clubName}`,
      `${who(a)} vs ${who(b)} · ${new Date(m.playedAt).toLocaleString('uz-UZ')}`,
      `<button class="icon-btn sm" data-admin="matchView" data-id="${m._id}">👁️</button>`
    );
  }).join('') || '<div class="empty">Match yo\'q</div>';
}

async function penaltyDetailSheet(id) {
  const m = await api(`/admin/penalty-matches/${id}`);
  m.totalKicks = m.kicks.length;
  m.sides = m.sides.map((s) => ({ ...s, user: String(s.user) }));
  openSheet(`<h3>Penalti matchi</h3>${summaryHtml(m)}`);
}

Object.assign(ACTIONS, {
  matchView: (el, id) => penaltyDetailSheet(id),

  matchesClear: async () => {
    if (!(await confirmDialog("Tugagan penalti o'yinlari o'chirilsinmi? Qaytarib bo'lmaydi."))) return;
    const reset = await confirmDialog("Foydalanuvchilarning o'yin statistikasi (g'alaba/mag'lubiyat, match ballari) ham nolga tushirilsinmi?");
    const r = await api(`/admin/penalty-matches?resetStats=${reset ? 1 : 0}`, { method: 'DELETE' });
    toast(`${r.deleted} ta o'yin o'chirildi`);
    reload();
  },
});

Object.assign(FORMS, {
  async penaltySettings(form) {
    const f = readForm(form);
    const body = {};
    PENALTY_FIELDS.forEach(([k]) => { body[k] = f[k]; });
    body.animationsEnabled = f.animationsEnabled;
    await api('/admin/penalty-settings', { method: 'PUT', body });
    toast('Penalti sozlamalari saqlandi ✅');
    reload();
  },

  async matchSearch(form) {
    const q = (readForm(form).q || '').replace('@', '').toLowerCase();
    const all = ADMIN.data.penaltyMatches || [];
    const filtered = q ? all.filter((m) => m.sides.some((s) => (s.username || '').toLowerCase().includes(q))) : all;
    $('#matchList').innerHTML = penaltyRows(filtered);
  },
});

/* ----- Reyting: penalti o'yinlari limiti va reytingni 0 dan boshlash ----- */
async function secRating() {
  const s = await api('/admin/rating-settings');
  adminBody().innerHTML = `
    <form class="admin-form" data-admin-form="ratingSettings">
      ${field('penaltyMatchLimit', "Reytingga yoziladigan o'yinlar limiti (har bir foydalanuvchi uchun, 0 = cheksiz)", s.penaltyMatchLimit, 'number')}
      <button class="btn full" type="submit">Saqlash</button>
    </form>
    <p class="muted">Har bir foydalanuvchining birinchi N ta tasodifiy (navbat) penalti o'yini natijasi reytingga yoziladi.
      Limitdan keyingi o'yinlar va do'st bilan o'ynalgan o'yinlar reytingga kirmaydi (o'yin tarixda qoladi).
      Limit faqat reytingni nolga tushirish bilan qayta boshlanadi.</p>
    <div class="admin-form">
      <h3>Reytingni 0 dan boshlash</h3>
      <p class="muted">Barcha foydalanuvchilarning match ballari, g'alaba/mag'lubiyat statistikasi va reytingdagi o'yinlar soni nolga tushadi.</p>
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
    await api('/admin/rating-settings', { method: 'PUT', body: { penaltyMatchLimit: f.penaltyMatchLimit } });
    toast('Limit saqlandi ✅');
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
