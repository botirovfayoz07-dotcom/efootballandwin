const mongoose = require('mongoose');
const { Schema } = mongoose;

const rewardSlotSchema = new Schema(
  {
    coins: { type: Number, default: 0, min: 0 },
    gold: { type: Number, default: 0, min: 0 },
    label: { type: String, default: '', maxlength: 80 },
  },
  { _id: false }
);

const tournamentSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    logoUrl: { type: String, default: '' },
    description: { type: String, default: '', maxlength: 1000 },
    format: { type: String, enum: ['playoff', 'group_playoff', 'league'], required: true, default: 'playoff' },
    maxParticipants: { type: Number, required: true, min: 4, max: 32, default: 8 },
    status: { type: String, enum: ['upcoming', 'active', 'paused', 'finished'], default: 'upcoming', index: true },
    currentStage: { type: String, enum: ['registration', 'group', 'playoff', 'league', 'finished'], default: 'registration' },
    roundControl: { type: Boolean, default: false },
    openRounds: { type: [String], default: () => [] },
    roundDeadlineHours: { type: Number, default: 0, min: 0, max: 168 },
    roundDeadlines: { type: Schema.Types.Mixed, default: () => ({}) },
    allowSelfJoin: { type: Boolean, default: true },
    startAt: { type: Date, default: null },
    endAt: { type: Date, default: null },
    formatConfig: {
      groupSize: { type: Number, default: 4, min: 2, max: 8 },
      advancePerGroup: { type: Number, default: 2, min: 1, max: 4 },
      leagueRounds: { type: Number, default: 1, enum: [1, 2] },
    },
    matchSettings: {
      durationMinutes: { type: Number, default: 3, min: 1, max: 15 },
      maxSubs: { type: Number, default: 3, min: 0, max: 11 },
      allowExtraTime: { type: Boolean, default: true },
      allowPenalties: { type: Boolean, default: true },
      allowDrawLeague: { type: Boolean, default: true },
      allowDrawGroup: { type: Boolean, default: true },
      playoffExtraTime: { type: Boolean, default: true },
      playoffPenalties: { type: Boolean, default: true },
    },
    rewards: {
      first: { type: rewardSlotSchema, default: () => ({}) },
      second: { type: rewardSlotSchema, default: () => ({}) },
      third: { type: rewardSlotSchema, default: () => ({}) },
      description: { type: String, default: '', maxlength: 300 },
    },
    rewardsGranted: { type: Boolean, default: false },
    winner: {
      user: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      clubName: { type: String, default: '' },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

tournamentSchema.index({ status: 1, startAt: 1, createdAt: -1 });

module.exports = mongoose.model('Tournament', tournamentSchema);
