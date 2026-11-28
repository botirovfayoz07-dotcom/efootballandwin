const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { AppError } = require('../errors');
const { saveDataUrl } = require('../services/photoStorage');

const router = express.Router();
router.use(requireAuth, requireAdmin);

// Admin paneldan rasm yuklash: { image: "data:image/jpeg;base64,...", folder: "players" | "flags" | "other" }
// Rasm photos/<folder>/ ga yoziladi, javobda { url: "/photos/<folder>/<fayl>" } qaytadi.
router.post('/upload', asyncHandler(async (req, res) => {
  try {
    const url = await saveDataUrl(req.body?.image, req.body?.folder);
    res.status(201).json({ url });
  } catch (err) {
    if (err.status === 400) throw new AppError(400, err.message);
    throw err;
  }
}));

module.exports = router;
