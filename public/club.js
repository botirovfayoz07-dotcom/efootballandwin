// Klub: taktika, stadion maydoni (6–11 ta asosiy o'yinchi), zaxira
const ROLE_OF = { GK: 'GK', CB: 'DEF', LB: 'DEF', RB: 'DEF', CDM: 'MID', CM: 'MID', CAM: 'MID', LW: 'FWD', RW: 'FWD', ST: 'FWD' };
const ROLE_LABEL = { GK: 'Darvozabon', DEF: 'Himoya', MID: 'Yarim himoya', FWD: 'Hujum' };
const MIN_LINEUP = 6;

// Formatsiya bo'yicha o'rinlar: 0 — darvozabon, keyin orqadan oldinga
function slotsFor(formation) {
  const rows = formation.split('-').map(Number);
  const slots = [{ role: 'GK', x: 50, y: 90 }];
  rows.forEach((count, r) => {
    const role = r === 0 ? 'DEF' : r === rows.length - 1 ? 'FWD' : 'MID';
    const y = 70 - (r * (70 - 18)) / (rows.length - 1);
    for (let i = 0; i < count; i++) slots.push({ role, x: (100 * (i + 1)) / (count + 1), y });
  });
  return slots;
}

let CLUB = null; // { data, byId, options, formation, slots }

async function renderClub() {
  const [data, options] = await Promise.all([api('/club'), api('/club/options')]);
  const byId = Object.fromEntries(data.players.map((o) => [o.ownedId, o]));
  const slots = Array(11).fill(null);
  data.lineup.forEach((l) => {
    if (byId[l.ownedId] && l.slot >= 0 && l.slot < 11) slots[l.slot] = l.ownedId;
  });
  CLUB = { data, byId, options, formation: data.formation || '4-3-3', slots };
  paintClub();
}

function slotHtml(s, i, o) {
  const style = `left:${s.x}%;top:${s.y}%`;
  if (!o) {
    return `<button class="slot-pos" style="${style}" data-club="slot" data-id="${i}">
      <span class="slot-empty">+</span><span class="slot-role">${ROLE_LABEL[s.role]}</span></button>`;
  }
  const last = esc(o.player.name.split(' ').slice(-1)[0]);
  return `<button class="slot-pos" style="${style}" data-club="slot" data-id="${i}">
    ${miniCard(o.player)}<span class="slot-role">${last}</span></button>`;
}

// Saqlash shartlari: 6+ o'yinchi, darvozabon 0-o'rinda, aynan bitta GK
function lineupStatus() {
  const { byId, slots } = CLUB;
  const filled = slots.filter(Boolean).length;
  const gkCount = slots.filter((id) => id && byId[id].player.position === 'GK').length;
  const gkAtZero = !!slots[0] && byId[slots[0]].player.position === 'GK';
  let hint;
  if (filled < MIN_LINEUP) hint = `Kamida ${MIN_LINEUP} ta o'yinchi kerak`;
  else if (!gkAtZero) hint = "Darvozabon (GK) 1-o'rinda bo'lsin";
  else if (gkCount !== 1) hint = 'Aynan bitta darvozabon bo\'lsin';
  else hint = '✅ Faol · avtomatik saqlanadi';
  return { filled, ready: filled >= MIN_LINEUP && gkAtZero && gkCount === 1, hint };
}

function paintClub() {
  const { data, byId, options, formation, slots } = CLUB;
  const layout = slotsFor(formation);
  const used = new Set(slots.filter(Boolean));
  const bench = data.players.filter((o) => !used.has(o.ownedId));
  const st = lineupStatus();

  const formations = options.formations.map((f) => f.key);
  if (!formations.includes(formation)) formations.push(formation);

  setView(`
    <header class="page-head"><h2>Klub</h2></header>
    <form class="name-form" id="nameForm">
      <input id="clubName" maxlength="24" value="${esc(data.club.name)}" />
      <button class="btn small" type="submit">Saqlash</button>
    </form>

    <div class="chips formation-chips">
      ${formations.map((f) => `<button class="chip ${f === formation ? 'on' : ''}" data-club="formation" data-id="${f}">${f}</button>`).join('')}
    </div>

    <div class="pitch-wrap">
      <div class="pitch">
        <div class="box top"></div>
        <div class="box bottom"></div>
        ${layout.map((s, i) => slotHtml(s, i, slots[i] ? byId[slots[i]] : null)).join('')}
      </div>
    </div>

    <div class="lineup-bar ${st.ready ? 'active' : ''}">
      <span>${st.filled}/11 · ${st.hint}</span>
    </div>

    <h3 class="section-title">Zaxira (${bench.length}) — bosib o'ringa qo'ying</h3>
    <div class="grid">
      ${bench.map((o) => `<div class="pick" data-club="bench" data-id="${o.ownedId}">${miniCard(o.player)}</div>`).join('')
        || '<div class="empty" style="grid-column:1/-1">Zaxirada o\'yinchi yo\'q. Box Draw dan pack oching.</div>'}
    </div>`);

  $('#nameForm').onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      const r = await api('/club/name', { method: 'PUT', body: { name: $('#clubName').value } });
      CLUB.data.club.name = r.name;
      toast('Klub nomi saqlandi ✅');
    } catch (err) {
      toast(err.message);
    }
  };
}

