const { Telegraf, Markup } = require('telegraf');
const { handleReferral, getReferralReward } = require('./services/referralService');
const User = require('./models/User');
const { getStartValues, startBonusPacks } = require('./services/generalSettings');

let bot = null;

function createBot() {
  bot = new Telegraf(process.env.BOT_TOKEN);

  bot.start(async (ctx) => {
    // Taklif havolasi orqali kirgan bo'lsa: /start ref_<taklif qilganning telegramId>
    const match = (ctx.startPayload || '').match(/^ref_(\d+)$/);
    if (match) {
      const referrerTg = Number(match[1]);
      try {
        const result = await handleReferral({ inviteeTg: ctx.from.id, referrerTg });
        if (result?.rewarded) {
          await ctx.telegram.sendMessage(
            referrerTg,
            `🎉 Do'stingiz klubga qo'shildi! Sizga ${result.amount} oltin coin berildi.`
          ).catch(() => {});
        }
      } catch (err) {
        console.error('Referral xatosi:', err.message);
      }
    }

    // /start: foydalanuvchini bazada yaratish yoki mavjudini saqlash.
    // Referral allaqachon yaratgan bo'lsa, $setOnInsert hech narsani o'zgartirmaydi.
    // Referraldan keyin bajariladi, chunki referral "yangi user" tekshiruvini talab qiladi.
    try {
      const start = await getStartValues();
      await User.updateOne(
        { telegramId: ctx.from.id },
        {
          $set: { username: ctx.from.username || '', firstName: ctx.from.first_name || '', lastName: ctx.from.last_name || '' },
          $setOnInsert: { telegramId: ctx.from.id, coins: start.startCoins, goldCoins: start.startGoldCoins, bonusPacks: startBonusPacks(start) },
        },
        { upsert: true }
      );
    } catch (err) {
      console.error('Start: user yaratishda xato:', err.message);
    }

    await ctx.reply(
      '⚽ Futbol olamiga xush kelibsiz!\n\nO\'z klubingizni yarating, o\'yinchilar yig\'ing va reytingda ko\'tariling.',
      Markup.inlineKeyboard([
        Markup.button.webApp('🏟 Ilovaga kirish', process.env.WEBAPP_URL),
      ])
    );

    const inviteLink = `https://t.me/${ctx.botInfo.username}?start=ref_${ctx.from.id}`;
    const reward = await getReferralReward().catch(() => 100);
    const shareUrl =
      `https://t.me/share/url?url=${encodeURIComponent(inviteLink)}` +
      `&text=${encodeURIComponent('⚽ Futbol klub mini appiga qo\'shil!')}`;

    await ctx.reply(
      `🎁 <b>Do'stlaringizni taklif qiling!</b>\n` +
        `Har bir taklif qilgan do'stingiz uchun sizga <b>${reward} oltin coin</b> beriladi.\n\n` +
        `🔗 Taklif havolangiz:\n<code>${inviteLink}</code>`,
      {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard([Markup.button.url('📨 Do\'stlarga yuborish', shareUrl)]),
      }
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
