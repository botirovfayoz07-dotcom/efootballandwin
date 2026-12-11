const { Telegraf, Markup } = require('telegraf');
const { extractReferrerTg, attachPendingReferrerIfEligible, applyReferralAndNotify, getReferralReward } = require('./services/referralService');
const User = require('./models/User');
const { withUpsertRetry } = require('./utils/upsertRetry');
const subscriptionService = require('./services/subscriptionService');
const { getStartValues, startBonusPacks } = require('./services/generalSettings');
const ProcessedUpdate = require('./models/ProcessedUpdate');
const Settings = require('./models/Settings');
const crypto = require('crypto');

let bot = null;

function createBot() {
  bot = new Telegraf(process.env.BOT_TOKEN);

  // Takroriy update'larni o'tkazib yuboradi (webhook retry, qayta ishga tushish). Mongo unique indeksi
  // ko'p nusxada (replica) ham to'g'ri ishlaydi.
  bot.use(async (ctx, next) => {
    const id = ctx.update?.update_id;
    if (id === undefined) return next();
    try {
      await ProcessedUpdate.create({ updateId: id });
    } catch (err) {
      if (err.code === 11000) return; // allaqachon qayta ishlangan
      console.error('Update yozilmadi (davom etamiz):', err.message);
    }
    try {
      return await next();
    } catch (err) {
      // Qayta ishlash muvaffaqiyatsiz bo'lsa, Telegram qayta yuborganda update bajarilishi uchun belgini olib tashlaymiz
      await ProcessedUpdate.deleteOne({ updateId: id }).catch(() => {});
      throw err;
    }
  });

  bot.start(async (ctx) => {
    // Taklif havolasi: /start ref_<taklif qilganning telegramId>. Faqat yangi user uchun saqlanadi
    // (pendingReferrerTg); mukofot kanal obunasidan keyin hisoblanadi.
    const referrerTg = extractReferrerTg(ctx.startPayload, ctx.from.id);

    // /start: foydalanuvchini bazada yaratish yoki mavjudini saqlash.
    // Mavjud user uchun $setOnInsert hech narsani o'zgartirmaydi (taklif faqat yangi userga bog'lanadi).
    try {
      const start = await getStartValues();
      const setOnInsert = { telegramId: ctx.from.id, coins: start.startCoins, goldCoins: start.startGoldCoins, bonusPacks: startBonusPacks(start) };
      if (referrerTg) setOnInsert.pendingReferrerTg = referrerTg;
      await withUpsertRetry(() => User.updateOne(
        { telegramId: ctx.from.id },
        {
          $set: { username: ctx.from.username || '', firstName: ctx.from.first_name || '', lastName: ctx.from.last_name || '' },
          $setOnInsert: setOnInsert,
        },
        { upsert: true, setDefaultsOnInsert: true }
      ));
      if (referrerTg) await attachPendingReferrerIfEligible(ctx.from.id, ctx.startPayload);
    } catch (err) {
      console.error('Start: user yaratishda xato:', err.message);
    }

    // Kanal obunasi yo'q bo'lsa, taklif mukofoti mini appda obuna bo'lgach hisoblanadi
    if (await subscriptionService.isSubscribed(ctx.from.id)) {
      await applyReferralAndNotify(ctx.from.id, ctx.telegram).catch((err) =>
        console.error('Referral xatosi:', err.message)
      );
    }

    // Xush kelibsiz xabari: ilovaga kirish (inline) tugmasi + do'stlarga taklif havolasi bitta xabarda.
    // Har qism alohida himoyalangan: biri xato bersa, qolgani baribir yuboriladi.
    let botUsername = ctx.botInfo?.username;
    if (!botUsername) {
      try { botUsername = (await ctx.telegram.getMe()).username; } catch { /* taklif havolasiz davom etamiz */ }
    }
    const reward = await getReferralReward().catch(() => 100);
    const rows = [];
    if (/^https:\/\//.test(process.env.WEBAPP_URL || '')) {
      rows.push([Markup.button.webApp('🏟 Ilovaga kirish', process.env.WEBAPP_URL)]);
    } else {
      console.error("WEBAPP_URL https:// bilan boshlanishi shart — 'Ilovaga kirish' tugmasi qo'shilmadi");
    }

    let text = "⚽ <b>Futbol olamiga xush kelibsiz!</b>\n\nO'z klubingizni yarating, o'yinchilar yig'ing va reytingda ko'tariling.";
    if (botUsername) {
      const inviteLink = `https://t.me/${botUsername}?start=ref_${ctx.from.id}`;
      const shareUrl =
        `https://t.me/share/url?url=${encodeURIComponent(inviteLink)}` +
        `&text=${encodeURIComponent("⚽ Futbol klub mini appiga qo'shil!")}`;
      rows.push([Markup.button.url("📨 Do'stlarga yuborish", shareUrl)]);
      text +=
        `\n\n🎁 <b>Do'stlaringizni taklif qiling!</b>\n` +
        `Har bir taklif qilgan do'stingiz uchun sizga <b>${reward} oltin coin</b> beriladi.\n\n` +
        `🔗 Taklif havolangiz:\n<code>${inviteLink}</code>`;
    }

    try {
      await ctx.reply(text, { parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...Markup.inlineKeyboard(rows) });
    } catch (err) {
      console.error('Start xabari yuborilmadi:', err.message);
      throw err; // dedupe belgisi olib tashlanadi, Telegram qayta yuborsa yana uriniladi
    }
  });

  bot.catch((err, ctx) => {
    console.error(`Bot xatosi (update ${ctx.update.update_id}):`, err);
  });

  require('./services/botPlayerWizard').attach(bot, Markup); // admin: /newplayer (kanal posti orqali)

  // Admin botda to'lov chekini inline tugma orqali tasdiqlash / rad etish
  bot.action(/^pay_(ok|no):([a-f0-9]{24})$/, async (ctx) => {
    const adminIds = (process.env.ADMIN_TG_IDS || '').split(',').map((s) => Number(s.trim())).filter(Boolean);
    const actor = await User.findOne({ telegramId: ctx.from.id }).select('_id role').lean();
    if (!adminIds.includes(ctx.from.id) && actor?.role !== 'admin') {
      return ctx.answerCbQuery("Ruxsat yo'q", { show_alert: true }).catch(() => {});
    }
    const approve = ctx.match[1] === 'ok';
    const requestId = ctx.match[2];
    const coinService = require('./services/coinService');
    try {
      if (approve) {
        await coinService.approvePayment({ actorId: actor?._id, requestId, idempotencyKey: `tg_ok:${requestId}` });
      } else {
        await coinService.rejectPayment({ actorId: actor?._id, requestId, idempotencyKey: `tg_no:${requestId}` });
      }
      const badge = approve ? '✅ Tasdiqlandi' : '❌ Rad etildi';
      await ctx.answerCbQuery(badge).catch(() => {});
      const oldCap = ctx.callbackQuery?.message?.caption || ctx.callbackQuery?.message?.text || '';
      if (ctx.callbackQuery?.message?.caption !== undefined) {
        await ctx.editMessageCaption(`${oldCap}\n\n${badge}`, { parse_mode: 'HTML' }).catch(() => {});
      } else {
        await ctx.editMessageText(`${oldCap}\n\n${badge}`, { parse_mode: 'HTML' }).catch(() => {});
      }
    } catch (err) {
      await ctx.answerCbQuery(err.message || 'Xato', { show_alert: true }).catch(() => {});
    }
  });

  return bot;
}

