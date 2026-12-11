const mongoose = require('mongoose');
const { Schema } = mongoose;

const tournamentMatchSchema = new Schema(
  {
    tournament: { type: Schema.Types.ObjectId, ref: 'Tournament', required: true, index: true },
    stage: { type: String, enum: ['group', 'playoff', 'league'], required: true },
    group: { type: String, default: '' },
    round: { type: Number, default: 1 }, // liga/guruh turi yoki play-off bosqichi (1, 2, ...)
    roundSize: { type: Number, default: 0 }, // play-off: 32, 16, 8, 4, 2
    roundLabel: { type: String, default: '' }, // '1/4 final', 'Yarim final', 'Final', '1-tur'
    matchIndex: { type: Number, default: 0 },
    homeUser: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    awayUser: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    homeName: { type: String, default: 'TBD' },
    awayName: { type: String, default: 'TBD' },
    miniMatch: { type: Schema.Types.ObjectId, ref: 'MiniMatch', default: null },
    scheduledAt: { type: Date, default: null },
    status: { type: String, enum: ['tbd', 'scheduled', 'live', 'finished'], default: 'scheduled', index: true },
    score: { type: [Number], default: () => [0, 0] },
    extraTimeScore: { type: [Number], default: null },
    penaltyScore: { type: [Number], default: null },
    winnerSide: { type: Number, default: null }, // 0 | 1 | null
    winnerUser: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    decidedBy: { type: String, default: '' }, // regulation | extra_time | penalties | draw | bye
    mvp: { type: Schema.Types.Mixed, default: null },
    statsProcessed: { type: Boolean, default: false },
    playerStatDeltas: { type: [Schema.Types.Mixed], default: () => [] },
    enteredUsers: { type: [Schema.Types.ObjectId], default: () => [] },
    hideUnenteredScore: { type: Boolean, default: false },
    nextMatch: { type: Schema.Types.ObjectId, ref: 'TournamentMatch', default: null },
    nextSlot: { type: String, enum: ['home', 'away', null], default: null },
  },
  { timestamps: true }
);

tournamentMatchSchema.index({ tournament: 1, stage: 1, round: 1, matchIndex: 1 });
tournamentMatchSchema.index({ miniMatch: 1 });

module.exports = mongoose.model('TournamentMatch', tournamentMatchSchema);
