const AdminLog = require('../models/AdminLog');

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Katta qiymatlar (base64 rasm, chek) logga to'liq yozilmaydi
function trim(value, depth = 0) {
  if (typeof value === 'string') return value.length > 200 ? `<${value.length} belgi>` : value;
  if (Array.isArray(value)) return depth > 2 ? '[...]' : value.slice(0, 50).map((v) => trim(v, depth + 1));
  if (value && typeof value === 'object') {
    if (depth > 2) return '{...}';
    return Object.fromEntries(Object.entries(value).slice(0, 50).map(([k, v]) => [k, trim(v, depth + 1)]));
  }
  return value;
}

/**
 * /api/admin/* ga kelgan har bir o'zgartiruvchi so'rovni yozadi. Admin aniqlangan so'rovlar logga tushadi;
 * req.user admin routerlaridagi requireAuth tomonidan o'rnatiladi, shuning uchun yozish javob tugagach bajariladi.
 */
function auditAdmin(req, res, next) {
  if (!MUTATING.has(req.method)) return next();
  const body = trim(req.body);
  res.on('finish', () => {
    const adminUser = req.actor || req.user;
    if ((req.actorRole || adminUser?.role) !== 'admin') return;
    AdminLog.create({
      actor: adminUser._id,
      actorTelegramId: adminUser.telegramId,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      body,
      ip: req.ip,
    }).catch((err) => console.error('Audit yozilmadi:', err.message));
  });
  next();
}

module.exports = auditAdmin;
module.exports.trim = trim;
