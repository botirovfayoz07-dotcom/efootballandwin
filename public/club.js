// Klub: taktika, stadion maydoni (6–11 ta asosiy o'yinchi), zaxira
const ROLE_OF = {
  GK: 'GK',
  CB: 'DEF', LB: 'DEF', RB: 'DEF',
  DMF: 'MID', CMF: 'MID', AMF: 'MID', LMF: 'MID', RMF: 'MID',
  CF: 'FWD', SS: 'FWD', LWF: 'FWD', RWF: 'FWD',
  LCB: 'DEF', RCB: 'DEF', LWB: 'DEF', RWB: 'DEF',
  CDM: 'MID', CM: 'MID', CAM: 'MID',
  LW: 'FWD', RW: 'FWD', ST: 'FWD',
};
const ROLE_LABEL = { GK: 'Darvozabon', DEF: 'Himoya', MID: 'Yarim himoya', FWD: 'Hujum' };
const CANONICAL_POS = {
  LCB: 'CB', RCB: 'CB', LWB: 'LB', RWB: 'RB',
  CDM: 'DMF', CM: 'CMF', CAM: 'AMF', LM: 'LMF', RM: 'RMF',
  LW: 'LWF', RW: 'RWF', ST: 'CF',
};
const canonicalPos = (pos) => {
  const up = String(pos || '').toUpperCase();
  return CANONICAL_POS[up] || up;
};
function slotPenalty(playerOrPos, slotRole, slotCode) {
  const playerPos = typeof playerOrPos === 'string' ? playerOrPos : playerOrPos?.position;
  const addList = typeof playerOrPos === 'object' && Array.isArray(playerOrPos?.additionalPositions)
    ? playerOrPos.additionalPositions
    : [];
  const p = canonicalPos(playerPos);
  const pRole = ROLE_OF[p] || ROLE_OF[playerPos];
  const sCanon = canonicalPos(slotCode);
  const sGroup = ROLE_OF[sCanon] || ROLE_OF[slotCode] || slotRole;
  if (!pRole || !sGroup) return 0;
  if (slotCode && p === sCanon) return 0;
  if (slotCode && addList.some((a) => canonicalPos(a?.position || a) === sCanon)) return 0;
  if (pRole === 'GK' || sGroup === 'GK') return pRole === sGroup ? 0 : 10;
  if (pRole === sGroup) return 2;
  return 5;
}
function slotPositionFit(player, slotCode) {
  const sCanon = canonicalPos(slotCode);
  const pCanon = canonicalPos(player?.position);
  const posRating = player?.positionRatings?.[sCanon] ?? player?.rating ?? 70;
  if (sCanon === pCanon) return { familiarity: 'primary', rating: posRating };
  const addList = Array.isArray(player?.additionalPositions) ? player.additionalPositions : [];
  const hit = addList.find((a) => canonicalPos(a?.position || a) === sCanon);
  if (hit) {
    return { familiarity: Number(hit.familiarity) === 1 ? 'low' : 'high', rating: posRating };
  }
  return { familiarity: 'none', rating: posRating };
}
function slotMatchRating(player, slotRole, slotCode) {
  const fit = slotPositionFit(player, slotCode);
  const pen = slotPenalty(player, slotRole, slotCode);
  return Math.max(30, fit.rating - pen);
}
function playerNameKey(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}
const PUBLIC_FORMATION_SLOTS = {};
let MIN_LINEUP = 6; // serverdagi qiymat bilan /club javobidan yangilanadi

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
const CLUB_UI = { role: 'ALL', q: '', sort: 'rating' };

// Xato / bo'sh holatlar uchun tushunarli ekran
function clubErrorView(message) {
  setView(`
    <header class="page-head"><h2>Game Plan</h2></header>
    <div class="empty">⚠️ ${esc(message)}<br><br>
      <button class="btn small" data-go="club">Qayta urinish</button>
    </div>`);
}

// Klubi yo'q foydalanuvchi uchun: xatosiz klub yaratish sahifasi
function renderCreateClub() {
  setView(`
    <header class="page-head"><h2>Game Plan</h2></header>
    <section class="gp-profile">
      <div class="avatar lg">🛡️</div>
      <span class="muted">Hali klubingiz yo'q. Nom bering va boshlang!</span>
    </section>
    <form class="name-form" id="createClubForm">
      <input id="newClubName" maxlength="24" minlength="3" placeholder="Klub nomi (3–24 belgi)" required />
      <button class="btn small" type="submit">Klub yaratish</button>
    </form>`);
  $('#createClubForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = ev.target.querySelector('button');
    btn.disabled = true;
    try {
      await api('/club/name', { method: 'PUT', body: { name: $('#newClubName').value } });
      toast('Klub yaratildi ✅');
      await renderClub();
    } catch (err) {
      btn.disabled = false;
      toast(err.message);
    }
  };
}

