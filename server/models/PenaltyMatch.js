const mongoose = require('mongoose');
const { Schema } = mongoose;

// Penalti matchi. Natija server tomonida bir marta hisoblanadi va saqlanadi.
const playerSnap = new Schema(
  {
    _id: false,
    name: String,
    code: Number,
    position: String,
    rating: Number,
    mood: String,
    photoUrl: String,
  },
  { _id: false }
);

const kickSchema = new Schema(
  {
    _id: false,
    n: Number,
    side: Number, // zarba beruvchi tomon (0 yoki 1)
    shooter: Number, // shu tomon kickers ro'yxatidagi indeks
    shooterName: String,
    gkName: String,
    result: { type: String, enum: ['goal', 'saved', 'missed'] },
    dir: Number, // zarba yo'nalishi: -1 chap, 0 o'rta, 1 o'ng
    gkDir: Number, // darvozabon harakati
    high: Boolean,
    saveChance: Number,
    choice: { type: String, default: null }, // 'left' | 'center' | 'right' yoki null (vaqt tugadi)
    at: Date, // natija ochilgan vaqt
  },
  { _id: false }
);

const sideSchema = new Schema(
  {
    _id: false,
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    username: { type: String, default: '' },
    firstName: { type: String, default: '' },
    clubName: { type: String, default: '' },
    kickers: { type: [playerSnap], default: [] }, // penalti tartibi, darvozabon oxirida
    gk: playerSnap,
    goals: { type: Number, default: 0 },
    saves: { type: Number, default: 0 },
  },
  { _id: false }
);

const penaltyMatchSchema = new Schema(
  {
    sides: { type: [sideSchema], validate: { validator: (v) => v.length === 2, message: '2 tomon kerak' } },
    kicks: { type: [kickSchema], default: [] },
    userIds: [{ type: Schema.Types.ObjectId, ref: 'User', index: true }],
    winnerSide: { type: Number, enum: [0, 1], default: null }, // tayyorgarlikda hali aniqlanmagan
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true, index: true },
    kickDurationMs: { type: Number, required: true },
    decided: { type: Boolean, default: false }, // natija hisoblangan (g'olib aniqlangan)
    // Hozirgi kutilayotgan zarba: { n, side, shooter, openAt, deadline } yoki null
    pending: { type: Schema.Types.Mixed, default: null },
    forfeit: { type: Boolean, default: false }, // biror jamoada tepadigan futbolchi qolmagan
    rated: { type: Boolean, default: true }, // false — do'st bilan o'yin (reytingga kirmaydi)
    status: { type: String, enum: ['lobby', 'live'], default: 'live' }, // lobby — tayyorgarlik bosqichi
    lobbyEndsAt: { type: Date, default: null },
    ready: { type: [Boolean], default: [false, false] },
    active: { type: Boolean, default: false }, // match tugamaguncha true (createMatch o'rnatadi), yakunda false
    playedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

// Bir foydalanuvchi bir vaqtda faqat bitta faol matchda bo'la oladi (parallel so'rovlarda ham)
penaltyMatchSchema.index({ userIds: 1 }, { unique: true, partialFilterExpression: { active: true }, name: 'one_active_match_per_user' });
penaltyMatchSchema.index({ active: 1, status: 1, lobbyEndsAt: 1 });
penaltyMatchSchema.index({ userIds: 1, playedAt: -1 }); // tarix va faol match qidiruvi

module.exports = mongoose.model('PenaltyMatch', penaltyMatchSchema);
