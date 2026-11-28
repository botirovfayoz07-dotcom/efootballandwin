const express = require('express');
const meRoutes = require('./me');
const packRoutes = require('./packs');
const clubRoutes = require('./club');
const marketRoutes = require('./market');
const rankingRoutes = require('./rankings');
const newsRoutes = require('./news');
const coinRoutes = require('./coins');
const adminRoutes = require('./admin');

const router = express.Router();
router.use('/', meRoutes);
router.use('/packs', packRoutes);
router.use('/club', clubRoutes);
router.use('/market', marketRoutes);
router.use('/rankings', rankingRoutes);
router.use('/news', newsRoutes);
router.use('/coins', coinRoutes);
router.use('/admin', adminRoutes);

module.exports = router;
