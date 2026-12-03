const Player = require('../models/Player');
const ChannelPost = require('../models/ChannelPost');
const User = require('../models/User');
const { PACK_CATEGORIES, CATEGORY_LABEL } = require('../utils/categories');

// Admin botda /newplayer yozadi -> bot kanal post URL'ini so'raydi.
// Kanal posti tartibi: reyting, 26 ta statistika, futbolchi ismi, narxi (har biri yangi qatorda).
// Bot shu postni bazadan topib, o'yinchini yaratadi. Pozitsiya, davlat, klub, kategoriya admin tomonidan tanlanadi.

// Post tartibidagi statistika nomlari -> model kalitlari (eFootball nomlari)
const STAT_KEYS = [
  'attAwareness', 'ballControl', 'dribbling', 'tightPossession', 'lowPass', 'loftedPass', 'finishing',
  'heading', 'setPieceTaking', 'curl', 'speed', 'acceleration', 'kickingPower', 'jumping',
  'physicalContact', 'balance', 'stamina', 'defAwareness', 'defEngage', 'tackling', 'aggression',
  'gkAwareness', 'gkCatching', 'gkParrying', 'gkReflexes', 'gkReach',
];
const NUMBERS_NEEDED = 1 + STAT_KEYS.length; // reyting + statistikalar

const sessions = new Map(); // adminTgId -> { step, data }

function parsePostText(text) {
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
  const priceLine = lines[i + 1];
  if (!name) return { error: "Futbolchi ismi topilmadi (raqamlardan keyin)" };
  if (!priceLine) return { error: "Narx topilmadi (ismdan keyin)" };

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

  return { rating, stats, name: name.slice(0, 60), price: Math.round(price) };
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

function positionKeyboard(Markup) {
  const rows = [];
  for (let i = 0; i < Player.POSITIONS.length; i += 4) {
    rows.push(Player.POSITIONS.slice(i, i + 4).map((p) => Markup.button.callback(p, `pl_pos:${p}`)));
  }
  return Markup.inlineKeyboard(rows);
}

function categoryKeyboard(Markup) {
  return Markup.inlineKeyboard(
    PACK_CATEGORIES.map((c) => [Markup.button.callback(CATEGORY_LABEL[c] || c, `pl_cat:${c}`)])
  );
}

function attach(bot, Markup) {
  // Kanal postlarini saqlaymiz (bot kanalda admin bo'lishi shart)
  bot.on('channel_post', async (ctx) => {
    const post = ctx.channelPost;
    const text = post?.text || post?.caption;
    if (!text) return;
    await ChannelPost.updateOne(
      { chatId: post.chat.id, messageId: post.message_id },
      { $set: { chatUsername: post.chat.username || '', text } },
      { upsert: true }
    ).catch((err) => console.error('Kanal posti saqlanmadi:', err.message));
  });

  bot.command('newplayer', async (ctx) => {
    if (ctx.chat.type !== 'private') return;
    if (!(await isAdmin(ctx.from.id))) return;
    sessions.set(ctx.from.id, { step: 'url', data: {} });
    await ctx.reply(
      "🆕 Yangi futbolchi.\nKanal postining havolasini yuboring (post ichida: reyting, 26 statistika, ism, narx — har biri yangi qatorda).\nBekor qilish: /cancel"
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
      const ref = parsePostUrl(text);
      if (!ref) return ctx.reply("Havola noto'g'ri. Masalan: https://t.me/c/1234567890/42");
      const post = await ChannelPost.findOne(
        ref.chatId ? { chatId: ref.chatId, messageId: ref.messageId } : { chatUsername: ref.chatUsername, messageId: ref.messageId }
      ).lean();
      if (!post) {
        return ctx.reply("Bu post topilmadi. Bot kanalda admin bo'lishi va post bot ulangandan keyin yuborilgan bo'lishi kerak.");
      }
      const parsed = parsePostText(post.text);
      if (parsed.error) return ctx.reply(`Postni o'qib bo'lmadi: ${parsed.error}`);
      Object.assign(s.data, parsed);
      s.step = 'position';
      return ctx.reply(`✅ ${parsed.name} — reyting ${parsed.rating}, narx ${parsed.price}.\nPozitsiyani tanlang:`, positionKeyboard(Markup));
    }

    if (s.step === 'country') {
      s.data.country = text.slice(0, 60);
      s.step = 'club';
      return ctx.reply('Klubni yozing:');
    }

    if (s.step === 'club') {
      s.data.club = text.slice(0, 60);
      s.step = 'category';
      return ctx.reply('Kategoriyani tanlang:', categoryKeyboard(Markup));
    }

    return next();
  });

  bot.action(/^pl_pos:(\w+)$/, async (ctx) => {
    const s = sessions.get(ctx.from.id);
    if (!s || s.step !== 'position') return ctx.answerCbQuery().catch(() => {});
    s.data.position = ctx.match[1];
    s.step = 'country';
    await ctx.answerCbQuery().catch(() => {});
    await ctx.reply(`Pozitsiya: ${s.data.position}. Davlatni yozing:`);
  });

  bot.action(/^pl_cat:(\w+)$/, async (ctx) => {
    const s = sessions.get(ctx.from.id);
    if (!s || s.step !== 'category') return ctx.answerCbQuery().catch(() => {});
    s.data.category = ctx.match[1];
    await ctx.answerCbQuery().catch(() => {});
    try {
      const last = await Player.findOne().sort({ code: -1 }).select('code').lean();
      const { name, rating, price, position, club, country, category, stats } = s.data;
      const p = await Player.create({
        code: (last?.code || 0) + 1,
        name, rating, price, position, club, country, category, stats,
      });
      sessions.delete(ctx.from.id);
      await ctx.reply(`✅ Futbolchi saqlandi: #${p.code} ${p.name} (${p.position}, ${p.rating}).`);
    } catch (err) {
      console.error('Futbolchi yaratishda xato:', err.message);
      await ctx.reply(`Saqlashda xato: ${err.message}`);
    }
  });
}

module.exports = { attach, parsePostText, parsePostUrl, STAT_KEYS };
