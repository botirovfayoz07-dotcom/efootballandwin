const User = require('../models/User');
const Friendship = require('../models/Friendship');
const PenaltyMatch = require('../models/PenaltyMatch');
const presence = require('../realtime/presence');
const { AppError } = require('../errors');
const { escapeRegex } = require('../utils/escapeRegex');

const ONLINE_MS = 2 * 60 * 1000; // oxirgi so'rovdan 2 daqiqa ichida bo'lsa — onlayn

const isOnline = (u) => !!u.lastSeenAt && Date.now() - new Date(u.lastSeenAt).getTime() < ONLINE_MS;

async function listFriends(userId) {
  const rels = await Friendship.find({ $or: [{ requester: userId }, { addressee: userId }] }).lean();
  const otherId = (r) => (String(r.requester) === String(userId) ? r.addressee : r.requester);
  const otherIds = rels.map(otherId);

  const users = await User.find({ _id: { $in: otherIds } })
    .select('username firstName club.name lastSeenAt')
    .lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));

  // Hozir penalti o'ynayotganlar (endAt hali o'tmagan, natija hisoblanmagan)
  const live = await PenaltyMatch.find({
    userIds: { $in: otherIds },
    $or: [{ active: true }, { endAt: { $gt: new Date() }, winnerSide: null }],
  })
    .select('userIds').lean();
  const playing = new Set(live.flatMap((m) => m.userIds.map(String)));

  const view = (r) => {
    const u = byId.get(String(otherId(r)));
    if (!u) return null;
    const rtStatus = presence.statusOf(u._id);
    const penPlaying = playing.has(String(u._id));
    const status = penPlaying ? 'in_match' : (rtStatus !== 'offline' ? rtStatus : isOnline(u) ? 'online' : 'offline');
    return {
      relId: String(r._id),
      id: String(u._id),
      name: u.club?.name || u.firstName,
      username: u.username,
      status,
      online: status !== 'offline',
      playing: status === 'in_match',
    };
  };

  const build = (filter) => rels.filter(filter).map(view).filter(Boolean);
  return {
    friends: build((r) => r.status === 'accepted'),
    incoming: build((r) => r.status === 'pending' && String(r.addressee) === String(userId)),
    outgoing: build((r) => r.status === 'pending' && String(r.requester) === String(userId)),
  };
}

async function requestFriend(userId, targetId) {
  if (String(userId) === String(targetId)) throw new AppError(400, "O'zingizni do'st qila olmaysiz");
  if (!(await User.exists({ _id: targetId }))) throw new AppError(404, 'Foydalanuvchi topilmadi');

  const existing = await Friendship.findOne({
    $or: [{ requester: userId, addressee: targetId }, { requester: targetId, addressee: userId }],
  });
  if (existing) {
    if (existing.status === 'accepted') throw new AppError(409, "Bu odam allaqachon do'stingiz");
    if (String(existing.requester) === String(userId)) throw new AppError(409, "So'rov allaqachon yuborilgan");
    // Qarshi tomon ham so'rov yuborgan bo'lsa — avtomatik qabul qilinadi
    existing.status = 'accepted';
    await existing.save();
    return { status: 'accepted' };
  }

  try {
    await Friendship.create({
      requester: userId,
      addressee: targetId,
      pairKey: [String(userId), String(targetId)].sort().join(':'), // A→B va B→A parallel yaratilmasin
      status: 'pending',
    });
  } catch (err) {
    if (err.code === 11000) throw new AppError(409, "So'rov allaqachon yuborilgan");
    throw err;
  }
  return { status: 'pending' };
}

async function respondFriend(userId, relId, accept) {
  const rel = await Friendship.findById(relId).lean();
  if (!rel) throw new AppError(404, "So'rov topilmadi");
  if (String(rel.addressee) !== String(userId) || rel.status !== 'pending') {
    throw new AppError(403, "Bu so'rovga javob bera olmaysiz");
  }
  // Atomik: so'rovga bir marta javob beriladi
  const filter = { _id: relId, addressee: userId, status: 'pending' };
  if (accept) {
    const done = await Friendship.updateOne(filter, { $set: { status: 'accepted' } });
    if (!done.modifiedCount) throw new AppError(409, "So'rovga allaqachon javob berilgan");
    return { status: 'accepted' };
  }
  await Friendship.deleteOne(filter);
  return { status: 'declined' };
}

// Do'stni o'chirish yoki yuborilgan so'rovni bekor qilish
async function removeFriend(userId, relId) {
  const rel = await Friendship.findById(relId);
  if (!rel) throw new AppError(404, 'Topilmadi');
  const mine = String(rel.requester) === String(userId) || String(rel.addressee) === String(userId);
  if (!mine) throw new AppError(403, 'Ruxsat yo\'q');
  await rel.deleteOne();
  return { removed: true };
}

// Foydalanuvchilarni qidirish. Online holat bu yerda qaytarilmaydi: u faqat do'stlar ro'yxatida ko'rinadi.
async function searchUsers(userId, q) {
  const term = String(q || '').trim().replace(/^@/, '').slice(0, 40);
  if (term.length < 2) throw new AppError(400, 'Kamida 2 ta belgi kiriting');
  const rx = new RegExp(escapeRegex(term), 'i');
  const users = await User.find({
    _id: { $ne: userId },
    suspended: { $ne: true },
    $or: [{ username: rx }, { firstName: rx }, { 'club.name': rx }],
  }).select('username firstName club.name').limit(20).lean();

  const ids = users.map((u) => u._id);
  const rels = await Friendship.find({
    $or: [{ requester: userId, addressee: { $in: ids } }, { addressee: userId, requester: { $in: ids } }],
  }).lean();
  const relOf = new Map(rels.map((r) => [String(String(r.requester) === String(userId) ? r.addressee : r.requester), r]));

  return users.map((u) => {
    const r = relOf.get(String(u._id));
    let relation = 'none';
    if (r) relation = r.status === 'accepted' ? 'friend' : String(r.requester) === String(userId) ? 'out' : 'in';
    return { id: String(u._id), name: u.club?.name || u.firstName, username: u.username, relation, relId: r ? String(r._id) : null };
  });
}

module.exports = { listFriends, requestFriend, respondFriend, removeFriend, searchUsers, isOnline, ONLINE_MS };
