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

  // Online Match real-time hodisalari
  socket.on('mm:update', (detail) => window.dispatchEvent(new CustomEvent('mm:update', { detail })));
  socket.on('mm:tick', (detail) => window.dispatchEvent(new CustomEvent('mm:tick', { detail })));
  socket.on('mm:matched', (detail) => window.dispatchEvent(new CustomEvent('mm:matched', { detail })));
  socket.on('mm:active', (detail) => window.dispatchEvent(new CustomEvent('mm:active', { detail })));
  socket.on('mm:challenge', (detail) => window.dispatchEvent(new CustomEvent('mm:challenge', { detail })));
  socket.on('tournament:update', (detail) => window.dispatchEvent(new CustomEvent('tournament:update', { detail })));
})();