async function renderClub() {
  // Yuklanayotganda loading ko'rsatiladi (qayta chaqirilganda ham)
  view.innerHTML = '<div class="loading">Yuklanmoqda…</div>';
  let data;
  let options;
  try {
    if (!state.me) await refreshMe();
    [data, options] = await Promise.all([api('/club'), api('/club/options')]);
  } catch (err) {
    return clubErrorView(err?.message || "Ma'lumotlarni yuklab bo'lmadi");
  }
  if (!data || typeof data !== 'object') return clubErrorView("Server noto'g'ri javob qaytardi");

  // Backend bilan moslashtirilgan struktura: massivlar va club obyekti har doim mavjud deb hisoblanmaydi
  data.players = Array.isArray(data.players) ? data.players : [];
  data.lineup = Array.isArray(data.lineup) ? data.lineup : [];
  data.club = data.club && typeof data.club === 'object' ? data.club : { name: null };
  options = { formations: [], managers: [], ...(options || {}) };
  if (!Array.isArray(options.formations)) options.formations = [];

  if (data.hasClub === false || !data.club.name) return renderCreateClub();

  const byId = Object.fromEntries(data.players.map((o) => [o.ownedId, o]));
  const slots = Array(11).fill(null);
  data.lineup.forEach((l) => {
    if (byId[l.ownedId] && l.slot >= 0 && l.slot < 11) slots[l.slot] = l.ownedId;
  });
  if (data.minLineup) MIN_LINEUP = data.minLineup;
  CLUB = { data, byId, options, formation: data.formation || '4-3-3', slots };
  paintClub();
}

// Formatsiya bo'yicha pozitsiya kodlari (GK, LB, CB, RB, DMF, CMF, AMF, LMF, RMF, LWF, CF, RWF …)
function positionCodes(formation, customSlots = null) {
  const explicit = Array.isArray(customSlots) && customSlots.length === 11
    ? customSlots
    : (typeof CLUB !== 'undefined' && CLUB?.options?.formations?.find((x) => x.key === formation)?.slots)
      || (typeof PUBLIC_FORMATION_SLOTS !== 'undefined' && PUBLIC_FORMATION_SLOTS[formation]);
  if (Array.isArray(explicit) && explicit.length === 11) {
    return explicit.map((c) => canonicalPos(c));
  }
  const rows = String(formation || '4-3-3').split('-').map(Number);
  const codes = ['GK'];
  rows.forEach((n, r) => {
    const first = r === 0;
    const last = r === rows.length - 1;
    const isFourRow = rows.length >= 4;
    for (let i = 0; i < n; i++) {
      let c;
      if (first) {
        c = n === 1 ? 'CB' : i === 0 ? 'LB' : i === n - 1 ? 'RB' : 'CB';
      } else if (last) {
        c = n <= 2 ? 'CF' : i === 0 ? 'LWF' : i === n - 1 ? 'RWF' : 'CF';
      } else if (isFourRow && r === 1) {
        c = n <= 2 ? 'DMF' : i === 0 ? 'LMF' : i === n - 1 ? 'RMF' : 'DMF';
      } else if (isFourRow && r === rows.length - 2) {
        c = n === 1 ? 'AMF' : n === 2 ? 'AMF' : i === 0 ? 'LMF' : i === n - 1 ? 'RMF' : 'AMF';
      } else {
        c = n === 1 ? 'DMF' : n === 2 ? 'CMF' : i === 0 ? 'LMF' : i === n - 1 ? 'RMF' : 'CMF';
      }
      codes.push(c);
    }
  });
  return codes;
}

function activeManagerBoost() {
  if (typeof CLUB === 'undefined' || !CLUB?.data?.manager) return 0;
  const mgr = (CLUB.options?.managers || []).find((m) => m.id === CLUB.data.manager);
  return Math.max(0, Number(mgr?.specialBonus) || 0);
}

