const mongoose = require('mongoose');
const { Schema } = mongoose;

const participantSchema = new Schema(
  {
    tournament: { type: Schema.Types.ObjectId, ref: 'Tournament', required: true, index: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    clubName: { type: String, default: 'Klub', maxlength: 40 },
    group: { type: String, default: '' }, // 'A', 'B', ... (guruh bosqichi uchun)
    seed: { type: Number, default: 0 },
    stats: {
      played: { type: Number, default: 0 },
      wins: { type: Number, default: 0 },
      draws: { type: Number, default: 0 },
      losses: { type: Number, default: 0 },
      goalsFor: { type: Number, default: 0 },
      goalsAgainst: { type: Number, default: 0 },
      goalDiff: { type: Number, default: 0 },
      points: { type: Number, default: 0 },
    },
    eliminated: { type: Boolean, default: false },
    finalRank: { type: Number, default: null },
  },
  { timestamps: true }
);

// Bir foydalanuvchi bitta turnirga takroran qo'shilmasligi uchun noyob indeks
participantSchema.index({ tournament: 1, user: 1 }, { unique: true });
participantSchema.index({ tournament: 1, 'stats.points': -1, 'stats.goalDiff': -1, 'stats.goalsFor': -1 });

module.exports = mongoose.model('TournamentParticipant', participantSchema);
