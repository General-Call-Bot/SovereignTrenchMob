// Quick diagnostic to check system status
import patternBuffer from './src/analysis/patternBuffer.js';
import metaTrendTracker from './src/analysis/metaTrendTracker.js';
import tokenTracker from './src/analysis/tokenTracker.js';

console.log('\n=== SYSTEM STATUS ===\n');

// Check pattern buffer
const bufferStats = patternBuffer.getStats();
console.log('📦 Pattern Buffer:');
console.log('   Total buffered:', bufferStats.totalBuffered);
console.log('   Last 5 min:', bufferStats.last5minutes);
console.log('   Last 30 min:', bufferStats.last30minutes);
console.log('   Oldest token age:', bufferStats.oldestTokenAge, 'minutes\n');

// Check meta trends
const trendSummary = metaTrendTracker.getTrendSummary();
console.log('🔥 Meta Trends:');
console.log('   Total active:', trendSummary.totalActive);
console.log('   Critical:', trendSummary.critical);
console.log('   Hot:', trendSummary.hot);
console.log('   Emerging:', trendSummary.emerging);
if (trendSummary.trends.length > 0) {
  console.log('\n   Active trends:');
  trendSummary.trends.forEach(t => {
    console.log(`     - ${t.name} (${t.status}, ${t.tokenCount} tokens, ${t.ageMinutes}m old)`);
  });
}
console.log();

// Check token tracker
const trackerStats = tokenTracker.getStats();
console.log('🔍 Token Tracker:');
console.log('   Viability queue:', trackerStats.viabilityQueue);
console.log('   Light monitoring:', trackerStats.lightMonitoring);
console.log('   Active monitoring:', trackerStats.activeMonitoring);
console.log('   Filtered:', trackerStats.filtered);

console.log('\n===================\n');
process.exit(0);
