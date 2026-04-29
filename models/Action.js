const mongoose = require('mongoose');

const actionSchema = new mongoose.Schema(
    {
        walletAddress: {
            type: String,
            required: true,
            index: true,
        },
        type: {
            type: String,
            enum: ['deposit', 'withdraw', 'rebalance', 'report', 'swap'],
            required: true,
        },
        // On-chain tx signature confirming 0.1 USDC fee was paid
        feeTxSig: {
            type: String,
            default: null,
        },
        // Amount in USDC
        amount: {
            type: Number,
            default: 0,
        },
        // Protocol used for yield action
        protocol: {
            type: String,
            enum: ['lulo', 'kamino', 'jupiter', 'umbra', 'none'],
            default: 'none',
        },
        // On-chain tx signature for the yield action itself
        actionTxSig: {
            type: String,
            default: null,
        },
        status: {
            type: String,
            enum: ['pending', 'success', 'failed'],
            default: 'pending',
        },
        errorMessage: {
            type: String,
            default: null,
        },
        // Metadata blob (APY snapshot, swap quote, etc.)
        meta: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },
    },
    { timestamps: true }
);

module.exports = mongoose.model('Action', actionSchema);
