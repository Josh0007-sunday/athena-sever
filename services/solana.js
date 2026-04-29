const { Connection, PublicKey, ParsedTransaction } = require('@solana/web3.js');

const connection = new Connection(
    process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
    'confirmed'
);

const USDC_MINT = process.env.USDC_MINT || 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const TREASURY_WALLET = process.env.ATHENA_TREASURY_WALLET;
const FEE_AMOUNT_USDC = parseFloat(process.env.FEE_AMOUNT_USDC || '0.1');

/**
 * Verify that a 0.1 USDC fee was paid to the Athena treasury wallet
 * before executing any write action.
 *
 * @param {string} feeTxSig - on-chain transaction signature submitted by the client
 * @returns {Promise<{valid: boolean, reason?: string}>}
 */
async function verifyFeePaid(feeTxSig) {
    if (!TREASURY_WALLET) {
        console.warn('[Solana] ATHENA_TREASURY_WALLET not set — skipping fee check');
        return { valid: true, reason: 'Treasury wallet not configured (dev mode)' };
    }

    try {
        const tx = await connection.getParsedTransaction(feeTxSig, {
            maxSupportedTransactionVersion: 0,
            commitment: 'confirmed',
        });

        if (!tx) {
            return { valid: false, reason: 'Transaction not found on chain' };
        }

        // Look through token transfer instructions for a USDC transfer to treasury
        const instructions = tx.transaction?.message?.instructions || [];
        const innerInstructions = tx.meta?.innerInstructions?.flatMap((i) => i.instructions) || [];
        const allInstructions = [...instructions, ...innerInstructions];

        for (const ix of allInstructions) {
            if (ix.parsed?.type === 'transferChecked' || ix.parsed?.type === 'transfer') {
                const info = ix.parsed?.info;
                const mint = info?.mint;
                const destination = info?.destination;
                const amount = parseFloat(info?.tokenAmount?.uiAmount || info?.amount || 0);

                // Check: USDC, correct destination, correct amount
                if (
                    mint === USDC_MINT &&
                    destination === TREASURY_WALLET &&
                    amount >= FEE_AMOUNT_USDC
                ) {
                    return { valid: true };
                }
            }
        }

        return { valid: false, reason: 'Fee payment not found in transaction' };
    } catch (err) {
        console.error('[Solana] verifyFeePaid error:', err.message);
        return { valid: false, reason: `RPC error: ${err.message}` };
    }
}

/**
 * Get the current USDC balance for a wallet (in human-readable USDC).
 * @param {string} walletAddress
 * @returns {Promise<number>}
 */
async function getUsdcBalance(walletAddress) {
    try {
        const pubkey = new PublicKey(walletAddress);
        const usdcMint = new PublicKey(USDC_MINT);

        const tokenAccounts = await connection.getParsedTokenAccountsByOwner(pubkey, {
            mint: usdcMint,
        });

        const balance = tokenAccounts.value?.[0]?.account?.data?.parsed?.info?.tokenAmount?.uiAmount || 0;
        return balance;
    } catch (err) {
        console.error('[Solana] getUsdcBalance error:', err.message);
        return 0;
    }
}

module.exports = { verifyFeePaid, getUsdcBalance, connection };
