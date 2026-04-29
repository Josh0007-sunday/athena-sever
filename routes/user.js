const express = require('express');
const router = express.Router();
const User = require('../models/User');
const authMiddleware = require('../middleware/auth');

/**
 * GET /api/user/:id
 * Fetch user profile. Requires auth.
 */
router.get('/:id', authMiddleware, async (req, res) => {
    try {
        const user = await User.findById(req.params.id).select('-shardOne');
        if (!user) return res.status(404).json({ error: 'User not found' });

        // Only allow user to read their own profile
        if (user._id.toString() !== req.user.userId) {
            return res.status(403).json({ error: 'Forbidden' });
        }

        res.json({ user });
    } catch (err) {
        console.error('[user/GET]', err.message);
        res.status(500).json({ error: 'Failed to fetch user' });
    }
});

/**
 * PUT /api/user/:id
 * Update user settings (SNS name, notification preferences).
 */
router.put('/:id', authMiddleware, async (req, res) => {
    try {
        const { snsName, notifyEmail, weeklyReport } = req.body;

        const user = await User.findById(req.params.id);
        if (!user) return res.status(404).json({ error: 'User not found' });

        if (user._id.toString() !== req.user.userId) {
            return res.status(403).json({ error: 'Forbidden' });
        }

        if (snsName !== undefined) user.snsName = snsName;
        if (notifyEmail !== undefined) user.notifyEmail = notifyEmail;
        if (weeklyReport !== undefined) user.weeklyReport = weeklyReport;

        await user.save();
        res.json({ user: { id: user._id, snsName: user.snsName, notifyEmail: user.notifyEmail, weeklyReport: user.weeklyReport } });
    } catch (err) {
        console.error('[user/PUT]', err.message);
        res.status(500).json({ error: 'Failed to update user' });
    }
});

module.exports = router;
