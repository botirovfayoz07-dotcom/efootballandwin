const User = require('../models/User');
const Friendship = require('../models/Friendship');
const PenaltyMatch = require('../models/PenaltyMatch');
const { AppError } = require('../errors');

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
  const live = await PenaltyMatch.find({ endAt: { $gt: new Date() }, winnerSide: null, userIds: { $in: otherIds } })
    .select('userIds').lean();
  const playing = new Set(live.flatMap((m) => m.userIds.map(String)));

  const view = (r) => {
    const u = byId.get(String(otherId(r)));
    if (!u) return null;
    return {
      relId: String(r._id),
      id: String(u._id),
      name: u.club?.name || u.firstName,
      username: u.username,
      online: isOnline(u),
      playing: playing.has(String(u._id)),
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

  await Friendship.create({ requester: userId, addressee: targetId, status: 'pending' });
  return { status: 'pending' };
}

async function respondFriend(userId, relId, accept) {
  const rel = await Friendship.findById(relId);
  if (!rel) throw new AppError(404, "So'rov topilmadi");
  if (String(rel.addressee) !== String(userId) || rel.status !== 'pending') {
    throw new AppError(403, "Bu so'rovga javob bera olmaysiz");
  }
  if (accept) {
    rel.status = 'accepted';
    await rel.save();
    return { status: 'accepted' };
  }
  await rel.deleteOne();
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

module.exports = { listFriends, requestFriend, respondFriend, removeFriend, isOnline, ONLINE_MS };
