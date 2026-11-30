// Admin: audit log (barcha admin amallari)
Object.assign(SECTIONS, { logs: 'Audit log' });
Object.assign(SECTION_RENDER, { logs: secLogs });

let LOG_PAGE = 1;
const LOG_LIMIT = 50;

const logRow = (l) => `
  <div class="row-card"><div>
    <b>${esc(l.method)} ${esc((l.path || '').replace('/api/admin', ''))}</b>
    <small>${l.actor ? esc(l.actor.firstName || '') + (l.actor.username ? ' @' + esc(l.actor.username) : '') : '—'} · ${l.status} · ${new Date(l.createdAt).toLocaleString('uz-UZ')}</small>
  </div></div>`;

async function secLogs() {
  LOG_PAGE = 1;
  const r = await api(`/admin/logs?limit=${LOG_LIMIT}&page=1`);
  adminBody().innerHTML = `
    <div class="list" id="logList">${r.items.map(logRow).join('') || '<div class="empty">Hozircha yozuv yo\'q</div>'}</div>
    ${r.items.length < r.total ? '<button class="btn full" data-admin="logsMore">Yana yuklash</button>' : ''}`;
}

Object.assign(ACTIONS, {
  logsMore: async (el) => {
    LOG_PAGE += 1;
    const r = await api(`/admin/logs?limit=${LOG_LIMIT}&page=${LOG_PAGE}`);
    document.getElementById('logList').insertAdjacentHTML('beforeend', r.items.map(logRow).join(''));
    if (LOG_PAGE * LOG_LIMIT >= r.total) el.remove();
  },
});