function withManagerBoost(player, mgrBoost = 0) {
  const b = Math.max(0, Number(mgrBoost) || 0);
  if (!player || !b) return player;
  const nextRatings = player.positionRatings && typeof player.positionRatings === 'object'
    ? Object.fromEntries(Object.entries(player.positionRatings).map(([k, v]) => [k, (Number(v) || 70) + b]))
    : player.positionRatings;
  return {
    ...player,
    rating: (Number(player.rating) || 70) + b,
    boost: (Number(player.boost) || 0) + b,
    managerBoost: b,
    positionRatings: nextRatings,
  };
}

function slotHtml(s, i, o) {
  const style = `left:${s.x}%;top:${s.y}%`;
  const code = positionCodes(CLUB.formation)[i] || ROLE_LABEL[s.role];
  if (!o) {
    return `<button class="slot-pos" style="${style}" data-club="slot" data-id="${i}">
      <span class="slot-empty">+</span><span class="slot-role">${code}</span></button>`;
  }
  const pl = withManagerBoost(o.player, activeManagerBoost());
  const last = esc(pl.name.split(' ').slice(-1)[0]);
  const pen = slotPenalty(pl, s.role, code);
  const fit = slotPositionFit(pl, code);
  const effRating = Math.max(30, fit.rating - pen);
  const bg = pen >= 10 ? '#b91c1c' : pen >= 5 ? '#d97706' : '#e0533d';
  let oop = '';
  if (pen) {
    oop = `<span class="oop-badge" title="${code} pozitsiyasi: eFHUB ${fit.rating}, mos emaslik −${pen} → ${effRating}" style="position:absolute;top:-6px;right:-6px;background:${bg};color:#fff;font-size:9px;font-weight:800;border-radius:8px;padding:1px 4px;white-space:nowrap">${effRating} (−${pen})</span>`;
  } else if (fit.familiarity !== 'primary') {
    const fbg = fit.familiarity === 'high' ? '#15803d' : '#0f766e';
    const fLbl = fit.familiarity === 'high' ? "to'liq" : 'qisman';
    oop = `<span class="oop-badge" title="${code} qo'shimcha pozitsiyasi (${fLbl}): reyting ${fit.rating}" style="position:absolute;top:-6px;right:-6px;background:${fbg};color:#fff;font-size:10px;font-weight:800;border-radius:8px;padding:1px 5px">${fit.rating}</span>`;
  }
  return `<button class="slot-pos" style="${style}" data-club="slot" data-id="${i}">
    ${miniCard({ ...pl, _ownedId: o.ownedId, _inLineup: true })}${oop}<span class="slot-role">${last}</span></button>`;
}

// Saqlash shartlari: kamida MIN_LINEUP (6) ta o'yinchi va 0-o'rin (darvozabon o'rni) to'ldirilgan. Pozitsiya cheklovi yo'q.
function lineupStatus() {
  const { slots } = CLUB;
  const filled = slots.filter(Boolean).length;
  let hint;
  if (filled < MIN_LINEUP) hint = `Kamida ${MIN_LINEUP} ta o'yinchi kerak`;
  else if (!slots[0]) hint = "Darvozabon o'rnini (1-o'rin) to'ldiring";
  else hint = '✅ Faol · avtomatik saqlanadi';
  return { filled, ready: filled >= MIN_LINEUP && !!slots[0], hint };
}

function starterHasSameName(ownedId, excludeSlot = -1) {
  const target = CLUB.byId[ownedId];
  const key = playerNameKey(target?.player?.name);
  if (!key) return false;
  return CLUB.slots.some((id, idx) => {
    if (!id || idx === excludeSlot || id === ownedId) return false;
    return playerNameKey(CLUB.byId[id]?.player?.name) === key;
  });
}

function calcTeamStrength(slots, byId, formation, manager = null) {
  const layout = slotsFor(formation);
  const codes = positionCodes(formation);
  const mgrBoost = Math.max(0, Number(manager?.specialBonus) || 0);
  let sum = 0;
  let count = 0;
  slots.forEach((id, i) => {
    const o = id && byId[id];
    if (!o) return;
    sum += slotMatchRating(withManagerBoost(o.player, mgrBoost), layout[i].role, codes[i]);
    count += 1;
  });
  const avgOvr = count ? Math.round(sum / count) : 0;
  const mgrPow = manager ? Math.round((Number(manager.power) || 0) * 4) : 0;
  const teamPower = count ? Math.round(sum * 3.1 + mgrPow) : 0;
  return { count, avgOvr, teamPower, mgrBoost };
}

