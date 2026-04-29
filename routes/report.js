const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const { getPortfolio, getTransactionHistory, getBalances } = require('../services/covalent');
const { getAPY: getLuloAPY, getPosition: getLuloPosition } = require('../services/lulo');
const { getAPY: getKaminoAPY, getPosition: getKaminoPosition } = require('../services/kamino');
const { generateWeeklyReport } = require('../services/abacus');
const { sendWeeklyReport } = require('../services/email');
const Action = require('../models/Action');
const User = require('../models/User');

/**
 * GET /api/report/:walletAddress
 * Generate a plain-English AI weekly treasury summary and optionally email it.
 * Always free (read-only). Auth required.
 */
router.get('/:walletAddress', authMiddleware, async (req, res) => {
    const { walletAddress } = req.params;

    try {
        // Gather data in parallel
        const [balances, txHistory, portfolio, luloPos, kaminoPos, luloAPY, kaminoAPY, recentActions] =
            await Promise.all([
                getBalances(walletAddress),
                getTransactionHistory(walletAddress, 50),
                getPortfolio(walletAddress),
                getLuloPosition(walletAddress),
                getKaminoPosition(walletAddress),
                getLuloAPY(),
                getKaminoAPY(),
                Action.find({ walletAddress, createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } })
                    .sort({ createdAt: -1 })
                    .limit(20),
            ]);

        const reportData = {
            walletAddress,
            generatedAt: new Date().toISOString(),
            balances,
            positions: { lulo: luloPos, kamino: kaminoPos },
            currentAPY: { lulo: luloAPY, kamino: kaminoAPY },
            recentActions: recentActions.map((a) => ({
                type: a.type,
                amount: a.amount,
                protocol: a.protocol,
                status: a.status,
                date: a.createdAt,
            })),
            txHistory: txHistory.slice(0, 10),
        };

        // Generate AI report text
        const reportText = await generateWeeklyReport(reportData);

        // Optionally email to the user
        const user = await User.findOne({ walletAddress });
        let emailSent = false;
        if (user?.email && user?.weeklyReport) {
            emailSent = await sendWeeklyReport(user.email, reportText.replace(/\n/g, '<br/>'), walletAddress);
        }

        res.json({
            report: reportText,
            emailSent,
            generatedAt: reportData.generatedAt,
        });
    } catch (err) {
        console.error('[report]', err.message);
        res.status(500).json({ error: 'Failed to generate report' });
    }
});

module.exports = router;
