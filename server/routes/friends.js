const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const friendService = require('../services/friendService');

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  res.json(await friendService.listFriends(req.user._id));
}));

router.get('/search', asyncHandler(async (req, res) => {
  res.json(await friendService.searchUsers(req.user._id, req.query.q));
}));

router.post('/request', asyncHandler(async (req, res) => {
  res.json(await friendService.requestFriend(req.user._id, req.body?.userId));
}));

router.post('/:id/respond', asyncHandler(async (req, res) => {
  res.json(await friendService.respondFriend(req.user._id, req.params.id, !!req.body?.accept));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  res.json(await friendService.removeFriend(req.user._id, req.params.id));
}));

module.exports = router;