function buildBestLineup(players, formation) {
  const layout = slotsFor(formation);
  const codes = positionCodes(formation);
  // Bir xil ismli kartalardan eng kuchlisini qoldirish
  const byName = new Map();
  const anon = [];
  (players || []).forEach((o) => {
    const k = playerNameKey(o.player?.name);
    if (!k) return anon.push(o);
    const prev = byName.get(k);
    if (!prev || (o.player?.rating || 0) > (prev.player?.rating || 0)) byName.set(k, o);
  });
  const pool = [...byName.values(), ...anon];

  const pairs = [];
  layout.forEach((s, i) => {
    pool.forEach((o) => {
      const pen = slotPenalty(o.player, s.role, codes[i]);
      const eff = slotMatchRating(o.player, s.role, codes[i]);
      const isGkSlot = i === 0;
      const isGkPlayer = canonicalPos(o.player?.position) === 'GK';
      const gkBonus = isGkSlot && isGkPlayer ? 5000 : (!isGkSlot && isGkPlayer ? -2000 : 0);
      const fitBonus = pen === 0 ? 1000 : -pen * 45;
      pairs.push({ slot: i, ownedId: o.ownedId, score: gkBonus + fitBonus + eff });
    });
  });
  pairs.sort((a, b) => b.score - a.score);

  const next = Array(11).fill(null);
  const usedOwned = new Set();
  for (const pair of pairs) {
    if (next[pair.slot] || usedOwned.has(pair.ownedId)) continue;
    next[pair.slot] = pair.ownedId;
    usedOwned.add(pair.ownedId);
    if (usedOwned.size >= Math.min(11, pool.length)) break;
  }
  return next;
}

function filteredBenchItems(bench) {
  const q = String(CLUB_UI.q || '').trim().toLowerCase();
  const list = bench.filter((o) => {
    if (CLUB_UI.role !== 'ALL') {
      const r = ROLE_OF[canonicalPos(o.player.position)] || 'MID';
      if (r !== CLUB_UI.role) return false;
    }
    if (q && !String(o.player.name || '').toLowerCase().includes(q)) return false;
    return true;
  });
  if (CLUB_UI.sort === 'rating') {
    list.sort((a, b) => (b.player?.rating || 0) - (a.player?.rating || 0));
  }
  return list;
}

function renderBenchGridHtml(bench, starterNames) {
  const list = filteredBenchItems(bench);
  const mgrBoost = activeManagerBoost();
  return list.map((o) => {
    const dup = starterNames.has(playerNameKey(o.player.name));
    const cardData = { ...withManagerBoost(o.player, mgrBoost), _ownedId: o.ownedId, _inLineup: false };
    return `<div class="pick ${dup ? 'dup-off' : ''}" data-club="bench" data-id="${o.ownedId}" style="${dup ? 'opacity:.5' : ''}">
      ${miniCard(cardData)}${dup ? '<small style="color:var(--muted)">Tarkibda bor</small>' : ''}
    </div>`;
  }).join('') || '<div class="empty" style="grid-column:1/-1">Mos o\'yinchi topilmadi.</div>';
}

