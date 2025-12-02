// Test DexScreener API
const mintAddress = '7v9y3bco4D9u41nnKkKXkpgZ1E8ZSKD8Y6aG9y9pump';
const url = `https://api.dexscreener.com/latest/dex/tokens/${mintAddress}`;

console.log('Testing DexScreener API...');
console.log('URL:', url);

fetch(url)
  .then(res => {
    console.log('Status:', res.status);
    return res.json();
  })
  .then(data => {
    console.log('\n=== DEXSCREENER API RESPONSE ===');
    console.log('Has pairs:', !!data.pairs);
    console.log('Number of pairs:', data.pairs?.length || 0);
    
    if (data.pairs && data.pairs.length > 0) {
      const pair = data.pairs[0];
      console.log('\nFirst pair:');
      console.log('  DEX:', pair.dexId);
      console.log('  Price USD:', pair.priceUsd);
      console.log('  Market Cap:', pair.marketCap);
      console.log('  Liquidity:', pair.liquidity?.usd);
      console.log('  Volume 24h:', pair.volume?.h24);
      console.log('  Price Change 24h:', pair.priceChange?.h24, '%');
    } else {
      console.log('\nNO PAIRS FOUND - token might not have liquidity yet');
    }
    
    console.log('\nFull response:');
    console.log(JSON.stringify(data, null, 2).slice(0, 1000));
  })
  .catch(err => {
    console.error('\nERROR:', err.message);
  });
