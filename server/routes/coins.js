const express = require('express');
const { requireAuth, idempotencyKey } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const coinService = require('../services/coinService');

const router = express.Router();
router.use(requireAuth);

router.get('/packages', asyncHandler(async (req, res) => {
  res.json(await coinService.listPackages());
}));

router.get('/payment-info', asyncHandler(async (req, res) => {
  res.json(await coinService.getSettings());
}));

router.get('/requests', asyncHandler(async (req, res) => {
  res.json(await coinService.listUserRequests(req.user._id));
}));

// body: { packageId }, header: Idempotency-Key
router.post('/requests', asyncHandler(async (req, res) => {
  res.json(await coinService.createRequest({
    userId: req.user._id,
    packageId: req.body?.packageId,
    idempotencyKey: idempotencyKey(req),
  }));
}));

// body: { image: "data:image/jpeg;base64,..." }
router.post('/requests/:id/proof', asyncHandler(async (req, res) => {
  res.json(await coinService.attachProof({
    userId: req.user._id,
    requestId: req.params.id,
    image: req.body?.image,
  }));
}));

module.exports = router;
