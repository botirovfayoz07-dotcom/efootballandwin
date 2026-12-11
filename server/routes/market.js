const express = require('express');
const { requireAuth, idempotencyKey } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const marketService = require('../services/marketService');

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  res.json(await marketService.listActive(req.query, req.user._id));
}));

router.get('/mine', asyncHandler(async (req, res) => {
  res.json(await marketService.listMyListings(req.user._id));
}));

router.post('/sell', asyncHandler(async (req, res) => {
  res.status(201).json(await marketService.createUserListing({
    userId: req.user._id,
    ownedId: req.body?.ownedId,
    price: Number(req.body?.price),
    currency: req.body?.currency,
    idempotencyKey: idempotencyKey(req),
  }));
}));

router.delete('/:listingId', asyncHandler(async (req, res) => {
  res.json(await marketService.cancelUserListing({
    userId: req.user._id,
    listingId: req.params.listingId,
  }));
}));

router.post('/:listingId/buy', asyncHandler(async (req, res) => {
  res.json(await marketService.buyListing({
    userId: req.user._id,
    listingId: req.params.listingId,
    idempotencyKey: idempotencyKey(req),
  }));
}));

module.exports = router;
