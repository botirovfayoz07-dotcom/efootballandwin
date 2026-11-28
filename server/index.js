require('dotenv').config();
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const { createBot } = require('./bot');
const apiRouter = require('./routes');
const { errorHandler } = require('./middleware/errorHandler');
const photoStorage = require('./services/photoStorage');

const PORT = process.env.PORT || 3000;
const WEBHOOK_PATH = '/tg-webhook';

const app = express();
// Javoblarni siqish (JSON va matnlar 5–10 barobar kichrayadi). 'npm install' dan keyin ishlaydi.
try {
  app.use(require('compression')());
} catch (e) {
  console.warn("compression o'rnatilmagan — 'npm install' qiling");
}
app.use(express.json({ limit: '3mb' })); // chek rasmlari uchun
// Qaysi versiya ishlayotganini tekshirish: https://<domen>/api/version
const BUILD = { version: '28', mediaLinks: true };
app.get('/api/version', (req, res) => res.json(BUILD));
// Admin yuklagan rasmlar va bayroqlar: photos/ papkasidan beriladi (fayl nomi har safar yangi — uzoq keshlanadi)
photoStorage.ensureDirs();
app.use('/photos', express.static(photoStorage.PHOTOS_DIR, { maxAge: '30d', immutable: true }));
app.use('/api', apiRouter);
app.use('/api', (req, res) => res.status(404).json({ error: 'Topilmadi' }));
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
    bot.launch();
    console.log('Bot polling rejimida ishlamoqda');
  }

  app.listen(PORT, () => console.log(`Server ${PORT}-portda`));

  process.once('SIGINT', () => bot.stop('SIGINT'));
  process.once('SIGTERM', () => bot.stop('SIGTERM'));
})().catch((err) => {
  console.error('Ishga tushirishda xato:', err);
  process.exit(1);
});
