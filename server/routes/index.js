const express = require('express');
const meRoutes = require('./me');
const packRoutes = require('./packs');
const clubRoutes = require('./club');
const marketRoutes = require('./market');
const rankingRoutes = require('./rankings');
const newsRoutes = require('./news');
const coinRoutes = require('./coins');
const matchRoutes = require('./match');
const adminMatchRoutes = require('./adminMatch');
const adminListRoutes = require('./adminLists');
const boostRoutes = require('./boost');
const adminBoostRoutes = require('./adminBoost');
const adminRoutes = require('./admin');
const friendRoutes = require('./friends');
const mediaRoutes = require('./media');
const auditAdmin = require('../middleware/auditAdmin');
const adminLogRoutes = require('./adminLogs');

const router = express.Router();
router.use('/media', mediaRoutes);
router.use('/', meRoutes);
router.use('/packs', packRoutes);
router.use('/club', clubRoutes);
router.use('/market', marketRoutes);
router.use('/rankings', rankingRoutes);
router.use('/news', newsRoutes);
router.use('/coins', coinRoutes);
router.use('/match', matchRoutes);
router.use('/friends', friendRoutes);
router.use('/boost', boostRoutes);
router.use('/admin', auditAdmin); // barcha admin o'zgartirishlari AdminLog ga yoziladi
router.use('/admin', adminLogRoutes);
router.use('/admin', adminBoostRoutes);
router.use('/admin', adminListRoutes);
router.use('/admin', adminMatchRoutes);
router.use('/admin', adminRoutes);

module.exports = router;
