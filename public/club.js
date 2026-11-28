// Klub: taktika, stadion maydoni, o'yin uslubi, murabbiy, zaxira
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

let CLUB = null; // { data, byId, options, formation, slots, styleId, managerId }

async function renderClub() {
  const [data, options] = await Promise.all([api('/club'), api('/club/options')]);
  const byId = Object.fromEntries(data.players.map((o) => [o.ownedId, o]));
  const slots = Array(11).fill(null);
  data.lineup.forEach((id, i) => {
    if (i < 11 && byId[id]) slots[i] = id;
  });
  CLUB = {
    data,
    byId,
    options,
    formation: data.formation || '4-3-3',
    slots,
    styleId: data.gameStyle,
    managerId: data.manager,
  };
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

function styleCard(s, on) {
  return `<button class="opt ${on ? 'on' : ''}" data-club="style" data-id="${s.id}">
    <span class="opt-ico">${s.imageUrl ? `<img src="${esc(s.imageUrl)}" alt="">` : '⚙️'}</span>
    <b>${esc(s.name)}</b>
    <small>Kuch +${s.rating}</small>
  </button>`;
}

function managerCard(m, styleId, on) {
  const styleBonus = styleId ? (m.styleBonuses.find((b) => b.styleId === styleId)?.bonus || 0) : 0;
  return `<button class="opt mgr ${on ? 'on' : ''}" data-club="manager" data-id="${m.id}">
    <span class="opt-ico">${m.imageUrl ? `<img src="${esc(m.imageUrl)}" alt="">` : '🧠'}</span>
    <b>${esc(m.name)}</b>
    <small>Reyting ${m.rating} · Kuch ${m.power}</small>
    ${styleBonus ? `<small>Uslub bonusi +${styleBonus}</small>` : ''}
    ${m.specialBonus ? `<small>Maxsus +${m.specialBonus}</small>` : ''}
  </button>`;
}

function paintClub() {
  const { data, byId, options, formation, slots, styleId, managerId } = CLUB;
  const layout = slotsFor(formation);
  const used = new Set(slots.filter(Boolean));
  const bench = data.players.filter((o) => !used.has(o.ownedId));
  const filled = slots.filter(Boolean).length;
  const gkOk = !!slots[0] && byId[slots[0]]?.player.position === 'GK';
  const ready = filled === 11 && gkOk;

  let hint = 'Lineup faol emas';
  if (ready) hint = '✅ Lineup faol';
  else if (filled === 11 && !gkOk) hint = "Darvozabon (GK) 1-o'rinda bo'lsin";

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

    <div class="lineup-bar ${ready ? 'active' : ''}">
      <span>${filled}/11 · ${hint}</span>
      <button class="btn small" data-club="save" ${ready ? '' : 'disabled'}>Lineupni saqlash</button>
    </div>

    <h3 class="section-title">O'yin uslubi</h3>
    <div class="opt-row">
      <button class="opt ${!styleId ? 'on' : ''}" data-club="style" data-id="">
        <span class="opt-ico">🚫</span><b>Yo'q</b><small>Bonus yo'q</small>
      </button>
      ${options.gameStyles.map((s) => styleCard(s, s.id === styleId)).join('')}
    </div>

    <h3 class="section-title">Murabbiy</h3>
    <div class="opt-row">
      <button class="opt ${!managerId ? 'on' : ''}" data-club="manager" data-id="">
        <span class="opt-ico">🚫</span><b>Yo'q</b><small>Murabbiysiz</small>
      </button>
      ${options.managers.map((m) => managerCard(m, styleId, m.id === managerId)).join('')}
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

async function selectStyle(id) {
  const styleId = id || null;
  await api('/club/style', { method: 'PUT', body: { styleId } });
  CLUB.styleId = styleId;
  toast(styleId ? "O'yin uslubi tanlandi ✅" : "O'yin uslubi olib tashlandi");
  paintClub();
}

async function selectManager(id) {
  const managerId = id || null;
  await api('/club/manager', { method: 'PUT', body: { managerId } });
  CLUB.managerId = managerId;
  toast(managerId ? 'Murabbiy tanlandi ✅' : 'Murabbiy olib tashlandi');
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
      case 'style': return selectStyle(id);
      case 'manager': return selectManager(id);
    }
  } catch (err) {
    toast(err.message);
  }
});