function paintClub() {
  const { data, byId, options, formation, slots } = CLUB;
  const layout = slotsFor(formation);
  const used = new Set(slots.filter(Boolean));
  const starterNames = new Set(
    slots.filter(Boolean).map((id) => playerNameKey(byId[id]?.player?.name)).filter(Boolean)
  );
  const bench = data.players.filter((o) => !used.has(o.ownedId));
  const lowBench = bench.filter((o) => (Number(o.player?.rating) || 70) < 80);
  const lowBenchCoins = lowBench.reduce((s, o) => s + (typeof estimateReleaseCoins === 'function' ? estimateReleaseCoins(o.player) : 400), 0);
  const st = lineupStatus();
  const activeMgr = (options.managers || []).find((m) => m.id === data.manager) || null;
  const str = calcTeamStrength(slots, byId, formation, activeMgr);

  const formations = options.formations.map((f) => f.key);
  if (!formations.includes(formation)) formations.push(formation);

  setView(`
    <header class="page-head">
      <h2>Game Plan</h2>
      <button class="corner-btn" data-go="news" title="Yangiliklar">📰<span class="corner-label">Yangiliklar</span><span class="tab-badge news-badge" hidden></span></button>
    </header>
    <section class="gp-profile">
      ${avatarSlot(state.me?.id, data.club?.name, 'avatar lg')}
      ${state.me.username
        ? `<button class="username" data-action="link" data-id="https://t.me/${esc(state.me.username)}">@${esc(state.me.username)}</button>`
        : `<span class="muted">${esc(state.me.firstName || '')}</span>`}
    </section>
    <form class="name-form" id="nameForm">
      <input id="clubName" maxlength="24" value="${esc(data.club?.name ?? '')}" />
      <button class="btn small" type="submit">Saqlash</button>
    </form>

    <div class="gp-power-bar">
      <div class="gp-power-stats">
        <span>⚡ Jamoa kuchi: <b>${str.teamPower}</b></span>
        <span>⭐ O'rtacha: <b>${str.avgOvr || '—'}</b></span>
      </div>
      <button class="btn small" type="button" data-club="autopick">⚡ Avto-tarkib</button>
    </div>

    <div class="gp-mgr-bar">
      <div class="gp-mgr-info">
        ${activeMgr?.imageUrl ? `<img class="gp-mgr-img" src="${esc(activeMgr.imageUrl)}" alt="">` : '<span class="gp-mgr-ico">👔</span>'}
        <div>
          <small class="muted">Murabbiy</small>
          <b>${esc(activeMgr ? activeMgr.name : 'Tanlanmagan')}</b>
          ${activeMgr ? `<small class="muted">${activeMgr.specialBonus ? `⭐ Barcha o'yinchilar +${activeMgr.specialBonus} · ` : ''}Kuch ${activeMgr.power || 0}</small>` : ''}
        </div>
      </div>
      <button class="btn small" type="button" data-club="mgrPick">Tanlash</button>
    </div>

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
    ${lowBench.length ? `<div style="margin-bottom:8px"><button class="btn small danger full" type="button" data-club="releaseBulk">💸 80 dan past zaxirani chiqarish (${lowBench.length} ta · +${lowBenchCoins.toLocaleString('uz-UZ')} 🪙)</button></div>` : ''}
    <div class="gp-bench-tools">
      <div class="chips">
        ${[['ALL', 'Hammasi'], ['GK', 'GK'], ['DEF', 'DEF'], ['MID', 'MID'], ['FWD', 'FWD']].map(([k, l]) =>
          `<button class="chip ${CLUB_UI.role === k ? 'on' : ''}" data-club="benchFilter" data-id="${k}">${l}</button>`).join('')}
      </div>
      <div class="gp-bench-search">
        <input id="gpSearch" placeholder="O'yinchi qidirish…" value="${esc(CLUB_UI.q)}" />
        <button class="chip ${CLUB_UI.sort === 'rating' ? 'on' : ''}" type="button" data-club="benchSort" data-id="${CLUB_UI.sort === 'rating' ? 'new' : 'rating'}">${CLUB_UI.sort === 'rating' ? 'Reyting ↓' : 'Yangi ↓'}</button>
      </div>
    </div>
    <div class="grid" id="gpBenchGrid">
      ${renderBenchGridHtml(bench, starterNames)}
    </div>`);

  if (typeof applyNewsBadge === 'function') applyNewsBadge();

  const searchEl = $('#gpSearch');
  if (searchEl) {
    searchEl.oninput = (ev) => {
      CLUB_UI.q = ev.target.value;
      const g = $('#gpBenchGrid');
      if (g) g.innerHTML = renderBenchGridHtml(bench, starterNames);
    };
  }

  $('#nameForm').onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      const r = await api('/club/name', { method: 'PUT', body: { name: $('#clubName').value } });
      CLUB.data.club = { ...(CLUB.data.club || {}), name: r.name };
      toast('Klub nomi saqlandi ✅');
    } catch (err) {
      toast(err.message);
    }
  };
}

function setFormation(f) {
  if (f === CLUB.formation) return;
  const remaining = CLUB.slots.filter(Boolean).map((id) => {
    const pl = CLUB.byId[id].player;
    const pos = pl.position;
    return { id, player: pl, pos: canonicalPos(pos), role: ROLE_OF[pos] };
  });
  const next = Array(11).fill(null);
  const layout = slotsFor(f);
  const codes = positionCodes(f);
  // 1-bosqich: asosiy yoki qo'shimcha pozitsiyasi mos keladiganlarni eng yuqori slot reytingi bo'yicha qo'yish
  layout.forEach((s, i) => {
    let bestIdx = -1;
    let bestRat = -1;
    remaining.forEach((r, idx) => {
      if (slotPenalty(r.player, s.role, codes[i]) !== 0) return;
      const rat = slotMatchRating(r.player, s.role, codes[i]);
      if (rat > bestRat) { bestRat = rat; bestIdx = idx; }
    });
    if (bestIdx !== -1) {
      next[i] = remaining[bestIdx].id;
      remaining.splice(bestIdx, 1);
    }
  });
  // 2-bosqich: bir sektordagi mos o'rinlarga (masalan CMF -> RMF, −2) qo'yish
  layout.forEach((s, i) => {
    if (next[i]) return;
    let bestIdx = -1;
    let bestRat = -1;
    remaining.forEach((r, idx) => {
      if (r.role !== s.role) return;
      const rat = slotMatchRating(r.player, s.role, codes[i]);
      if (rat > bestRat) { bestRat = rat; bestIdx = idx; }
    });
    if (bestIdx !== -1) {
      next[i] = remaining[bestIdx].id;
      remaining.splice(bestIdx, 1);
    }
  });
  // 3-bosqich: qolganlarni bo'sh o'rinlarga joylash
  layout.forEach((_, i) => {
    if (!next[i] && remaining.length) next[i] = remaining.shift().id;
  });
  CLUB.formation = f;
  CLUB.slots = next;
  paintClub();
  autoSave();
}

