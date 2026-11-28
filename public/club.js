// Klub: formatsiya, stadion maydonida 11 talik tarkib, zaxira
const FORMATIONS = ['4-3-3', '4-4-2', '4-2-3-1', '4-3-1-2', '4-2-4', '4-1-4-1', '3-5-2', '3-4-3', '5-3-2'];
const ROLE_OF = { GK: 'GK', CB: 'DEF', LB: 'DEF', RB: 'DEF', CDM: 'MID', CM: 'MID', CAM: 'MID', LW: 'FWD', RW: 'FWD', ST: 'FWD' };
const ROLE_LABEL = { GK: 'Darvozabon', DEF: 'Himoya', MID: 'Yarim himoya', FWD: 'Hujum' };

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

let CLUB = null; // { data, byId, formation, slots }

async function renderClub() {
  const data = await api('/club');
  const byId = Object.fromEntries(data.players.map((o) => [o.ownedId, o]));
  const slots = Array(11).fill(null);
  data.lineup.forEach((id, i) => {
    if (i < 11 && byId[id]) slots[i] = id;
  });
  CLUB = { data, byId, formation: data.formation || '4-3-3', slots };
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

function paintClub() {
  const { data, byId, formation, slots } = CLUB;
  const layout = slotsFor(formation);
  const used = new Set(slots.filter(Boolean));
  const bench = data.players.filter((o) => !used.has(o.ownedId));
  const filled = slots.filter(Boolean).length;
  const gkOk = !!slots[0] && byId[slots[0]]?.player.position === 'GK';
  const ready = filled === 11 && gkOk;

  let hint = 'Lineup faol emas';
  if (ready) hint = '✅ Lineup faol';
  else if (filled === 11 && !gkOk) hint = "Darvozabon (GK) 1-o'rinda bo'lsin";

  setView(`
    <header class="page-head"><h2>Klub</h2></header>
    <form class="name-form" id="nameForm">
      <input id="clubName" maxlength="24" value="${esc(data.club.name)}" />
      <button class="btn small" type="submit">Saqlash</button>
    </form>

    <div class="chips formation-chips">
      ${FORMATIONS.map((f) => `<button class="chip ${f === formation ? 'on' : ''}" data-club="formation" data-id="${f}">${f}</button>`).join('')}
    </div>

    <div class="pitch-wrap">
      <div class="pitch">
        <div class="box top"></div>
        <div class="box bottom"></div>
        ${layout.map((s, i) => slotHtml(s, i, slots[i] ? byId[slots[i]] : null)).join('')}
      </div>
    </div>

    <div class="lineup-bar ${ready ? 'active' : ''}">
      <span>${filled}/11 · ${hint}</span>
      <button class="btn small" data-club="save" ${ready ? '' : 'disabled'}>Lineupni saqlash</button>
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
}

function benchQuickPlace(ownedId) {
  const role = ROLE_OF[CLUB.byId[ownedId].player.position];
  const layout = slotsFor(CLUB.formation);
  let idx = layout.findIndex((s, i) => !CLUB.slots[i] && s.role === role);
  if (idx === -1) idx = layout.findIndex((s, i) => !CLUB.slots[i]);
  if (idx === -1) return toast("Avval o'rinlardan birini bo'shating");
  placeAt(idx, ownedId);
}

async function saveLineup() {
  await api('/club/lineup', { method: 'PUT', body: { ownedIds: CLUB.slots, formation: CLUB.formation } });
  CLUB.data.lineup = [...CLUB.slots];
  CLUB.data.formation = CLUB.formation;
  toast('Lineup saqlandi ✅');
  paintClub();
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
      case 'remove': CLUB.slots[Number(id)] = null; closeSheet(); return paintClub();
      case 'bench': return benchQuickPlace(id);
      case 'save': return saveLineup();
    }
  } catch (err) {
    toast(err.message);
  }
});
