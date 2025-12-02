/**
 * Runner Detector - Catches tokens that are pumping AFTER initial scan
 *
 * Problem: Tokens that score low at birth but become massive runners
 * are removed from dashboard after TTL expires. This misses the best plays.
 *
 * Solution: Continuously monitor ALL known tokens and detect:
 * - ATH breakouts
 * - Rapid holder growth
 * - Market cap milestones
 * - Momentum reversals (quiet token suddenly pumping)
 */

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import alertAggregator from './alertAggregator.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import config from '../config.js';
import { paperTradeNotifier } from '../notifications/paperTradeNotifier.js';

class RunnerDetector {
  constructor() {
    // Track all tokens we've ever seen
    this.tokenHistory = new Map(); // mint -> { firstSeen, athMcap, athHolders, lastMcap, lastHolders, lastUpdate }

    // Breakout thresholds
    this.config = {
      // Alert if mcap doubles from when we first saw it
      mcapMultiplierAlert: 2,
      // Alert if gaining 50+ holders in 10 minutes
      holderGrowthAlert: 50,
      holderGrowthWindowMs: 600000, // 10 min
      // Alert on ATH break with minimum mcap
      athBreakMinMcap: 50000, // Only alert ATH if mcap > 50K
      // Re-check interval
      checkIntervalMs: 30000, // 30 seconds
      // Maximum tokens to track (memory limit)
      maxTrackedTokens: 5000,
      // Minimum age before considering for runner status
      minAgeMs: 300000, // 5 minutes
    };

    // Runner alerts sent (prevent spam)
    this.sentAlerts = new Map(); // mint -> { lastAlertType, lastAlertTime }
    this.alertCooldownMs = 300000; // 5 min between same alert type

    // Holder history for growth detection
    this.holderSnapshots = new Map(); // mint -> [{ holders, timestamp }]

    // Milestone tracking (per token)
    this.milestonesSent = new Map(); // mint -> Set of milestones hit

    // Intervals
    this.checkInterval = null;
    this.cleanupInterval = null;

    logInfo('Runner Detector initialized');
  }

  /**
   * Start the runner detection loop
   */
  start() {
    // Check for runners every 30 seconds
    this.checkInterval = setInterval(() => {
      this.detectRunners();
    }, this.config.checkIntervalMs);

    // Cleanup old data every 5 minutes
    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, 300000);