function openSlotSheet(i) {
  const role = slotsFor(CLUB.formation)[i].role;
  const code = positionCodes(CLUB.formation)[i] || ROLE_LABEL[role];
  const used = new Set(CLUB.slots.filter(Boolean));
  const bench = CLUB.data.players
    .filter((o) => !used.has(o.ownedId))
    .sort((a, b) => {
      const da = starterHasSameName(a.ownedId, i) ? 1 : 0;
      const db = starterHasSameName(b.ownedId, i) ? 1 : 0;
      if (da !== db) return da - db;
      const penDiff = slotPenalty(a.player, role, code) - slotPenalty(b.player, role, code);
      if (penDiff !== 0) return penDiff;
      return slotMatchRating(b.player, role, code) - slotMatchRating(a.player, role, code);
    });

  openSheet(`
    <h3>${code} (${ROLE_LABEL[role]}) o'rni</h3>
    ${CLUB.slots[i] ? `<button class="btn small danger full" data-club="remove" data-id="${i}" style="margin-bottom:12px">O'yinchini chiqarish</button>` : ''}
    <div class="muted" style="margin-bottom:8px;font-size:12px">Mos / qo'shimcha: eFHUB reytingi (jarimasiz) | Bir sektor: −2 | Boshqa chiziq: −5 | GK farqi: −10</div>
    <div class="grid">
      ${bench.map((o) => {
        const pl = withManagerBoost(o.player, activeManagerBoost());
        const dup = starterHasSameName(o.ownedId, i);
        const pen = slotPenalty(pl, role, code);
        const fit = slotPositionFit(pl, code);
        const effRating = Math.max(30, fit.rating - pen);
        const badge = dup
          ? '<small style="color:var(--muted)">Tarkibda bor</small>'
          : (pen
            ? `<small style="color:#ff8a75">${code}: ${effRating} (−${pen})</small>`
            : (fit.familiarity !== 'primary'
              ? `<small style="color:${fit.familiarity === 'high' ? '#6be58a' : '#5eead4'}">${code}: ${fit.rating} ${fit.familiarity === 'high' ? '★' : '◐'}</small>`
              : `<small style="color:#a3e635">${code}: ${fit.rating}</small>`));
        return `
        <div class="pick" data-club="place" data-id="${o.ownedId}" data-index="${i}" style="${dup ? 'opacity:.45' : ''}">
          ${miniCard(pl)}${badge}
        </div>`;
      }).join('') || '<div class="muted">Zaxirada o\'yinchi yo\'q</div>'}
    </div>`);
}

function placeAt(i, ownedId) {
  if (starterHasSameName(ownedId, i)) {
    return toast("Ismi bir xil bo'lgan futbolchilar bitta tarkibda bo'lishi mumkin emas");
  }
  CLUB.slots = CLUB.slots.map((id) => (id === ownedId ? null : id));
  CLUB.slots[i] = ownedId;
  closeSheet();
  paintClub();
  autoSave();
}

function benchQuickPlace(ownedId) {
  if (starterHasSameName(ownedId, -1)) {
    return toast("Ismi bir xil bo'lgan futbolchilar bitta tarkibda bo'lishi mumkin emas");
  }
  const player = CLUB.byId[ownedId].player;
  const layout = slotsFor(CLUB.formation);
  const codes = positionCodes(CLUB.formation);
  let bestIdx = -1;
  let bestPen = 99;
  let bestRat = -1;
  layout.forEach((s, i) => {
    if (CLUB.slots[i]) return;
    const pen = slotPenalty(player, s.role, codes[i]);
    const rat = slotMatchRating(player, s.role, codes[i]);
    if (pen < bestPen || (pen === bestPen && rat > bestRat)) {
      bestPen = pen;
      bestRat = rat;
      bestIdx = i;
    }
  });
  if (bestIdx === -1) return toast("Avval o'rinlardan birini bo'shating");
  placeAt(bestIdx, ownedId);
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

function runAutoPick() {
  if (!CLUB.data.players.length) return toast("Avval o'yinchilar yig'ing");
  CLUB.slots = buildBestLineup(CLUB.data.players, CLUB.formation);
  paintClub();
  autoSave();
  toast('Eng kuchli tarkib tuzildi ⚡');
}

function openManagerSheet() {
  const list = CLUB.options.managers || [];
  openSheet(`
    <h3>👔 Murabbiy tanlash</h3>
    <div class="list" style="margin-top:10px">
      <button class="pick-opt ${!CLUB.data.manager ? 'on' : ''}" data-club="mgrSet" data-id="">
        <span>Murabbiysiz</span><small>Oddiy rejim</small>
      </button>
      ${list.map((m) => `
        <button class="pick-opt ${CLUB.data.manager === m.id ? 'on' : ''}" data-club="mgrSet" data-id="${esc(m.id)}">
          <span>${m.imageUrl ? `<img src="${esc(m.imageUrl)}" style="width:24px;height:24px;border-radius:6px;vertical-align:middle;margin-right:6px;object-fit:cover">` : '👔 '}<b>${esc(m.name)}</b></span>
          <small>Kuch ${m.power}${m.specialBonus ? ` · +${m.specialBonus}` : ''}</small>
        </button>`).join('') || '<div class="muted">Faol murabbiylar hali yo\'q</div>'}
    </div>`);
}

async function chooseManager(managerId) {
  const r = await api('/club/manager', { method: 'PUT', body: { managerId: managerId || null } });
  CLUB.data.manager = r.manager;
  closeSheet();
  paintClub();
  toast(managerId ? 'Murabbiy tanlandi ✅' : 'Murabbiy olib tashlandi');
}

async function releaseBulkLow() {
  const used = new Set(CLUB.slots.filter(Boolean));
  const low = CLUB.data.players.filter((o) => !used.has(o.ownedId) && (Number(o.player?.rating) || 70) < 80);
  if (!low.length) return toast("Zaxirada 80 dan past o'yinchi yo'q");
  const est = low.reduce((s, o) => s + (typeof estimateReleaseCoins === 'function' ? estimateReleaseCoins(o.player) : 400), 0);
  const ok = await confirmDialog(`Zaxiradagi 80 dan past barcha ${low.length} ta o'yinchini chiqarib +${est.toLocaleString('uz-UZ')} coin olasizmi?`);
  if (!ok) return;
  const r = await api('/rewards/release-bulk', { method: 'POST', body: { maxRating: 79 }, key: newKey() });
  if (state.me) state.me.coins = r.coins;
  toast(`${r.releasedCount} ta o'yinchi chiqarildi · +${Number(r.earnedCoins).toLocaleString('uz-UZ')} coin ✅`);
  await renderClub();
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
      case 'autopick': return runAutoPick();
      case 'mgrPick': return openManagerSheet();
      case 'mgrSet': return await chooseManager(id);
      case 'benchFilter': CLUB_UI.role = id; paintClub(); return;
      case 'benchSort': CLUB_UI.sort = id; paintClub(); return;
      case 'releaseBulk': return await releaseBulkLow();
    }
  } catch (err) {
    toast(err.message);
  }
});

