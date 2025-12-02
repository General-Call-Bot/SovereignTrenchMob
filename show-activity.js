// Show real-time system activity
import patternBuffer from './src/analysis/patternBuffer.js';
import tokenTracker from './src/analysis/tokenTracker.js';
import metaTrendTracker from './src/analysis/metaTrendTracker.js';

console.log('\n🔄 REAL-TIME ACTIVITY CHECK\n');

// Buffer stats
const bufferStats = patternBuffer.getStats();
console.log('📦 Pattern Buffer:');
console.log(`   ${bufferStats.totalBuffered} tokens buffered`);
console.log(`   ${bufferStats.last5minutes} in last 5 min`);
console.log(`   ${bufferStats.last30minutes} in last 30 min\n`);

// Tracker stats
const trackerStats = tokenTracker.getStats();
console.log('🔍 Token Analysis Pipeline:');
console.log(`   ${trackerStats.viabilityQueue} queued for viability check`);
console.log(`   ${trackerStats.lightMonitoring} in light monitoring`);
console.log(`   ${trackerStats.activeMonitoring} in active monitoring`);
console.log(`   ${trackerStats.filtered} filtered out\n`);

// Show tokens in viability queue
if (trackerStats.viabilityQueue > 0) {
  const viabilityTokens = tokenTracker.getTokensReadyForViabilityCheck();
  console.log('⏳ Tokens waiting for 30s viability check:');
  Array.from(tokenTracker.viabilityQueue.values()).slice(0, 5).forEach(t => {
    const age = Math.floor((Date.now() - t.launchTime) / 1000);
    const ready = age >= 30 ? '✅' : `⏱️  ${30 - age}s`;
    console.log(`   ${ready} ${t.token.name} (${age}s old)`);
  });
  console.log('');
}

// Meta trends
const trends = metaTrendTracker.getActiveTrends();
console.log(`🔥 Meta Trends: ${trends.length} active`);
if (trends.length > 0) {
  trends.forEach(t => {
    console.log(`   ${t.name} (${t.status}, ${t.tokensMatched.length} tokens)`);
  });
} else {
  console.log('   (No trends detected yet - need 10+ tokens for pattern detection)');
}

console.log('\n');
process.exit(0);
