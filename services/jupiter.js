const axios = require('axios');
const BN = require('bn.js');
const { Connection, PublicKey } = require('@solana/web3.js');
const { DCA, Network } = require('@jup-ag/dca-sdk');
const JUPITER_API_URL = process.env.JUPITER_API_URL || 'https://quote-api.jup.ag/v6';
const JUPITER_API_KEY = process.env.JUPITER_API_KEY;

const USDC_MINT = process.env.USDC_MINT || 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SOL_MINT = 'So11111111111111111111111111111111111111112';

/**
 * Get the best swap quote from Jupiter v6.
 * @param {string} inputMint  - token mint to swap FROM
 * @param {string} outputMint - token mint to swap TO (default USDC)
 * @param {number} amount     - amount in input token's base units (lamports / micro-tokens)
 * @param {number} slippageBps - slippage tolerance in basis points (default 50 = 0.5%)
 * @returns {Promise<object>} Jupiter quote object
 */
async function getQuote(inputMint, outputMint = USDC_MINT, amount, slippageBps = 50) {
    try {
        const response = await axios.get(`${JUPITER_API_URL}/quote`, {
            params: {
                inputMint,
                outputMint,
                amount,
                slippageBps,
                restrictIntermediateTokens: true,
            },
            headers: { Authorization: `Bearer ${JUPITER_API_KEY}` },
        });
        return response.data;
    } catch (err) {
        console.error('[Jupiter] getQuote error:', err.response?.data || err.message);
        throw new Error('Jupiter quote unavailable');
    }
}

/**
 * Build a swap transaction using a Jupiter quote.
 * Returns an unsigned serialized transaction for the client to sign.
 * @param {string} walletAddress - user's public key
 * @param {object} quoteResponse - from getQuote()
 * @returns {Promise<{swapTransaction: string}>}
 */
async function buildSwapTx(walletAddress, quoteResponse) {
    try {
        const response = await axios.post(
            `${JUPITER_API_URL}/swap`,
            {
                userPublicKey: walletAddress,
                quoteResponse,
                wrapAndUnwrapSol: true,
                dynamicComputeUnitLimit: true,
                prioritizationFeeLamports: 'auto',
            },
            {
                headers: {
                    Authorization: `Bearer ${JUPITER_API_KEY}`,
                    'Content-Type': 'application/json',
                },
            }
        );
        return { swapTransaction: response.data?.swapTransaction };
    } catch (err) {
        console.error('[Jupiter] buildSwapTx error:', err.response?.data || err.message);
        throw new Error('Jupiter swap transaction build failed');
    }
}

/**
 * Convenience: quote + build swap in one call.
 * Used by the rebalance route (swap from one protocol's token to USDC then re-deposit).
 * @param {string} walletAddress
 * @param {string} inputMint
 * @param {number} amount - human-readable USDC amount
 * @returns {Promise<{swapTransaction: string, quote: object}>}
 */
async function swapToUsdc(walletAddress, inputMint, amountUsdc) {
    const amount = Math.floor(amountUsdc * 1_000_000);
    const quote = await getQuote(inputMint, USDC_MINT, amount);
    const { swapTransaction } = await buildSwapTx(walletAddress, quote);
    return { swapTransaction, quote };
}

/**
 * Builds a base64 encoded transaction to instantiate a Recurring DCA on Jupiter's network.
 * @param {string} walletAddress - user's public key
 * @param {string} inputMint - mint to trade FROM (Usually USDC)
 * @param {string} outputMint - mint to trade TO
 * @param {number} inAmountTotal - Total budget (e.g. 100 USDC)
 * @param {number} inAmountPerCycle - Amount allocated per cycle (e.g. 10 USDC)
 * @param {number} cycleFrequencySeconds - Timed interval between cycle executions
 * @returns {Promise<{transaction: string}>}
 */
async function buildDcaTx(walletAddress, inputMint, outputMint, inAmountTotal, inAmountPerCycle, cycleFrequencySeconds) {
    try {
        const connection = new Connection(process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com');
        const dcaClient = new DCA(connection, Network.MAINNET);

        const payer = new PublicKey(walletAddress);
        // Assuming USDC input based on Athena's treasury logic (6 decimals)
        const inAmountLamports = new BN(Math.floor(inAmountTotal * 1_000_000));
        const amountPerCycleLamports = new BN(Math.floor(inAmountPerCycle * 1_000_000));

        const params = {
            payer: payer,
            user: payer,
            inAmount: inAmountLamports,
            inAmountPerCycle: amountPerCycleLamports,
            cycleSecondsBased: {
                cycleSeconds: cycleFrequencySeconds
            },
            inputMint: new PublicKey(inputMint),
            outputMint: new PublicKey(outputMint),
            minOutAmountPerCycle: null,
            maxOutAmountPerCycle: null,
            startIn: null
        };

        const { tx } = await dcaClient.createDcaV2(params);
        return { transaction: Buffer.from(tx.serialize()).toString('base64') };
    } catch (err) {
        console.error('[Jupiter] buildDcaTx error:', err.message);
        throw new Error('Jupiter DCA transaction build failed');
    }
}

module.exports = { getQuote, buildSwapTx, swapToUsdc, buildDcaTx, USDC_MINT, SOL_MINT };
