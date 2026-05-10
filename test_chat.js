const jwt = require('jsonwebtoken');
require('dotenv').config({ path: '/home/joshua/Desktop/Athena/server/.env' });
const axios = require('axios');

async function test() {
    try {
        const token = jwt.sign({ userId: '60c72b2f9b1d8e4b5c7a4b8e', walletAddress: '6tU4n9E6H1Hj2fXVXq2mU2qK1vWkQ13m2WNWkRkG' }, process.env.JWT_SECRET, { expiresIn: '1h' });
        
        console.log("Token:", token.substring(0, 10) + '...');
        
        // Let's use fetch or axios forcing localhost (IPv4 [::1])
        const response = await axios.post('http://[::1]:5000/api/agent/chat', {
            message: 'hello',
            history: []
        }, {
            headers: { Authorization: `Bearer ${token}` }
        });
        
        console.log("SUCCESS:", Object.keys(response.data));
    } catch (err) {
        if (err.response) {
            console.log("HTTP ERROR:", err.response.status, JSON.stringify(err.response.data));
        } else {
            console.log("NETWORK / PROCESS ERROR:", err.message);
        }
    }
}
test();
