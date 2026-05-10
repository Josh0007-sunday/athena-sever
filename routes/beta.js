const express = require('express');
const router = express.Router();
const Waitlist = require('../models/Waitlist');

/**
 * POST /api/beta/verify
 * Validates the beta access password.
 */
router.post('/verify', (req, res) => {
    const { password } = req.body;
    if (!password) return res.status(400).json({ error: 'Password required' });

    if (password === (process.env.ACCESS_PASSWORD || process.env.ACESS_PASSWORD || 'ATBETA2026')) {
        return res.json({ success: true });
    }

    return res.status(401).json({ error: 'Invalid access code' });
});

/**
 * POST /api/beta/waitlist
 * Adds an email to the waitlist.
 */
router.post('/waitlist', async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) return res.status(400).json({ error: 'Email is required' });

        const existing = await Waitlist.findOne({ email: email.toLowerCase() });
        if (existing) {
            return res.status(409).json({ error: 'Already on the waitlist' });
        }

        await Waitlist.create({ email });
        res.status(201).json({ message: 'You\'re on the list!' });
    } catch (err) {
        console.error('[beta/waitlist]', err.message);
        res.status(500).json({ error: 'Failed to join waitlist' });
    }
});

module.exports = router;
