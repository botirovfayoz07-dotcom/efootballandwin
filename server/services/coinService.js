const CoinPackage = require('../models/CoinPackage');
const PaymentRequest = require('../models/PaymentRequest');
const Settings = require('../models/Settings');
const User = require('../models/User');
const { AppError } = require('../errors');
const { runIdempotent } = require('./idempotency');
const { credit } = require('./currency');
const notify = require('./notifyService');

const PAYMENT_KEY = 'payment';
const PROOF_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_PROOF_CHARS = 2.8e6; // ~2 MB rasm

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
  return list.map((c) => ({ id: String(c._id), title: c.title, coins: c.coins, priceUzs: c.priceUzs, currency: c.currency || 'coin' }));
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
        [{ user: userId, package: pkg._id, coins: pkg.coins, currency: pkg.currency || 'coin', amount: pkg.priceUzs }],
        { session }
      );

      return {
        result: {
          requestId: String(request._id),
          status: 'pending',
          coins: pkg.coins,
          currency: pkg.currency || 'coin',
          amount: pkg.priceUzs,
          cardNumber: settings.cardNumber,
          cardHolder: settings.cardHolder,
          instructions: settings.instructions,
        },
      };
    },
  });
}

// Chek rasmini yuklash: faqat o'zining, faqat kutilayotgan so'rovi uchun
async function attachProof({ userId, requestId, image }) {
  if (typeof image !== 'string' || !PROOF_RE.test(image)) {
    throw new AppError(400, 'Faqat JPG, PNG yoki WEBP rasm yuboring');
  }
  if (image.length > MAX_PROOF_CHARS) throw new AppError(400, "Rasm 2 MB dan katta bo'lmasin");

  const request = await PaymentRequest.findOneAndUpdate(
    { _id: requestId, user: userId, status: 'pending' },
    { $set: { proof: image, proofAt: new Date() } },
    { new: true }
  );
  if (!request) throw new AppError(404, "So'rov topilmadi yoki yopilgan");

  const pkg = request.package
    ? await CoinPackage.findById(request.package).select('title').lean().catch(() => null)
    : null;
  notify.notifyAdminPaymentProof({
    requestId: String(request._id),
    userId,
    coins: request.coins,
    currency: request.currency || 'coin',
    amount: request.amount,
    packageTitle: pkg?.title || '',
    imageDataUrl: image,
  }).catch(() => {});

  return { ok: true };
}

async function listUserRequests(userId) {
  const list = await PaymentRequest.find({ user: userId }).sort({ createdAt: -1 }).limit(10).lean();
  return list.map((r) => ({
    id: String(r._id),
    status: r.status,
    coins: r.coins,
    currency: r.currency || 'coin',
    amount: r.amount,
    createdAt: r.createdAt,
    proofAt: r.proofAt,
  }));
}

async function listPayments(status = 'pending') {
  const list = await PaymentRequest.find({ status })
    .select('+proof')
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
      currency: r.currency || 'coin',
      amount: r.amount,
      createdAt: r.createdAt,
      proof: r.proof || null,
      user: { firstName: r.user.firstName, username: r.user.username },
    }));
}

// Tasdiqlash atomik: pending bo'lsagina approved bo'ladi — ikki marta coin qo'shilmaydi
async function approvePayment({ actorId, requestId, idempotencyKey }) {
  const res = await runIdempotent({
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
      const cur = request.currency || 'coin';
      credit(user, cur, request.coins);
      await user.save({ session });

      return {
        coinsDelta: cur === 'coin' ? request.coins : 0,
        meta: { requestId: String(request._id), targetId: String(request.user), currency: cur },
        result: { status: 'approved', userCoins: user.coins, userGoldCoins: user.goldCoins || 0, userId: String(request.user), coins: request.coins, currency: cur },
      };
    },
  });
  if (res?.userId) notify.notifyPaymentResult(res.userId, { approved: true, coins: res.coins, currency: res.currency });
  return res;
}

async function rejectPayment({ actorId, requestId, idempotencyKey }) {
  const res = await runIdempotent({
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
      return {
        meta: { requestId: String(request._id) },
        result: { status: 'rejected', userId: String(request.user), coins: request.coins, currency: request.currency || 'coin' },
      };
    },
  });
  if (res?.userId) notify.notifyPaymentResult(res.userId, { approved: false, coins: res.coins, currency: res.currency });
  return res;
}

module.exports = {
  getSettings,
  saveSettings,
  listPackages,
  createRequest,
  attachProof,
  listUserRequests,
  listPayments,
  approvePayment,
  rejectPayment,
};
