const Player = require('../models/Player');
const Club = require('../models/Club');
const Country = require('../models/Country');
const ChannelPost = require('../models/ChannelPost');
const User = require('../models/User');
const { PACK_CATEGORIES, CATEGORY_LABEL } = require('../utils/categories');
const { escapeRegex } = require('../utils/escapeRegex');

// Yangi futbolchi faqat KANAL POSTIDAN olinadi. Post tartibi (har biri yangi qatorda):
//   1) reyting
//   2) 26 ta statistika (att.awareness … gk reach, shu tartibda)
//   3) futbolchi ismi
//   4) pozitsiya (masalan: CF, ST, RMF)
//   5) narxi
//   6) maksimal reyting
//   7) klub nomi
//   8) davlat nomi
// Post rasmi (photo) ham shu postdan olinadi.

const STAT_KEYS = [
  'attAwareness', 'ballControl', 'dribbling', 'tightPossession', 'lowPass', 'loftedPass', 'finishing',
  'heading', 'setPieceTaking', 'curl', 'speed', 'acceleration', 'kickingPower', 'jumping',
  'physicalContact', 'balance', 'stamina', 'defAwareness', 'defEngage', 'tackling', 'aggression',
  'gkAwareness', 'gkCatching', 'gkParrying', 'gkReflexes', 'gkReach',
];
const NUMBERS_NEEDED = 1 + STAT_KEYS.length;
const POSITIONS = Player.POSITIONS || [];

const sessions = new Map(); // adminTgId -> { step, data }

function parsePostText(text, positions = POSITIONS) {
  const lines = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
  const numbers = [];
  let i = 0;
  for (; i < lines.length && numbers.length < NUMBERS_NEEDED; i++) {
    if (!/^\d{1,3}$/.test(lines[i])) return { error: `Kutilgan raqam, topildi: "${lines[i]}"` };
    numbers.push(Number(lines[i]));
  }
  if (numbers.length < NUMBERS_NEEDED) {
    return { error: `Postda ${NUMBERS_NEEDED} ta raqam kerak (reyting + 26 statistika), ${numbers.length} ta topildi` };
  }
  const name = lines[i];
  const position = (lines[i + 1] || '').toUpperCase();
  const priceLine = lines[i + 2];
  const maxRatingLine = lines[i + 3];
  const clubLine = lines[i + 4];
  const countryLine = lines[i + 5];
  if (!name) return { error: 'Futbolchi ismi topilmadi (raqamlardan keyin)' };
  if (!positions.includes(position)) return { error: `Pozitsiya noto'g'ri yoki topilmadi: "${lines[i + 1] || ''}"` };
  if (!priceLine) return { error: 'Narx topilmadi (pozitsiyadan keyin)' };
  if (!maxRatingLine) return { error: 'Maksimal reyting topilmadi (narxdan keyin)' };
  if (!clubLine) return { error: 'Klub nomi topilmadi (maksimal reytingdan keyin)' };
  if (!countryLine) return { error: 'Davlat nomi topilmadi (klubdan keyin)' };

  const rating = numbers[0];
  if (rating < 1 || rating > 120) return { error: `Reyting 1–120 oralig'ida bo'lsin, topildi: ${rating}` };
  const stats = {};
  for (let k = 0; k < STAT_KEYS.length; k++) {
    const v = numbers[k + 1];
    if (v > 99) return { error: `Statistika 0–99 oralig'ida bo'lsin: ${STAT_KEYS[k]}=${v}` };
    stats[STAT_KEYS[k]] = v;
  }
  const digits = priceLine.replace(/[^\d.kK]/g, '');
  let price = parseFloat(digits.replace(/[kK]/, ''));
  if (/k/i.test(digits)) price *= 1000;
  if (!Number.isFinite(price) || price < 0) return { error: `Narx noto'g'ri: "${priceLine}"` };

  if (!/^\d{1,3}$/.test(maxRatingLine)) {
    return { error: `Maksimal reyting noto'g'ri: "${maxRatingLine}"` };
  }
  const maxRating = Number(maxRatingLine);
  if (maxRating < 1 || maxRating > 120) {
    return { error: `Maksimal reyting 1–120 oralig'ida bo'lsin, topildi: ${maxRating}` };
  }
  if (maxRating < rating) {
    return { error: `Maksimal reyting (${maxRating}) reytingdan (${rating}) kam bo'lmasligi kerak` };
  }

  const cleanDash = (s) => (s === '-' || s === '—' ? '' : s);
  let additionalPositions = [];
  let height = 178;
  let weakFootAccuracy = 2;
  for (let k = i + 6; k < lines.length; k++) {
    const ln = lines[k];
    if (ln.startsWith('#pos:')) {
      const seen = new Set([position]);
      for (const tok of ln.slice(5).split(',')) {
        const [rawP, rawFam] = tok.trim().split(':');
        const pCode = String(rawP || '').trim().toUpperCase();
        if (!positions.includes(pCode) || seen.has(pCode)) continue;
        seen.add(pCode);
        additionalPositions.push({ position: pCode, familiarity: Number(rawFam) === 1 ? 1 : 2 });
      }
    } else if (ln.startsWith('#meta:')) {
      const hm = ln.match(/h=(\d{3})/);
      const wm = ln.match(/wfa=(\d)/);
      if (hm) height = Math.min(230, Math.max(130, Number(hm[1])));
      if (wm) weakFootAccuracy = Math.min(4, Math.max(1, Number(wm[1])));
    }
  }
  return {
    rating,
    maxRating,
    stats,
    name: name.slice(0, 60),
    position,
    additionalPositions,
    height,
    weakFootAccuracy,
    price: Math.round(price),
    club: cleanDash(clubLine).slice(0, 60),
    country: cleanDash(countryLine).slice(0, 60),
  };
}

