// Admin yuklagan rasmlar (o'yinchi foto, davlat bayrog'i) fayl sifatida saqlanadi.
// Bazada faqat yo'l qoladi: /photos/<fayl>. Papka PHOTO_DIR bilan sozlanadi (standart: public/photos).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { AppError } = require('../errors');

const PHOTO_DIR = process.env.PHOTO_DIR || path.join(__dirname, '..', '..', 'public', 'photos');
const PHOTO_URL = '/photos/';
// Fayl saqlash o'chiq (standart). Yoqish uchun PHOTO_FILES=on. O'chiq bo'lsa rasm bazada qoladi.
const FILES_ENABLED = process.env.PHOTO_FILES === 'on';
const MAX_BYTES = 2 * 1024 * 1024; // yuklangan (kichraytirilgan) rasm uchun 2 MB
const DATA_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([\s\S]+)$/;
const EXT = { png: 'png', jpeg: 'jpg', jpg: 'jpg', webp: 'webp', gif: 'gif' };

function ensureDir() {
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
}

// Yangi rasm (data URL) bo'lsa — faylga yozadi va yo'lini qaytaradi.
// Bo'sh, allaqachon yo'l (/photos/...) yoki https havola bo'lsa — o'zgarishsiz qaytaradi.
function saveImage(kind, value) {
  if (!value) return '';
  const v = String(value).trim();
  if (v.startsWith(PHOTO_URL) || /^https:\/\//.test(v)) return v;

  const m = DATA_RE.exec(v);
  if (!m) throw new AppError(400, "Rasm noto'g'ri (PNG, JPG, WEBP yoki GIF bo'lsin)");
  const bytes = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (bytes.length > MAX_BYTES) throw new AppError(400, "Rasm 2 MB dan katta bo'lmasin");
  if (!FILES_ENABLED) return v; // fayl o'chiq: rasm bazada data sifatida qoladi

  ensureDir();
  // Nom mazmundan olinadi: bir xil rasm ikki marta saqlanmaydi
  const hash = crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 16);
  const name = `${kind}-${hash}.${EXT[m[1]]}`;
  const file = path.join(PHOTO_DIR, name);
  if (!fs.existsSync(file)) fs.writeFileSync(file, bytes);
  return PHOTO_URL + name;
}

// Bazadagi data URL ni faylga ko'chiradi (eski ma'lumot uchun). Yo'l qaytaradi.
function migrateValue(kind, value) {
  return /^data:image\//.test(value || '') ? saveImage(kind, value) : value;
}

module.exports = { PHOTO_DIR, PHOTO_URL, FILES_ENABLED, saveImage, migrateValue };
