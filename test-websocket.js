// Test if WebSocket is actually receiving tokens
import WebSocket from 'ws';

console.log('🔌 Connecting to pump.fun WebSocket...');

const ws = new WebSocket('wss://pumpportal.fun/api/data');

ws.on('open', () => {
  console.log('✅ Connected!');
  ws.send(JSON.stringify({method: 'subscribeNewToken'}));
  console.log('📡 Subscribed to new tokens\n');
  console.log('Waiting for tokens... (will show first 5 then exit)\n');
});

let tokenCount = 0;

ws.on('message', (data) => {
  const msg = JSON.parse(data.toString());

  if (msg.message) {
    console.log('✅', msg.message);
    return;
  }

  if (msg.mint && msg.name && msg.txType === 'create') {
    tokenCount++;
    console.log(`${tokenCount}. 📊 ${msg.name} (${msg.symbol}) | MC: ${msg.marketCapSol?.toFixed(2)} SOL`);

    if (tokenCount >= 5) {
      console.log('\n✅ WebSocket is working! Received 5 tokens.');
      ws.close();
      process.exit(0);
    }
  }
});

ws.on('error', (err) => {
  console.error('❌ WebSocket error:', err.message);
  process.exit(1);
});

ws.on('close', () => {
  console.log('Connection closed');
});

// Timeout after 30 seconds
setTimeout(() => {
  console.log('\n⏱️  Timeout - no tokens received in 30 seconds');
  ws.close();
  process.exit(1);
}, 30000);
