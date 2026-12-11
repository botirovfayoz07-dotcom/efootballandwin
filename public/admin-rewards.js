// Admin: Haftalik bonuslar (1–7 kun, vaqt chegarasi, Dushanbada almashish, Free Pack), kunlik topshiriqlar va pozitsiya tokeni
Object.assign(SECTIONS, { dailyBonus: 'Kunlik bonus' });
Object.assign(SECTION_RENDER, { dailyBonus: secDailyBonus });

const RW_WEEKDAYS = [
  [1, 'Dushanba'],
  [2, 'Seshanba'],
  [3, 'Chorshanba'],
  [4, 'Payshanba'],
  [5, 'Juma'],
  [6, 'Shanba'],
  [7, 'Yakshanba'],
];

function rwWeekdaySelect(name, label, current = 1) {
  return `<label class="field"><span>${label}</span>
    <select name="${name}">
      ${RW_WEEKDAYS.map(([n, t]) => `<option value="${n}" ${Number(current) === n ? 'selected' : ''}>${t}</option>`).join('')}
    </select></label>`;
}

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
        ${check('enabled', 'Haftalik kirish bonusi faol', cfg.enabled)}
        ${check('expireOnMonday', 'Yangi sikl boshlanganda o\'tgan hafta bonuslari avtomatik tugab o\'chsin', cfg.expireOnMonday !== false)}
        ${check('notifyOnStart', 'Bonus olish vaqti boshlanganda barcha userlarga botdan xabar yuborilsin', cfg.notifyOnStart !== false)}
        ${check('questsEnabled', 'Kunlik topshiriqlar faol', cfg.questsEnabled)}
        <div class="row">
          ${rwWeekdaySelect('startWeekday', 'Qaysi kundan boshlanadi', cfg.startWeekday ?? 1)}
          ${rwWeekdaySelect('endWeekday', 'Qaysi kungacha davom etadi', cfg.endWeekday ?? 7)}
        </div>
        <div class="row">
          <label class="field"><span>Boshlanish soati (Toshkent)</span>
            <input name="windowStartTime" type="time" value="${val(cfg.windowStartTime || '00:00')}">
          </label>
          <label class="field"><span>Tugash soati (Toshkent)</span>
            <input name="windowEndTime" type="time" value="${val(cfg.windowEndTime || '23:59')}">
          </label>
        </div>
        ${field('positionTrainerPrice', 'Pozitsiya tokeni narxi (coin)', cfg.positionTrainerPrice ?? 1500, 'number')}
        <small class="muted">Har kuni boshlanish soatidan tugash soatigacha kirgan user bonus oladi. Boshlanish soatida bot foydalanuvchilarga xabar yuboradi. 1 kun kirmasa oldinga sakramaydi — oxirgi kunga faqat barcha kunlarga ketma-ket kirganlar yetadi.</small>
      </div>

      <h3 class="section-title">🔥 Joriy hafta (1–7 kun mukofotlari${cfg.weekKey ? ` · ${esc(cfg.weekKey)}` : ''})</h3>
      <div class="list">${renderDaysEditor('day', cfg.days, activePlayers, activePacks)}</div>

      <details style="margin-top:12px">
        <summary style="cursor:pointer;font-weight:800;color:var(--gold-2)">⏭️ Keyingi hafta navbati (ixtiyoriy — Dushanbada avtomatik almashadi)</summary>
        <div class="list" style="margin-top:8px">${renderDaysEditor('next', cfg.nextDays || [], activePlayers, activePacks)}</div>
      </details>

      <h3 class="section-title">📋 Kunlik topshiriqlar</h3>
      <div class="row-card" style="flex-direction:column;align-items:stretch;gap:8px;margin-bottom:8px">
        <label class="field"><span>Vazifalar yangilanish / dedlayn vaqti (Toshkent, HH:MM)</span>
          <input name="questResetTime" type="time" value="${val(cfg.questResetTime || '00:00')}">
        </label>
        <small class="muted">Har kuni shu soatda kunlik vazifalar avtomatik yangilanadi. Pastdagi tugma esa bajarganlarning ham vazifalarini darhol 0 ga tushiradi.</small>
        <button class="btn small secondary full" type="button" data-admin="dailyQuestsRestart">🔄 Kunlik vazifalarni qayta boshlash (barcha userlar)</button>
      </div>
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
  dailyQuestsRestart: async () => {
    if (!(await confirmDialog("DIQQAT! Barcha userlarning (hatto bajarganlarning ham) kunlik vazifalari 0 ga tushiriladi. Davom etasizmi?"))) return;
    const r = await api('/admin/daily-bonus/quests/reset', { method: 'POST' });
    toast(`Kunlik vazifalar qayta boshlandi (${r.resetCount || 0} ta hisob) ✅`);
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
        notifyOnStart: !!raw.notifyOnStart,
        questsEnabled: !!raw.questsEnabled,
        startWeekday: Number(raw.startWeekday) || 1,
        endWeekday: Number(raw.endWeekday) || 7,
        windowStartTime: raw.windowStartTime || '00:00',
        windowEndTime: raw.windowEndTime || '23:59',
        questResetTime: raw.questResetTime || '00:00',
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
