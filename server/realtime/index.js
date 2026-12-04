const { Server } = require('socket.io');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const MiniMatchQueue = require('../models/MiniMatchQueue');
const penalty = require('../services/penaltyService');
const miniMatch = require('../services/miniMatchService');
const presence = require('./presence');
const { verifyInitData } = require('../utils/telegramAuth');
const { setIO } = require('./emitter');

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
    presence.connect(userId, socket.id);

    // Reconnecting user: tell the client about an unfinished match so it can resume.
    try {
      const [active, activeOnline] = await Promise.all([
        penalty.activeMatch(userId),
        miniMatch.getActiveMatch(userId),
      ]);
      if (active.status === 'active') socket.emit('match:update', { matchId: active.matchId, status: 'active' });
      if (activeOnline.status === 'active') {
        presence.setPlaying(userId, true);
        socket.emit('mm:active', { matchId: activeOnline.matchId });
      } else {
        socket.emit('mm:status', { userId, status: presence.statusOf(userId) });
      }
    } catch (err) {
      console.error('realtime: activeMatch xatosi', err.message);
    }

    // Heartbeat: mijoz faol ekanini serverga bildirib turadi
    socket.on('presence:heartbeat', (ack) => {
      presence.touch(userId);
      if (typeof ack === 'function') {
        ack({ status: presence.statusOf(userId), counts: presence.counts() });
      }
    });

    // Friends-only presence. Non-friends are never returned, even as a count.
    socket.on('presence:friends', async (ack) => {
      if (typeof ack !== 'function') return;
      const friends = await friendIdsOf(userId);
      const statuses = {};
      for (const id of friends) statuses[id] = presence.statusOf(id);
      ack({
        online: friends.filter((id) => presence.statusOf(id) !== 'offline'),
        statuses,
      });
    });

    socket.on('disconnect', () => presence.disconnect(userId, socket.id));
  });

  // Public counters & stale heartbeat/search timeout sweep
  setInterval(async () => {
    try {
      await presence.sweepStale(async (staleUid) => {
        await MiniMatchQueue.deleteOne({ userId: staleUid, matchId: null });
      });
      if (io.engine.clientsCount === 0) return;
      const [penStats, mmCounts] = await Promise.all([
        penalty.onlineStats(),
        Promise.resolve(presence.counts()),
      ]);
      io.emit('stats:update', {
        online: Math.max(penStats.online, mmCounts.online),
        playing: (penStats.playing || 0) + (mmCounts.playing || 0),
        searching: (penStats.searching || 0) + (mmCounts.searching || 0),
      });
    } catch (err) {
      console.error('realtime: stats xatosi', err.message);
    }
  }, 15000).unref();

  return io;
}

module.exports = { initRealtime };
