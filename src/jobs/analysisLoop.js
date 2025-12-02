/**
 * Analysis Loop - Continuously processes tokens through filtering stages
 * Runs every 10 seconds to check for tokens ready for analysis
 *
 * RESPECTS WAR MODE: Skips all analysis when in war mode to focus on active position
 */

import tokenTracker from '../analysis/tokenTracker.js';
import { runViabilityCheck, runMomentumCheck } from '../analysis/filterStages.js';
import realTimePriceMonitor from '../analysis/realTimePriceMonitor.js';
import { logInfo, logSuccess, logError } from '../utils/logger.js';

// Mode system import
import { modeManager } from '../modes/modeManager.js';

let analysisInterval = null;

/**
 * Start the continuous analysis loop
 */
export function startAnalysisLoop() {
  if (analysisInterval) {
    clearInterval(analysisInterval);
  }

  logInfo('🔄 Starting continuous on-chain analysis loop (10s cycles)');

  // Start real-time price monitor for active tokens
  realTimePriceMonitor.start(tokenTracker);

  // Run immediately
  runAnalysisCycle();

  // Then run every 10 seconds
  analysisInterval = setInterval(async () => {
    await runAnalysisCycle();
  }, 10000); // 10 seconds

  return true;
}

/**
 * Stop the analysis loop
 */
export function stopAnalysisLoop() {
  if (analysisInterval) {
    clearInterval(analysisInterval);
    analysisInterval = null;

    // Stop real-time price monitor
    realTimePriceMonitor.stop();

    logInfo('🛑 Analysis loop stopped');
    return true;
  }
  return false;
}

/**
 * Run a single analysis cycle
 */
async function runAnalysisCycle() {
  try {
    // === WAR MODE CHECK ===
    // Skip ALL analysis when in war mode - 100% focus on active position
    if (modeManager.isWarMode()) {
      console.log(`⚔️ [DEBUG] WAR MODE ACTIVE - skipping all analysis`);
      return; // War mode handles everything for the active position
    }

    // STAGE 1: Check tokens ready for viability check (30+ seconds old)
    const viabilityTokens = tokenTracker.getTokensReadyForViabilityCheck();

    if (viabilityTokens.length > 0) {
      // Limit to 5 checks per cycle to prevent API flooding
      const tokensToCheck = viabilityTokens.slice(0, 5);
      logInfo(`🔍 Running viability checks on ${tokensToCheck.length}/${viabilityTokens.length} token(s)...`);

      for (const tokenData of tokensToCheck) {
        try {
          await runViabilityCheck(tokenData.mintAddress, tokenData);
        } catch (error) {
          logError(`Viability check failed for ${tokenData.token?.name}:`, error.message);
          // Still filter the token to prevent retry loops
          tokenTracker.filterToken(tokenData.mintAddress, 'check_error');
        }
      }
    }

    // STAGE 2: Check tokens ready for momentum check (2+ minutes old)
    const momentumTokens = tokenTracker.getTokensReadyForMomentumCheck();

    if (momentumTokens.length > 0) {
      logInfo(`📈 Running momentum checks on ${momentumTokens.length} token(s)...`);

      for (const tokenData of momentumTokens) {
        try {
          await runMomentumCheck(tokenData.mintAddress, tokenData);
        } catch (error) {
          logError(`Momentum check failed for ${tokenData.token?.name}:`, error.message);
        }
      }
    }

    // STAGE 3: Update metrics for actively monitored tokens (every cycle)
    const activeTokens = tokenTracker.getActivelyMonitoredTokens();

    if (activeTokens.length > 0) {
      // Only log occasionally to avoid spam
      if (Math.random() < 0.1) { // 10% chance
        logInfo(`📊 Monitoring ${activeTokens.length} active token(s)...`);
      }

      // Clean up price history for tokens no longer active
      realTimePriceMonitor.cleanup(activeTokens);
    }

    // CLEANUP: Periodically clean up old filtered tokens (roughly every 5 minutes)
    if (Math.random() < 0.03) { // ~3% chance per 10s cycle = roughly every 5 min
      const removed = tokenTracker.cleanupOldFiltered();
      if (removed > 0) {
        logInfo(`🧹 Cleaned up ${removed} old filtered token(s)`);
      }
    }

  } catch (error) {
    logError('Analysis cycle error:', error);
  }
}

export default { startAnalysisLoop, stopAnalysisLoop };
