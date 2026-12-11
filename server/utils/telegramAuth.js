const crypto = require('crypto');

const CLOCK_SKEW_SEC = 60; // soat farqi uchun kichik tolerantlik; kelajakdagi auth_date rad etiladi
const HASH_RE = /^[0-9a-f]{64}$/i;

/**
 * Telegram Mini App initData imzosini tekshiradi.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 * Muvaffaqiyatli bo'lsa foydalanuvchi obyektini qaytaradi, aks holda null.
 */
function verifyInitData(initData, botToken, maxAgeSec = 86400, nowMs = Date.now()) {
  if (typeof initData !== 'string' || !initData || initData.length > 4096 || !botToken) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !HASH_RE.test(hash)) return null;
  params.delete('hash');

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calculated = crypto.createHmac('sha256', secret).update(dataCheckString).digest();
  const given = Buffer.from(hash, 'hex');
  if (given.length !== calculated.length || !crypto.timingSafeEqual(given, calculated)) return null;

  // auth_date: butun son bo'lishi, kelajakda bo'lmasligi va eskirmagan bo'lishi shart
  const raw = params.get('auth_date');
  if (!raw || !/^\d{1,12}$/.test(raw)) return null;
  const authDate = Number(raw);
  const nowSec = nowMs / 1000;
  if (!authDate || authDate > nowSec + CLOCK_SKEW_SEC) return null;
  if (nowSec - authDate > maxAgeSec) return null;

  try {
    const user = JSON.parse(params.get('user'));
    if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) return null;
    const startParam = params.get('start_param');
    if (startParam) user.start_param = String(startParam).slice(0, 128);
    return user;
  } catch {
    return null;
  }
}

module.exports = { verifyInitData };
