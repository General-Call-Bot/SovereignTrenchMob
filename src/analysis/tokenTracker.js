/**
 * Manages tracking state for tokens across different monitoring levels
 * Tokens progress through stages: queue -> viability check -> momentum check -> active monitoring
 */

import { logInfo } from '../utils/logger.js';

class TokenTracker {
  constructor() {
    // Tokens queued for initial viability check (30 seconds after launch)
    this.viabilityQueue = new Map(); // mintAddress -> {token data, queuedAt}
    
    // Tokens being lightly monitored (passed viability, waiting for momentum check)
    this.lightMonitoring = new Map(); // mintAddress -> {token data, monitoringSince, lastCheck}
    
    // Tokens being actively monitored (showed momentum, getting frequent updates)
    this.activeMonitoring = new Map(); // mintAddress -> {token data, monitoringSince, metrics history}
    
    // Tokens that died or were filtered out
    this.filtered = new Map(); // mintAddress -> {reason, filteredAt}
  }
  
  /**
   * Add a token to viability queue for on-chain analysis
   * ALL tokens are analyzed - meta trend matching is just a bonus signal
   */
  queueForViabilityCheck(tokenData, metaTrend) {
    this.viabilityQueue.set(tokenData.mint_address || tokenData.mint, {
      token: tokenData,
      metaTrend: metaTrend?.name || null,
      trendStatus: metaTrend?.status || 'none',
      queuedAt: Date.now(),
      launchTime: tokenData.timestamp || Date.now()
    });

    return true;
  }
  
  /**
   * Get tokens ready for viability check (15+ seconds old)
   * Marks tokens as being checked to prevent duplicate processing
   */
  getTokensReadyForViabilityCheck() {
    const now = Date.now();
    const ready = [];

    for (const [mintAddress, data] of this.viabilityQueue.entries()) {
      // Skip if already being checked (prevents duplicate processing)
      if (data.checkInProgress) continue;
      
      const age = now - data.launchTime;
      if (age >= 15000) { // 15 seconds - reduced from 30s for faster analysis
        // Mark as in-progress to prevent re-queueing
        data.checkInProgress = true;
        ready.push({mintAddress, ...data});
      }
    }

    return ready;
  }
  
  /**
   * Move token from viability queue to light monitoring (passed viability check)
   */
  promoteToLightMonitoring(mintAddress, initialMetrics) {
    const queueData = this.viabilityQueue.get(mintAddress);
    if (!queueData) return false;
    
    this.lightMonitoring.set(mintAddress, {
      ...queueData,
      monitoringSince: Date.now(),
      lastCheck: Date.now(),
      initialMetrics
    });
    
    this.viabilityQueue.delete(mintAddress);
    return true;
  }
  
  /**
   * Get tokens ready for momentum check (2+ minutes since launch)
   */
  getTokensReadyForMomentumCheck() {
    const now = Date.now();
    const ready = [];
    
    for (const [mintAddress, data] of this.lightMonitoring.entries()) {
      const age = now - data.launchTime;
      if (age >= 120000 && now - data.lastCheck >= 30000) { // 2 min old, 30s since last check
        ready.push({mintAddress, ...data});
      }
    }
    
    return ready;
  }
  
  /**
   * Move token to active monitoring (showed momentum)
   */
  promoteToActiveMonitoring(mintAddress, currentMetrics) {
    const lightData = this.lightMonitoring.get(mintAddress);
    if (!lightData) return false;
    
    this.activeMonitoring.set(mintAddress, {
      ...lightData,
      monitoringSince: Date.now(),
      metricsHistory: [
        {timestamp: lightData.lastCheck, ...lightData.initialMetrics},
        {timestamp: Date.now(), ...currentMetrics}
      ]
    });
    
    this.lightMonitoring.delete(mintAddress);
    return true;
  }
  
  /**
   * Filter out a token (failed check or died)
   */
  filterToken(mintAddress, reason) {
    // Remove from all monitoring levels - be aggressive about cleanup
    const wasInViability = this.viabilityQueue.delete(mintAddress);
    const wasInLight = this.lightMonitoring.delete(mintAddress);
    const wasInActive = this.activeMonitoring.delete(mintAddress);
    
    // Record why it was filtered (only if it was somewhere)
    if (wasInViability || wasInLight || wasInActive) {
      this.filtered.set(mintAddress, {
        reason,
        filteredAt: Date.now()
      });
    }
    
    // Keep filtered map from growing too large
    if (this.filtered.size > 1000) {
      // Remove oldest 200 entries
      const entries = [...this.filtered.entries()];
      entries.sort((a, b) => a[1].filteredAt - b[1].filteredAt);
      for (let i = 0; i < 200; i++) {
        this.filtered.delete(entries[i][0]);
      }
    }
  }
  
  /**
   * Update metrics for actively monitored token
   */
  updateActiveMetrics(mintAddress, newMetrics) {
    const tokenData = this.activeMonitoring.get(mintAddress);
    if (!tokenData) return false;
    
    tokenData.metricsHistory.push({
      timestamp: Date.now(),
      ...newMetrics
    });
    
    // Keep only last 50 metric snapshots
    if (tokenData.metricsHistory.length > 50) {
      tokenData.metricsHistory = tokenData.metricsHistory.slice(-50);
    }
    
    return true;
  }
  
  /**
   * Get statistics about tracking state
   */
  getStats() {
    return {
      viabilityQueue: this.viabilityQueue.size,
      lightMonitoring: this.lightMonitoring.size,
      activeMonitoring: this.activeMonitoring.size,
      filtered: this.filtered.size
    };
  }

  /**
   * Clean up old filtered tokens to prevent memory growth
   * @param {number} maxAgeMs - Maximum age in milliseconds (default: 1 hour)
   */
  cleanupOldFiltered(maxAgeMs = 3600000) {
    const now = Date.now();
    let removed = 0;

    for (const [mint, data] of this.filtered.entries()) {
      if (now - data.filteredAt > maxAgeMs) {
        this.filtered.delete(mint);
        removed++;
      }
    }

    return removed;
  }
  
  /**
   * Get all actively monitored tokens
   */
  getActivelyMonitoredTokens() {
    return Array.from(this.activeMonitoring.values());
  }
}

// Export singleton
const tokenTracker = new TokenTracker();

// AUTO CLEANUP: Clean filtered tokens every 30 minutes to prevent memory leaks
setInterval(() => {
  const removed = tokenTracker.cleanupOldFiltered();
  if (removed > 0) {
    logInfo(`🧹 TokenTracker cleanup: removed ${removed} old filtered entries`);
  }
}, 30 * 60 * 1000);

export default tokenTracker;
