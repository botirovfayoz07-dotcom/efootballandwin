// Telegram profil rasmi (bot tokeni clientga chiqmaydi).
// Har avatar uchun Telegram'ga 3 ta so'rov ketadi, shuning uchun natija xotirada keshlanadi:
//  - rasm bor bo'lsa — 6 soat, rasm yo'q bo'lsa — 1 soat;
//  - bir vaqtda kelgan bir xil so'rovlar bitta so'rovga birlashtiriladi;
//  - tarmoq xatosi keshlanmaydi (keyingi so'rov qayta urinadi).
const TTL_HAS_PHOTO = 6 * 60 * 60 * 1000;
const TTL_NO_PHOTO = 60 * 60 * 1000;
const MAX_ENTRIES = 2000;

const cache = new Map(); // telegramId -> { at, value }
const inflight = new Map(); // telegramId -> Promise

async function fetchPhoto(telegramId) {
  const token = process.env.BOT_TOKEN;
  const base = `https://api.telegram.org/bot${token}`;
  const photos = await (await fetch(`${base}/getUserProfilePhotos?user_id=${telegramId}&limit=1`)).json();
  const photo = photos.result?.photos?.[0]?.at(-1);
  if (!photo) return null; // rasm yo'q (bu xato emas)

  const file = await (await fetch(`${base}/getFile?file_id=${photo.file_id}`)).json();
  if (!file.result?.file_path) return null;

  const res = await fetch(`https://api.telegram.org/file/bot${token}/${file.result.file_path}`);
  if (!res.ok) throw new Error(`Telegram fayl: ${res.status}`);
  return {
    buffer: Buffer.from(await res.arrayBuffer()),
    contentType: res.headers.get('content-type') || 'image/jpeg',
  };
}

async function getProfilePhoto(telegramId) {
  const key = String(telegramId);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.value ? TTL_HAS_PHOTO : TTL_NO_PHOTO)) return hit.value;

  if (inflight.has(key)) return inflight.get(key);

  const job = fetchPhoto(key)
    .then((value) => {
      if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value); // eng eskisini chiqaramiz
      cache.set(key, { at: Date.now(), value });
      return value;
    })
    .catch((err) => {
      console.error('Avatar olishda xato:', err.message);
      return null; // keshlanmaydi
    })
    .finally(() => inflight.delete(key));

  inflight.set(key, job);
  return job;
}

module.exports = { getProfilePhoto };
