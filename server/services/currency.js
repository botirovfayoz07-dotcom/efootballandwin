const { AppError } = require('../errors');

// Ikki valyuta: coin (asosiy) va oltin coin. Narxlar ikkala valyutada bir xil raqam bilan yoziladi.
const CURRENCIES = {
  coin: { field: 'coins', message: 'Coin yetarli emas' },
  gold: { field: 'goldCoins', message: 'Oltin coin yetarli emas' },
};

function parseCurrency(c) {
  const key = c || 'coin';
  if (!CURRENCIES[key]) throw new AppError(400, "Valyuta noto'g'ri");
  return key;
}

// Foydalanuvchi balansidan ayiradi (yetmasa xato)
function spend(user, currency, amount) {
  const cur = CURRENCIES[currency];
  const have = user[cur.field] || 0;
  if (have < amount) throw new AppError(400, cur.message);
  user[cur.field] = have - amount;
}

// Atomik yechish: balans yetarli bo'lsa bitta $inc bilan ayiradi (tekshirish va yozish ajralmaydi).
// Yangilangan foydalanuvchini qaytaradi; yetmasa xato.
async function debit(User, userId, currency, amount, session) {
  const cur = CURRENCIES[currency];
  const user = await User.findOneAndUpdate(
    { _id: userId, [cur.field]: { $gte: amount } },
    { $inc: { [cur.field]: -amount } },
    { new: true, session }
  ).lean();
  if (!user) throw new AppError(400, cur.message);
  return user;
}

// Balansga qo'shadi
function credit(user, currency, amount) {
  const cur = CURRENCIES[currency];
  user[cur.field] = (user[cur.field] || 0) + amount;
}

// Pack valyutasi kategoriyadan: standart (box) — coin, qolganlari — oltin coin
const packCurrency = (pack) => (pack.category === 'box' ? 'coin' : 'gold');
// Sotuvdagi o'yinchi uchun standart valyuta (admin o'zgartirishi mumkin)
const defaultListingCurrency = (playerCategory) => (playerCategory === 'box' ? 'coin' : 'gold');

module.exports = { CURRENCIES, parseCurrency, spend, debit, credit, packCurrency, defaultListingCurrency };
