const Player = require('../models/Player');
const ChannelPost = require('../models/ChannelPost');
const Settings = require('../models/Settings');
const { AppError } = require('../errors');
const { parsePostText, resolveClubAndCountry, formatBackupPostText, STAT_KEYS } = require('./botPlayerWizard');
const efhubEngine = require('../utils/efhubEngine');
const { applyCardOverlay } = require('../utils/cardTextOverlay');

const EFHUB_URL_RE = /^https?:\/\/(?:www\.)?efhub\.com\/(?:[a-zA-Z-]{2,8}\/)?players\/(\d+)(?:[/?#].*)?$/i;

const EFHUB_STAT_MAP = {
  offensiveAwareness: 'attAwareness',
  ballControl: 'ballControl',
  dribbling: 'dribbling',
  tightPossession: 'tightPossession',
  lowPass: 'lowPass',
  loftedPass: 'loftedPass',
  finishing: 'finishing',
  heading: 'heading',
  setPieceTaking: 'setPieceTaking',
  curl: 'curl',
  speed: 'speed',
  acceleration: 'acceleration',
  kickingPower: 'kickingPower',
  jump: 'jumping',
  physicalContact: 'physicalContact',
  balance: 'balance',
  stamina: 'stamina',
  defensiveAwareness: 'defAwareness',
  defensiveEngagement: 'defEngage',
  ballWinning: 'tackling',
  aggression: 'aggression',
  gkAwareness: 'gkAwareness',
  gkCatching: 'gkCatching',
  gkClearing: 'gkParrying',
  gkReflexes: 'gkReflexes',
  gkReach: 'gkReach',
};

function parseEfhubUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  const m = EFHUB_URL_RE.exec(s);
  if (!m) return null;
  return { efhubId: m[1], url: `https://efhub.com/players/${m[1]}` };
}

function extractBalancedValue(text, marker, openCh = '{', closeCh = '}', startFrom = 0) {
  const idx = text.indexOf(marker, startFrom);
  if (idx < 0) return null;
  const open = text.indexOf(openCh, idx + marker.length);
  if (open < 0) return null;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      if (inStr) escaped = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === openCh) depth += 1;
    else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(open, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function extractBalancedJson(text, marker, startFrom = 0) {
  return extractBalancedValue(text, marker, '{', '}', startFrom);
}

function extractBalancedArray(text, marker, startFrom = 0) {
  return extractBalancedValue(text, marker, '[', ']', startFrom);
}

function decodeNextFlightText(html) {
  const parts = [];
  const re = /self\.__next_f\.push\(\[\d+,"((?:[^"\\]|\\.)*)"\]\)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    try {
      parts.push(JSON.parse(`"${m[1]}"`));
    } catch {
      parts.push(m[1].replace(/\\"/g, '"'));
    }
  }
  if (parts.length) return parts.join('\n');
  return String(html || '').replace(/\\"/g, '"');
}

function parseEfhubHtml(html, efhubId = '') {
  const decoded = decodeNextFlightText(String(html || ''));
  const baseStatsObj = extractBalancedJson(decoded, '"baseStats":');

  let playerObj = null;
  let searchPos = 0;
  while (searchPos >= 0) {
    const idx = decoded.indexOf('"player":', searchPos);
    if (idx < 0) break;
    const cand = extractBalancedJson(decoded, '"player":', idx);
    if (cand && cand.name && (cand.overallRating || cand.position)) {
      if (!efhubId || String(cand.id || cand.playerId || '') === String(efhubId)) {
        playerObj = cand;
        break;
      }
      if (!playerObj) playerObj = cand;
    }
    searchPos = idx + 9;
  }

  if (!playerObj || !playerObj.name) {
    throw new Error("eFHUB sahifasidan o'yinchi ma'lumotlari topilmadi");
  }

  const rawStats = (baseStatsObj && typeof baseStatsObj === 'object')
    ? baseStatsObj
    : (playerObj.stats && typeof playerObj.stats === 'object' ? playerObj.stats : null);
  if (!rawStats) {
    throw new Error("eFHUB sahifasidan statistika topilmadi");
  }

  const rating = Math.min(120, Math.max(1, Math.round(Number(playerObj.overallRating) || 75)));
  const levelCap = Number(playerObj.levelCap) || 1;
  const height = Math.min(230, Math.max(130, Math.round(Number(playerObj.height) || 178)));
  const weakFootAccuracy = Math.min(4, Math.max(1, Math.round(Number(playerObj.weakFootAccuracy) || 2)));

  const stats = {};
  for (const [efKey, ourKey] of Object.entries(EFHUB_STAT_MAP)) {
    const rawVal = Number(rawStats[efKey]);
    stats[ourKey] = Number.isFinite(rawVal) ? Math.min(99, Math.max(0, Math.round(rawVal))) : Math.min(99, rating);
  }
  for (const k of STAT_KEYS) {
    if (!Number.isFinite(stats[k])) stats[k] = Math.min(99, rating);
  }

  const positions = Player.POSITIONS || ['CF', 'SS', 'LWF', 'RWF', 'AMF', 'LMF', 'RMF', 'CMF', 'DMF', 'LB', 'RB', 'CB', 'GK'];
  const rawPos = String(playerObj.position || 'CMF').trim().toUpperCase();
  const position = positions.includes(rawPos) ? rawPos : 'CMF';

  const rawAdd = Array.isArray(playerObj.additionalPositions)
    ? playerObj.additionalPositions
    : (extractBalancedArray(decoded, '"additionalPositions":') || []);
  const seenAdd = new Set([position]);
  const additionalPositions = [];
  if (Array.isArray(rawAdd)) {
    for (const item of rawAdd) {
      const pCode = String(item?.position || item || '').trim().toUpperCase();
      if (!positions.includes(pCode) || seenAdd.has(pCode)) continue;
      seenAdd.add(pCode);
      additionalPositions.push({
        position: pCode,
        familiarity: Number(item?.familiarity) === 1 ? 1 : 2,
      });
    }
  }

  const computedMax = efhubEngine.computeMaxOverall({
    baseStats: stats,
    position,
    height,
    weakFootAccuracy,
    levelCap,
  });
  const maxRating = Math.min(120, Math.max(rating, computedMax));

  const gp = Number(playerObj.gpValue) || 0;
  const price = gp > 0 ? gp : (rating >= 90 ? 50000 : rating >= 85 ? 25000 : rating >= 80 ? 10000 : 3000);

  let imageUrl = String(playerObj.imageUrl || '').trim();
  if (!imageUrl) {
    const og = String(html).match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    if (og) imageUrl = og[1];
  }
  if (!imageUrl && efhubId) {
    imageUrl = `https://efimg.com/efootballhub22/images/player_cards/${efhubId}_l.png`;
  }

  const rawTeam = String(playerObj.team || '').trim();
  const clubName = /^free agent$/i.test(rawTeam) ? '' : rawTeam.slice(0, 60);
  const countryName = String(playerObj.nationality || '').trim().slice(0, 60);

  return {
    efhubId: String(playerObj.id || playerObj.playerId || efhubId || ''),
    name: String(playerObj.name).trim().slice(0, 60),
    position,
    additionalPositions,
    height,
    weakFootAccuracy,
    rating,
    maxRating,
    price,
    stats,
    club: clubName,
    country: countryName,
    imageUrl,
  };
}

async function resolveBackupChannelId() {
  const configured = (process.env.PLAYER_BACKUP_CHANNEL || process.env.TG_PHOTO_CHANNEL || '').trim();
  if (configured) return configured;
  const recent = await ChannelPost.findOne({ chatId: { $lt: 0 } }).sort({ createdAt: -1 }).select('chatId').lean();
  return recent ? String(recent.chatId) : '';
}

async function downloadImage(url) {
  if (!url) return null;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FutbolMiniApp/1.0)' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Rasm yuklanmadi (${res.status})`);
  const ct = (res.headers.get('content-type') || 'image/png').split(';')[0].trim();
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > 4 * 1024 * 1024) {
    throw new Error("Rasm hajmi noto'g'ri");
  }
  return { buffer: buf, contentType: /^image\//.test(ct) ? ct : 'image/png' };
}

async function sendBackupToChannel({ postText, img, efhubId }) {
  const chatIdRaw = await resolveBackupChannelId();
  const token = (process.env.BOT_TOKEN || '').trim();
  if (chatIdRaw && token && img?.buffer) {
    try {
      const form = new FormData();
      form.append('chat_id', chatIdRaw);
      form.append('disable_notification', 'true');
      const ext = (img.contentType.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '') || 'png';
      form.append('photo', new Blob([img.buffer], { type: img.contentType }), `efhub_${efhubId}.${ext}`);
      form.append('caption', postText.slice(0, 1024));

      const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(12000),
      });
      const json = await res.json().catch(() => ({}));
      if (json.ok && json.result) {
        const sizes = json.result.photo || [];
        const fileId = sizes[sizes.length - 1]?.file_id || '';
        const chatId = Number(json.result.chat?.id || chatIdRaw) || 0;
        const messageId = Number(json.result.message_id);
        if (fileId && chatId && messageId) {
          await ChannelPost.updateOne(
            { chatId, messageId },
            {
              $set: {
                chatUsername: json.result.chat?.username || '',
                text: postText,
                photoFileId: fileId,
                efhubId: String(efhubId),
                hasOverlay: true,
              },
            },
            { upsert: true }
          );
          return { photoUrl: `tg:${fileId}`, backedUpToChannel: true };
        }
      } else {
        console.error('eFHUB kanalga zaxira yuborilmadi:', json.description || res.status);
      }
    } catch (err) {
      console.error('eFHUB kanal zaxira xatosi:', err.message);
    }
  }

  // Agar kanal sozlanmagan yoki vaqtincha yuborilmasa ham, bazada zaxira nusxa qoladi
  const dataUrl = img?.buffer ? `data:${img.contentType};base64,${img.buffer.toString('base64')}` : '';
  if (efhubId) {
    await ChannelPost.updateOne(
      { chatId: 0, messageId: Number(efhubId) || Date.now() },
      {
        $set: {
          text: postText,
          photoFileId: '',
          fallbackPhotoUrl: dataUrl,
          efhubId: String(efhubId),
          hasOverlay: true,
        },
      },
      { upsert: true }
    ).catch(() => {});
  }
  return { photoUrl: dataUrl, backedUpToChannel: false };
}

