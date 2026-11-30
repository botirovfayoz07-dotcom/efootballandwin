// Yangiliklar: admin chop etgan yangiliklar, har bir foydalanuvchi uchun o'qilgan/o'qilmagan holati bilan
function setNewsBadge(n) {
  const b = document.getElementById('newsBadge');
  if (!b) return;
  b.textContent = n > 99 ? '99+' : String(n);
  b.hidden = !(n > 0);
}

async function refreshNewsBadge() {
  try {
    setNewsBadge((await api('/news/unread-count')).unread);
  } catch {
    // Telegram tashqarisida yoki tarmoq xatosi: belgi o'zgarmaydi
  }
}

async function renderNews() {
  const items = await api('/news');
  setView(`
    <header class="page-head"><h2>Yangiliklar</h2></header>
    <div class="news-list">
      ${items.map((n) => `
        <article class="news-card ${n.read ? '' : 'unread'}" data-news-id="${esc(n.id)}">
          ${n.imageUrl ? `<img src="${esc(n.imageUrl)}" alt="">` : ''}
          <div class="news-body">
            <b>${n.read ? '' : '<span class="news-dot"></span>'}${esc(n.title)}</b>
            <small>${new Date(n.publishedAt).toLocaleString('uz-UZ')}</small>
            <p>${esc(n.body)}</p>
          </div>
        </article>`).join('') || '<div class="empty">Hozircha yangilik yo\'q</div>'}
    </div>`);
  refreshNewsBadge();
}

// Yangilikni ochish: matn to'liq ko'rinadi va o'qilgan deb belgilanadi
document.addEventListener('click', async (e) => {
  const card = e.target.closest('.news-card[data-news-id]');
  if (!card) return;
  card.classList.toggle('open');
  if (!card.classList.contains('unread')) return;
  card.classList.remove('unread');
  card.querySelector('.news-dot')?.remove();
  try {
    const r = await api(`/news/${card.dataset.newsId}/read`, { method: 'POST' });
    setNewsBadge(r.unread);
  } catch {
    refreshNewsBadge();
  }
});

setTimeout(refreshNewsBadge, 1500);
setInterval(refreshNewsBadge, 60000);
window.addEventListener('news:new', refreshNewsBadge); // admin yangi yangilik yuborganda (Socket.IO)
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshNewsBadge(); });
