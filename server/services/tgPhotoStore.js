// O'yinchi rasmlarini Telegram kanaliga saqlash.
// Bazada faqat "tg:<message_id>:<file_id>" yozuvi turadi (base64 emas) — hajm kichik bo'ladi.
// message_id kerak: rasm almashsa yoki o'yinchi o'chsa, eski xabar kanaldan o'chiriladi.
// Kerak bo'lganda rasm Telegram'dan olinadi va xotirada keshlanadi.
//
// Sozlash (.env): TG_PHOTO_CHANNEL=-100xxxxxxxxxx  (yopiq kanalning raqamli ID'si; bot kanalda admin bo'lishi kerak)
// TG_PHOTO_CHANNEL bo'sh bo'lsa, rasmlar eski usulda (bazada data URL) saqlanadi.
const { AppError } = require('../errors');
const { DATA_RE } = require('./mediaService');

const TG_PREFIX = 'tg:';
const TTL = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 500;
const cache = new Map(); // file_id -> { at, buffer, contentType }
const inflight = new Map();

const channel = () => (process.env.TG_PHOTO_CHANNEL || '').trim();
const isEnabled = () => !!(channel() && process.env.BOT_TOKEN);
const isTgRef = (v) => typeof v === 'string' && v.startsWith(TG_PREFIX);
const api = (method) => `https://api.telegram.org/bot${process.env.BOT_TOKEN}/${method}`;

// data URL → kanalga yuboriladi → "tg:<file_id>" qaytaradi
async function uploadToChannel(dataUrl) {
  const m = DATA_RE.exec(String(dataUrl || '').trim());
  if (!m) throw new AppError(400, "Rasm noto'g'ri (PNG, JPG, WEBP yoki GIF bo'lsin)");
  const bytes = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (bytes.length > 2 * 1024 * 1024) throw new AppError(400, "Rasm 2 MB dan katta bo'lmasin");

  const form = new FormData();
  form.append('chat_id', channel());
  form.append('disable_notification', 'true');
  form.append('photo', new Blob([bytes], { type: m[1] }), `player.${m[1].split('/')[1]}`);

  const res = await fetch(api('sendPhoto'), { method: 'POST', body: form });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) {
    console.error('Telegram sendPhoto xato:', json.description || res.status);
    throw new AppError(502, "Rasmni Telegram kanaliga yuklab bo'lmadi");
  }
  // Telegram bir nechta o'lchamda qaytaradi — eng kattasini olamiz
  const sizes = json.result.photo || [];
  const fileId = sizes[sizes.length - 1]?.file_id;
  if (!fileId) throw new AppError(502, "Telegram file_id qaytarmadi");
  return `${TG_PREFIX}${json.result.message_id}:${fileId}`;
}

// "tg:<msgId>:<fileId>" yoki eski "tg:<fileId>" → { messageId | null, fileId }
function parseRef(ref) {
  const rest = ref.slice(TG_PREFIX.length);
  const i = rest.indexOf(':');
  if (i > 0 && /^\d+$/.test(rest.slice(0, i))) {
    return { messageId: Number(rest.slice(0, i)), fileId: rest.slice(i + 1) };
  }
  return { messageId: null, fileId: rest };
}

// Kanaldagi eski rasm xabarini o'chiradi. Xato bo'lsa ham asosiy amal to'xtamaydi.
async function deleteFromChannel(ref) {
  if (!isTgRef(ref) || !isEnabled()) return;
  const { messageId, fileId } = parseRef(ref);
  cache.delete(fileId);
  if (!messageId) return; // eski format: xabar ID'si saqlanmagan, o'chirib bo'lmaydi
  try {
    const res = await fetch(api('deleteMessage'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: channel(), message_id: messageId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!json.ok) console.error('Telegram deleteMessage xato:', json.description || res.status);
  } catch (err) {
    console.error('Telegram deleteMessage tarmoq xatosi:', err.message);
  }
}

async function download(fileId) {
  const info = await (await fetch(`${api('getFile')}?file_id=${encodeURIComponent(fileId)}`)).json();
  if (!info.ok || !info.result?.file_path) throw new Error('getFile muvaffaqiyatsiz');
  const res = await fetch(`https://api.telegram.org/file/bot${process.env.BOT_TOKEN}/${info.result.file_path}`);
  if (!res.ok) throw new Error(`Telegram fayl: ${res.status}`);
  return {
    buffer: Buffer.from(await res.arrayBuffer()),
    contentType: res.headers.get('content-type') || 'image/jpeg',
  };
}

// "tg:<file_id>" → { buffer, contentType } (keshdan yoki Telegram'dan)
async function resolve(ref) {
  const { fileId } = parseRef(ref);
  const hit = cache.get(fileId);
  if (hit && Date.now() - hit.at < TTL) return hit;
  if (inflight.has(fileId)) return inflight.get(fileId);

  const job = download(fileId)
    .then((v) => {
      if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
      const entry = { at: Date.now(), ...v };
      cache.set(fileId, entry);
      return entry;
    })
    .finally(() => inflight.delete(fileId));
  inflight.set(fileId, job);
  return job;
}

module.exports = { isEnabled, isTgRef, uploadToChannel, resolve, deleteFromChannel, TG_PREFIX };
