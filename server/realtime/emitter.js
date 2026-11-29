// Services shouldn't import the socket layer directly. They call these helpers,
// which are no-ops until initRealtime() has run (for example in scripts or tests).
let io = null;

function setIO(instance) {
  io = instance;
}

function notifyUsers(userIds, event, payload) {
  if (!io) return;
  for (const id of userIds) io.to(`user:${String(id)}`).emit(event, payload);
}

module.exports = { setIO, notifyUsers };