/* ---------- Boshqa foydalanuvchining Game Plan sahifasi (FAQAT KO'RISH REJIMI, reytingsiz) ---------- */
function roSlotCard(s, item, code) {
  const style = `left:${s.x}%;top:${s.y}%`;
  if (!item || !item.player) {
    return `<div class="slot-pos ro-slot" style="${style}">
      <span class="slot-empty">—</span>
      <span class="slot-role">${esc(code || ROLE_LABEL[s.role] || s.role)}</span>
    </div>`;
  }
  const p = item.player;
  const cls = p.cardTier || (p.rating ? tier(p.rating) : 'bronze');
  return `<div class="slot-pos ro-slot" style="${style}">
    <div class="pcard ${esc(cls)}">
      <div class="pc-art">${p.photoUrl ? `<img loading="lazy" src="${esc(p.photoUrl)}" alt="">` : letter(p.name)}</div>
      <span class="pc-pos ro-pos">${esc(p.position || '')}</span>
      ${p.boost ? `<span class="pc-boost">+${p.boost}</span>` : ''}
      <div class="pc-info"><div class="pc-name">${esc(p.name)}</div></div>
    </div>
  </div>`;
}

function roBenchRow(item) {
  const p = item.player;
  return `<div class="ro-bench-card">
    <div class="ro-bench-art">
      ${p.photoUrl ? `<img loading="lazy" src="${esc(p.photoUrl)}" alt="">` : letter(p.name)}
      ${p.boost ? `<span class="ro-bench-boost">+${p.boost}</span>` : ''}
    </div>
    <div class="ro-bench-info">
      <b>${esc(p.name)}</b>
      <small>${esc(p.position || '—')}${p.boost ? ` · Training +${p.boost}` : ''}</small>
    </div>
  </div>`;
}

