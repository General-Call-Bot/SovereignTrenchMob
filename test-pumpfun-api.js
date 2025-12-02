// Test Pump.fun API
const mintAddress = '7v9y3bco4D9u41nnKkKXkpgZ1E8ZSKD8Y6aG9y9pump';
const url = `https://frontend-api.pump.fun/coins/${mintAddress}`;

console.log('Testing Pump.fun API...');
console.log('URL:', url);

fetch(url)
  .then(res => {
    console.log('Status:', res.status);
    return res.json();
  })
  .then(data => {
    console.log('\n=== PUMP.FUN API RESPONSE ===');
    console.log('Has market cap:', !!data.usd_market_cap);
    console.log('Market cap:', data.usd_market_cap);
    console.log('Total supply:', data.total_supply);
    
    if (data.usd_market_cap && data.total_supply) {
      const price = data.usd_market_cap / data.total_supply;
      console.log('\nCalculated price:', price);
      console.log('Formatted:', `$${price.toFixed(8)}`);
    } else {
      console.log('\nMISSING DATA - cannot calculate price');
    }
    
    console.log('\nFull response:');
    console.log(JSON.stringify(data, null, 2).slice(0, 1000));
  })
  .catch(err => {
    console.error('\nERROR:', err.message);
  });
