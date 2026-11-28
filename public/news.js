// Yangiliklar tab: admin chop etgan yangiliklar
async function renderNews() {
  const items = await api('/news');
  setView(`
    <header class="page-head"><h2>Yangiliklar</h2></header>
    <div class="news-list">
      ${items.map((n) => `
        <article class="news-card">
          ${n.imageUrl ? `<img src="${esc(n.imageUrl)}" alt="">` : ''}
          <div class="news-body">
            <b>${esc(n.title)}</b>
            <small>${new Date(n.publishedAt).toLocaleString('uz-UZ')}</small>
            <p>${esc(n.body)}</p>
          </div>
        </article>`).join('') || '<div class="empty">Hozircha yangilik yo\'q</div>'}
    </div>`);
}
