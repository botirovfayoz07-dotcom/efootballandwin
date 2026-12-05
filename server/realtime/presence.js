// Foydalanuvchilarning real-time holati (Online, Match qidirmoqda, Matchda, Offline)
// Heartbeat va timeout mexanizmi orqali noto'g'ri online holat saqlanib qolishini oldini oladi.
const { notifyUsers, broadcast } = require('./emitter');

const HEARTBEAT_TIMEOUT_MS = 45 * 1000; // 45s heartbeat kelmasa offline
const SEARCH_TIMEOUT_MS = 60 * 1000;    // 60s aloqa uzilsa qidiruv navbatidan chiqariladi

const socketsByUser = new Map(); // userId -> Set<socketId>
const lastHeartbeat = new Map(); // userId -> timestamp
const searchingUsers = new Set(); // userId
const playingUsers = new Set();   // userId
const activeBots = new Set();     // aktiv bot klub userId lari (doim qidiruvda)

function syncBots(botIds = []) {
  activeBots.clear();
  for (const id of botIds) {
    if (id) activeBots.add(String(id));
  }
}

function getActiveBotIds() {
  return [...activeBots];
}

function touch(userId) {
  if (!userId) return;
  lastHeartbeat.set(String(userId), Date.now());
}

function isHeartbeatAlive(userId, now = Date.now()) {
  const ts = lastHeartbeat.get(String(userId));
  return !!ts && now - ts <= HEARTBEAT_TIMEOUT_MS;
}

function connect(userId, socketId) {
  const id = String(userId);
  if (!socketsByUser.has(id)) socketsByUser.set(id, new Set());
  socketsByUser.get(id).add(socketId);
  touch(id);
  emitUserStatus(id);
}

function disconnect(userId, socketId) {
  const id = String(userId);
  const set = socketsByUser.get(id);
  if (set) {
    set.delete(socketId);
    if (set.size === 0) {
      socketsByUser.delete(id);
      lastHeartbeat.delete(id);
    }
  }
  emitUserStatus(id);
}

function statusOf(userId, now = Date.now()) {
  const id = String(userId);
  if (activeBots.has(id)) return 'searching';
  if (playingUsers.has(id)) return 'in_match';
  if (searchingUsers.has(id)) return 'searching';
  const hasSocket = (socketsByUser.get(id)?.size || 0) > 0;
  if (hasSocket && isHeartbeatAlive(id, now)) return 'online';
  return 'offline';
}

function counts(now = Date.now()) {
  let online = 0;
  for (const [id, set] of socketsByUser) {
    if (!activeBots.has(id) && set.size > 0 && isHeartbeatAlive(id, now)) online += 1;
  }
  const botCount = activeBots.size;
  const humanPlaying = [...playingUsers].filter((id) => !activeBots.has(id)).length;
  const humanSearching = [...searchingUsers].filter((id) => !activeBots.has(id)).length;
  return {
    online: Math.max(online + botCount, humanPlaying + humanSearching + botCount),
    playing: humanPlaying,
    searching: humanSearching + botCount,
  };
}

function emitUserStatus(userId) {
  const id = String(userId);
  const status = statusOf(id);
  notifyUsers([id], 'mm:status', { userId: id, status });
  broadcast('stats:update', counts());
  return status;
}

function setSearching(userId, on) {
  const id = String(userId);
  if (activeBots.has(id)) return 'searching';
  if (on) {
    searchingUsers.add(id);
    touch(id);
  } else {
    searchingUsers.delete(id);
  }
  return emitUserStatus(id);
}

function setPlaying(userId, on) {
  const id = String(userId);
  if (activeBots.has(id)) return 'searching';
  if (on) {
    searchingUsers.delete(id);
    playingUsers.add(id);
    touch(id);
  } else {
    playingUsers.delete(id);
  }
  return emitUserStatus(id);
}

// Muddati o'tgan heartbeat va osilib qolgan qidiruvlarni tozalash
async function sweepStale(onStaleSearch) {
  const now = Date.now();
  let changed = false;

  for (const [id, ts] of lastHeartbeat.entries()) {
    if (now - ts > HEARTBEAT_TIMEOUT_MS) {
      lastHeartbeat.delete(id);
      socketsByUser.delete(id);
      changed = true;
      notifyUsers([id], 'mm:status', { userId: id, status: statusOf(id, now) });
    }
  }

  for (const id of [...searchingUsers]) {
    const ts = lastHeartbeat.get(id) || 0;
    const hasSocket = (socketsByUser.get(id)?.size || 0) > 0;
    if (!hasSocket && now - ts > SEARCH_TIMEOUT_MS) {
      searchingUsers.delete(id);
      changed = true;
      if (typeof onStaleSearch === 'function') {
        await onStaleSearch(id).catch(() => {});
      }
      notifyUsers([id], 'mm:status', { userId: id, status: statusOf(id, now) });
    }
  }

  if (changed) {
    broadcast('stats:update', counts(now));
  }
}

module.exports = {
  HEARTBEAT_TIMEOUT_MS,
  SEARCH_TIMEOUT_MS,
  touch,
  connect,
  disconnect,
  statusOf,
  counts,
  syncBots,
  getActiveBotIds,
  emitUserStatus,
  setSearching,
  setPlaying,
  sweepStale,
};
