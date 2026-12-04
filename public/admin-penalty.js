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

/* ----- Mini o'yin: o'yin vaqti, extra vaqt, penaltilar, zamena limiti ----- */
async function secMiniMatch() {
  const [s, matches] = await Promise.all([api('/admin/mini-match-settings'), api('/admin/mini-matches')]);
  const rows = matches.map((m) => `
    <div class="row-card">
      <div><b>${esc((m.teamNames || []).join(' — ') || "Noma'lum")}</b>
        <small>${esc(m.status)} · ${m.score ? esc(m.score.join(' : ')) : '-'} · ${esc(m.stoppage || m.decidedBy || '')}</small></div>
    </div>`).join('') || '<div class="empty">O‘yinlar yo‘q</div>';
  adminBody().innerHTML = `
    <form class="admin-form" data-admin-form="miniMatch">
      ${field('matchMinutes', "O'yin vaqti (daqiqa, 3–90)", s.matchMinutes, 'number')}
      ${check('extraTimeEnabled', 'Extra vaqt yoqilgan', s.extraTimeEnabled)}
      ${field('extraMinutes', 'Extra vaqt (daqiqa, 1–30)', s.extraMinutes, 'number')}
      ${check('penaltiesEnabled', 'Penaltilar yoqilgan', s.penaltiesEnabled)}
      ${field('maxSubs', 'Zamena soni (har bir jamoa uchun, 0–11)', s.maxSubs, 'number')}
      ${field('decisionSeconds', "To'xtashda qaror vaqti (soniya, 10–300)", s.decisionSeconds, 'number')}
      ${field('rewardWinCoins', "G'alaba uchun coin (0 = yo'q)", s.rewardWinCoins, 'number')}
      ${field('rewardWinGold', "G'alaba uchun gold (0 = yo'q)", s.rewardWinGold, 'number')}
      <button class="btn full" type="submit">Saqlash</button>
    </form>
    <p class="muted">Sozlamalar yangi o'yinlarga qo'llanadi. Boshlangan o'yinlar eski sozlamada davom etadi.</p>
    <h3>So'nggi o'yinlar</h3>
    <div class="list">${rows}</div>`;
}

Object.assign(FORMS, {
  async miniMatch(form) {
    const f = readForm(form);
    const flag = (n) => !!form.querySelector(`[name=${n}]`)?.checked;
    await api('/admin/mini-match-settings', {
      method: 'PUT',
      body: {
        matchMinutes: f.matchMinutes,
        extraTimeEnabled: flag('extraTimeEnabled'),
        extraMinutes: f.extraMinutes,
        penaltiesEnabled: flag('penaltiesEnabled'),
        maxSubs: f.maxSubs,
        decisionSeconds: f.decisionSeconds,
        rewardWinCoins: f.rewardWinCoins,
        rewardWinGold: f.rewardWinGold,
      },
    });
    toast('Saqlandi ✅');
    reload();
  },
});
