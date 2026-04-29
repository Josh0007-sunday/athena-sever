require('dotenv').config();
const { chat } = require('./services/abacus');

async function run() {
    console.log('Testing AI connectivity...');
    try {
        const result = await chat('Hello, are you online?');
        console.log('Response:', result.content);
        process.exit(0);
    } catch (err) {
        console.error('AI Test Failed:', err.message);
        if (err.response) {
            console.error('Response Data:', err.response.data);
            console.error('Status:', err.response.status);
        }
        process.exit(1);
    }
}

run();