async function findChannelBackup(efhubId) {
  return ChannelPost.findOne({
    $or: [
      { efhubId: String(efhubId) },
      { text: new RegExp(`#efhub_${efhubId}\\b`) },
    ],
  })
    .sort({ createdAt: -1 })
    .lean();
}

async function importFromChannelFallback(efhubId) {
  const backup = await findChannelBackup(efhubId);
  if (!backup || !backup.text) return null;
  const parsed = parsePostText(backup.text);
  if (parsed.error) return null;
  const photoUrl = backup.photoFileId ? `tg:${backup.photoFileId}` : backup.fallbackPhotoUrl;
  if (!photoUrl) return null;
  const { club, country } = await resolveClubAndCountry(parsed.club, parsed.country);
  return {
    parsed,
    club,
    country,
    photoUrl,
    importSource: 'channel_fallback',
    backedUpToChannel: !!backup.photoFileId,
  };
}

async function importFromEfhub(rawUrl) {
  const ref = parseEfhubUrl(rawUrl);
  if (!ref) throw new AppError(400, "eFHUB havolasi noto'g'ri. Masalan: https://efhub.com/players/17592723049908");

  try {
    const res = await fetch(ref.url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`eFHUB javobi: ${res.status}`);
    const html = await res.text();
    const parsed = parseEfhubHtml(html, ref.efhubId);
    const { club, country } = await resolveClubAndCountry(parsed.club, parsed.country);

    const existingBackup = await findChannelBackup(ref.efhubId);
    if (existingBackup?.photoFileId && existingBackup?.hasOverlay) {
      return {
        parsed,
        club,
        country,
        photoUrl: `tg:${existingBackup.photoFileId}`,
        importSource: 'efhub',
        backedUpToChannel: true,
      };
    }

    const img = await downloadImage(parsed.imageUrl).catch(() => null);
    if (!img) throw new Error("O'yinchi rasmini yuklab bo'lmadi");

    // Rasmda ismi, pozitsiyasi va reytingi ko'rinishi uchun PNG ustiga chizib qo'yamiz
    const overlaid = applyCardOverlay(img.buffer, {
      rating: parsed.rating,
      position: parsed.position,
      name: parsed.name,
    });
    if (overlaid && overlaid !== img.buffer) {
      img.buffer = overlaid;
      img.contentType = 'image/png';
    }

    const postText = formatBackupPostText({
      rating: parsed.rating,
      maxRating: parsed.maxRating,
      stats: parsed.stats,
      name: parsed.name,
      position: parsed.position,
      additionalPositions: parsed.additionalPositions,
      height: parsed.height,
      weakFootAccuracy: parsed.weakFootAccuracy,
      price: parsed.price,
      club,
      country,
      efhubId: ref.efhubId,
    });
    const backupRes = await sendBackupToChannel({ postText, img, efhubId: ref.efhubId });
    return {
      parsed,
      club,
      country,
      photoUrl: backupRes.photoUrl,
      importSource: 'efhub',
      backedUpToChannel: backupRes.backedUpToChannel,
    };
  } catch (err) {
    console.warn(`eFHUB yuklanmadi (${ref.efhubId}): ${err.message} — kanal zaxirasidan tekshirilmoqda`);
    const fallback = await importFromChannelFallback(ref.efhubId);
    if (fallback) return fallback;
    throw new AppError(502, `efhub.com dan ma'lumot olinmadi va kanalda bu o'yinchi uchun zaxira post topilmadi (${err.message})`);
  }
}

