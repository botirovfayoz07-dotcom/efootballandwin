const { Telegraf, Markup } = require('telegraf');

function createBot() {
  const bot = new Telegraf(process.env.BOT_TOKEN);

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

module.exports = { createBot };
