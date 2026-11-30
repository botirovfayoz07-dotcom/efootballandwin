const express = require('express');
const AdminLog = require('../models/AdminLog');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth, requireAdmin);

router.get('/logs', asyncHandler(async (req, res) => {
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const [items, total] = await Promise.all([
    AdminLog.find().sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('actor', 'username firstName').lean(),
    AdminLog.estimatedDocumentCount(),
  ]);
  res.json({
    page,
    limit,
    total,
    items: items.map((l) => ({
      id: String(l._id),
      actor: l.actor ? { id: String(l.actor._id), username: l.actor.username, firstName: l.actor.firstName } : null,
      method: l.method,
      path: l.path,
      status: l.status,
      body: l.body,
      createdAt: l.createdAt,
    })),
  });
}));

module.exports = router;
