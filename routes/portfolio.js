const express = require('express');
const router = express.Router();
const { getPortfolio, getTransactionHistory, getBalances } = require('../services/covalent');
const { getAPY: getLuloAPY, getPosition: getLuloPosition } = require('../services/lulo');
const { getAPY: getKaminoAPY, getPosition: getKaminoPosition } = require('../services/kamino');
const { getUsdcBalance } = require('../services/solana');
const Action = require('../models/Action');

/**
 * GET /api/portfolio/:walletAddress
 * Returns token balances, transaction history, and portfolio chart data.
 * Public — no auth required (data is already public on-chain).
 */
router.get('/portfolio/:walletAddress', async (req, res) => {
    try {
        const { walletAddress } = req.params;
        if (!walletAddress) return res.status(400).json({ error: 'walletAddress is required' });

        const [portfolio, txHistory, balances] = await Promise.all([
            getPortfolio(walletAddress),
            getTransactionHistory(walletAddress, 25),
            getBalances(walletAddress),
        ]);

        res.json({ portfolio, txHistory, balances });
    } catch (err) {
        console.error('[portfolio]', err.message);
        res.status(500).json({ error: 'Failed to fetch portfolio data' });
    }
});

/**
 * GET /api/portfolio/dashboard/:walletAddress
 * Returns aggregated data for the dashboard view:
 * balances (USDC idle + protocol positions), APYs, and action logs.
 */
router.get('/portfolio/dashboard/:walletAddress', async (req, res) => {
    try {
        const { walletAddress } = req.params;
        if (!walletAddress) return res.status(400).json({ error: 'walletAddress is required' });

        const [usdcBalance, luloPos, kaminoPos, luloAPY, kaminoAPY, actions] = await Promise.all([
            getUsdcBalance(walletAddress),
            getLuloPosition(walletAddress),
            getKaminoPosition(walletAddress),
            getLuloAPY(),
            getKaminoAPY(),
            Action.find({ walletAddress }).sort({ createdAt: -1 }).limit(10)
        ]);

        const luloDeposited = parseFloat(luloPos?.depositedAmount || luloPos?.balance || 0);
        const kaminoDeposited = parseFloat(kaminoPos?.totalValue || kaminoPos?.depositedAmount || 0);

        res.json({
            walletAddress,
            usdcBalance,
            positions: {
                lulo: luloDeposited,
                kamino: kaminoDeposited
            },
            apys: {
                lulo: luloAPY.apy || 0,
                kamino: kaminoAPY.apy || 0
            },
            recentActions: actions
        });
    } catch (err) {
        console.error('[portfolio/dashboard]', err.message);
        res.status(500).json({ error: 'Failed to fetch dashboard data' });
    }
});

/**
 * GET /api/apy
 * Returns live APY from Lulo and Kamino.
 * Always free — no auth required.
 */
router.get('/apy', async (req, res) => {
    try {
        const [lulo, kamino] = await Promise.all([getLuloAPY(), getKaminoAPY()]);

        const best = lulo.apy >= kamino.apy ? lulo : kamino;

        res.json({
            lulo,
            kamino,
            best: { ...best, recommended: true },
        });
    } catch (err) {
        console.error('[apy]', err.message);
        res.status(500).json({ error: 'Failed to fetch APY data' });
    }
});

module.exports = router;
