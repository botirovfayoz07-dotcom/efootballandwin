// Do'stlar: reyting bo'limida do'st qo'shish, do'stlar holati va penalti taklifi
const FRIEND_STATE = { none: 'none', friend: 'friend', out: 'out', in: 'in' };

// Do'st bilan munosabat: none | friend | out (biz so'rov yuborganmiz) | in (u so'rov yuborgan)
function friendRelation(fr, id) {
  if (fr.friends.some((f) => f.id === id)) return { type: FRIEND_STATE.friend };
  const inc = fr.incoming.find((f) => f.id === id);
  if (inc) return { type: FRIEND_STATE.in, relId: inc.relId };
  if (fr.outgoing.some((f) => f.id === id)) return { type: FRIEND_STATE.out };
  return { type: FRIEND_STATE.none };
}

// Reyting qatoridagi do'st belgisi / qo'shish tugmasi
function rankRelBtn(fr, r) {
  if (r.isMe) return '';
  const rel = friendRelation(fr, r.id);
  if (rel.type === 'friend') return '<span class="rel-badge" title="Do\'st">✓</span>';
  if (rel.type === 'out') return '<span class="rel-badge" title="So\'rov yuborilgan">⏳</span>';
  if (rel.type === 'in') return `<span class="rel-btn" data-friend="accept" data-id="${rel.relId}" title="Qabul qilish">✅</span>`;
  return `<span class="rel-btn" data-friend="add" data-id="${r.id}" title="Do'st qo'shish">➕</span>`;
}

function friendRow(f) {
  const stMap = {
    in_match: '🎮 Matchda',
    searching: '🔎 Match qidirmoqda',
    online: '🟢 Online',
    offline: '⚫ Offline',
  };
  const status = stMap[f.status] || (f.playing ? '🎮 Matchda' : f.online ? '🟢 Online' : '⚫ Offline');
  const canChallenge = f.online && !f.playing;
  return `<div class="friend-row">
    ${avatarSlot(f.id, f.name, 'avatar sm')}
    <div class="fr-info"><b>${esc(f.name)}</b><small>${f.username ? '@' + esc(f.username) + ' · ' : ''}${status}</small></div>
    <button class="btn small" data-friend="challenge" data-id="${f.id}" ${canChallenge ? '' : 'disabled'}>⚔️ Penalti</button>
    <button class="icon-btn sm" data-friend="remove" data-id="${f.relId}" title="O'chirish">✖</button>
  </div>`;
}

function friendsBlockHtml(fr) {
  return `
    <section class="friends-block">
      <h3 class="section-title">👥 Do'stlarim (${fr.friends.length})</h3>
      <form class="friend-search" data-friend-search>
        <input name="q" placeholder="Do'st qidirish: ism yoki @username" maxlength="40" autocomplete="off">
        <button class="btn small" type="submit">Qidirish</button>
      </form>
      <div id="friendSearchResults"></div>
      ${fr.incoming.length ? `<h4 class="sub-title">📩 Kiruvchi so'rovlar</h4>
        ${fr.incoming.map((f) => `<div class="friend-row">
          ${avatarSlot(f.id, f.name, 'avatar sm')}
          <div class="fr-info"><b>${esc(f.name)}</b><small>${f.username ? '@' + esc(f.username) : ''}</small></div>
          <button class="btn small" data-friend="accept" data-id="${f.relId}">Qabul</button>
          <button class="icon-btn sm" data-friend="decline" data-id="${f.relId}" title="Rad etish">✖</button>
        </div>`).join('')}` : ''}
      ${fr.friends.map(friendRow).join('') || '<div class="muted">Hali do\'st yo\'q. Reytingdagi ➕ tugmasi orqali do\'st qo\'shing.</div>'}
      ${fr.outgoing.length ? `<h4 class="sub-title">⏳ Yuborilgan so'rovlar</h4>
        ${fr.outgoing.map((f) => `<div class="friend-row">
          ${avatarSlot(f.id, f.name, 'avatar sm')}
          <div class="fr-info"><b>${esc(f.name)}</b><small>Javob kutilmoqda</small></div>
          <button class="icon-btn sm" data-friend="remove" data-id="${f.relId}" title="Bekor qilish">✖</button>
        </div>`).join('')}` : ''}
    </section>`;
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-friend]');
  if (!el) return;
  const { friend: action, id } = el.dataset;
  try {
    if (action === 'add') {
      const r = await api('/friends/request', { method: 'POST', body: { userId: id } });
      toast(r.status === 'accepted' ? "Do'st bo'ldingiz ✅" : "So'rov yuborildi 📨");
    } else if (action === 'accept' || action === 'decline') {
      await api(`/friends/${id}/respond`, { method: 'POST', body: { accept: action === 'accept' } });
      toast(action === 'accept' ? "Do'st qo'shildi ✅" : "So'rov rad etildi");
    } else if (action === 'remove') {
      if (!(await confirmDialog("O'chirilsinmi?"))) return;
      await api(`/friends/${id}`, { method: 'DELETE' });
      toast("O'chirildi");
    } else if (action === 'challenge') {
      await api('/match/challenge', { method: 'POST', body: { userId: id } });
      toast('Penalti taklifi yuborildi ⚔️');
      return go('match');
    }
    return go('rankings');
  } catch (err) {
    toast(err.message);
  }
});

// Do'st qidirish: online holat ko'rsatilmaydi, faqat do'stlar ro'yxatida ko'rinadi
function friendSearchAction(u) {
  if (u.relation === 'friend') return '<span class="rel-badge" title="Do\'st">✓</span>';
  if (u.relation === 'out') return '<span class="rel-badge" title="So\'rov yuborilgan">⏳</span>';
  if (u.relation === 'in') return `<button class="btn small" data-friend="accept" data-id="${u.relId}">Qabul</button>`;
  return `<button class="btn small" data-friend="add" data-id="${u.id}">➕ Do'st</button>`;
}

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-friend-search]');
  if (!form) return;
  e.preventDefault();
  const box = document.getElementById('friendSearchResults');
  try {
    const list = await api(`/friends/search?q=${encodeURIComponent(new FormData(form).get('q') || '')}`);
    box.innerHTML = list.map((u) => `<div class="friend-row">
      ${avatarSlot(u.id, u.name, 'avatar sm')}
      <div class="fr-info"><b>${esc(u.name)}</b><small>${u.username ? '@' + esc(u.username) : ''}</small></div>
      ${friendSearchAction(u)}
    </div>`).join('') || '<div class="muted">Hech kim topilmadi</div>';
  } catch (err) {
    toast(err.message);
  }
});
