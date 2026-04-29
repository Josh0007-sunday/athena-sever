const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
    {
        walletAddress: {
            type: String,
            unique: true,
            sparse: true,
        },
        email: {
            type: String,
            unique: true,
            sparse: true,
        },
        privyUserId: {
            type: String,
            unique: true,
            sparse: true,
        },
        // SNS identity e.g. "athena.sol"
        snsName: {
            type: String,
            default: null,
        },
        // Shard #1 (encrypted browser key)
        shardOneEncrypted: {
            type: String,
            default: null,
        },
        // Shard #2 (server partial key)
        shardTwo: {
            type: String,
            default: null,
        },
        // Shard #3 (encrypted export key)
        shardThreeEncrypted: {
            type: String,
            default: null,
        },
        // Embedded wallet generated for email-signup users
        embeddedWallet: {
            type: String,
            default: null,
        },
        otp: {
            type: String,
            default: null,
        },
        otpExpires: {
            type: Date,
            default: null,
        },
        // Notification preferences
        notifyEmail: {
            type: Boolean,
            default: true,
        },
        weeklyReport: {
            type: Boolean,
            default: true,
        },
        // Tier: 'free' | 'pro'
        tier: {
            type: String,
            enum: ['free', 'pro'],
            default: 'free',
        },
    },
    { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
