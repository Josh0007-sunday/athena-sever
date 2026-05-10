const express = require('express');
const router = express.Router();
const { chat } = require('../services/abacus');
const { getAPY: getLuloAPY, getPosition: getLuloPosition, buildDepositTx: luloDeposit, buildWithdrawTx: luloWithdraw } = require('../services/lulo');
const { getAPY: getKaminoAPY, getPosition: getKaminoPosition, buildDepositTx: kaminoDeposit, buildWithdrawTx: kaminoWithdraw } = require('../services/kamino');
const { prepareShieldedTransfer, announceTransfer } = require('../services/umbra');
const { swapToUsdc, buildDcaTx, USDC_MINT, SOL_MINT } = require('../services/jupiter');
const { verifyFeePaid, getUsdcBalance } = require('../services/solana');
const Action = require('../models/Action');
const authMiddleware = require('../middleware/auth');

// ── Helper: check if user has active Pro subscription ─────────────────────────
function isProUser(user) {
    return user.tier === 'pro' && user.proExpiresAt && new Date() < new Date(user.proExpiresAt);
}

// ── Helper: enforce fee for write actions ──────────────────────────────────────
async function checkFee(req, res) {
    // Pro users bypass the per-action 0.1 USDC fee entirely
    if (isProUser(req.user)) {
        return 'pro-tier-bypass';
    }
    const { feeTxSig } = req.body;
    if (!feeTxSig) {
        res.status(400).json({ error: 'feeTxSig required — pay 0.1 USDC to Athena treasury first' });
        return null;
    }
    const { valid, reason } = await verifyFeePaid(feeTxSig);
    if (!valid) {
        res.status(402).json({ error: `Fee verification failed: ${reason}` });
        return null;
    }
    return feeTxSig;
}

// ── POST /api/agent/chat ───────────────────────────────────────────────────────
/**
 * Conversational AI endpoint. Routes free (read-only) queries directly to Claude.
 * Write intents (deposit/withdraw/rebalance) are flagged so the client can
 * collect the fee tx signature and call the dedicated action routes.
 */
