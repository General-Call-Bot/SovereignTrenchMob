import { tradeOutcomeTracker } from './tradeOutcomeTracker.js';
import { outcomeTracker } from './outcomeTracker.js';
import { weightOptimizer } from './weightOptimizer.js';
import { logInfo, logSuccess, logWarning } from '../utils/logger.js';

/**
 * Generate learning reports and insights
 */

export function generateLearningReport() {
  const analysis = tradeOutcomeTracker.analyzeSignalPerformance();

  if (!analysis) {
    logInfo('📚 Learning System: Insufficient data (need 10+ trades)');
    return;
  }

  logSuccess('📚 === LEARNING SYSTEM REPORT ===');
  logInfo(`  Total Trades Analyzed: ${analysis.totalTrades}`);
  logInfo(`  Win Rate: ${analysis.winRate.toFixed(1)}%`);
  logInfo('');

  logInfo('📊 Signal Performance:');
  logInfo(`  Winners avg score: ${analysis.avgScoreWinners.toFixed(1)}/100`);
  logInfo(`  Losers avg score: ${analysis.avgScoreLosers.toFixed(1)}/100`);
  logInfo(`  Winners avg position: #${analysis.avgPositionWinners.toFixed(1)} in trend`);
  logInfo(`  Losers avg position: #${analysis.avgPositionLosers.toFixed(1)} in trend`);
  logInfo('');

  logInfo('👥 Buyer Quality Correlation:');
  logInfo(`  Excellent: ${analysis.excellentBuyerWinRate.toFixed(1)}% win rate`);
  logInfo(`  Good: ${analysis.goodBuyerWinRate.toFixed(1)}% win rate`);
  logInfo(`  Mixed: ${analysis.mixedBuyerWinRate.toFixed(1)}% win rate`);
  logInfo(`  Poor: ${analysis.poorBuyerWinRate.toFixed(1)}% win rate`);
  logInfo('');

  if (analysis.bestPerformingMetas.length > 0) {
    logInfo('🏆 Best Performing Metas:');
    for (const meta of analysis.bestPerformingMetas) {
      logInfo(`  ${meta.meta}: ${meta.winRate.toFixed(1)}% (${meta.sampleSize} trades)`);
    }
    logInfo('');
  }

  // Get recommendations
  const recommendations = tradeOutcomeTracker.getThresholdRecommendations();
  if (recommendations && recommendations.length > 0) {
    logSuccess('💡 Recommendations:');
    for (const rec of recommendations) {
      logInfo(`  • ${rec.reason}`);
      if (rec.recommended) {
        logInfo(`    Current: ${rec.current}, Recommended: ${rec.recommended}`);
      }
    }
  }

  logSuccess('=================================');
}

/**
 * Generate outcome-based learning report
 * Shows stats from the outcomeTracker system
 */
export function generateOutcomeLearningReport() {
  // Get outcome tracker stats
  const trackerStats = outcomeTracker.getStats();

  // Get weight optimizer outcome stats
  const learningStats = weightOptimizer.getOutcomeLearningStats();

  logSuccess('\n📊 === OUTCOME LEARNING REPORT ===');
  logInfo(`  Active Tracking: ${trackerStats.activeTracking} alerts`);
  logInfo(`  Scheduled Checks: ${trackerStats.scheduledChecks}`);
  logInfo(`  Completed Total: ${trackerStats.completedTotal}`);
  logInfo('');

  if (learningStats.totalTracked > 0) {
    logInfo('📈 Performance Metrics:');
    logInfo(`  Win Rate: ${learningStats.winRate}%`);
    logInfo(`  Rug Rate: ${learningStats.rugRate}%`);
    logInfo(`  Winners: ${learningStats.winners} | Losers: ${learningStats.losers} | Rugs: ${learningStats.rugs}`);
    logInfo('');

    if (learningStats.topSignals.length > 0) {
      logInfo('🏆 Top Performing Signals:');
      for (const sig of learningStats.topSignals.slice(0, 3)) {
        logInfo(`  ${sig.signal}: ${sig.winRate}% win rate (n=${sig.total})`);
      }
      logInfo('');
    }

    if (learningStats.recentAdjustments.length > 0) {
      logInfo('📊 Recent Weight Adjustments:');
      for (const adj of learningStats.recentAdjustments.slice(-3)) {
        logInfo(`  ${adj.signal}: ${adj.oldWeight} → ${adj.newWeight} (${adj.reason})`);
      }
    }
  } else {
    logInfo('  No completed outcomes yet - tracking in progress');
  }

  logSuccess('==================================\n');

  return { trackerStats, learningStats };
}

/**
 * Initialize learning reporter module
 * Sets up scheduled reports for both trade and outcome tracking
 */
export function initLearningReporter() {
  logInfo('📚 Initializing learning system...');

  // Start outcome tracker background checks
  outcomeTracker.startBackgroundChecks();

  // Load historical outcomes for learning
  weightOptimizer.loadOutcomesFromDatabase().catch(err => {
    logWarning(`Could not load historical outcomes: ${err.message}`);
  });

  // Schedule learning reports every 30 minutes
  const reportInterval = setInterval(() => {
    generateLearningReport();
    generateOutcomeLearningReport();
  }, 1800000); // 30 minutes

  // Run outcome-based optimization every hour
  const optimizationInterval = setInterval(async () => {
    try {
      const result = await weightOptimizer.runOptimization();
      if (result && result.adjustments && Object.keys(result.adjustments).length > 0) {
        logSuccess('WEIGHT OPTIMIZATION APPLIED:');
        for (const [signal, adjustment] of Object.entries(result.adjustments)) {
          logInfo(`   ${signal}: ${adjustment.oldWeight} -> ${adjustment.newWeight} (${adjustment.reason})`);
        }
      } else if (result) {
        logInfo('Weight optimization ran - no adjustments needed');
      }
    } catch (err) {
      logWarning(`Optimization cycle failed: ${err.message}`);
    }
  }, 3600000); // 1 hour

  logSuccess('📚 Learning system initialized with outcome tracking');

  return {
    stopReporting: () => {
      clearInterval(reportInterval);
      clearInterval(optimizationInterval);
      outcomeTracker.stop();
    },
    generateReport: generateLearningReport,
    generateOutcomeReport: generateOutcomeLearningReport,
    getOutcomeStats: () => outcomeTracker.getStats(),
    getLearningStats: () => weightOptimizer.getOutcomeLearningStats()
  };
}

// Export the reporter instance
export const learningReporter = {
  init: initLearningReporter,
  generateReport: generateLearningReport,
  generateOutcomeReport: generateOutcomeLearningReport
};

export default learningReporter;