// ParsePostText bilan to'liq mos keladigan kanal zaxira posti matnini tuzadi
function formatBackupPostText({ rating, maxRating, stats = {}, name, position, additionalPositions = [], height = 178, weakFootAccuracy = 2, price, club, country, efhubId = '' }) {
  const statLines = STAT_KEYS.map((k) => Math.max(0, Math.min(99, Math.round(Number(stats[k]) || 40))));
  const lines = [
    Math.round(Number(rating) || 75),
    ...statLines,
    String(name || 'Player').trim().slice(0, 60),
    String(position || 'CMF').trim().toUpperCase(),
    Math.max(0, Math.round(Number(price) || 1000)),
    Math.min(120, Math.max(Math.round(Number(rating) || 75), Math.round(Number(maxRating) || Number(rating) || 85))),
    String(club || '').trim() || '-',
    String(country || '').trim() || '-',
  ];
  if (efhubId) lines.push(`#efhub_${efhubId}`);
  if (Array.isArray(additionalPositions) && additionalPositions.length) {
    lines.push(`#pos:${additionalPositions.map((a) => `${a.position}:${a.familiarity === 1 ? 1 : 2}`).join(',')}`);
  }
  lines.push(`#meta:h=${Math.round(Number(height) || 178)},wfa=${Math.round(Number(weakFootAccuracy) || 2)}`);
  return lines.join('\n');
}

/**
 * Kanaldan kelgan klub va davlatni bazaga moslaydi:
 *  - Klub ro'yxatda bo'lmasa avtomatik yaratadi.
 *  - Davlat faqat bazadagi davlatlar bilan bir xil bo'lsa qo'yiladi, aks holda '' (tanlanmagan).
 */
async function resolveClubAndCountry(rawClub, rawCountry) {
  const clubInput = String(rawClub || '').trim().slice(0, 60);
  const countryInput = String(rawCountry || '').trim().slice(0, 60);

  let resolvedClub = '';
  if (clubInput) {
    const existingClub = await Club.findOne({ name: new RegExp(`^${escapeRegex(clubInput)}$`, 'i') }).lean();
    if (existingClub) {
      resolvedClub = existingClub.name;
    } else {
      try {
        const created = await Club.create({ name: clubInput });
        resolvedClub = created.name;
      } catch (err) {
        if (err && err.code === 11000) {
          const dup = await Club.findOne({ name: new RegExp(`^${escapeRegex(clubInput)}$`, 'i') }).lean();
          resolvedClub = dup ? dup.name : clubInput;
        } else {
          throw err;
        }
      }
    }
  }

  let resolvedCountry = '';
  if (countryInput) {
    const existingCountry = await Country.findOne({ name: new RegExp(`^${escapeRegex(countryInput)}$`, 'i') }).lean();
    if (existingCountry) {
      resolvedCountry = existingCountry.name;
    }
  }

  return { club: resolvedClub, country: resolvedCountry };
}

// t.me/c/<id>/<msg> (xususiy kanal) yoki t.me/<username>/<msg> (ommaviy kanal)
function parsePostUrl(url) {
  const priv = url.match(/t\.me\/c\/(\d+)\/(\d+)/);
  if (priv) return { chatId: Number(`-100${priv[1]}`), messageId: Number(priv[2]) };
  const pub = url.match(/t\.me\/([A-Za-z0-9_]{4,})\/(\d+)/);
  if (pub) return { chatUsername: pub[1], messageId: Number(pub[2]) };
  return null;
}

async function isAdmin(tgId) {
  const ids = (process.env.ADMIN_TG_IDS || '').split(',').map((s) => s.trim()).filter(Boolean).map(Number);
  if (ids.includes(tgId)) return true;
  const u = await User.findOne({ telegramId: tgId }).select('role').lean();
  return u?.role === 'admin';
}

function categoryKeyboard(Markup) {
  return Markup.inlineKeyboard(
    PACK_CATEGORIES.map((c) => [Markup.button.callback(CATEGORY_LABEL[c] || c, `pl_cat:${c}`)])
  );
}

