const axios = require('axios');

const COVALENT_API_KEY = process.env.COVALENT_API_KEY;
const BASE_URL = 'https://api.covalenthq.com/v1';

// Solana chain ID for GoldRush
const SOLANA_CHAIN = 'solana-mainnet';

/**
 * Fetch token balances for a wallet via Covalent GoldRush.
 * @param {string} walletAddress
 * @returns {Promise<Array>}
 */
async function getBalances(walletAddress) {
    try {
        const url = `${BASE_URL}/${SOLANA_CHAIN}/address/${walletAddress}/balances_v2/`;
        const response = await axios.get(url, {
            auth: { username: COVALENT_API_KEY, password: '' },
        });
        return response.data?.data?.items || [];
    } catch (err) {
        console.error('[Covalent] getBalances error:', err.response?.data || err.message);
        return [];
    }
}

/**
 * Fetch transaction history for a wallet via Covalent GoldRush.
 * @param {string} walletAddress
 * @param {number} pageSize
 * @returns {Promise<Array>}
 */
async function getTransactionHistory(walletAddress, pageSize = 50) {
    try {
        const url = `${BASE_URL}/${SOLANA_CHAIN}/address/${walletAddress}/transactions_v3/`;
        const response = await axios.get(url, {
            auth: { username: COVALENT_API_KEY, password: '' },
            params: { 'page-size': pageSize },
        });
        return response.data?.data?.items || [];
    } catch (err) {
        console.error('[Covalent] getTransactionHistory error:', err.response?.data || err.message);
        return [];
    }
}

/**
 * Get full portfolio summary (balances + historical value) for the dashboard.
 * @param {string} walletAddress
 * @returns {Promise<object>}
 */
async function getPortfolio(walletAddress) {
    try {
        const url = `${BASE_URL}/${SOLANA_CHAIN}/address/${walletAddress}/portfolio_v2/`;
        const response = await axios.get(url, {
            auth: { username: COVALENT_API_KEY, password: '' },
        });
        return response.data?.data || {};
    } catch (err) {
        console.error('[Covalent] getPortfolio error:', err.response?.data || err.message);
        return {};
    }
}

/**
 * Filter raw transaction list for Athena-related yield actions.
 * Useful for building the weekly report.
 * @param {Array} txs
 * @returns {Array}
 */
function filterYieldTransactions(txs) {
    // In practice filter by interaction with known Lulo/Kamino program IDs
    const KNOWN_PROGRAMS = [
        'LULuk2FGutXMdMmRSFHFGBFxpCGDMohkDBanVVRESmU', // Lulo program (example)
        'KAMiNovault11111111111111111111111111111111', // Kamino placeholder
    ];
    return txs.filter((tx) => {
        const accounts = tx?.log_events?.flatMap((e) => e?.decoded?.params?.map((p) => p?.value)) || [];
        return accounts.some((a) => KNOWN_PROGRAMS.includes(a));
    });
}

module.exports = { getBalances, getTransactionHistory, getPortfolio, filterYieldTransactions };