// Boshqa modullar (masalan, yangilik yuborish) ishlatishi uchun
function getBot() {
  return bot;
}

/* ---------- Ishga tushirish: webhook yoki polling (hech qachon ikkalasi birdaniga emas) ---------- */

// Webhook maxfiy tokeni: faqat Telegram yuborgan so'rovlar qabul qilinadi
function webhookSecret() {
  return process.env.WEBHOOK_SECRET
    || crypto.createHash('sha256').update(`wh:${process.env.BOT_TOKEN}`).digest('hex').slice(0, 48);
}

// Production'da WEBHOOK_URL berilmagan bo'lsa, WEBAPP_URL domenidan foydalanamiz (polling production'da ishlatilmaydi)
function resolveWebhookUrl() {
  if (process.env.WEBHOOK_URL) return process.env.WEBHOOK_URL.replace(/\/+$/, '');
  if (process.env.NODE_ENV === 'production' && process.env.WEBAPP_URL) return process.env.WEBAPP_URL.replace(/\/+$/, '');
  return null;
}

// Polling uchun Mongo "ijara" qulfi: bir vaqtda faqat bitta jarayon getUpdates qiladi (409 Conflict bo'lmaydi)
const LOCK_KEY = 'bot-polling-lock';
const LOCK_TTL_MS = 30000;
const OWNER = `${process.pid}-${crypto.randomBytes(4).toString('hex')}`;

async function acquirePollingLock() {
  const now = Date.now();
  try {
    const doc = await Settings.findOneAndUpdate(
      { key: LOCK_KEY, $or: [{ 'values.until': { $lt: now } }, { 'values.owner': OWNER }] },
      { $set: { key: LOCK_KEY, 'values.owner': OWNER, 'values.until': now + LOCK_TTL_MS } },
      { upsert: true, new: true }
    ).lean();
    return doc?.values?.owner === OWNER;
  } catch (err) {
    if (err.code === 11000) return false; // qulf boshqa jarayonda
    throw err;
  }
}

