const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const User = require('../models/User');
const { sendOtp } = require('../services/email');

const generateOtp = () => Math.floor(100000 + Math.random() * 900000).toString();

/**
 * POST /api/auth/privy
 * Basic wallet connect login. Upserts user by walletAddress.
 */
router.post('/privy', async (req, res) => {
    try {
        const { walletAddress, email } = req.body;

        if (!walletAddress) {
            return res.status(400).json({ error: 'walletAddress required' });
        }

        let user = await User.findOne({ walletAddress });

        if (!user) {
            user = await User.create({
                walletAddress,
                email: email || null,
            });
        } else {
            if (email && !user.email) {
                user.email = email;
                await user.save();
            }
        }

        const token = jwt.sign(
            { userId: user._id.toString(), walletAddress: user.walletAddress, email: user.email },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({ token, user: { id: user._id, walletAddress: user.walletAddress, email: user.email } });
    } catch (err) {
        console.error('[auth/privy]', err.message);
        res.status(500).json({ error: 'Authentication failed' });
    }
});

const crypto = require('crypto');
const authMiddleware = require('../middleware/auth');

// Encryption helpers
const ENCRYPTION_KEY = process.env.SHARD_ENCRYPTION_KEY || 'athena_local_dev_encryption_key_12'; // 32 characters
const IV_LENGTH = 16;

function encrypt(text) {
    if (!text) return null;
    let iv = crypto.randomBytes(IV_LENGTH);
    let cipher = crypto.createCipheriv('aes-256-cbc', Buffer.from(ENCRYPTION_KEY, 'utf-8').slice(0, 32), iv);
    let encrypted = cipher.update(text);
    encrypted = Buffer.concat([encrypted, cipher.final()]);
    return iv.toString('hex') + ':' + encrypted.toString('hex');
}

function decrypt(text) {
    if (!text) return null;
    try {
        let textParts = text.split(':');
        let iv = Buffer.from(textParts.shift(), 'hex');
        let encryptedText = Buffer.from(textParts.join(':'), 'hex');
        let decipher = crypto.createDecipheriv('aes-256-cbc', Buffer.from(ENCRYPTION_KEY, 'utf-8').slice(0, 32), iv);
        let decrypted = decipher.update(encryptedText);
        decrypted = Buffer.concat([decrypted, decipher.final()]);
        return decrypted.toString();
    } catch (err) {
        console.error('[auth/decrypt] Decryption failed. Likely a missing or rotated SHARD_ENCRYPTION_KEY.', err.message);
        return null;
    }
}

/**
 * POST /api/auth/email
 * Starts email flow.
 */
router.post('/email', async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) return res.status(400).json({ error: 'Email is required' });

        let user = await User.findOne({ email });
        const otp = generateOtp();
        const otpExpires = new Date(Date.now() + 10 * 60 * 1000);

        if (!user) {
            // BRAND NEW USER
            user = await User.create({
                email,
                otp,
                otpExpires
            });
        } else {
            user.otp = otp;
            user.otpExpires = otpExpires;
            await user.save();
        }

        // Send OTP 
        await sendOtp(email, otp); // No more shard in URL

        res.status(200).json({ message: 'Authorization code dispatched.' });
    } catch (err) {
        console.error('[auth/email]', err.message);
        res.status(500).json({ error: 'Failed to initiate auth flow' });
    }
});

/**
 * POST /api/auth/verify
 * Verifies email OTP. Returns shardTwo if it exists, otherwise indicates a new user.
 */
router.post('/verify', async (req, res) => {
    try {
        const { email, otp } = req.body;
        if (!email || !otp) return res.status(400).json({ error: 'Email and OTP required' });

        const user = await User.findOne({ email });

        if (!user || !user.otp || user.otp !== otp) {
            return res.status(401).json({ error: 'Invalid or expired code.' });
        }

        if (new Date() > user.otpExpires) {
            return res.status(401).json({ error: 'Code expired.' });
        }

        // Clear OTP
        user.otp = null;
        user.otpExpires = null;
        await user.save();

        const token = jwt.sign(
            { userId: user._id.toString(), walletAddress: user.embeddedWallet || user.walletAddress, email },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        const isNewUser = !user.shardTwo;

        // Decrypt shard1 from DB to send to client for in-memory reconstruction
        const shardOne = user.shardOneEncrypted ? decrypt(user.shardOneEncrypted) : null;

        res.status(200).json({
            token,
            isNewUser,
            shardOne,
            shardTwo: user.shardTwo,
            user: { id: user._id, email, walletAddress: user.embeddedWallet || user.walletAddress }
        });
    } catch (err) {
        console.error('[auth/verify]', err.message);
        res.status(500).json({ error: 'Verification failed' });
    }
});

/**
 * POST /api/auth/setup-wallet
 * Associates newly generated wallet details (shards 2 & 3) with the user.
 */
router.post('/setup-wallet', authMiddleware, async (req, res) => {
    try {
        const { shard1, shard2, shard3, walletAddress } = req.body;
        if (!shard1 || !shard2 || !shard3 || !walletAddress) {
            return res.status(400).json({ error: 'Missing required wallet components' });
        }

        const user = await User.findById(req.user.userId);
        if (!user) return res.status(404).json({ error: 'User not found' });

        user.shardOneEncrypted = encrypt(shard1);
        user.shardTwo = shard2;
        user.shardThreeEncrypted = encrypt(shard3);
        user.walletAddress = walletAddress;
        user.embeddedWallet = walletAddress;
        await user.save();

        // Issue a NEW token with the updated walletAddress
        const token = jwt.sign(
            { userId: user._id.toString(), walletAddress: user.walletAddress, email: user.email },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({ success: true, token, user: { id: user._id, walletAddress: user.walletAddress, email: user.email } });
    } catch (err) {
        console.error('[auth/setup-wallet]', err.message);
        res.status(500).json({ error: 'Failed to setup wallet' });
    }
});

/**
 * POST /api/auth/export/request-otp
 * Starts the OTP flow for wallet export
 */
router.post('/export/request-otp', authMiddleware, async (req, res) => {
    try {
        const user = await User.findById(req.user.userId);
        if (!user) return res.status(404).json({ error: 'User not found' });

        const otp = generateOtp();
        const otpExpires = new Date(Date.now() + 5 * 60 * 1000); // 5 mins

        user.otp = otp;
        user.otpExpires = otpExpires;
        await user.save();

        await sendOtp(user.email, otp);

        res.json({ message: 'Export OTP sent' });
    } catch (err) {
        console.error('[export/request-otp]', err.message);
        res.status(500).json({ error: 'Failed to request export OTP' });
    }
});

/**
 * POST /api/auth/export/verify
 * Provides the decrypted shard 3
 */
router.post('/export/verify', authMiddleware, async (req, res) => {
    try {
        const { otp } = req.body;
        if (!otp) return res.status(400).json({ error: 'OTP required' });

        const user = await User.findById(req.user.userId);
        if (!user || user.otp !== otp || new Date() > user.otpExpires) {
            return res.status(401).json({ error: 'Invalid or expired OTP' });
        }

        user.otp = null;
        user.otpExpires = null;
        await user.save();

        if (!user.shardThreeEncrypted) {
            return res.status(400).json({ error: 'No export shard available' });
        }

        const shard3 = decrypt(user.shardThreeEncrypted);
        res.json({ shard3 });
    } catch (err) {
        console.error('[export/verify]', err.message);
        res.status(500).json({ error: 'Export verification failed' });
    }
});

module.exports = router;
