const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const tournamentService = require('../services/tournamentService');

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  res.json(await tournamentService.listTournaments(req.user._id));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const isAdminView = (req.actorRole || req.user?.role) === 'admin' && req.query.admin === '1';
  res.json(await tournamentService.getTournamentDetail(req.params.id, req.user._id, { isAdminView }));
}));

router.post('/:id/join', asyncHandler(async (req, res) => {
  res.json(await tournamentService.joinTournament(req.params.id, req.user._id));
}));

router.post('/:id/leave', asyncHandler(async (req, res) => {
  res.json(await tournamentService.leaveTournament(req.params.id, req.user._id));
}));

router.post('/:id/matches/:matchId/play', asyncHandler(async (req, res) => {
  res.json(await tournamentService.playTournamentMatch(
    req.params.id,
    req.params.matchId,
    req.user._id,
    req.user.role === 'admin'
  ));
}));

module.exports = router;
