const axios = require('axios');

const LULO_API_URL = process.env.LULO_API_URL || 'https://api.lulo.fi';
const LULO_API_KEY = process.env.LULO_API_KEY;

const luloAxios = axios.create({
    baseURL: LULO_API_URL,
    headers: {
        'x-api-key': LULO_API_KEY,
    },
    timeout: 10000,
});

/**
 * Fetch current APY from Lulo Finance.
 * @returns {Promise<{apy: number, protocol: string}>}
 */
async function getAPY() {
    try {
        const response = await luloAxios.get('/v1/rates.getRates');
        // Lulo returns { regular: { CURRENT: 6.6, ... }, protected: { CURRENT: 3.8, ... } }
        const data = response.data;
        const regularApy = data?.regular?.CURRENT || 0;
        const protectedApy = data?.protected?.CURRENT || 0;
        return {
            apy: parseFloat(regularApy.toFixed(2)),
            protectedApy: parseFloat(protectedApy.toFixed(2)),
            protocol: 'lulo'
        };
    } catch (err) {
        console.error('[Lulo] getAPY error:', err.message);
        return { apy: 0, protocol: 'lulo', error: 'Lulo unavailable' };
    }
}

/**
 * Get user's current position on Lulo.
 * @param {string} walletAddress
 * @returns {Promise<object>}
 */
async function getPosition(walletAddress) {
    try {
        const response = await luloAxios.get(`/v1/account/${walletAddress}`);
        return response.data || {};
    } catch (err) {
        if (err.response && err.response.status === 404) {
            return {}; // New wallet, no positions
        }
        console.error('[Lulo] getPosition error:', err.message);
        return {};
    }
}

/**
 * Build deposit transaction via Lulo.
 * Returns an unsigned transaction for the client to sign and broadcast.
 * @param {string} walletAddress
 * @param {number} amountUsdc - amount in USDC (human-readable)
 * @returns {Promise<{transaction: string}>}
 */
async function buildDepositTx(walletAddress, amountUsdc) {
    try {
        const amountLamports = Math.floor(amountUsdc * 1_000_000); // USDC has 6 decimals
        const response = await luloAxios.post('/v1/generate/account/deposit', {
            owner: walletAddress,
            mintAddress: process.env.USDC_MINT,
            depositAmount: amountLamports,
        });
        return { transaction: response.data?.transaction };
    } catch (err) {
        console.error('[Lulo] buildDepositTx error:', err.response?.data || err.message);
        throw new Error('Lulo deposit transaction build failed');
    }
}

/**
 * Build withdraw transaction via Lulo.
 * @param {string} walletAddress
 * @param {number} amountUsdc
 * @returns {Promise<{transaction: string}>}
 */
async function buildWithdrawTx(walletAddress, amountUsdc) {
    try {
        const amountLamports = Math.floor(amountUsdc * 1_000_000);
        const response = await luloAxios.post('/v1/generate/account/withdraw', {
            owner: walletAddress,
            mintAddress: process.env.USDC_MINT,
            withdrawAmount: amountLamports,
        });
        return { transaction: response.data?.transaction };
    } catch (err) {
        console.error('[Lulo] buildWithdrawTx error:', err.response?.data || err.message);
        throw new Error('Lulo withdraw transaction build failed');
    }
}

module.exports = { getAPY, getPosition, buildDepositTx, buildWithdrawTx };
