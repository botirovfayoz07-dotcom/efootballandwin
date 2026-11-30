require('./checkDeps'); // paketlar o'rnatilmagan bo'lsa tushunarli xabar bilan to'xtaydi
require('dotenv').config();
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const { createBot } = require('./bot');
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
  req.tgId = verifyInitData(req.get('x-init-data'), process.env.BOT_TOKEN)?.id || null;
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
// Qaysi versiya ishlayotganini tekshirish: https://<domen>/api/version
const BUILD = { version: '37', mediaLinks: true, photoFiles: require('./services/photoStore').FILES_ENABLED };
app.get('/api/version', (req, res) => res.json(BUILD));
app.use('/api', apiRouter);
app.use('/api', (req, res) => res.status(404).json({ error: 'Topilmadi' }));
// Rasmlar (nomi mazmundan olingan — o'zgarmaydi, uzoq keshlanadi)
app.use('/photos', express.static(require('./services/photoStore').PHOTO_DIR, { maxAge: '30d', immutable: true }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use(errorHandler);

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  await Promise.all([
    require('./models/Player').syncIndexes(),
    require('./models/Pack').syncIndexes(),
  ]);
  await require('./services/configService').ensureDefaults();
  console.log(`MongoDB ulandi · versiya ${BUILD.version} (rasm havolalari: ${BUILD.mediaLinks ? 'yoqilgan' : 'o‘chiq'})`);

  const bot = createBot();

  if (process.env.WEBHOOK_URL) {
    app.use(WEBHOOK_PATH, bot.webhookCallback(WEBHOOK_PATH));
    await bot.telegram.setWebhook(process.env.WEBHOOK_URL + WEBHOOK_PATH);
    console.log("Webhook o'rnatildi");
  } else {
    await bot.telegram.deleteWebhook();
    bot.launch()
      .then(() => console.log('Bot polling rejimida ishlamoqda'))
      .catch((err) => console.error('Bot ishga tushmadi (BOT_TOKEN ni tekshiring):', err.message));
  }

  const http = require('http');
  const server = http.createServer(app);
  initRealtime(server);
  server.listen(PORT, () => console.log(`Server ${PORT}-portda (Socket.IO yoqilgan)`));

  process.once('SIGINT', () => bot.stop('SIGINT'));
  process.once('SIGTERM', () => bot.stop('SIGTERM'));
})().catch((err) => {
  console.error('Ishga tushirishda xato:', err);
  process.exit(1);
});
