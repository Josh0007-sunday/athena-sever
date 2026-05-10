const express = require('express');
const router = express.Router();
const User = require('../models/User');
const authMiddleware = require('../middleware/auth');

// ── POST /api/subscription/webhook ────────────────────────────────────────────
/**
 * KiraPay webhook — called when a payment completes.
 * Verifies signature, then upgrades the user to Pro for 30 days.
 */
router.post('/webhook', async (req, res) => {
    try {
        const signature = req.headers['x-kirapay-signature'];
        const expectedKey = process.env.KIRAPAY_API_KEY;

        // Basic signature guard — KiraPay sends the API key as the signature header
        if (!signature || signature !== expectedKey) {
            return res.status(401).json({ error: 'Invalid webhook signature' });
        }

        const { status, metadata, customOrderId } = req.body;

        if (status !== 'completed') {
            // Not a completed payment — acknowledge without action
            return res.status(200).json({ received: true });
        }

        const userId = customOrderId || metadata?.customOrderId || metadata?.userId;
        if (!userId) {
            return res.status(400).json({ error: 'metadata.userId is required' });
        }

        const user = await User.findById(userId);
        if (!user) return res.status(404).json({ error: 'User not found' });

        user.tier = 'pro';
        user.proExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // +30 days
        await user.save();

        console.log(`[subscription/webhook] User ${userId} upgraded to Pro until ${user.proExpiresAt.toISOString()}`);
        res.status(200).json({ success: true, proExpiresAt: user.proExpiresAt });
    } catch (err) {
        console.error('[subscription/webhook]', err.message);
        res.status(500).json({ error: 'Webhook processing failed' });
    }
});

// ── GET /api/subscription/status ──────────────────────────────────────────────
/**
 * Returns the authenticated user's current subscription tier and expiry.
 */
router.get('/status', authMiddleware, async (req, res) => {
    try {
        const user = await User.findById(req.user.userId).select('tier proExpiresAt');
        if (!user) return res.status(404).json({ error: 'User not found' });

        const isPro = user.tier === 'pro' && user.proExpiresAt && new Date() < new Date(user.proExpiresAt);

        res.json({
            tier: user.tier,
            isPro,
            proExpiresAt: user.proExpiresAt || null,
        });
    } catch (err) {
        console.error('[subscription/status]', err.message);
        res.status(500).json({ error: 'Failed to fetch subscription status' });
    }
});

module.exports = router;