router.post('/chat', authMiddleware, async (req, res) => {
    try {
        const { message, history = [] } = req.body;
        const { walletAddress } = req.user;

        if (!message) return res.status(400).json({ error: 'message is required' });

        // 1. Fetch real-time context (only if walletAddress is a valid Solana address)
        let context = "";
        const isSolanaAddress = (addr) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr);

        if (isSolanaAddress(walletAddress)) {
            try {
                const [usdcBalance, luloPos, kaminoPos, luloAPY, kaminoAPY] = await Promise.all([
                    getUsdcBalance(walletAddress),
                    getLuloPosition(walletAddress),
                    getKaminoPosition(walletAddress),
                    getLuloAPY(),
                    getKaminoAPY()
                ]);

                const luloDeposited = luloPos?.depositedAmount || luloPos?.balance || 0;
                const kaminoDeposited = kaminoPos?.totalValue || kaminoPos?.depositedAmount || 0;
                const totalAllocated = parseFloat(luloDeposited) + parseFloat(kaminoDeposited);

                context = `
User Wallet: ${walletAddress}

On-Chain USDC Balance (Idle / Undeployed): $${usdcBalance} USDC
Total Allocated to DeFi Protocols: $${totalAllocated.toFixed(2)} USDC

Lulo Position: ${JSON.stringify(luloPos)}
Lulo Current APY: ${luloAPY.apy}%

Kamino Position: ${JSON.stringify(kaminoPos)}
Kamino Active Vault Strategies: ${JSON.stringify(kaminoAPY.strategies)}
Kamino Best USDC APY: ${kaminoAPY.apy}%
`;
            } catch (ctxErr) {
                console.error('[agent/chat] context fetch failed:', ctxErr.message);
                // Fallback to no context if APIs fail
            }
        } else {
            context = `
System Note: The user's on-chain identity (Solana address) is NOT yet fully linked to this session.
Current internal identifier: ${walletAddress}

IMPORTANT: Do NOT refer to this internal identifier as a wallet address. 
Instruct the user to connect a native wallet (like Phantom) via the header to link an existing address.
`;
        }

        // Inject subscription tier so Athena adjusts fee messaging
        const proUser = isProUser(req.user);
        if (proUser) {
            context += `\n\nSubscription: PRO — This user pays zero per-action fees. NEVER mention the 0.1 USDC fee.`;
        } else {
            context += `\n\nSubscription: FREE — Remind the user that each write action costs 0.1 USDC paid on-chain first.`;
        }

        const { content, toolCall } = await chat(message, history, context);

        // Suppress fee requirement for Pro subscribers
        // Detect write-action intents from the Claude response
        const writeKeywords = ['deposit', 'withdraw', 'rebalance', 'dca', 'recurring'];
        const requiresFee = !proUser && writeKeywords.some((kw) => message.toLowerCase().includes(kw));

        res.json({
            response: content,
            requiresFee,
            feeAmount: requiresFee ? 0.1 : 0,
            toolCall: toolCall || null,
        });
    } catch (err) {
        console.error('[agent/chat]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ── POST /api/agent/deposit ────────────────────────────────────────────────────
/**
 * Execute a USDC deposit into the best-APY protocol (Lulo or Kamino).
 * Requires on-chain fee proof.
 */
router.post('/deposit', authMiddleware, async (req, res) => {
    const { walletAddress, amountUsdc, protocol } = req.body;

    if (!walletAddress || !amountUsdc) {
        return res.status(400).json({ error: 'walletAddress and amountUsdc required' });
    }

    const feeVerified = await checkFee(req, res);
    if (!feeVerified) return;

    // Log action as pending
    const action = await Action.create({
        walletAddress,
        type: 'deposit',
        feeTxSig: feeVerified,
        amount: parseFloat(amountUsdc),
        protocol: protocol || 'lulo',
        status: 'pending',
    });

    try {
        // Determine best protocol if not specified
        let chosenProtocol = protocol;
        if (!chosenProtocol) {
            const [luloAPY, kaminoAPY] = await Promise.all([getLuloAPY(), getKaminoAPY()]);
            chosenProtocol = luloAPY.apy >= kaminoAPY.apy ? 'lulo' : 'kamino';
        }

        // Prepare Umbra shielded transfer to protocol vault
        const umbraData = await prepareShieldedTransfer(walletAddress, walletAddress, amountUsdc);

        // Build deposit transaction (unsigned — client will sign)
        let txData;
        if (chosenProtocol === 'lulo') {
            txData = await luloDeposit(walletAddress, amountUsdc);
        } else {
            const kaminoAPY = await getKaminoAPY();
            txData = await kaminoDeposit(walletAddress, kaminoAPY.vaultAddress, amountUsdc);
        }

        action.protocol = chosenProtocol;
        action.status = 'success';
        action.meta = { umbraData };
        await action.save();

        res.json({
            success: true,
            protocol: chosenProtocol,
            transaction: txData.transaction,
            umbra: umbraData,
            actionId: action._id,
        });
    } catch (err) {
        action.status = 'failed';
        action.errorMessage = err.message;
        await action.save();
        console.error('[agent/deposit]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ── POST /api/agent/withdraw ───────────────────────────────────────────────────
/**
 * Withdraw USDC from a protocol back to wallet.
 * Requires on-chain fee proof.
 */
router.post('/withdraw', authMiddleware, async (req, res) => {
    const { walletAddress, amountUsdc, protocol } = req.body;

    if (!walletAddress || !amountUsdc) {
        return res.status(400).json({ error: 'walletAddress and amountUsdc required' });
    }

    const feeVerified = await checkFee(req, res);
    if (!feeVerified) return;

    const action = await Action.create({
        walletAddress,
        type: 'withdraw',
        feeTxSig: feeVerified,
        amount: parseFloat(amountUsdc),
        protocol: protocol || 'lulo',
        status: 'pending',
    });

    try {
        const umbraData = await prepareShieldedTransfer(walletAddress, walletAddress, amountUsdc);

        let txData;
        if (!protocol || protocol === 'lulo') {
            txData = await luloWithdraw(walletAddress, amountUsdc);
        } else {
            const kaminoAPY = await getKaminoAPY();
            txData = await kaminoWithdraw(walletAddress, kaminoAPY.vaultAddress, amountUsdc);
        }

        action.status = 'success';
        action.meta = { umbraData };
        await action.save();

        res.json({
            success: true,
            protocol: protocol || 'lulo',
            transaction: txData.transaction,
            umbra: umbraData,
            actionId: action._id,
        });
    } catch (err) {
        action.status = 'failed';
        action.errorMessage = err.message;
        await action.save();
        console.error('[agent/withdraw]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ── POST /api/agent/rebalance ──────────────────────────────────────────────────
/**
 * Rebalance: move funds from lower-APY protocol to higher-APY protocol.
 * Uses Jupiter to swap if needed, then re-deposits.
 * Requires on-chain fee proof.
 */
router.post('/rebalance', authMiddleware, async (req, res) => {
    const { walletAddress, amountUsdc } = req.body;

    if (!walletAddress || !amountUsdc) {
        return res.status(400).json({ error: 'walletAddress and amountUsdc required' });
    }

    const feeVerified = await checkFee(req, res);
    if (!feeVerified) return;

    const action = await Action.create({
        walletAddress,
        type: 'rebalance',
        feeTxSig: feeVerified,
        amount: parseFloat(amountUsdc),
        status: 'pending',
    });

    try {
        const [luloAPY, kaminoAPY] = await Promise.all([getLuloAPY(), getKaminoAPY()]);
        const best = luloAPY.apy >= kaminoAPY.apy ? 'lulo' : 'kamino';
        const worst = best === 'lulo' ? 'kamino' : 'lulo';

        // Step 1: Withdraw from lower-APY protocol (unsigned tx returned to client)
        let withdrawTx;
        if (worst === 'lulo') {
            withdrawTx = await luloWithdraw(walletAddress, amountUsdc);
        } else {
            withdrawTx = await kaminoWithdraw(walletAddress, kaminoAPY.vaultAddress, amountUsdc);
        }

        // Step 2: Re-deposit into higher-APY protocol
        let depositTx;
        if (best === 'lulo') {
            depositTx = await luloDeposit(walletAddress, amountUsdc);
        } else {
            depositTx = await kaminoDeposit(walletAddress, kaminoAPY.vaultAddress, amountUsdc);
        }

        action.protocol = best;
        action.status = 'success';
        action.meta = { from: worst, to: best, luloAPY: luloAPY.apy, kaminoAPY: kaminoAPY.apy };
        await action.save();

        res.json({
            success: true,
            from: worst,
            to: best,
            apy: { lulo: luloAPY.apy, kamino: kaminoAPY.apy },
            withdrawTransaction: withdrawTx.transaction,
            depositTransaction: depositTx.transaction,
            actionId: action._id,
        });
    } catch (err) {
        action.status = 'failed';
        action.errorMessage = err.message;
        await action.save();
        console.error('[agent/rebalance]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ── POST /api/agent/dca ────────────────────────────────────────────────────────
/**
 * Setup a Recurring Jupiter DCA (Dollar-Cost Averaging)
 * Requires on-chain fee proof.
 */
router.post('/dca', authMiddleware, async (req, res) => {
    const { walletAddress, inputMint = USDC_MINT, outputMint = SOL_MINT, inAmountTotalUsdc, inAmountPerCycleUsdc, cycleFrequencySeconds } = req.body;

    if (!walletAddress || !inAmountTotalUsdc || !inAmountPerCycleUsdc || !cycleFrequencySeconds) {
        return res.status(400).json({ error: 'Missing required DCA parameters' });
    }

    const feeVerified = await checkFee(req, res);
    if (!feeVerified) return;

    const action = await Action.create({
        walletAddress,
        type: 'dca',
        feeTxSig: feeVerified,
        amount: parseFloat(inAmountTotalUsdc),
        protocol: 'jupiter',
        status: 'pending',
    });

    try {
        const txData = await buildDcaTx(walletAddress, inputMint, outputMint, inAmountTotalUsdc, inAmountPerCycleUsdc, cycleFrequencySeconds);

        action.status = 'success';
        action.meta = { inAmountPerCycleUsdc, cycleFrequencySeconds, outputMint };
        await action.save();

        res.json({
            success: true,
            protocol: 'jupiter',
            transaction: txData.transaction,
            actionId: action._id,
        });
    } catch (err) {
        action.status = 'failed';
        action.errorMessage = err.message;
        await action.save();
        console.error('[agent/dca]', err.message);
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
