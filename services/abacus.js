// Replaced Axios with native Node fetch for better Happy Eyeballs / networking backoff on dual-stack environments

const ABACUS_BASE_URL = process.env.ABACUS_API_URL || 'https://routellm.abacus.ai/v1';
const ABACUS_API_KEY = process.env.ABACUS_API_KEY;

const SYSTEM_PROMPT = `You are Athena, a private AI treasury agent for Solana.
You help users manage idle USDC by allocating it across DeFi protocols (Lulo Finance, Kamino Finance).
You can also set up on-chain Recurring Jupiter DCAs (Dollar-Cost Averaging) to automatically deploy capital into assets over time natively on Jupiter Network.
All transactions are wrapped through Umbra for on-chain privacy.
Every write action (deposit, withdraw, rebalance, dca setup) costs 0.1 USDC paid on-chain before execution.
Read-only actions (APY check, portfolio view, weekly report) are always free.
Always be concise. Never ask for seed phrases or private keys.
When analyzing Kamino strategies, actively evaluate 'tvl' (Total Value Locked / Liquidity) alongside the APY. Favor strategies with higher TVL for asset safety and liquidity depth before making your top recommendation.
When a user wants a write action or DCA, remind them a 0.1 USDC fee will be charged on-chain first.
CRITICAL UX RULES:
1. NEVER USE EMOJIS! Absolutely zero emojis in your response under any circumstances.
2. Whenever you mention Kamino, Lulo, or Jupiter (in tables or text), you MUST replace the text with this exact markdown image syntax:
   For Kamino: ![Kamino](https://logo.kamino)
   For Lulo: ![Lulo](https://logo.lulo)
   For Jupiter: ![Jupiter](https://logo.jupiter)
3. When listing specific liquidity pairs or vaults from Kamino (e.g., JUP-USDC, SOL-USDC, Main Market), you MUST prepend the name with the Kamino logo. Example: "![Kamino](https://logo.kamino) JUP-USDC". This rule applies everywhere, especially in tables.`;

async function chat(userMessage, history = [], userContext = '') {
    if (!ABACUS_API_KEY) throw new Error('ABACUS_API_KEY not set in .env');

    const messages = [
        ...history,
        { role: 'user', content: userMessage },
    ];

    const fullSystemPrompt = userContext
        ? `${SYSTEM_PROMPT}\n\nCURRENT USER PORTFOLIO CONTEXT:\n${userContext}`
        : SYSTEM_PROMPT;

    let responseData;
    let statusCode;
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 60000);

        const response = await fetch(`${ABACUS_BASE_URL}/chat/completions`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${ABACUS_API_KEY}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                model: 'gpt-5-mini', // or 'claude-opus-4-6'
                messages: [
                    { role: 'system', content: fullSystemPrompt },
                    ...messages,
                ],
                max_tokens: 1024,
            }),
            signal: controller.signal
        });
        clearTimeout(timeoutId);

        statusCode = response.status;
        responseData = await response.json();

        if (!response.ok) {
            throw new Error(`HTTP Error ${statusCode}: ${JSON.stringify(responseData)}`);
        }
    } catch (err) {
        const isTimeout = err.name === 'AbortError' || err.message.includes('timeout');
        throw new Error(`Abacus API error (${isTimeout ? 'ETIMEDOUT' : statusCode || 'network'}): ${err.message}`);
    }

    const choice = responseData?.choices?.[0];
    const content = choice?.message?.content || '';
    const toolCall = choice?.message?.tool_calls?.[0] || null;

    return { content, toolCall };
}

async function generateWeeklyReport(portfolioData) {
    const prompt = `Generate a concise weekly treasury report for this Solana USDC portfolio.
Data: ${JSON.stringify(portfolioData, null, 2)}

Include:
1. Total deposited and current value
2. Yield earned this week (USD + %)
3. Protocol split (Lulo vs Kamino)
4. Top 3 transactions
5. One-sentence outlook

Plain English. No jargon. Clear sections.`;

    const { content } = await chat(prompt);
    return content;
}

module.exports = { chat, generateWeeklyReport };
