const express = require('express');
const { requireAuth, idempotencyKey } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const marketService = require('../services/marketService');

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  res.json(await marketService.listActive());
}));

router.post('/:listingId/buy', asyncHandler(async (req, res) => {
  res.json(await marketService.buyListing({
    userId: req.user._id,
    listingId: req.params.listingId,
    currency: req.body?.currency,
    idempotencyKey: idempotencyKey(req),
  }));
}));

module.exports = router;
