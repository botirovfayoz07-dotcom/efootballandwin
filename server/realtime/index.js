const { Server } = require('socket.io');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const penalty = require('../services/penaltyService');
const miniMatch = require('../services/miniMatchService');
const { verifyInitData } = require('../utils/telegramAuth');
const { setIO } = require('./emitter');

// userId -> number of open sockets. In-memory: fine for one instance.
// Behind several instances, move this to Redis (socket.io-redis adapter).
const connections = new Map();

function markOnline(userId) {
  connections.set(userId, (connections.get(userId) || 0) + 1);
}

function markOffline(userId) {
  const n = (connections.get(userId) || 1) - 1;
  if (n <= 0) connections.delete(userId);
  else connections.set(userId, n);
}

// Accepted friends of a user, as ids. Used for the privacy rule: online status is shown only to friends.
async function friendIdsOf(userId) {
  const rows = await Friendship.find({
    status: 'accepted',
    $or: [{ requester: userId }, { addressee: userId }],
  }).select('requester addressee').lean();
  return rows.map((r) => (String(r.requester) === userId ? String(r.addressee) : String(r.requester)));
}

function initRealtime(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: true },
    pingInterval: 25000,
    pingTimeout: 20000,
  });
  setIO(io);

  // Socket.IO authentication: the same Telegram initData check as the HTTP API.
  io.use(async (socket, next) => {
    try {
      const tg = verifyInitData(socket.handshake.auth?.initData, process.env.BOT_TOKEN);
      if (!tg) return next(new Error('UNAUTHORIZED'));
      const user = await User.findOne({ telegramId: tg.id }).select('_id suspended role').lean();
      if (!user) return next(new Error('USER_NOT_REGISTERED'));
      if (user.suspended && user.role !== 'admin') return next(new Error('SUSPENDED'));
      socket.data.userId = String(user._id);
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.data.userId;
    socket.join(`user:${userId}`);
    markOnline(userId);

    // Reconnecting user: tell the client about an unfinished match so it can resume.
    try {
      const [active, activeOnline] = await Promise.all([
        penalty.activeMatch(userId),
        miniMatch.getActiveMatch(userId),
      ]);
      if (active.status === 'active') socket.emit('match:update', { matchId: active.matchId, status: 'active' });
      if (activeOnline.status === 'active') socket.emit('mm:active', { matchId: activeOnline.matchId });
    } catch (err) {
      console.error('realtime: activeMatch xatosi', err.message);
    }

    // Friends-only presence. Non-friends are never returned, even as a count.
    socket.on('presence:friends', async (ack) => {
      if (typeof ack !== 'function') return;
      const friends = await friendIdsOf(userId);
      ack({ online: friends.filter((id) => connections.has(id)) });
    });

    socket.on('disconnect', () => markOffline(userId));
  });

  // Public counters for the Match header. They contain no user identities.
  setInterval(async () => {
    if (io.engine.clientsCount === 0) return;
    try {
      const stats = await penalty.onlineStats();
      io.emit('stats:update', { ...stats, online: Math.max(stats.online, connections.size) });
    } catch (err) {
      console.error('realtime: stats xatosi', err.message);
    }
  }, 10000);

  return io;
}

module.exports = { initRealtime };
