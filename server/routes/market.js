const express = require('express');
const { requireAuth, idempotencyKey } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const marketService = require('../services/marketService');

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  res.json(await marketService.listActive(req.query, req.user._id));
}));

router.post('/:listingId/buy', asyncHandler(async (req, res) => {
  res.json(await marketService.buyListing({
    userId: req.user._id,
    listingId: req.params.listingId,
    idempotencyKey: idempotencyKey(req),
  }));
}));

module.exports = router;
