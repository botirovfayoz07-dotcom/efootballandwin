// Servislar socket qatlamini to'g'ridan-to'g'ri import qilmaydi. initRealtime() ishga tushmaguncha
// (masalan, skriptlarda) bu funksiyalar hech narsa qilmaydi.
let io = null;

function setIO(instance) {
  io = instance;
}

function notifyUsers(userIds, event, payload) {
  if (!io) return;
  for (const id of userIds) io.to(`user:${String(id)}`).emit(event, payload);
}

// Hamma ulangan foydalanuvchilarga (shaxsiy ma'lumotsiz hodisalar uchun)
function broadcast(event, payload) {
  if (io) io.emit(event, payload);
}

module.exports = { setIO, notifyUsers, broadcast };