    logSuccess('Runner Detector started');
  }

  /**
   * Stop the detector
   */
  stop() {
    if (this.checkInterval) clearInterval(this.checkInterval);
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
    logInfo('Runner Detector stopped');
  }

  /**
   * Record a token sighting (called from alertAggregator)
   */
  recordToken(tokenData) {
    const { mintAddress, marketCapSol, holderCount, tokenName, tokenSymbol } = tokenData;
    if (!mintAddress) return;

    const now = Date.now();
    const solPriceUSD = config.solPriceUSD || 200;
    const mcapUSD = (marketCapSol || 0) * solPriceUSD;
    const holders = holderCount || 0;

    if (!this.tokenHistory.has(mintAddress)) {
      // First time seeing this token
      this.tokenHistory.set(mintAddress, {
        mintAddress,
        tokenName: tokenName || 'Unknown',
        tokenSymbol: tokenSymbol || '???',
        firstSeen: now,
        firstMcap: mcapUSD,
        firstHolders: holders,
        athMcap: mcapUSD,
        athHolders: holders,
        lastMcap: mcapUSD,
        lastHolders: holders,
        lastUpdate: now,
      });

      // Initialize holder snapshots
      this.holderSnapshots.set(mintAddress, [{ holders, timestamp: now }]);
      this.milestonesSent.set(mintAddress, new Set());
    } else {
      // Update existing token
      const history = this.tokenHistory.get(mintAddress);

      // Update ATH if broken
      const brokeAthMcap = mcapUSD > history.athMcap;
      const brokeAthHolders = holders > history.athHolders;

      history.lastMcap = mcapUSD;
      history.lastHolders = holders;
      history.lastUpdate = now;

      if (brokeAthMcap) history.athMcap = mcapUSD;
      if (brokeAthHolders) history.athHolders = holders;

      // Record holder snapshot
      const snapshots = this.holderSnapshots.get(mintAddress) || [];
      snapshots.push({ holders, timestamp: now });
      // Keep only last 20 snapshots
      while (snapshots.length > 20) snapshots.shift();
      this.holderSnapshots.set(mintAddress, snapshots);

      // Check for breakouts on significant changes
      if (brokeAthMcap || brokeAthHolders) {
        this.checkBreakout(history, brokeAthMcap, brokeAthHolders);
      }
    }

    // Enforce memory limit
    if (this.tokenHistory.size > this.config.maxTrackedTokens) {
      this.pruneOldTokens();
    }
  }

  /**
   * Check if a token qualifies as a "runner" and should alert
   */
  checkBreakout(history, brokeAthMcap, brokeAthHolders) {
    const now = Date.now();
    const age = now - history.firstSeen;

    // Must be at least 5 minutes old (not a fresh launch)
    if (age < this.config.minAgeMs) return;

    // Check cooldown for this token
    const lastAlert = this.sentAlerts.get(history.mintAddress);
    if (lastAlert && now - lastAlert.lastAlertTime < this.alertCooldownMs) {
      return;
    }

    // === ATH MCAP BREAKOUT ===
    if (brokeAthMcap && history.athMcap >= this.config.athBreakMinMcap) {
      const multiplier = history.athMcap / history.firstMcap;

      if (multiplier >= this.config.mcapMultiplierAlert) {
        this.fireRunnerAlert(history, 'ATH_BREAKOUT', {
          message: `${history.tokenName} breaking ATH!`,
          mcap: history.athMcap,
          multiplier: multiplier.toFixed(1),
          holders: history.lastHolders,
        });
      }
    }

    // === RAPID HOLDER GROWTH ===
    const holderGrowth = this.calculateHolderGrowth(history.mintAddress);
    if (holderGrowth >= this.config.holderGrowthAlert) {
      this.fireRunnerAlert(history, 'HOLDER_SURGE', {
        message: `${history.tokenName} gaining ${holderGrowth} holders rapidly!`,
        mcap: history.lastMcap,
        holderGrowth,
        holders: history.lastHolders,
      });
    }

    // === MCAP MILESTONE (2x, 5x, 10x from first seen) ===
    this.checkMilestones(history);
  }

  /**
   * Check and fire milestone alerts
   */
  checkMilestones(history) {
    const multiplier = history.lastMcap / history.firstMcap;
    const milestones = [2, 5, 10, 20, 50, 100];
    const sentMilestones = this.milestonesSent.get(history.mintAddress) || new Set();

    for (const milestone of milestones) {
      if (multiplier >= milestone && !sentMilestones.has(milestone)) {
        sentMilestones.add(milestone);
        this.milestonesSent.set(history.mintAddress, sentMilestones);

        this.fireRunnerAlert(history, 'MILESTONE', {
          message: `${history.tokenName} hit ${milestone}x from first scan!`,
          mcap: history.lastMcap,
          multiplier: milestone,
          holders: history.lastHolders,
        });

        // Only fire one milestone per check
        break;
      }
    }
  }

  /**
   * Calculate holder growth over the window
   */
  calculateHolderGrowth(mintAddress) {
    const snapshots = this.holderSnapshots.get(mintAddress) || [];
    if (snapshots.length < 2) return 0;

    const now = Date.now();
    const windowStart = now - this.config.holderGrowthWindowMs;

    // Find earliest snapshot within window
    const oldSnapshot = snapshots.find(s => s.timestamp >= windowStart) || snapshots[0];
    const newSnapshot = snapshots[snapshots.length - 1];

    return newSnapshot.holders - oldSnapshot.holders;
  }

  /**
   * Fire a runner alert
   */
  fireRunnerAlert(history, alertType, data) {
    const now = Date.now();

    // Update cooldown
    this.sentAlerts.set(history.mintAddress, {
      lastAlertType: alertType,
      lastAlertTime: now,
    });

    logSuccess(`RUNNER DETECTED: ${data.message}`);
    logInfo(`   Mcap: ${(data.mcap / 1000).toFixed(1)}K | Holders: ${data.holders}`);

    // === DISCORD ALERT FOR RUNNERS ===
    try {
      paperTradeNotifier.alertRunner({
        type: alertType,
        mintAddress: history.mintAddress,
        tokenName: history.tokenName,
        tokenSymbol: history.tokenSymbol,
        mcap: data.mcap,
        multiplier: data.multiplier,
        holders: data.holders,
        holderGrowth: data.holderGrowth,
        message: data.message
      });
    } catch (discordError) {
      logWarning(`Discord runner alert failed: ${discordError.message}`);
    }
    // ================================

    // Create a signal to re-inject into alertAggregator
    const runnerSignal = {
      type: `RUNNER_${alertType}`,
      severity: alertType === 'ATH_BREAKOUT' ? 'critical' : 'high',
      message: data.message,
      value: data.multiplier || data.holderGrowth || 1,
      timestamp: now,
      metadata: data,
    };

    // Re-inject into alert aggregator using the correct API
    const solPriceUSD = config.solPriceUSD || 200;
    alertAggregator.addSignal({
      mintAddress: history.mintAddress,
      signal: runnerSignal,
      tokenData: {
        name: history.tokenName,
        symbol: history.tokenSymbol,
        priceUSD: data.mcap / 1000000000, // Rough estimate from mcap
        market_cap_sol: data.mcap / solPriceUSD,
        holderCount: data.holders,
      },
      // Mark as runner for UI boosting
      isRunner: true,
      runnerType: alertType,
      runnerMultiplier: data.multiplier || null,
    });

    // Also broadcast directly to dashboard for toast
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('runner_alert', {
        type: alertType,
        mintAddress: history.mintAddress,
        tokenName: history.tokenName,
        tokenSymbol: history.tokenSymbol,
        ...data,
        timestamp: now,
      });
    }
  }

  /**
   * Periodic scan for runners among all tracked tokens
   */
  detectRunners() {
    const now = Date.now();
    let runnersFound = 0;

    for (const [mint, history] of this.tokenHistory) {
      // Skip very fresh tokens
      if (now - history.firstSeen < this.config.minAgeMs) continue;

      // Skip if no recent updates (token might be dead)
      if (now - history.lastUpdate > 600000) continue; // 10 min stale

      // Check if this is a runner
      const multiplier = history.lastMcap / history.firstMcap;
      const holderGrowth = this.calculateHolderGrowth(mint);

      // Is this token running?
      const isRunner =
        multiplier >= 3 || // 3x from first seen
        holderGrowth >= 30 || // 30+ holders in 10 min
        history.lastMcap >= 100000; // Over 100K mcap

      if (isRunner) {
        // Check if already on dashboard
        const existingAlert = alertAggregator.getAlert(mint);

        if (!existingAlert) {
          // Not on dashboard - this is a MISSED RUNNER
          logWarning(`Missed runner detected: ${history.tokenName} at ${(history.lastMcap/1000).toFixed(1)}K`);
          runnersFound++;

          // Check for milestones and re-inject
          this.checkMilestones(history);

          // If no milestone fired, fire ATH breakout if qualified
          if (history.lastMcap >= this.config.athBreakMinMcap && multiplier >= 2) {
            this.checkBreakout(history, true, false);
          }
        }
      }
    }

    if (runnersFound > 0) {
      logInfo(`Runner scan complete: ${runnersFound} runners re-injected`);
    }
  }

  /**
   * Remove old/dead tokens to save memory
   */
  cleanup() {
    const now = Date.now();
    const maxAge = 3600000; // 1 hour
    let removed = 0;

    for (const [mint, history] of this.tokenHistory) {
      // Remove if:
      // 1. No update in 1 hour AND
      // 2. Mcap under 20K (probably dead)
      if (now - history.lastUpdate > maxAge && history.lastMcap < 20000) {
        this.tokenHistory.delete(mint);
        this.holderSnapshots.delete(mint);
        this.milestonesSent.delete(mint);
        removed++;
      }
    }

    if (removed > 0) {
      logInfo(`Runner detector cleanup: removed ${removed} stale tokens`);
    }
  }

  /**
   * Prune oldest tokens when hitting memory limit
   */
  pruneOldTokens() {
    const tokens = Array.from(this.tokenHistory.entries());
    tokens.sort((a, b) => a[1].lastUpdate - b[1].lastUpdate);

    // Remove oldest 20%
    const toRemove = Math.floor(tokens.length * 0.2);
    for (let i = 0; i < toRemove; i++) {
      const mint = tokens[i][0];
      this.tokenHistory.delete(mint);
      this.holderSnapshots.delete(mint);
      this.milestonesSent.delete(mint);
    }

    logInfo(`Pruned ${toRemove} old tokens from runner detector`);
  }

  /**
   * Get stats for debugging
   */
  getStats() {
    return {
      trackedTokens: this.tokenHistory.size,
      alertsSent: this.sentAlerts.size,
      milestoneTracking: this.milestonesSent.size,
    };
  }
}

export const runnerDetector = new RunnerDetector();
export default runnerDetector;
