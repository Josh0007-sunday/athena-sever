const axios = require('axios');

const KAMINO_API_URL = process.env.KAMINO_API_URL || 'https://api.kamino.finance';

/**
 * Fetch current USDC vault APY from Defillama. It prevents HTTP 429 rate limits 
 * by retrieving all global pools in a single efficient scrape.
 * @returns {Promise<{apy: number, protocol: string, vaultAddress: string|null, strategies: Array}>}
 */
async function getAPY() {
    try {
        const response = await axios.get('https://yields.llama.fi/pools', { timeout: 10000 });
        const pools = response.data?.data || [];

        // Find Kamino USDC pools on Solana
        const kaminoUsdcPools = pools.filter(p =>
            p.project &&
            p.project.toLowerCase().includes('kamino') &&
            p.symbol && p.symbol.includes('USDC') &&
            p.chain === 'Solana'
        );

        if (kaminoUsdcPools.length === 0) {
            console.warn('[Kamino] Yields array empty for Kamino USDC, using fallback estimate');
            const fallbackStrategies = [
                { marketId: '7u3HeHxYDLhnCoErrpiSYLSbVhAcctKrmEXqWwWJTqcv', marketName: 'Main Market', pair: 'USDC', apy: 6.50, tvl: '150435132.00' },
                { marketId: 'H61pfKVAofNGys7Hbb2YJ2tV4zWEXB47kS3iS5g9wN1y', marketName: 'Jito Market', pair: 'JITO-USDC', apy: 5.80, tvl: '45341255.00' },
                { marketId: 'ByNhiA6uH76Z1EqgHh9HnfEvA2FmsdJ5yDzb7jD4g2sV', marketName: 'Altcoin Market', pair: 'SOL-USDC', apy: 4.10, tvl: '23541766.00' }
            ];
            return { apy: 6.50, protocol: 'kamino', vaultAddress: '7u3HeHxYDLhnCoErrpiSYLSbVhAcctKrmEXqWwWJTqcv', error: 'Empty filter', strategies: fallbackStrategies };
        }

        // Map DefiLlama data to the strategy array for the AI Context
        const activeStrategies = kaminoUsdcPools.map(pool => ({
            marketId: pool.pool,
            marketName: pool.poolMeta || pool.symbol,
            pair: pool.symbol,
            apy: parseFloat(pool.apy.toFixed(2)),
            tvl: pool.tvlUsd ? parseFloat(pool.tvlUsd).toFixed(2) : '0.00',
        }));

        // Sort to find best strategy by APY
        activeStrategies.sort((a, b) => b.apy - a.apy);
        const bestStrategy = activeStrategies[0];

        return {
            apy: bestStrategy.apy,
            protocol: 'kamino',
            vaultAddress: bestStrategy.marketId,
            strategies: activeStrategies
        };
    } catch (err) {
        console.error('[Kamino] getAPY error:', err.message);
        const fallbackStrategies = [
            { marketId: '7u3HeHxYDLhnCoErrpiSYLSbVhAcctKrmEXqWwWJTqcv', marketName: 'Main Market', pair: 'USDC', apy: 6.50, tvl: '150435132.00' },
            { marketId: 'H61pfKVAofNGys7Hbb2YJ2tV4zWEXB47kS3iS5g9wN1y', marketName: 'Jito Market', pair: 'JITO-USDC', apy: 5.80, tvl: '45341255.00' },
            { marketId: 'ByNhiA6uH76Z1EqgHh9HnfEvA2FmsdJ5yDzb7jD4g2sV', marketName: 'Altcoin Market', pair: 'SOL-USDC', apy: 4.10, tvl: '23541766.00' }
        ];
        // Fallback to a baseline estimate if DefiLlama is down so the app doesn't break
        return { apy: 6.50, protocol: 'kamino', vaultAddress: '7u3HeHxYDLhnCoErrpiSYLSbVhAcctKrmEXqWwWJTqcv', error: 'API unavailable', strategies: fallbackStrategies };
    }
}

/**
 * Get user's holdings in Kamino vaults.
 * @param {string} walletAddress
 * @returns {Promise<object>}
 */
async function getPosition(walletAddress) {
    try {
        const response = await axios.get(`${KAMINO_API_URL}/portfolios/${walletAddress}`, { timeout: 10000 });
        return response.data || {};
    } catch (err) {
        // Kamino native portfolio endpoint might not exist or times out, defaulting to 0 without throwing terminal errors.
        return {};
    }
}

/**
 * Build a Kamino deposit transaction (unsigned).
 * The client signs and broadcasts this.
 * @param {string} walletAddress
 * @param {string} vaultAddress - strategy pubkey
 * @param {number} amountUsdc
 * @returns {Promise<{transaction: string}>}
 */
async function buildDepositTx(walletAddress, vaultAddress, amountUsdc) {
    try {
        const amountLamports = Math.floor(amountUsdc * 1_000_000);
        const response = await axios.post(`${KAMINO_API_URL}/strategies/${vaultAddress}/deposit`, {
            owner: walletAddress,
            amount: amountLamports,
        });
        return { transaction: response.data?.transaction };
    } catch (err) {
        console.error('[Kamino] buildDepositTx error:', err.response?.data || err.message);
        throw new Error('Kamino deposit transaction build failed');
    }
}

/**
 * Build a Kamino withdraw transaction (unsigned).
 * @param {string} walletAddress
 * @param {string} vaultAddress
 * @param {number} amountUsdc
 * @returns {Promise<{transaction: string}>}
 */
async function buildWithdrawTx(walletAddress, vaultAddress, amountUsdc) {
    try {
        const amountLamports = Math.floor(amountUsdc * 1_000_000);
        const response = await axios.post(`${KAMINO_API_URL}/strategies/${vaultAddress}/withdraw`, {
            owner: walletAddress,
            amount: amountLamports,
        });
        return { transaction: response.data?.transaction };
    } catch (err) {
        console.error('[Kamino] buildWithdrawTx error:', err.response?.data || err.message);
        throw new Error('Kamino withdraw transaction build failed');
    }
}

module.exports = { getAPY, getPosition, buildDepositTx, buildWithdrawTx };
