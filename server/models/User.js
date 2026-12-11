const mongoose = require('mongoose');
const { Schema } = mongoose;

const userSchema = new Schema(
  {
    telegramId: { type: Number, required: true, unique: true },
    username: { type: String, default: '' },
    firstName: { type: String, default: '' },
    lastName: { type: String, default: '' },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    isBot: { type: Boolean, default: false, index: true }, // admin yaratgan bot klubi
    botActive: { type: Boolean, default: false },        // aktiv bo'lsa Online Match qidiruvida doim turadi
    lastSeenAt: { type: Date, default: null }, // oxirgi so'rov vaqti (onlayn holat uchun)
    suspended: { type: Boolean, default: false, index: true }, // admin bloklagan
    suspendedReason: { type: String, default: '', maxlength: 200 },

    coins: { type: Number, default: 5000, min: 0 },
    goldCoins: { type: Number, default: 0, min: 0 }, // oltin coin
    points: { type: Number, default: 0, min: 0, index: true }, // o'yinchilar ballari yig'indisi + bonusPoints
    bonusPoints: { type: Number, default: 0 }, // admin bergan qo'shimcha ball
    matchPoints: { type: Number, default: 0 }, // match natijalari uchun ballar (g'alaba/mag'lubiyat)
    rankedMatchCount: { type: Number, default: 0 }, // reytingga yozilgan penalti o'yinlari soni (limit uchun)
    referredBy: { type: Schema.Types.ObjectId, ref: 'User', default: null }, // kim taklif qilgan (mukofot berilgandan keyin)
    pendingReferrerTg: { type: Number, default: null }, // taklif qilgan telegramId; kanal obunasi bo'lgach hisoblanadi
    manager: { type: Schema.Types.ObjectId, ref: 'Manager', default: null },
    matchStats: {
      played: { type: Number, default: 0 },
      wins: { type: Number, default: 0 },
      draws: { type: Number, default: 0 },
      losses: { type: Number, default: 0 },
    },

    club: { name: { type: String, default: 'Mening klubim', maxlength: 24 } },

    // Startap lineup: aniq 11 ta OwnedPlayer _id
    // Asosiy tarkib: 6–11 ta o'yinchi, har biri formatsiyadagi o'rni (slot) bilan
    lineup: [{ _id: false, owned: { type: Schema.Types.ObjectId, ref: 'OwnedPlayer' }, slot: Number }],
    formation: { type: String, default: '4-3-3' },

    // Admin bergan bepul/bonus packlar
    bonusPacks: [
      {
        _id: false,
        pack: { type: Schema.Types.ObjectId, ref: 'Pack', required: true },
        quantity: { type: Number, default: 0, min: 0 },
      },
    ],
    // Kuchaytirgichlar zaxirasi
    boosts: [{ _id: false, boost: { type: Schema.Types.ObjectId, ref: 'Boost' }, quantity: { type: Number, default: 0, min: 0 } }],
    positionTrainers: { type: Number, default: 0, min: 0 }, // qo'shimcha pozitsiya o'rgatish tokeni
    dailyStreak: {
      count: { type: Number, default: 0, min: 0 },
      lastClaimDay: { type: String, default: '' },
      weekKey: { type: String, default: '' },
    },
    dailyQuests: {
      day: { type: String, default: '' },
      matchesPlayed: { type: Number, default: 0, min: 0 },
      goalsScored: { type: Number, default: 0, min: 0 },
      packsOpened: { type: Number, default: 0, min: 0 },
      claimed: { type: [String], default: () => [] },
    },
    trophies: [
      {
        _id: false,
        key: { type: String, required: true },
        title: { type: String, required: true, maxlength: 100 },
        icon: { type: String, default: '🏆', maxlength: 16 },
        subtitle: { type: String, default: '', maxlength: 100 },
        earnedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

// Qidiruv va taklif statistikasi uchun indekslar
userSchema.index({ referredBy: 1 });
userSchema.index({ points: -1, createdAt: 1 }); // reyting (top 100)
userSchema.index({ username: 1 });
userSchema.index({ lastSeenAt: -1 }); // online foydalanuvchilarni sanash uchun
userSchema.index({ isBot: 1, botActive: 1 });

module.exports = mongoose.model('User', userSchema);