function attach(bot, Markup) {
  // Kanal postlarini (matn + rasm) saqlaymiz. Bot kanalda admin bo'lishi shart.
  bot.on('channel_post', async (ctx) => {
    const post = ctx.channelPost;
    const text = post?.text || post?.caption;
    if (!text) return;
    const photos = post.photo || [];
    const photoFileId = photos.length ? photos[photos.length - 1].file_id : '';
    const efMatch = String(text).match(/#efhub_(\d+)/);
    const update = { chatUsername: post.chat.username || '', text, photoFileId };
    if (efMatch) update.efhubId = efMatch[1];
    await ChannelPost.updateOne(
      { chatId: post.chat.id, messageId: post.message_id },
      { $set: update },
      { upsert: true }
    ).catch((err) => console.error('Kanal posti saqlanmadi:', err.message));
  });

  bot.command('newplayer', async (ctx) => {
    if (ctx.chat.type !== 'private') return;
    if (!(await isAdmin(ctx.from.id))) return;
    sessions.set(ctx.from.id, { step: 'url', data: {} });
    await ctx.reply(
      "🆕 Yangi futbolchi.\nKanal posti (t.me/...) yoki efhub.com/players/... havolasini yuboring.\nBekor qilish: /cancel"
    );
  });

  bot.command('cancel', async (ctx) => {
    sessions.delete(ctx.from.id);
    await ctx.reply('Bekor qilindi.');
  });

  bot.on('text', async (ctx, next) => {
    const s = sessions.get(ctx.from.id);
    if (!s || ctx.chat.type !== 'private') return next();
    const text = ctx.message.text.trim();

    if (s.step === 'url') {
      const efhubImporter = require('./efhubImporter');
      if (efhubImporter.parseEfhubUrl(text)) {
        try {
          const imported = await efhubImporter.importFromEfhub(text);
          Object.assign(s.data, imported.parsed, {
            club: imported.club,
            country: imported.country,
            photoUrl: imported.photoUrl,
          });
          s.step = 'category';
          const srcNote = imported.importSource === 'channel_fallback'
            ? ' (efhub ishlamadi — kanal zaxirasidan olindi)'
            : (imported.backedUpToChannel ? ' (kanalga zaxiralandi)' : '');
          return ctx.reply(
            `✅ ${imported.parsed.name} (${imported.parsed.position}), reyting ${imported.parsed.rating}/${imported.parsed.maxRating}, narx ${imported.parsed.price}, klub: ${imported.club || '—'}, davlat: ${imported.country || 'tanlanmadi'}${srcNote}.\nKategoriyani tanlang:`,
            categoryKeyboard(Markup)
          );
        } catch (err) {
          return ctx.reply(`❌ ${err.message}`);
        }
      }
      const ref = parsePostUrl(text);
      if (!ref) return ctx.reply("Havola noto'g'ri. Kanal posti (t.me/...) yoki efhub.com/players/... havolasini yuboring.");
      const post = await ChannelPost.findOne(
        ref.chatId ? { chatId: ref.chatId, messageId: ref.messageId } : { chatUsername: ref.chatUsername, messageId: ref.messageId }
      ).lean();
      if (!post) {
        return ctx.reply("Bu post topilmadi. Bot kanalda admin bo'lishi va post bot ulangandan keyin yuborilgan bo'lishi kerak.");
      }
      if (!post.photoFileId) return ctx.reply("Postda rasm yo'q. Rasmli post yuboring.");
      const parsed = parsePostText(post.text);
      if (parsed.error) return ctx.reply(`Postni o'qib bo'lmadi: ${parsed.error}`);
      const { club, country } = await resolveClubAndCountry(parsed.club, parsed.country);
      Object.assign(s.data, parsed, { club, country, photoUrl: `tg:${post.photoFileId}` });
      s.step = 'category';
      return ctx.reply(
        `✅ ${parsed.name} (${parsed.position}), reyting ${parsed.rating}/${parsed.maxRating}, narx ${parsed.price}, klub: ${club || '—'}, davlat: ${country || 'tanlanmadi'}.\nKategoriyani tanlang:`,
        categoryKeyboard(Markup)
      );
    }

    return next();
  });

  bot.action(/^pl_cat:(\w+)$/, async (ctx) => {
    const s = sessions.get(ctx.from.id);
    if (!s || s.step !== 'category') return ctx.answerCbQuery().catch(() => {});
    s.data.category = ctx.match[1];
    await ctx.answerCbQuery().catch(() => {});
    try {
      const last = await Player.findOne().sort({ code: -1 }).select('code').lean();
      const { efhubId = '', name, rating, maxRating, price, position, additionalPositions = [], height = 178, weakFootAccuracy = 2, club, country, category, stats, photoUrl } = s.data;
      const p = await Player.create({
        code: (last?.code || 0) + 1,
        efhubId,
        name, rating, maxRating: maxRating ?? null, height, weakFootAccuracy, additionalPositions, price, position, club, country, category, stats, photoUrl,
      });
      sessions.delete(ctx.from.id);
      await ctx.reply(`✅ Futbolchi saqlandi: #${p.code} ${p.name} (${p.position}, ${p.rating}).`);
    } catch (err) {
      console.error('Futbolchi yaratishda xato:', err.message);
      await ctx.reply(`Saqlashda xato: ${err.message}`);
    }
  });
}

module.exports = { attach, parsePostText, parsePostUrl, resolveClubAndCountry, formatBackupPostText, STAT_KEYS };
