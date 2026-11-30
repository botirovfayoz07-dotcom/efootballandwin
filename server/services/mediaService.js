// Rasmlar (o'yinchi foto, davlat bayrog'i) ma'lumotlar bazasida data URL ko'rinishida saqlanadi.
// API javoblarida esa qisqa havola beriladi: /api/media/... — brauzer uni keshlaydi.
// Base64 ichidagi bo'shliq/yangi qatorlarga chidamli (ba'zi manbalar 76 belgidan keyin qator tashlaydi).
const DATA_RE = /^data:(image\/[a-z+.-]+);base64,([\s\S]+)$/;

function mediaUrl(kind, id, raw) {
  if (!raw) return '';
  if (raw.startsWith('tg:')) { // Telegram kanalidagi rasm — server orqali beriladi
    const tag = require('crypto').createHash('sha1').update(raw).digest('hex').slice(0, 10);
    return `/api/media/${kind}/${String(id)}?v=${tag}`;
  }
  if (!/^data:image\//.test(raw)) return raw; // https havola yoki boshqa qiymat — o'zgarishsiz
  // ?v= — rasm o'zgarsa, keshdagi eski nusxa ishlatilmasligi uchun
  return `/api/media/${kind}/${String(id)}?v=${raw.length}`;
}

const isMediaUrl = (s) => typeof s === 'string' && s.startsWith('/api/media/');

module.exports = { DATA_RE, mediaUrl, isMediaUrl };
