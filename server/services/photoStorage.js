// Admin yuklagan rasmlar (o'yinchi foto, davlat bayrog'i, ...) diskdagi `photos/` papkasiga yoziladi.
// Bazada faqat qisqa yo'l saqlanadi: /photos/<papka>/<fayl>. Server shu papkani /photos manzilida beradi,
// bot ham (yangilik yuborishda) rasmni shu papkadan o'qiydi.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// PHOTOS_DIR — ixtiyoriy (masalan, hostingdagi doimiy disk). Berilmasa: loyiha ildizidagi photos/
const PHOTOS_DIR = process.env.PHOTOS_DIR
  ? path.resolve(process.env.PHOTOS_DIR)
  : path.join(__dirname, '..', '..', 'photos');

const URL_PREFIX = '/photos';
const FOLDERS = ['players', 'flags', 'other'];
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

const PHOTO_URL_RE = /^\/photos\/(players|flags|other)\/[A-Za-z0-9._-]+$/;
const isPhotoUrl = (s) => typeof s === 'string' && PHOTO_URL_RE.test(s);

function ensureDirs() {
  for (const f of FOLDERS) fs.mkdirSync(path.join(PHOTOS_DIR, f), { recursive: true });
}

// "/photos/flags/abc.jpg" → diskdagi to'liq yo'l (papkadan tashqariga chiqib bo'lmaydi)
function filePathOf(url) {
  if (!isPhotoUrl(url)) return null;
  const full = path.join(PHOTOS_DIR, url.slice(URL_PREFIX.length + 1));
  return full.startsWith(PHOTOS_DIR + path.sep) ? full : null;
}

// data URL (base64) → faylga yozadi, "/photos/..." yo'lini qaytaradi
async function saveDataUrl(dataUrl, folder = 'other') {
  if (!FOLDERS.includes(folder)) folder = 'other';
  const s = String(dataUrl || '');
  const cut = s.indexOf(';base64,');
  const mime = s.startsWith('data:') && cut > 0 ? s.slice(5, cut) : '';
  const ext = EXT[mime];
  if (!ext) {
    const err = new Error("Rasm formati noto'g'ri (PNG/JPG/WEBP/GIF bo'lsin)");
    err.status = 400;
    throw err;
  }
  const b64 = s.slice(cut + 8).replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    const err = new Error("Rasm ma'lumoti buzilgan");
    err.status = 400;
    throw err;
  }
  const bytes = Buffer.from(b64, 'base64');
  if (!bytes.length || bytes.length > MAX_BYTES) {
    const err = new Error("Rasm hajmi 2 MB dan oshmasin");
    err.status = 400;
    throw err;
  }
  ensureDirs();
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  await fs.promises.writeFile(path.join(PHOTOS_DIR, folder, name), bytes);
  return `${URL_PREFIX}/${folder}/${name}`;
}

// Eski rasmni diskdan o'chiradi (xato bo'lsa jim o'tadi)
async function removePhoto(url) {
  const full = filePathOf(url);
  if (!full) return;
  await fs.promises.unlink(full).catch(() => {});
}

// Telegram sendPhoto uchun: mahalliy fayl bo'lsa oqim, aks holda havolaning o'zi
function telegramPhotoInput(url) {
  const full = filePathOf(url);
  if (full && fs.existsSync(full)) {
    const stream = fs.createReadStream(full);
    stream.on('error', () => {}); // fayl o'chib ketsa jarayon yiqilmasin (yuborish xatosi chaqiruvchida ushlanadi)
    return { source: stream };
  }
  return url;
}

module.exports = {
  PHOTOS_DIR, URL_PREFIX, FOLDERS, isPhotoUrl, ensureDirs, filePathOf, saveDataUrl, removePhoto, telegramPhotoInput,
};
