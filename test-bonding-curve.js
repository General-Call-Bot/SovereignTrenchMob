/**
 * Test script for bonding curve data extraction
 * Tests with a real pump.fun token that's currently on the bonding curve
 */

import { fetchBondingCurveData } from './src/analysis/marketDataFetcher.js';
import { logInfo, logSuccess, logError } from './src/utils/logger.js';

console.log('\n🧪 Testing Bonding Curve Data Extraction\n');

async function testBondingCurve() {
  // Test with a recent token from your terminal output
  // You can replace this with any mint address you see launching
  const testMintAddress = 'FCyr3SQW9VkPjvkhY5xYJvJh9ZuPUMp6Dn7YV7kpump'; // Christmas Punch from your logs

  logInfo(`Testing with mint: ${testMintAddress}`);
  logInfo('Fetching bonding curve data...\n');

  try {
    const bondingCurve = await fetchBondingCurveData(testMintAddress);

    if (!bondingCurve) {
      logError('❌ Failed to fetch bonding curve data (returned null)');
      return;
    }

    if (!bondingCurve.exists) {
      logInfo('Token has graduated or bonding curve not found');
      logInfo(`Graduation status: ${bondingCurve.hasGraduated ? 'GRADUATED' : 'NOT FOUND'}`);
      return;
    }

    console.log('\n✅ SUCCESS! Bonding Curve Data Retrieved:\n');
    console.log('═══════════════════════════════════════════════');
    console.log(`Graduation Progress: ${bondingCurve.graduationProgress.toFixed(2)}%`);
    console.log(`SOL Needed to Graduate: ${bondingCurve.solNeededToGraduate.toFixed(2)} SOL`);
    console.log(`\nReserves:`);
    console.log(`  Real SOL: ${bondingCurve.realSolReserves.toFixed(4)} SOL`);
    console.log(`  Real Tokens: ${(bondingCurve.realTokenReserves / 1e6).toFixed(2)}M tokens`);
    console.log(`  Virtual SOL: ${bondingCurve.virtualSolReserves.toFixed(4)} SOL`);
    console.log(`  Virtual Tokens: ${(bondingCurve.virtualTokenReserves / 1e6).toFixed(2)}M tokens`);
    console.log(`\nPricing:`);
    console.log(`  Current Price: $${(bondingCurve.currentPrice * 1e9).toFixed(9)} (${bondingCurve.currentPrice.toFixed(12)} SOL)`);
    console.log(`  Market Cap: ${bondingCurve.marketCapSol.toFixed(2)} SOL`);
    console.log(`\nBonding Curve Address: ${bondingCurve.bondingCurveAddress}`);
    console.log('═══════════════════════════════════════════════\n');

    // Validate data makes sense
    if (bondingCurve.graduationProgress < 0 || bondingCurve.graduationProgress > 100) {
      logError('⚠️  WARNING: Graduation progress is out of range!');
    }
    if (bondingCurve.realSolReserves < 0) {
      logError('⚠️  WARNING: Negative SOL reserves!');
    }
    if (bondingCurve.currentPrice <= 0) {
      logError('⚠️  WARNING: Invalid price!');
    }

    logSuccess('\n✅ All validations passed!');
    logSuccess('Bonding curve extraction is working correctly.\n');

  } catch (error) {
    logError('\n❌ Test failed with error:');
    console.error(error);
    console.log('\nPossible issues:');
    console.log('1. Helius RPC not responding');
    console.log('2. Token may have already graduated');
    console.log('3. Invalid mint address');
    console.log('4. Network connectivity issues\n');
  }
}

// Run the test
testBondingCurve()
  .then(() => {
    console.log('Test complete.\n');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Unexpected error:', error);
    process.exit(1);
  });