async function startBot(app, { webhookPath = '/tg-webhook' } = {}) {
  const b = createBot();
  subscriptionService.attachTelegram(b.telegram);
  const webhookUrl = resolveWebhookUrl();

  if (webhookUrl) {
    // Webhook rejimi: polling umuman ishga tushmaydi.
    // WEBHOOK_URL oxirida yo'l (/tg-webhook) allaqachon yozilgan bo'lsa, ikki marta qo'shilmaydi.
    const base = webhookUrl.endsWith(webhookPath) ? webhookUrl.slice(0, -webhookPath.length) : webhookUrl;
    const fullUrl = base + webhookPath;
    const secret = webhookSecret();

    // Telegraf'ning o'z webhookCallback'i `app.use(path, ...)` bilan ulanganda yo'lni (req.url) mos topmay,
    // update'larni jim o'tkazib yuborardi. Shuning uchun marshrut qo'lda: maxfiy sarlavha tekshiriladi,
    // darhol 200 qaytariladi (Telegram qayta yubormasligi uchun), update fonda qayta ishlanadi.
    let received = 0;
    app.post(webhookPath, (req, res) => {
      if (req.get('x-telegram-bot-api-secret-token') !== secret) {
        console.warn("Webhook: maxfiy sarlavha mos kelmadi (so'rov rad etildi)");
        return res.sendStatus(403);
      }
      const update = req.body;
      if (!update || typeof update.update_id !== 'number') return res.sendStatus(400);
      if (++received <= 3) console.log(`Webhook: update keldi (#${update.update_id})`);
      res.sendStatus(200);
      b.handleUpdate(update).catch((err) => console.error('Update xatosi:', err.message));
    });

    app.locals.botReady = true; // webhook marshruti tayyor — endi update'lar qayta ishlanadi

    try { b.botInfo = await b.telegram.getMe(); } catch (err) { console.error('getMe xatosi:', err.message); }

    // Webhook holatini tekshiradi; kerak bo'lsa (boshqa jarayon o'chirgan/almashtirgan) qayta o'rnatadi va xatolarni logga yozadi
    const ensureWebhook = async (force = false) => {
      try {
        const info = await b.telegram.getWebhookInfo();
        if (info.last_error_message) {
          console.error(`Webhook xatosi (Telegram): ${info.last_error_message} · kutilayotgan: ${info.pending_update_count}`);
        }
        if (force || info.url !== fullUrl) {
          await b.telegram.setWebhook(fullUrl, { secret_token: secret });
          console.log(`Webhook o'rnatildi: ${fullUrl}${info.url && info.url !== fullUrl ? ` (oldingi: ${info.url || 'yo\'q'})` : ''}`);
        }
      } catch (err) {
        console.error(`Webhook tekshiruvi/o'rnatishda xato: ${err.message}`);
      }
    };
    // Dastlabki o'rnatish har doim (secret_token yangilanishi uchun), qayta urinish bilan
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        await b.telegram.setWebhook(fullUrl, { secret_token: secret });
        console.log(`Webhook o'rnatildi: ${fullUrl}`);
        break;
      } catch (err) {
        const wait = (err.response?.parameters?.retry_after || attempt * 2) * 1000;
        console.error(`Webhook o'rnatilmadi (${attempt}/5): ${err.message}`);
        if (attempt === 5) console.error("Webhook o'rnatilmadi — bot update olmaydi. WEBHOOK_URL va BOT_TOKEN ni tekshiring.");
        else await new Promise((r) => setTimeout(r, wait));
      }
    }
    await ensureWebhook(false);
    const healTimer = setInterval(() => ensureWebhook(false), 5 * 60 * 1000);
    healTimer.unref();
    return { bot: b, mode: 'webhook', stop: () => clearInterval(healTimer) };
  }

  if (process.env.NODE_ENV === 'production') {
    console.error("Production'da WEBHOOK_URL (yoki WEBAPP_URL) berilmagan: polling ishga tushirilmadi.");
    return { bot: b, mode: 'none', stop: () => {} };
  }

  // Polling (faqat dev): qulfni olgan jarayongina ishlaydi
  let polling = false;
  let timer = null;
  const tick = async () => {
    try {
      const mine = await acquirePollingLock();
      if (mine && !polling) {
        polling = true;
        await b.telegram.deleteWebhook();
        b.launch()
          .then(() => console.log('Bot polling rejimida ishlamoqda'))
          .catch((err) => { polling = false; console.error('Bot ishga tushmadi (BOT_TOKEN ni tekshiring):', err.message); });
      } else if (!mine && polling) {
        polling = false;
        try { b.stop('lock-lost'); } catch { /* ishlamayotgan bo'lishi mumkin */ }
      } else if (!mine) {
        console.warn('Boshqa jarayon allaqachon polling qilmoqda — bu jarayonda polling o‘chiq');
      }
    } catch (err) {
      console.error('Polling qulfi xatosi:', err.message);
    }
  };
  await tick();
  timer = setInterval(tick, LOCK_TTL_MS / 3);
  timer.unref();
  return {
    bot: b,
    mode: 'polling',
    stop: (reason) => {
      clearInterval(timer);
      Settings.updateOne({ key: LOCK_KEY, 'values.owner': OWNER }, { $set: { 'values.until': 0 } }).catch(() => {});
      if (polling) { try { b.stop(reason); } catch { /* allaqachon to'xtagan */ } }
    },
  };
}

module.exports = { createBot, getBot, startBot };