async function fetchFreshFromEfhub(rawUrlOrId) {
  const str = String(rawUrlOrId || '').trim();
  const ref = /^\d+$/.test(str)
    ? { efhubId: str, url: `https://efhub.com/players/${str}` }
    : parseEfhubUrl(str);
  if (!ref) throw new AppError(400, "eFHUB havolasi yoki ID noto'g'ri");

  try {
    const res = await fetch(ref.url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`eFHUB javobi: ${res.status}`);
    const html = await res.text();
    const parsed = parseEfhubHtml(html, ref.efhubId);
    const { club, country } = await resolveClubAndCountry(parsed.club, parsed.country);
    return { parsed, club, country, efhubId: ref.efhubId, source: 'efhub' };
  } catch (err) {
    const fallback = await importFromChannelFallback(ref.efhubId);
    if (fallback) {
      return {
        parsed: fallback.parsed,
        club: fallback.club,
        country: fallback.country,
        efhubId: ref.efhubId,
        source: 'channel_fallback',
      };
    }
    throw err;
  }
}

function escapeNameRegex(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractEfhubIdFromPost(post) {
  if (!post) return '';
  if (post.efhubId) return String(post.efhubId).trim();
  const m = String(post.text || '').match(/#efhub_(\d+)/);
  return m ? m[1] : '';
}

async function resyncExistingPlayers({ playerIds = null, onlyMissing = false } = {}) {
  const filter = Array.isArray(playerIds) && playerIds.length
    ? { _id: { $in: playerIds } }
    : {};
  const players = await Player.find(filter).sort({ code: 1 }).lean();
  const posts = await ChannelPost.find().select('chatId messageId photoFileId fallbackPhotoUrl efhubId text').lean();

  const byFileId = new Map();
  const byFallbackUrl = new Map();
  const byEfhubPost = new Map();
  for (const post of posts) {
    if (post.photoFileId) byFileId.set(post.photoFileId, post);
    if (post.fallbackPhotoUrl) byFallbackUrl.set(post.fallbackPhotoUrl, post);
    const eid = extractEfhubIdFromPost(post);
    if (eid && !byEfhubPost.has(eid)) byEfhubPost.set(eid, post);
  }

  let efhubUpdated = 0;
  let channelUpdated = 0;
  let skipped = 0;
  let failed = 0;
  const errors = [];

  async function processOne(p) {
    if (onlyMissing && p.efhubId && efhubEngine.hasFullStats(p.stats) && Array.isArray(p.additionalPositions)) {
      skipped += 1;
      return;
    }

    const photo = String(p.photoUrl || '');
    let post = null;
    if (photo.startsWith('tg:')) post = byFileId.get(photo.slice(3)) || null;
    else if (photo.startsWith('data:')) post = byFallbackUrl.get(photo) || null;

    let efhubId = String(p.efhubId || '').trim() || extractEfhubIdFromPost(post);
    if (!efhubId && p.name) {
      const nameRe = new RegExp(`^\\s*${escapeNameRegex(p.name)}\\s*$`, 'im');
      const matches = posts.filter((cp) => extractEfhubIdFromPost(cp) && nameRe.test(cp.text || ''));
      if (matches.length === 1) {
        post = matches[0];
        efhubId = extractEfhubIdFromPost(post);
      }
    }
    if (!post && efhubId) post = byEfhubPost.get(efhubId) || null;

    if (efhubId) {
      try {
        const fresh = await fetchFreshFromEfhub(efhubId);
        const { parsed, club, country } = fresh;
        const nextMax = Math.max(Number(p.rating) || 1, Number(parsed.maxRating) || Number(p.maxRating) || 1);
        const setFields = {
          efhubId,
          stats: parsed.stats,
          additionalPositions: Array.isArray(parsed.additionalPositions) ? parsed.additionalPositions : [],
          height: parsed.height || p.height || 178,
          weakFootAccuracy: parsed.weakFootAccuracy || p.weakFootAccuracy || 2,
          maxRating: Math.min(120, nextMax),
        };
        if (!p.club && club) setFields.club = club;
        if (!p.country && country) setFields.country = country;
        await Player.updateOne({ _id: p._id }, { $set: setFields });
        efhubUpdated += 1;
        return;
      } catch (err) {
        // Agar eFHUB vaqtincha ishlamasa ham post matnidan sinxronlab ko'ramiz
        if (!post?.text) {
          failed += 1;
          errors.push(`#${p.code} ${p.name}: ${err.message}`);
          return;
        }
      }
    }

    if (post?.text) {
      const parsed = parsePostText(post.text);
      if (!parsed.error) {
        const nextMax = Math.max(Number(p.rating) || 1, Number(parsed.maxRating) || Number(p.maxRating) || 1);
        const setFields = {
          stats: parsed.stats,
          additionalPositions: Array.isArray(parsed.additionalPositions) ? parsed.additionalPositions : [],
          height: parsed.height || p.height || 178,
          weakFootAccuracy: parsed.weakFootAccuracy || p.weakFootAccuracy || 2,
          maxRating: Math.min(120, nextMax),
        };
        if (efhubId) setFields.efhubId = efhubId;
        await Player.updateOne({ _id: p._id }, { $set: setFields });
        channelUpdated += 1;
        return;
      }
    }

    skipped += 1;
  }

  // eFHUB ga birdaniga ko'p so'rov tushmasligi uchun 3 tadan guruhlab chaqiramiz
  const BATCH = 3;
  for (let i = 0; i < players.length; i += BATCH) {
    await Promise.all(players.slice(i, i + BATCH).map(processOne));
  }

  return {
    total: players.length,
    efhubUpdated,
    channelUpdated,
    skipped,
    failed,
    errors: errors.slice(0, 10),
  };
}

const RESYNC_SETTING_KEY = 'players_efhub_resync_v1';

async function runOneTimeStartupResync() {
  const existing = await Settings.findOne({ key: RESYNC_SETTING_KEY }).lean();
  if (existing?.values?.done) return null;
  const summary = await resyncExistingPlayers();
  await Settings.updateOne(
    { key: RESYNC_SETTING_KEY },
    { $set: { values: { done: true, doneAt: new Date().toISOString(), summary } } },
    { upsert: true }
  );
  console.log('Eski o‘yinchilar pozitsiyasi qayta sinxronlandi:', summary);
  return summary;
}

module.exports = {
  parseEfhubUrl,
  extractBalancedJson,
  decodeNextFlightText,
  parseEfhubHtml,
  importFromEfhub,
  importFromChannelFallback,
  fetchFreshFromEfhub,
  resyncExistingPlayers,
  runOneTimeStartupResync,
};
