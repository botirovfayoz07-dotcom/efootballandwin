const mongoose = require('mongoose');
const { Schema } = mongoose;

// Mini futbol sessiyasi. O'yin serverda deterministik hisoblanadi (seed bilan), to'xtashlarda (stoppage)
// ikkala tomon qaror beradi; ikkalasi tayyor bo'lgach keyingi to'xtashgacha o'ynaladi.
const miniMatchSchema = new Schema(
  {
    homeUser: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    awayUser: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    teams: { type: Schema.Types.Mixed, default: null }, // [{userId,name,players,starters}] — qabul qilingan paytdagi tarkib nusxasi
    settings: { type: Schema.Types.Mixed, default: null },
    seed: { type: Number, default: null },
    plan: { type: Schema.Types.Mixed, default: () => ({ subs: [], tactics: [] }) },
    status: { type: String, enum: ['invited', 'waiting', 'finished', 'declined'], default: 'invited' },
    deadline: { type: Date, default: null }, // hozirgi to'xtash uchun qaror muddati
    pause: { type: Schema.Types.Mixed, default: null }, // hozirgi to'xtash: {index, minute, kind, events, score, teams}
    ready: { type: [Boolean], default: () => [false, false] },
    result: { type: Schema.Types.Mixed, default: null },
    version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('MiniMatch', miniMatchSchema);
