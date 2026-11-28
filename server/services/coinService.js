const CoinPackage = require('../models/CoinPackage');
const PaymentRequest = require('../models/PaymentRequest');
const Settings = require('../models/Settings');
const User = require('../models/User');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');

const PAYMENT_KEY = 'payment';

async function getSettings() {
  const s = await Settings.findOne({ key: PAYMENT_KEY }).lean();
  return {
    cardNumber: s?.cardNumber || '',
    cardHolder: s?.cardHolder || '',
    instructions: s?.instructions || '',
  };
}

async function saveSettings(body) {
  const data = {
    cardNumber: String(body.cardNumber || '').trim(),
    cardHolder: String(body.cardHolder || '').trim(),
    instructions: String(body.instructions || '').trim().slice(0, 500),
  };
  await Settings.updateOne({ key: PAYMENT_KEY }, { $set: data }, { upsert: true });
  return data;
}

async function listPackages() {
  const list = await CoinPackage.find({ isActive: true }).sort({ priceUzs: 1 }).lean();
  return list.map((c) => ({ id: String(c._id), title: c.title, coins: c.coins, priceUzs: c.priceUzs }));
}

// User paket tanlaydi: pending so'rov yaratiladi, to'lov ma'lumoti qaytariladi
async function createRequest({ userId, packageId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'coin_request',
    userId,
    run: async (session) => {
      const pkg = await CoinPackage.findOne({ _id: packageId, isActive: true }).session(session);
      if (!pkg) throw new AppError(404, 'Paket topilmadi');

      const pending = await PaymentRequest.exists({ user: userId, status: 'pending' }).session(session);
      if (pending) throw new AppError(409, "Avvalgi to'lov tasdiqlanishini kuting");

      const settings = await getSettings();
      if (!settings.cardNumber) throw new AppError(503, "To'lov kartasi hali sozlanmagan");

      const [request] = await PaymentRequest.create(
        [{ user: userId, package: pkg._id, coins: pkg.coins, amount: pkg.priceUzs }],
        { session }
      );

      return {
        result: {
          requestId: String(request._id),
          status: 'pending',
          coins: pkg.coins,
          amount: pkg.priceUzs,
          cardNumber: settings.cardNumber,
          cardHolder: settings.cardHolder,
          instructions: settings.instructions,
        },
      };
    },
  });
}

async function listUserRequests(userId) {
  const list = await PaymentRequest.find({ user: userId }).sort({ createdAt: -1 }).limit(10).lean();
  return list.map((r) => ({ id: String(r._id), status: r.status, coins: r.coins, amount: r.amount, createdAt: r.createdAt }));
}

async function listPayments(status = 'pending') {
  const list = await PaymentRequest.find({ status })
    .sort({ createdAt: 1 })
    .limit(200)
    .populate('user', 'firstName username')
    .lean();
  return list
    .filter((r) => r.user)
    .map((r) => ({
      id: String(r._id),
      status: r.status,
      coins: r.coins,
      amount: r.amount,
      createdAt: r.createdAt,
      user: { firstName: r.user.firstName, username: r.user.username },
    }));
}

// Tasdiqlash atomik: pending bo'lsagina approved bo'ladi — ikki marta coin qo'shilmaydi
async function approvePayment({ actorId, requestId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'coin_approve',
    userId: actorId,
    run: async (session) => {
      const request = await PaymentRequest.findOneAndUpdate(
        { _id: requestId, status: 'pending' },
        { $set: { status: 'approved', reviewedBy: actorId, reviewedAt: new Date() } },
        { new: false, session }
      );
      if (!request) throw new AppError(409, "So'rov topilmadi yoki allaqachon ko'rib chiqilgan");

      const user = await User.findById(request.user).session(session);
      user.coins += request.coins;
      await user.save({ session });

      return {
        coinsDelta: request.coins,
        meta: { requestId: String(request._id), targetId: String(request.user) },
        result: { status: 'approved', userCoins: user.coins },
      };
    },
  });
}

async function rejectPayment({ actorId, requestId, idempotencyKey }) {
  return runIdempotent({
    key: idempotencyKey,
    type: 'coin_reject',
    userId: actorId,
    run: async (session) => {
      const request = await PaymentRequest.findOneAndUpdate(
        { _id: requestId, status: 'pending' },
        { $set: { status: 'rejected', reviewedBy: actorId, reviewedAt: new Date() } },
        { new: false, session }
      );
      if (!request) throw new AppError(409, "So'rov topilmadi yoki allaqachon ko'rib chiqilgan");
      return { meta: { requestId: String(request._id) }, result: { status: 'rejected' } };
    },
  });
}

module.exports = {
  getSettings,
  saveSettings,
  listPackages,
  createRequest,
  listUserRequests,
  listPayments,
  approvePayment,
  rejectPayment,
};
