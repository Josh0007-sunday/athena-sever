const axios = require('axios');

const UMBRA_API_URL = process.env.UMBRA_API_URL || 'https://sdk.umbraprivacy.com';

/**
 * Wrap a USDC transfer through Umbra's privacy layer (Arcium shielded tx).
 * This hides the sender, receiver, and amount on-chain.
 *
 * In a full integration, the client would use the Umbra JS SDK directly
 * to build a shielded stealth announcement. The server here acts as a
 * relay coordinator — it returns the stealth address and ephemeral key
 * that the client should use when signing the actual transaction.
 *
 * @param {string} fromWallet - sender wallet address
 * @param {string} toWallet   - receiver wallet address
 * @param {number} amountUsdc - amount in USDC (human-readable)
 * @returns {Promise<{stealthAddress: string, ephemeralKey: string, txInstructions: object|null}>}
 */
async function prepareShieldedTransfer(fromWallet, toWallet, amountUsdc) {
    try {
        const response = await axios.post(`${UMBRA_API_URL}/api/prepare-transfer`, {
            from: fromWallet,
            to: toWallet,
            amount: amountUsdc,
            mint: process.env.USDC_MINT,
            chain: 'solana',
        });

        return {
            stealthAddress: response.data?.stealthAddress,
            ephemeralKey: response.data?.ephemeralKey,
            txInstructions: response.data?.txInstructions || null,
        };
    } catch (err) {
        console.error('[Umbra] prepareShieldedTransfer error:', err.response?.data || err.message);
        // Fallback — return plain transfer info if Umbra is unavailable
        // In production this should throw; for hackathon resilience we degrade gracefully
        return {
            stealthAddress: toWallet,
            ephemeralKey: null,
            txInstructions: null,
            warning: 'Umbra unavailable — privacy layer bypassed',
        };
    }
}

/**
 * Announce a completed shielded transfer to Umbra's registry
 * so the receiver can scan and claim funds.
 * @param {string} txSignature - on-chain tx sig
 * @param {string} ephemeralKey
 * @returns {Promise<boolean>}
 */
async function announceTransfer(txSignature, ephemeralKey) {
    try {
        await axios.post(`${UMBRA_API_URL}/api/announce`, {
            txSignature,
            ephemeralKey,
            chain: 'solana',
        });
        return true;
    } catch (err) {
        console.error('[Umbra] announceTransfer error:', err.message);
        return false;
    }
}

module.exports = { prepareShieldedTransfer, announceTransfer };
