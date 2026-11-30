// Socket.IO client. If Telegram or the CDN is unavailable, the existing polling keeps working.
(function () {
  const initData = window.Telegram?.WebApp?.initData || '';
  if (!window.io || !initData) return;

  const socket = window.io({ auth: { initData }, transports: ['websocket', 'polling'], reconnectionDelayMax: 10000 });
  window.realtime = socket;

  socket.on('connect_error', (e) => console.warn('Realtime ulanmadi:', e.message));
  socket.on('match:update', (detail) => {
    window.dispatchEvent(new CustomEvent('match:update', { detail }));
    if (typeof window.refreshLive === 'function') window.refreshLive();
  });
  socket.on('news:new', () => window.dispatchEvent(new Event('news:new')));
  socket.on('stats:update', (detail) => window.dispatchEvent(new CustomEvent('stats:update', { detail })));
})();