function setFormation(f) {
  if (f === CLUB.formation) return;
  const remaining = CLUB.slots.filter(Boolean).map((id) => ({
    id,
    role: ROLE_OF[CLUB.byId[id].player.position],
  }));
  const next = Array(11).fill(null);
  slotsFor(f).forEach((s, i) => {
    const idx = remaining.findIndex((r) => r.role === s.role);
    if (idx !== -1) {
      next[i] = remaining[idx].id;
      remaining.splice(idx, 1);
    }
  });
  CLUB.formation = f;
  CLUB.slots = next;
  paintClub();
  autoSave();
}

function openSlotSheet(i) {
  const role = slotsFor(CLUB.formation)[i].role;
  const used = new Set(CLUB.slots.filter(Boolean));
  const bench = CLUB.data.players
    .filter((o) => !used.has(o.ownedId))
    .sort((a, b) => (ROLE_OF[b.player.position] === role) - (ROLE_OF[a.player.position] === role));

  openSheet(`
    <h3>${ROLE_LABEL[role]} o'rni</h3>
    ${CLUB.slots[i] ? `<button class="btn small danger full" data-club="remove" data-id="${i}" style="margin-bottom:12px">O'yinchini chiqarish</button>` : ''}
    <div class="grid">
      ${bench.map((o) => `
        <div class="pick ${ROLE_OF[o.player.position] === role ? '' : 'blocked'}" data-club="place" data-id="${o.ownedId}" data-index="${i}">
          ${miniCard(o.player)}
        </div>`).join('') || '<div class="muted">Zaxirada o\'yinchi yo\'q</div>'}
    </div>`);
}

function placeAt(i, ownedId) {
  CLUB.slots = CLUB.slots.map((id) => (id === ownedId ? null : id));
  CLUB.slots[i] = ownedId;
  closeSheet();
  paintClub();
  autoSave();
}

function benchQuickPlace(ownedId) {
  const role = ROLE_OF[CLUB.byId[ownedId].player.position];
  const layout = slotsFor(CLUB.formation);
  let idx = layout.findIndex((s, i) => !CLUB.slots[i] && s.role === role);
  if (idx === -1) idx = layout.findIndex((s, i) => !CLUB.slots[i]);
  if (idx === -1) return toast("Avval o'rinlardan birini bo'shating");
  placeAt(idx, ownedId);
}

let SAVE_CHAIN = Promise.resolve();

// Tarkib to'liq bo'lsa, o'zgarish darhol serverga yoziladi. To'liq bo'lmasa — oxirgi to'g'ri tarkib saqlanib turadi.
function autoSave() {
  SAVE_CHAIN = SAVE_CHAIN.then(async () => {
    const st = lineupStatus();
    if (!st.ready) return;
    const entries = CLUB.slots
      .map((id, slot) => (id ? { ownedId: id, slot } : null))
      .filter(Boolean);
    try {
      await api('/club/lineup', { method: 'PUT', body: { lineup: entries, formation: CLUB.formation } });
      CLUB.data.lineup = entries;
      CLUB.data.formation = CLUB.formation;
    } catch (err) {
      toast(err.message);
    }
  });
  return SAVE_CHAIN;
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-club]');
  if (!el || !CLUB) return;
  const { club: action, id } = el.dataset;
  try {
    switch (action) {
      case 'formation': return setFormation(id);
      case 'slot': return openSlotSheet(Number(id));
      case 'place': return placeAt(Number(el.dataset.index), id);
      case 'remove': CLUB.slots[Number(id)] = null; closeSheet(); paintClub(); return autoSave();
      case 'bench': return benchQuickPlace(id);
    }
  } catch (err) {
    toast(err.message);
  }
});
