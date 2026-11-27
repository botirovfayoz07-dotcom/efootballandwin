// Telegram profil rasmini olish (bot tokeni clientga chiqmaydi)
async function getProfilePhoto(telegramId) {
  const token = process.env.BOT_TOKEN;
  const base = `https://api.telegram.org/bot${token}`;
  try {
    const photos = await (await fetch(`${base}/getUserProfilePhotos?user_id=${telegramId}&limit=1`)).json();
    const photo = photos.result?.photos?.[0]?.at(-1);
    if (!photo) return null;

    const file = await (await fetch(`${base}/getFile?file_id=${photo.file_id}`)).json();
    if (!file.result?.file_path) return null;

    const res = await fetch(`https://api.telegram.org/file/bot${token}/${file.result.file_path}`);
    if (!res.ok) return null;
    return {
      buffer: Buffer.from(await res.arrayBuffer()),
      contentType: res.headers.get('content-type') || 'image/jpeg',
    };
  } catch (err) {
    console.error('Avatar olishda xato:', err.message);
    return null;
  }
}

module.exports = { getProfilePhoto };
