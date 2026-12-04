const mongoose = require('mongoose');
const { Schema } = mongoose;

// Online futbol matchi (90 daqiqalik real vaqt simulyatsiyasi).
// Server vaqtni (startedAt / endsAt) boshqaradi; simulyatsiya deterministik (seed + tarkib + zamena).
const miniMatchSchema = new Schema(
  {
    homeUser: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    awayUser: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    teams: { type: Schema.Types.Mixed, default: null }, // [{ userId, name, formation, players, starters }]
    settings: { type: Schema.Types.Mixed, default: null }, // { durationMinutes, maxSubs, rewardWinCoins, rewardWinGold }
    timing: {
      startedAt: { type: Date, default: null },
      halfPlayMs: { type: Number, default: 0 },
      halftimeMs: { type: Number, default: 0 },
      totalMs: { type: Number, default: 0 },
      endsAt: { type: Date, default: null },
    },
    seed: { type: Number, default: null },
    plan: { type: Schema.Types.Mixed, default: () => ({ subs: [] }) },
    subKeys: { type: [String], default: () => [] }, // parallel/duplicate zamena so'rovlarini oldini olish uchun
    status: { type: String, enum: ['invited', 'live', 'finished', 'declined'], default: 'invited', index: true },
    simulatedMinute: { type: Number, default: 0 },
    halftimeEmitted: { type: Boolean, default: false },
    fulltimeEmitted: { type: Boolean, default: false },
    liveState: { type: Schema.Types.Mixed, default: null }, // { score, stats, possessionTicks, teams, playerPerf, events, seq }
    result: { type: Schema.Types.Mixed, default: null }, // { score, winner, decidedBy, stats, events, scorers, mvp, reward }
    rewardGranted: { type: Boolean, default: false },
    isRanked: { type: Boolean, default: false },
    rankingApplied: { type: Boolean, default: false },
    tournamentMatch: { type: Schema.Types.ObjectId, ref: 'TournamentMatch', default: null, index: true },
    matchRules: { type: Schema.Types.Mixed, default: null },
    version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

miniMatchSchema.index({ status: 1, updatedAt: -1 });
miniMatchSchema.index({ homeUser: 1, status: 1 });
miniMatchSchema.index({ awayUser: 1, status: 1 });

module.exports = mongoose.model('MiniMatch', miniMatchSchema);
