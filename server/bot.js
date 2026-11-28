const { Telegraf, Markup } = require('telegraf');

let bot = null;

function createBot() {
  bot = new Telegraf(process.env.BOT_TOKEN);

  bot.start(async (ctx) => {
    await ctx.reply(
      '⚽ Futbol olamiga xush kelibsiz!\n\nO\'z klubingizni yarating, o\'yinchilar yig\'ing va reytingda ko\'tariling.',
      Markup.inlineKeyboard([
        Markup.button.webApp('🏟 Ilovaga kirish', process.env.WEBAPP_URL),
      ])
    );
  });

  bot.catch((err, ctx) => {
    console.error(`Bot xatosi (update ${ctx.update.update_id}):`, err);
  });

  return bot;
}

// Boshqa modullar (masalan, yangilik yuborish) ishlatishi uchun
function getBot() {
  return bot;
}

module.exports = { createBot, getBot };
