const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const tournamentService = require('../services/tournamentService');

const router = express.Router();
router.use(requireAuth, requireAdmin);

router.get('/', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminListTournaments());
}));

router.post('/', asyncHandler(async (req, res) => {
  res.status(201).json(await tournamentService.adminCreateTournament(req.body || {}, req.actor?._id || req.user._id));
}));

router.put('/:id', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminUpdateTournament(req.params.id, req.body || {}));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminDeleteTournament(req.params.id));
}));

router.post('/:id/participants', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminAddParticipant(req.params.id, req.body?.userId));
}));

router.delete('/:id/participants/:userId', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminRemoveParticipant(req.params.id, req.params.userId));
}));

router.post('/:id/start', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminStartTournament(req.params.id));
}));

router.post('/:id/rounds/start', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminStartRound(req.params.id, req.body || {}));
}));

router.post('/:id/rounds/sweep', asyncHandler(async (req, res) => {
  res.json(await tournamentService.processExpiredRoundDeadlines(req.params.id));
}));

router.post('/:id/pause', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminPauseTournament(req.params.id));
}));

router.post('/:id/resume', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminResumeTournament(req.params.id));
}));

router.post('/:id/finish', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminFinishTournament(req.params.id));
}));

router.post('/:id/matches/:matchId/reschedule', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminRescheduleMatch(req.params.id, req.params.matchId, req.body || {}));
}));

router.post('/:id/matches/:matchId/simulate', asyncHandler(async (req, res) => {
  res.json(await tournamentService.adminSimulateMatch(req.params.id, req.params.matchId));
}));

module.exports = router;
