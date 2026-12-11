require('./checkDeps'); // paketlar o'rnatilmagan bo'lsa tushunarli xabar bilan to'xtaydi
require('dotenv').config();
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const { startBot } = require('./bot');
const apiRouter = require('./routes');
const { initRealtime } = require('./realtime');
const { errorHandler } = require('./middleware/errorHandler');

const PORT = process.env.PORT || 3000;
const WEBHOOK_PATH = '/tg-webhook';

const app = express();
// Javoblarni siqish (JSON va matnlar 5–10 barobar kichrayadi). 'npm install' dan keyin ishlaydi.
try {
  app.use(require('compression')());
} catch (e) {
  console.warn("compression o'rnatilmagan — 'npm install' qiling");
}
app.set('trust proxy', 1); // Railway proksi orqasida haqiqiy IP uchun
app.use(require('helmet')({
  contentSecurityPolicy: false, // inline skriptlar va Telegram/CDN skriptlari uchun
  frameguard: false, // Telegram Web ilovani iframe ichida ochadi
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
// So'rov chegarasi: tasdiqlangan foydalanuvchi bo'yicha (bir IP ortida ko'p user bo'lishi mumkin), aks holda IP bo'yicha
const { verifyInitData } = require('./utils/telegramAuth');
app.use('/api', (req, res, next) => {
  // Imzo bir marta tekshiriladi; requireAuth shu natijadan qayta foydalanadi
  req.tgUser = verifyInitData(req.get('x-init-data'), process.env.BOT_TOKEN);
  req.tgId = req.tgUser?.id || null;
  next();
});
app.use('/api', require('express-rate-limit')({
  windowMs: 60 * 1000,
  limit: (req) => (req.tgId ? 300 : 60),
  keyGenerator: (req) => (req.tgId ? `u:${req.tgId}` : `ip:${req.ip}`),
  skip: (req) => req.path.startsWith('/media'), // <img> so'rovlari sarlavhasiz keladi
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "So'rovlar juda ko'p. Biroz kuting." },
}));
app.use(express.json({ limit: '3mb' })); // chek rasmlari uchun

// Bot hali tayyor bo'lmaganda (DB ulanish/indeks sinxronlash paytida) webhook'ga 404 emas, 503 qaytariladi:
// Telegram 503 ni xato deb qabul qilib, update'ni keyinroq qayta yuboradi. Bot tayyor bo'lgach
// startBot ichidagi haqiqiy marshrut ishlaydi (app.locals.botReady).
app.post(WEBHOOK_PATH, (req, res, next) => {
  if (!req.app.locals.botReady) return res.sendStatus(503);
  next();
});
// Qaysi versiya ishlayotganini tekshirish: https://<domen>/api/version
const BUILD = { version: '84', mediaLinks: true, photoFiles: require('./services/photoStore').FILES_ENABLED };
app.get('/api/version', (req, res) => res.json(BUILD));
app.use('/api', apiRouter);
app.use('/api', (req, res) => res.status(404).json({ error: 'Topilmadi' }));
// Rasmlar (nomi mazmundan olingan — o'zgarmaydi, uzoq keshlanadi)
app.use('/photos', express.static(require('./services/photoStore').PHOTO_DIR, { maxAge: '30d', immutable: true }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use(errorHandler);

// Indekslarni modellar bilan moslashtiradi (eski global unique idempotency indeksi shu yerda olib tashlanadi).
// Bitta model xatosi (masalan, eski ma'lumotda dublikat) butun serverni to'xtatmaydi, aniq xabar bilan logga yoziladi.
async function syncAllIndexes() {
  const names = [
    'Player', 'Pack', 'Transaction', 'PenaltyMatch', 'PenaltyChallenge', 'Friendship',
    'MarketListing', 'NewsDelivery', 'ProcessedUpdate', 'OwnedPlayer', 'News', 'MiniMatch', 'MiniMatchQueue',
    'Tournament', 'TournamentParticipant', 'TournamentMatch', 'TournamentStat',
  ];
  for (const name of names) {
    try {
      await require(`./models/${name}`).syncIndexes();
    } catch (err) {
      console.error(`Indekslarni sinxronlashda xato (${name}):`, err.message);
    }
  }
}

// Kodda yo'q, eski versiyadan qolgan indekslar (users.referralCode_1 — unique, lekin maydon null bo'lishi mumkin).
// Ular ikkinchi foydalanuvchini yaratishni buzadi, shuning uchun startda o'chiriladi.
const STALE_INDEXES = { users: ['referralCode_1'] };

async function dropStaleIndexes() {
  for (const [collName, names] of Object.entries(STALE_INDEXES)) {
    try {
      const coll = mongoose.connection.collection(collName);
      const existing = (await coll.indexes()).map((i) => i.name);
      for (const name of names) {
        if (existing.includes(name)) {
          await coll.dropIndex(name);
          console.log(`Eski indeks o'chirildi: ${collName}.${name}`);
        }
      }
    } catch (err) {
      console.error(`Eski indeksni o'chirishda xato (${collName}):`, err.message);
    }
  }
}

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  await dropStaleIndexes();
  await syncAllIndexes();
  await require('./services/configService').ensureDefaults();
  console.log(`MongoDB ulandi · versiya ${BUILD.version} (rasm havolalari: ${BUILD.mediaLinks ? 'yoqilgan' : 'o‘chiq'})`);

  // Webhook (production) yoki polling (faqat dev, Mongo qulfi bilan) — hech qachon ikkalasi birdaniga emas
  const botRuntime = await startBot(app, { webhookPath: WEBHOOK_PATH });

  const http = require('http');
  const server = http.createServer(app);
  initRealtime(server);
  server.listen(PORT, () => console.log(`Server ${PORT}-portda (Socket.IO yoqilgan)`));

  // Fon ishlari: faol Online Matchlarni tiklash va yangiliklar
  const miniMatchService = require('./services/miniMatchService');
  const newsBroadcast = require('./services/newsBroadcastService');
  const ratingService = require('./services/ratingService');
  const rewardsService = require('./services/rewardsService');
  await miniMatchService.recoverActiveMatches().catch((e) => console.error('recoverActiveMatches:', e.message));
  await require('./services/tournamentService').sweepBotMatches().catch((e) => console.error('sweepBotMatches:', e.message));
  await ratingService.processExpiredSeason().catch((e) => console.error('processExpiredSeason:', e.message));
  setTimeout(() => {
    require('./services/efhubImporter').runOneTimeStartupResync().catch((e) => console.error('runOneTimeStartupResync:', e.message));
    rewardsService.checkAndNotifyWindowStart().catch((e) => console.error('checkAndNotifyWindowStart:', e.message));
  }, 2500).unref();
  const timers = [
    setInterval(() => newsBroadcast.resumePending().catch((e) => console.error('resumePending:', e.message)), 60 * 1000),
    setInterval(() => ratingService.processExpiredSeason().catch((e) => console.error('processExpiredSeason:', e.message)), 20 * 1000),
    setInterval(() => rewardsService.checkAndNotifyWindowStart().catch((e) => console.error('checkAndNotifyWindowStart:', e.message)), 60 * 1000),
    setInterval(() => require('./services/tournamentService').processExpiredRoundDeadlines().catch((e) => console.error('processExpiredRoundDeadlines:', e.message)), 60 * 1000),
  ];
  timers.forEach((t) => t.unref());
  newsBroadcast.resumePending().catch((e) => console.error('resumePending:', e.message));

  const shutdown = (signal) => {
    timers.forEach(clearInterval);
    miniMatchService.stopTicker();
    botRuntime.stop(signal);
    server.close(() => mongoose.connection.close().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
})().catch((err) => {
  console.error('Ishga tushirishda xato:', err);
  process.exit(1);
});
