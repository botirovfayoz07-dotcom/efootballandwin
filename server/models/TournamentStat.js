const mongoose = require('mongoose');
const { Schema } = mongoose;

// Turnir doirasidagi futbolchi va darvozabon statistikasi (bir nechta o'yinda jamlanadi)
const tournamentStatSchema = new Schema(
  {
    tournament: { type: Schema.Types.ObjectId, ref: 'Tournament', required: true, index: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    clubName: { type: String, default: 'Klub' },
    playerKey: { type: String, required: true }, // OwnedPlayer id yoki catalog player id
    catalogPlayerId: { type: Schema.Types.ObjectId, ref: 'Player', default: null },
    playerName: { type: String, required: true },
    position: { type: String, default: 'CM' },
    photoUrl: { type: String, default: '' },
    goals: { type: Number, default: 0 },
    assists: { type: Number, default: 0 },
    mvps: { type: Number, default: 0 },
    saves: { type: Number, default: 0 },
    cleanSheets: { type: Number, default: 0 },
    goalsConceded: { type: Number, default: 0 },
    matchesPlayed: { type: Number, default: 0 },
  },
  { timestamps: true }
);

tournamentStatSchema.index({ tournament: 1, user: 1, playerKey: 1 }, { unique: true });
tournamentStatSchema.index({ tournament: 1, goals: -1 });
tournamentStatSchema.index({ tournament: 1, assists: -1 });
tournamentStatSchema.index({ tournament: 1, mvps: -1 });

module.exports = mongoose.model('TournamentStat', tournamentStatSchema);
