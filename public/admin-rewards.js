// Admin: Kunlik bonuslar (7 kunlik seriya), kunlik topshiriqlar, mukofot o'yinchilari va pozitsiya tokeni narxi
Object.assign(SECTIONS, { dailyBonus: 'Kunlik bonus' });
Object.assign(SECTION_RENDER, { dailyBonus: secDailyBonus });

function rwPlayerSelect(name, players, currentId = '') {
  return `<label class="field"><span>O'yinchi (ixtiyoriy)</span>
    <select name="${name}">
      <option value="">— O'yinchisiz —</option>
      ${players.map((p) => `<option value="${esc(p.id)}" ${p.id === currentId ? 'selected' : ''}>#${p.code} ${esc(p.name)} (${esc(p.position)}, ${p.rating})</option>`).join('')}
    </select></label>`;
}

async function secDailyBonus() {
  const [cfg, players] = await Promise.all([api('/admin/daily-bonus'), api('/admin/players')]);
  const activePlayers = (players || []).filter((p) => p.isActive).sort((a, b) => (b.rating || 0) - (a.rating || 0));
  ADMIN.data.dailyBonus = cfg;
  ADMIN.data.players = players;
  adminBody().innerHTML = `
    <form class="admin-form" data-admin-form="dailyBonus">
      <div class="row-card" style="flex-direction:column;align-items:stretch;gap:8px">
        ${check('enabled', 'Kunlik kirish bonusi (7 kunlik seriya) faol', cfg.enabled)}
        ${check('questsEnabled', 'Kunlik topshiriqlar faol', cfg.questsEnabled)}
        ${field('positionTrainerPrice', 'Pozitsiya tokeni narxi (coin)', cfg.positionTrainerPrice ?? 1500, 'number')}
      </div>

      <h3 class="section-title">🔥 7 kunlik seriya mukofotlari</h3>
      <div class="list">
        ${(cfg.days || []).map((d) => `
          <div class="row-card" style="flex-direction:column;align-items:stretch;gap:6px">
            <b>${d.day}-kun <small class="muted">(${esc(d.label || '')})</small></b>
            <div class="row">
              ${field(`day_${d.day}_coins`, 'Coin', d.coins ?? 0, 'number')}
              ${field(`day_${d.day}_goldCoins`, 'Gold', d.goldCoins ?? 0, 'number')}
              ${field(`day_${d.day}_trainers`, 'Poz. token', d.trainers ?? 0, 'number')}
            </div>
            ${rwPlayerSelect(`day_${d.day}_playerId`, activePlayers, d.playerId || '')}
          </div>`).join('')}
      </div>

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

Object.assign(FORMS, {
  async dailyBonus(form) {
    const raw = readForm(form);
    const cur = ADMIN.data.dailyBonus || {};
    const days = (cur.days || []).map((d) => ({
      day: d.day,
      coins: raw[`day_${d.day}_coins`],
      goldCoins: raw[`day_${d.day}_goldCoins`],
      trainers: raw[`day_${d.day}_trainers`],
      playerId: raw[`day_${d.day}_playerId`] || '',
    }));
    const quests = (cur.quests || []).map((q) => ({
      id: q.id,
      title: raw[`q_${q.id}_title`],
      target: raw[`q_${q.id}_target`],
      coins: raw[`q_${q.id}_coins`],
      goldCoins: raw[`q_${q.id}_goldCoins`],
      trainers: raw[`q_${q.id}_trainers`],
      playerId: raw[`q_${q.id}_playerId`] || '',
    }));
    await api('/admin/daily-bonus', {
      method: 'PUT',
      body: {
        enabled: !!raw.enabled,
        questsEnabled: !!raw.questsEnabled,
        positionTrainerPrice: raw.positionTrainerPrice,
        days,
        quests,
      },
    });
    toast('Kunlik bonus sozlamalari saqlandi ✅');
    reload();
  },
});
