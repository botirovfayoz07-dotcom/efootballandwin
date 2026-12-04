// Socket.IO client + heartbeat mexanizmi (Online, Match qidirmoqda, Matchda, Offline)
(function () {
  const initData = window.Telegram?.WebApp?.initData || '';
  if (!window.io || !initData) return;

  const socket = window.io({ auth: { initData }, transports: ['websocket', 'polling'], reconnectionDelayMax: 10000 });
  window.realtime = socket;

  const sendHeartbeat = () => {
    if (document.hidden) return;
    if (socket.connected) socket.emit('presence:heartbeat');
  };

  setInterval(sendHeartbeat, 20000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sendHeartbeat();
  });

  socket.on('connect', () => sendHeartbeat());
  socket.on('connect_error', (e) => console.warn('Realtime ulanmadi:', e.message));
  socket.on('match:update', (detail) => {
    window.dispatchEvent(new CustomEvent('match:update', { detail }));
    if (typeof window.refreshLive === 'function') window.refreshLive();
  });
  socket.on('news:new', () => window.dispatchEvent(new Event('news:new')));
  socket.on('stats:update', (detail) => window.dispatchEvent(new CustomEvent('stats:update', { detail })));

  // Online Match va foydalanuvchi holati hodisalari
  socket.on('mm:update', (detail) => window.dispatchEvent(new CustomEvent('mm:update', { detail })));
  socket.on('mm:tick', (detail) => window.dispatchEvent(new CustomEvent('mm:tick', { detail })));
  socket.on('mm:matched', (detail) => window.dispatchEvent(new CustomEvent('mm:matched', { detail })));
  socket.on('mm:active', (detail) => window.dispatchEvent(new CustomEvent('mm:active', { detail })));
  socket.on('mm:challenge', (detail) => window.dispatchEvent(new CustomEvent('mm:challenge', { detail })));
  socket.on('mm:status', (detail) => window.dispatchEvent(new CustomEvent('mm:status', { detail })));
  socket.on('tournament:update', (detail) => window.dispatchEvent(new CustomEvent('tournament:update', { detail })));
})();
