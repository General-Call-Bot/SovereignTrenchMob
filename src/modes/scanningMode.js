/**
 * Scanning Mode - Aggressive token scanner
 *
 * Philosophy: Most tokens die fast. Runners are predetermined.
 * Stale calls = missed opportunities. Find plays fast, discard garbage.
 *
 * Rules:
 * - MAX 500 tokens monitored (pump.fun launches 100-300/hour)
 * - 30 seconds to show life signs (new holders, volume, price up)
 * - 20 minute max tracking - matches alert aggregator TTL
 * - Evict weakest when at capacity
 */

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';

class ScanningMode {
  constructor() {
    // Hard limits - DRAMATICALLY INCREASED to avoid missing opportunities
    this.MAX_TOKENS = 500;                  // Track up to 500 tokens (pump.fun launches 100-300/hour)
    this.LIFE_CHECK_MS = 30 * 1000;         // Check for life at 30s (faster eviction of dead tokens)
    this.MAX_TRACK_MS = 20 * 60 * 1000;     // Match alert TTL of 20 min

    // Token storage
    this.trackedTokens = new Map();

    // Mode state
    this.isPaused = false;
    this.blockedByWarMode = false; // VALVE SWITCH: Complete shutdown when in position

    // Stats
    this.stats = {
      tokensAdded: 0,
      tokensDiscarded: 0,
      tokensExpired: 0,
      tokensEvicted: 0,
      lifeConfirmed: 0
    };

    logInfo(`👀 Scanning Mode initialized (max ${this.MAX_TOKENS} tokens, ${this.LIFE_CHECK_MS/1000}s life check, ${this.MAX_TRACK_MS/60000}min max)`);
  }

  /**
   * Add a new token to scanning
   * @param {string} mintAddress - Token mint address
   * @param {Object} tokenData - Token data from pump.fun
   */
  addToken(mintAddress, tokenData) {
    // Don't accept tokens if paused (in War Mode)
    if (this.isPaused) {
      return false;
    }

    // Don't add duplicates
    if (this.trackedTokens.has(mintAddress)) {
      return false;
    }

    // Enforce hard limit - evict weakest if at capacity
    if (this.trackedTokens.size >= this.MAX_TOKENS) {
      this.evictWeakest();
    }

    const tokenName = tokenData.name || tokenData.tokenName || 'Unknown';
    const now = Date.now();

    const trackedToken = {
      mintAddress,
      tokenName,
      tokenSymbol: tokenData.symbol || tokenData.tokenSymbol || '???',

      // Initial metrics (for comparison)
      initialHolders: tokenData.holders || tokenData.holderCount || 1,
      initialMcap: tokenData.marketCap || tokenData.market_cap_sol || 0,
      initialPrice: tokenData.priceUSD || tokenData.price || 0,

      // Current metrics (updated via callbacks)
      currentHolders: tokenData.holders || tokenData.holderCount || 1,
      currentMcap: tokenData.marketCap || tokenData.market_cap_sol || 0,
      currentPrice: tokenData.priceUSD || tokenData.price || 0,
      recentTxCount: 0,

      // State
      addedAt: now,
      lastUpdate: now,
      lifeConfirmed: false,

      // Meta info
      metaTrend: tokenData.metaTrend || null,

      // Timeouts (will be set below)
      lifeCheckTimeout: null,
      expireTimeout: null
    };

    // Schedule life check at 60 seconds
    trackedToken.lifeCheckTimeout = setTimeout(() => {
      this.checkForLife(mintAddress);
    }, this.LIFE_CHECK_MS);

    // Schedule auto-expire at 5 minutes
    trackedToken.expireTimeout = setTimeout(() => {
      this.expireToken(mintAddress);
    }, this.MAX_TRACK_MS);

    this.trackedTokens.set(mintAddress, trackedToken);
    this.stats.tokensAdded++;

    logInfo(`👀 [SCAN] Added: ${tokenName} (${this.trackedTokens.size}/${this.MAX_TOKENS})`);

    // Broadcast to frontend
    this.broadcastTokenAdded(trackedToken);

    return true;
  }

  /**
   * Update token metrics (called when new data arrives)
   * @param {string} mintAddress - Token mint address
   * @param {Object} metrics - Updated metrics
   */
  updateTokenMetrics(mintAddress, metrics) {
    const token = this.trackedTokens.get(mintAddress);
    if (!token) return false;

    if (metrics.holders !== undefined) token.currentHolders = metrics.holders;
    if (metrics.marketCap !== undefined) token.currentMcap = metrics.marketCap;
    if (metrics.price !== undefined) token.currentPrice = metrics.price;
    if (metrics.txCount !== undefined) token.recentTxCount = metrics.txCount;

    token.lastUpdate = Date.now();

    return true;
  }

  /**
   * Check if token shows life signs at life check mark
   * @param {string} mintAddress - Token mint address
   */
  checkForLife(mintAddress) {
    const token = this.trackedTokens.get(mintAddress);
    if (!token) return;

    // Life signs (FURTHER RELAXED criteria - check earlier at 60s):
    // 1. New holders (1+ more than initial) - lowered from 2
    // 2. Market cap increased 5%+ - lowered from 10%
    // 3. Active trading (3+ transactions)
    const holderGrowth = token.currentHolders - token.initialHolders;
    const mcapGrowth = token.initialMcap > 0
      ? ((token.currentMcap - token.initialMcap) / token.initialMcap) * 100
      : 0;

    const hasLife =
      holderGrowth >= 1 ||
      mcapGrowth >= 5 ||
      token.recentTxCount >= 3;

    if (!hasLife) {
      logWarning(`💀 [SCAN] No life: ${token.tokenName} (holders: +${holderGrowth}, mcap: +${mcapGrowth.toFixed(0)}%)`);
      this.stats.tokensDiscarded++;
      this.removeToken(mintAddress, 'no_life');
    } else {
      logSuccess(`✅ [SCAN] Life confirmed: ${token.tokenName} (holders: +${holderGrowth}, mcap: +${mcapGrowth.toFixed(0)}%)`);
      token.lifeConfirmed = true;
      this.stats.lifeConfirmed++;

      // Broadcast life confirmed
      this.broadcastLifeConfirmed(token);
    }
  }

