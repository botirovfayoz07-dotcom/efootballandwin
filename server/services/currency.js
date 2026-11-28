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

// Balansga qo'shadi
function credit(user, currency, amount) {
  const cur = CURRENCIES[currency];
  user[cur.field] = (user[cur.field] || 0) + amount;
}

module.exports = { CURRENCIES, parseCurrency, spend, credit };
