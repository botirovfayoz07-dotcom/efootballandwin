const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const botClubService = require('../services/botClubService');

const router = express.Router();
router.use(requireAuth, requireAdmin);

router.get('/', asyncHandler(async (req, res) => {
  res.json(await botClubService.listBotClubs());
}));

router.get('/:id', asyncHandler(async (req, res) => {
  res.json(await botClubService.getBotClub(req.params.id));
}));

router.post('/', asyncHandler(async (req, res) => {
  const club = await botClubService.createBotClub(req.body || {});
  res.status(201).json(club);
}));

router.put('/:id', asyncHandler(async (req, res) => {
  res.json(await botClubService.updateBotClub(req.params.id, req.body || {}));
}));

router.post('/:id/players', asyncHandler(async (req, res) => {
  res.json(await botClubService.addPlayerToBotClub(req.params.id, req.body || {}));
}));

router.delete('/:id/players/:ownedId', asyncHandler(async (req, res) => {
  res.json(await botClubService.removePlayerFromBotClub(req.params.id, req.params.ownedId));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  res.json(await botClubService.deleteBotClub(req.params.id));
}));

module.exports = router;
