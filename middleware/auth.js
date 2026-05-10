const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * Verify JWT attached by the client.
 * Hydrates req.user with live tier + proExpiresAt from DB so Pro bypass
 * always reflects the current subscription state, not stale JWT claims.
 */
async function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Missing or invalid authorization header' });
    }

    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        // Hydrate with live subscription fields from DB
        const dbUser = await User.findById(decoded.userId).select('tier proExpiresAt walletAddress email').lean();
        if (!dbUser) return res.status(401).json({ error: 'User not found' });

        req.user = {
            ...decoded,
            tier: dbUser.tier || 'free',
            proExpiresAt: dbUser.proExpiresAt || null,
            walletAddress: dbUser.walletAddress || decoded.walletAddress,
        };
        next();
    } catch (err) {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
}

module.exports = authMiddleware;
