// Rasmlar (o'yinchi foto, davlat bayrog'i) ma'lumotlar bazasida data URL ko'rinishida saqlanadi.
// API javoblarida esa ularning o'rniga qisqa havola beriladi: brauzer uni keshlaydi va javoblar yengil bo'ladi.
const DATA_RE = /^data:(image\/[a-z+]+);base64,(.+)$/;

// raw — bazadagi qiymat. Data URL bo'lsa, media havolasiga almashtiriladi; https havola bo'lsa — o'zi.
function mediaUrl(kind, id, raw) {
  if (!raw) return '';
  if (!DATA_RE.test(raw)) return raw;
  // ?v= — rasm o'zgarsa, keshdagi eski nusxa ishlatilmasligi uchun
  return `/api/media/${kind}/${String(id)}?v=${raw.length}`;
}

const isMediaUrl = (s) => typeof s === 'string' && s.startsWith('/api/media/');

module.exports = { DATA_RE, mediaUrl, isMediaUrl };