async function renderPublicGamePlan(userId, backTab = 'rankings') {
  view.innerHTML = '<div class="loading">Yuklanmoqda…</div>';
  let gp;
  try {
    gp = await api(`/users/${encodeURIComponent(userId)}/game-plan`);
  } catch (err) {
    return setView(`
      <header class="page-head"><button class="back" data-go="${esc(backTab)}">‹</button><h2>Game Plan</h2></header>
      <div class="empty">⚠️ ${esc(err.message)}</div>`);
  }

  const formation = gp.formation || '4-3-3';
  const layout = slotsFor(formation);
  const mgr = gp.manager;
  const tac = gp.tactic;
  if (Array.isArray(tac?.slots) && tac.slots.length === 11) PUBLIC_FORMATION_SLOTS[formation] = tac.slots;
  const codes = positionCodes(formation, tac?.slots);
  const bySlot = new Map((gp.starters || []).map((s) => [s.slot, s]));

  const backAttr = backTab === 'tournament' && typeof TR !== 'undefined' && TR.id
    ? `data-tr="open" data-id="${esc(TR.id)}"`
    : `data-go="${esc(backTab)}"`;

  setView(`
    <header class="page-head">
      <button class="back" ${backAttr}>‹</button>
      <h2>Game Plan</h2>
      <span class="ro-badge">Faqat ko‘rish</span>
    </header>

    <section class="gp-profile ro-club-head">
      ${avatarSlot(gp.userId, gp.club?.name || gp.firstName, 'avatar lg')}
      <div style="flex:1;min-width:0">
        <div class="ro-club-name">${esc(gp.club?.name || 'Klub')}</div>
        <div class="muted">${gp.username ? `@${esc(gp.username)} · ` : ''}🏆 ${gp.points || 0} ball</div>
      </div>
    </section>

    <section class="ro-meta-grid">
      <div class="ro-meta-card">
        <span class="ro-meta-lbl">Murabbiy</span>
        <div class="ro-meta-val">
          ${mgr?.imageUrl ? `<img class="ro-mini-img" src="${esc(mgr.imageUrl)}" alt="">` : '<span class="ro-mini-ico">👔</span>'}
          <div>
            <b>${esc(mgr ? mgr.name : 'Tanlanmagan')}</b>
            ${mgr ? `<small class="muted">Kuch ${mgr.power}${mgr.specialBonus ? ` · +${mgr.specialBonus}` : ''}</small>` : ''}
          </div>
        </div>
      </div>
      <div class="ro-meta-card">
        <span class="ro-meta-lbl">Taktika / Formatsiya</span>
        <div class="ro-meta-val">
          ${tac?.imageUrl ? `<img class="ro-mini-img" src="${esc(tac.imageUrl)}" alt="">` : '<span class="ro-mini-ico">🧭</span>'}
          <div>
            <b>${esc(tac?.name || formation)}</b>
            <small class="muted">${esc(formation)}</small>
          </div>
        </div>
      </div>
    </section>

    <h3 class="section-title">Asosiy tarkib (${(gp.starters || []).length}/11)</h3>
    <div class="pitch-wrap">
      <div class="pitch">
        <div class="box top"></div>
        <div class="box bottom"></div>
        ${layout.map((s, i) => roSlotCard(s, bySlot.get(i), codes[i])).join('')}
      </div>
    </div>

    <h3 class="section-title">Zaxiradagi futbolchilar (${(gp.bench || []).length})</h3>
    <div class="ro-bench-list">
      ${(gp.bench || []).map(roBenchRow).join('') || '<div class="empty">Zaxirada futbolchi yo‘q</div>'}
    </div>`);
}
window.renderPublicGamePlan = renderPublicGamePlan;
