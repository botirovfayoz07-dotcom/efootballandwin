// Admin: Haftalik bonuslar (1–7 kun, vaqt chegarasi, Dushanbada almashish, Free Pack), kunlik topshiriqlar va pozitsiya tokeni
Object.assign(SECTIONS, { dailyBonus: 'Kunlik bonus' });
Object.assign(SECTION_RENDER, { dailyBonus: secDailyBonus });

function rwPlayerSelect(name, players, currentId = '') {
  return `<label class="field"><span>O'yinchi (ixtiyoriy)</span>
    <select name="${name}">
      <option value="">— O'yinchisiz —</option>
      ${players.map((p) => `<option value="${esc(p.id)}" ${p.id === currentId ? 'selected' : ''}>#${p.code} ${esc(p.name)} (${esc(p.position)}, ${p.rating})</option>`).join('')}
    </select></label>`;
}

function rwPackSelect(name, packs, currentId = '') {
  return `<label class="field"><span>Bepul (Free) Pack (ixtiyoriy)</span>
    <select name="${name}">
      <option value="">— Pack yo'q —</option>
      ${packs.map((pk) => `<option value="${esc(pk.id)}" ${pk.id === currentId ? 'selected' : ''}>${esc(pk.name)} (${esc(pk.category)}${Number(pk.price) <= 0 ? ' · Free-only' : ''})</option>`).join('')}
    </select></label>`;
}

function renderDaysEditor(prefix, list, activePlayers, activePacks) {
  return (list || []).map((d) => `
    <div class="row-card" style="flex-direction:column;align-items:stretch;gap:6px">
      <b>${d.day}-kun <small class="muted">(${esc(d.label || '')})</small></b>
      <div class="row">
        ${field(`${prefix}_${d.day}_coins`, 'Coin', d.coins ?? 0, 'number')}
        ${field(`${prefix}_${d.day}_goldCoins`, 'Gold', d.goldCoins ?? 0, 'number')}
        ${field(`${prefix}_${d.day}_trainers`, 'Poz. token', d.trainers ?? 0, 'number')}
      </div>
      <div class="row">
        ${rwPackSelect(`${prefix}_${d.day}_packId`, activePacks, d.packId || '')}
        ${field(`${prefix}_${d.day}_packQty`, 'Free soni', d.packQty ?? 1, 'number')}
      </div>
      ${rwPlayerSelect(`${prefix}_${d.day}_playerId`, activePlayers, d.playerId || '')}
    </div>`).join('');
}

async function secDailyBonus() {
  const [cfg, players, packs] = await Promise.all([api('/admin/daily-bonus'), api('/admin/players'), api('/admin/packs')]);
  const activePlayers = (players || []).filter((p) => p.isActive).sort((a, b) => (b.rating || 0) - (a.rating || 0));
  const activePacks = (packs || []).filter((pk) => pk.isActive !== false);
  ADMIN.data.dailyBonus = cfg;
  ADMIN.data.players = players;
  ADMIN.data.packs = packs;
  adminBody().innerHTML = `
    <form class="admin-form" data-admin-form="dailyBonus">
      ${cfg.weekActive === false ? `<div class="row-card" style="border-color:#f59e0b;background:rgba(245,158,11,.14)"><div><b>⚠️ Yangi hafta boshlandi</b><small>O'tgan haftalik bonuslar avtomatik o'chdi. Pastdan yangi hafta bonuslarini qo'yib Saqlash ni bosing.</small></div></div>` : ''}
      <div class="row-card" style="flex-direction:column;align-items:stretch;gap:8px">
        ${check('enabled', 'Haftalik kirish bonusi (1–7 kun) faol', cfg.enabled)}
        ${check('expireOnMonday', 'Dushanbada o\'tgan hafta bonuslari avtomatik tugab o\'chsin', cfg.expireOnMonday !== false)}
        ${check('questsEnabled', 'Kunlik topshiriqlar faol', cfg.questsEnabled)}
        <div class="row">
          <label class="field"><span>Kun almashish vaqti (Toshkent, HH:MM)</span>
            <input name="cutoffTime" type="time" value="${val(cfg.cutoffTime || '17:00')}">
          </label>
          ${field('positionTrainerPrice', 'Pozitsiya tokeni narxi (coin)', cfg.positionTrainerPrice ?? 1500, 'number')}
        </div>
        <small class="muted">Har kuni shu soatgacha kirgan user joriy kunni oladi, shu soatdan keyin keyingi kunga o'tadi. 1 kun o'tkazib yuborilsa oldinga sakramaydi — 7-kunga faqat 7 kun ketma-ket kirganlar yetadi.</small>
      </div>

      <h3 class="section-title">🔥 Joriy hafta (1–7 kun mukofotlari${cfg.weekKey ? ` · ${esc(cfg.weekKey)}` : ''})</h3>
      <div class="list">${renderDaysEditor('day', cfg.days, activePlayers, activePacks)}</div>

      <details style="margin-top:12px">
        <summary style="cursor:pointer;font-weight:800;color:var(--gold-2)">⏭️ Keyingi hafta navbati (ixtiyoriy — Dushanbada avtomatik almashadi)</summary>
        <div class="list" style="margin-top:8px">${renderDaysEditor('next', cfg.nextDays || [], activePlayers, activePacks)}</div>
      </details>

      <h3 class="section-title">📋 Kunlik topshiriqlar</h3>
      <div class="list">
        ${(cfg.quests || []).map((q) => `
          <div class="row-card" style="flex-direction:column;align-items:stretch;gap:6px">
            <b>Topshiriq: <code>${esc(q.id)}</code></b>
            ${field(`q_${q.id}_title`, 'Sarlavha', q.title)}
            <div class="row">
              ${field(`q_${q.id}_target`, 'Maqsad (soni)', q.target ?? 1, 'number')}
              ${field(`q_${q.id}_coins`, 'Coin', q.coins ?? 0, 'number')}
            </div>
            <div class="row">
              ${field(`q_${q.id}_goldCoins`, 'Gold', q.goldCoins ?? 0, 'number')}
              ${field(`q_${q.id}_trainers`, 'Poz. token', q.trainers ?? 0, 'number')}
            </div>
            <div class="row">
              ${rwPackSelect(`q_${q.id}_packId`, activePacks, q.packId || '')}
              ${field(`q_${q.id}_packQty`, 'Free soni', q.packQty ?? 1, 'number')}
            </div>
            ${rwPlayerSelect(`q_${q.id}_playerId`, activePlayers, q.playerId || '')}
          </div>`).join('')}
      </div>

      <button class="btn full" type="submit" style="margin-top:12px">💾 Saqlash</button>
      <button class="btn small danger full" type="button" data-admin="dailyBonusReset" style="margin-top:8px">🔄 Standart holatga qaytarish</button>
    </form>`;
}

Object.assign(ACTIONS, {
  dailyBonusReset: async () => {
    if (!(await confirmDialog('Kunlik bonus sozlamalari standart holatga qaytarilsinmi?'))) return;
    await api('/admin/daily-bonus/reset', { method: 'POST' });
    toast('Standart holatga qaytarildi ✅');
    reload();
  },
});

function readDaysForm(raw, prefix, templateList) {
  return (templateList || []).map((d) => ({
    day: d.day,
    coins: raw[`${prefix}_${d.day}_coins`],
    goldCoins: raw[`${prefix}_${d.day}_goldCoins`],
    trainers: raw[`${prefix}_${d.day}_trainers`],
    playerId: raw[`${prefix}_${d.day}_playerId`] || '',
    packId: raw[`${prefix}_${d.day}_packId`] || '',
    packQty: raw[`${prefix}_${d.day}_packQty`] ?? 1,
  }));
}

Object.assign(FORMS, {
  async dailyBonus(form) {
    const raw = readForm(form);
    const cur = ADMIN.data.dailyBonus || {};
    const days = readDaysForm(raw, 'day', cur.days);
    const nextDays = readDaysForm(raw, 'next', cur.nextDays || cur.days);
    const quests = (cur.quests || []).map((q) => ({
      id: q.id,
      title: raw[`q_${q.id}_title`],
      target: raw[`q_${q.id}_target`],
      coins: raw[`q_${q.id}_coins`],
      goldCoins: raw[`q_${q.id}_goldCoins`],
      trainers: raw[`q_${q.id}_trainers`],
      playerId: raw[`q_${q.id}_playerId`] || '',
      packId: raw[`q_${q.id}_packId`] || '',
      packQty: raw[`q_${q.id}_packQty`] ?? 1,
    }));
    await api('/admin/daily-bonus', {
      method: 'PUT',
      body: {
        enabled: !!raw.enabled,
        expireOnMonday: !!raw.expireOnMonday,
        questsEnabled: !!raw.questsEnabled,
        cutoffTime: raw.cutoffTime || '17:00',
        positionTrainerPrice: raw.positionTrainerPrice,
        days,
        nextDays,
        quests,
      },
    });
    toast('Haftalik bonus sozlamalari saqlandi ✅');
    reload();
  },
});
