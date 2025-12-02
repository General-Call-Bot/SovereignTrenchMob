/**
 * Test script for Real-Time Price Monitor
 * Tests the new price monitoring and alert system
 */

import realTimePriceMonitor from './src/analysis/realTimePriceMonitor.js';
import tokenTracker from './src/analysis/tokenTracker.js';
import { logInfo, logSuccess, logError } from './src/utils/logger.js';

async function testPriceMonitor() {
  console.log('\n=== 🧪 Testing Real-Time Price Monitor ===\n');

  // Check if there are any actively monitored tokens
  const activeTokens = tokenTracker.getActivelyMonitoredTokens();

  logInfo(`📊 Current tracking state:`);
  const stats = tokenTracker.getStats();
  logInfo(`   Viability Queue: ${stats.viabilityQueue}`);
  logInfo(`   Light Monitoring: ${stats.lightMonitoring}`);
  logInfo(`   Active Monitoring: ${stats.activeMonitoring}`);
  logInfo(`   Filtered: ${stats.filtered}`);

  if (activeTokens.length === 0) {
    logError('\n❌ No actively monitored tokens found');
    logInfo('   The price monitor needs tokens in active monitoring stage');
    logInfo('   Wait for tokens to pass viability and momentum checks first\n');
    return;
  }

  logSuccess(`\n✅ Found ${activeTokens.length} actively monitored token(s)`);

  // Display active tokens
  console.log('\n📋 Active Tokens:');
  for (const tokenData of activeTokens) {
    const token = tokenData.token;
    const mint = token.mint_address || token.mint;
    logInfo(`   • ${token.name} (${token.symbol})`);
    logInfo(`     Mint: ${mint.substring(0, 12)}...`);
    logInfo(`     Monitoring since: ${new Date(tokenData.monitoringSince).toLocaleTimeString()}`);
    logInfo(`     Metrics snapshots: ${tokenData.metricsHistory?.length || 0}`);
  }

  // Get monitor stats
  const monitorStats = realTimePriceMonitor.getStats();
  logInfo(`\n📈 Price Monitor Stats:`);
  logInfo(`   Running: ${monitorStats.isRunning}`);
  logInfo(`   Tokens monitored: ${monitorStats.tokensMonitored}`);
  logInfo(`   Total snapshots: ${monitorStats.totalSnapshots}`);
  logInfo(`   Alerts sent: ${monitorStats.alertsSent}`);

  // Show price history for first active token
  if (activeTokens.length > 0) {
    const firstToken = activeTokens[0];
    const mint = firstToken.token.mint_address || firstToken.token.mint;
    const history = realTimePriceMonitor.getPriceHistory(mint);

    if (history.length > 0) {
      console.log(`\n📊 Price History for ${firstToken.token.name}:`);
      console.log(`   Snapshots: ${history.length}`);

      // Show last 5 snapshots
      const recent = history.slice(-5);
      console.log('\n   Recent snapshots:');
      for (const snapshot of recent) {
        const time = new Date(snapshot.timestamp).toLocaleTimeString();
        logInfo(`   ${time}: Price ${snapshot.price?.toFixed(9) || 'N/A'} SOL | ` +
          `MCap ${snapshot.marketCapSOL?.toFixed(2) || 'N/A'} SOL | ` +
          `Progress ${snapshot.graduationProgress?.toFixed(1) || 'N/A'}% | ` +
          `Holders ${snapshot.holders || 'N/A'}`);
      }

      // Calculate price change
      if (recent.length >= 2) {
        const oldest = recent[0];
        const newest = recent[recent.length - 1];
        const priceChange = ((newest.price - oldest.price) / oldest.price) * 100;
        const holderChange = newest.holders - oldest.holders;

        console.log('\n   Recent changes:');
        logInfo(`   Price: ${priceChange > 0 ? '+' : ''}${priceChange.toFixed(2)}%`);
        logInfo(`   Holders: ${holderChange > 0 ? '+' : ''}${holderChange}`);
        logInfo(`   Graduation: ${oldest.graduationProgress?.toFixed(1) || 'N/A'}% → ${newest.graduationProgress?.toFixed(1) || 'N/A'}%`);
      }
    } else {
      logInfo(`\n⏳ No price history yet - monitor just started`);
      logInfo(`   Wait 10-20 seconds for first snapshots to appear`);
    }
  }

  console.log('\n💡 TIP: The price monitor runs automatically with the analysis loop');
  console.log('   It checks every 10 seconds for:');
  console.log('   - 🚀 Price spikes (10%+ moves)');
  console.log('   - 📊 Volume spikes (2x average)');
  console.log('   - 🎓 Graduation proximity (<5 SOL needed)');
  console.log('   - 👥 Holder acceleration (5+ new holders quickly)');

  console.log('\n✅ Test complete\n');
}

// Run test
testPriceMonitor().catch(error => {
  logError('Test failed:', error);
  console.error(error);
  process.exit(1);
});