  /**
   * Expire a token after max tracking time
   * @param {string} mintAddress - Token mint address
   */
  expireToken(mintAddress) {
    const token = this.trackedTokens.get(mintAddress);
    if (!token) return;

    logInfo(`⏰ [SCAN] Expired: ${token.tokenName} (15 min limit)`);
    this.stats.tokensExpired++;
    this.removeToken(mintAddress, 'expired');
  }

  /**
   * Remove a token from scanning
   * @param {string} mintAddress - Token mint address
   * @param {string} reason - Reason for removal
   */
  removeToken(mintAddress, reason = 'manual') {
    const token = this.trackedTokens.get(mintAddress);
    if (!token) return false;

    // Clear timeouts
    if (token.lifeCheckTimeout) clearTimeout(token.lifeCheckTimeout);
    if (token.expireTimeout) clearTimeout(token.expireTimeout);

    this.trackedTokens.delete(mintAddress);

    // Broadcast removal
    this.broadcastTokenRemoved(mintAddress, token.tokenName, reason);

    return true;
  }

  /**
   * Evict the weakest token when at capacity
   */
  evictWeakest() {
    let weakest = null;
    let weakestScore = Infinity;

    for (const [mint, data] of this.trackedTokens) {
      // Score = holder growth + life bonus
      // Lower score = weaker token
      const holderGrowth = data.currentHolders - data.initialHolders;
      const score = holderGrowth + (data.lifeConfirmed ? 100 : 0);

      if (score < weakestScore) {
        weakestScore = score;
        weakest = mint;
      }
    }

    if (weakest) {
      const token = this.trackedTokens.get(weakest);
      logWarning(`♻️ [SCAN] Evicting: ${token?.tokenName || 'Unknown'} (score: ${weakestScore})`);
      this.stats.tokensEvicted++;
      this.removeToken(weakest, 'evicted');
    }
  }

  /**
   * Pause scanning (called when entering War Mode)
   */
  pause() {
    this.isPaused = true;
    logInfo('⏸️ [SCAN] Scanning PAUSED (War Mode active)');
  }

  /**
   * Resume scanning (called when exiting War Mode)
   */
  resume() {
    this.isPaused = false;

    // Clear all tracked tokens - they're stale now
    for (const [mint] of this.trackedTokens) {
      this.removeToken(mint, 'mode_resume');
    }

    logInfo('▶️ [SCAN] Scanning RESUMED (cleared stale tokens)');
  }

  // === VALVE SWITCH METHODS ===

  /**
   * Block ALL scanning for War Mode (complete shutdown)
   * Called when entering a position - no new token processing allowed
   */
  blockForWarMode() {
    this.blockedByWarMode = true;
    this.isPaused = true;

    // Clear ALL tracked tokens immediately - we're focused on one position now
    const tokenCount = this.trackedTokens.size;
    for (const [mint] of this.trackedTokens) {
      this.removeToken(mint, 'war_mode_block');
    }

    logInfo(`🔒 [SCAN] BLOCKED for War Mode (cleared ${tokenCount} tokens)`);
  }

  /**
   * Unblock scanning after War Mode exit
   * Called when exiting position - resume normal scanning
   */
  unblockFromWarMode() {
    this.blockedByWarMode = false;
    this.isPaused = false;

    logInfo('🔓 [SCAN] UNBLOCKED from War Mode - scanning resumed');
  }

  /**
   * Check if blocked by War Mode
   */
  isBlockedByWarMode() {
    return this.blockedByWarMode;
  }

  /**
   * Get all tracked tokens
   */
  getTrackedTokens() {
    return Array.from(this.trackedTokens.values());
  }

  /**
   * Get token by mint address
   */
  getToken(mintAddress) {
    return this.trackedTokens.get(mintAddress) || null;
  }

  /**
   * Get scanning stats
   */
  getStats() {
    return {
      ...this.stats,
      currentlyTracking: this.trackedTokens.size,
      maxTokens: this.MAX_TOKENS,
      isPaused: this.isPaused,
      lifeConfirmedCount: Array.from(this.trackedTokens.values()).filter(t => t.lifeConfirmed).length
    };
  }

  // === Broadcast helpers ===

  broadcastTokenAdded(token) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('scan_token_added', {
        mintAddress: token.mintAddress,
        tokenName: token.tokenName,
        tokenSymbol: token.tokenSymbol,
        metaTrend: token.metaTrend,
        tracked: this.trackedTokens.size,
        maxTokens: this.MAX_TOKENS,
        timestamp: Date.now()
      });
    }
  }

  broadcastTokenRemoved(mintAddress, tokenName, reason) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('scan_token_removed', {
        mintAddress,
        tokenName,
        reason,
        tracked: this.trackedTokens.size,
        timestamp: Date.now()
      });
    }
  }

  broadcastLifeConfirmed(token) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('scan_life_confirmed', {
        mintAddress: token.mintAddress,
        tokenName: token.tokenName,
        holderGrowth: token.currentHolders - token.initialHolders,
        mcapGrowth: token.initialMcap > 0
          ? ((token.currentMcap - token.initialMcap) / token.initialMcap) * 100
          : 0,
        timestamp: Date.now()
      });
    }
  }
}

// Export singleton instance
const scanningMode = new ScanningMode();
export { scanningMode };
export default scanningMode;
