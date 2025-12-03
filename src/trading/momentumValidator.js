/**
 * Momentum Validator - CRITICAL SAFETY LAYER
 * 
 * This module exists because the bot was buying during active dumps.
 * It validates momentum IN REAL-TIME just before any buy decision.
 * 
 * THE PROBLEM IT SOLVES:
 * - Alert cards had priceChange10s = 0 (not populated)
 * - Bot made buy decisions on stale data
 * - Result: Buying during rugs/dumps
 * 
 * THE SOLUTION:
 * - Fetch FRESH price data RIGHT BEFORE buying
 * - Compare to price history stored in realTimePriceMonitor
 * - BLOCK the buy if momentum is negative
 */

import { fetchBondingCurveDataUncached } from '../analysis/marketDataFetcher.js';
import { heliusClient } from '../utils/apiClients.js';
import { logInfo, logWarning, logError, logSuccess } from '../utils/logger.js';
import realTimePriceMonitor from '../analysis/realTimePriceMonitor.js';
import alertAggregator from '../analysis/alertAggregator.js';

class MomentumValidator {
  constructor() {
    // Price history for momentum calculation
    // mintAddress -> [{timestamp, price, marketCap}]
    this.priceSnapshots = new Map();
    
    // Config - LOOSENED for pump.fun volatility
    // These tokens swing 20-30% regularly - tight thresholds miss perfect dip buys
    // See "89 Coin" trade: blocked at -13% 10s dip, then ran 5x
    this.config = {
      // If price dropped more than this in 10s, BLOCK BUY
      // LOOSENED: -8% → -25% (pump.fun dips 15%+ are normal shakeouts)
      maxDrop10s: -25,
      
      // If price dropped more than this in 30s, BLOCK BUY
      // LOOSENED: -15% → -35%
      maxDrop30s: -35,
      
      // If price dropped more than this in 1min, BLOCK BUY
      // LOOSENED: -25% → -50%
      maxDrop1m: -50,
      
      // If price is down more than this from detected high, BLOCK BUY
      // LOOSENED: -35% → -60%
      maxDropFromHigh: -60,
      
      // Minimum holder count to consider (below = too risky)
      minHolders: 8,
      
      // If buy/sell ratio is below this, BLOCK BUY
      // LOOSENED: 0.4 → 0.2 (temporary heavy selling often precedes pumps)
      minBuySellRatio: 0.2,
      
      // How old can cached price be before we MUST refresh (ms)
      maxPriceAge: 5000, // 5 seconds
    };

    logInfo('🛡️ Momentum Validator initialized - protecting against dump buys');
  }

  /**
   * CRITICAL: Validate momentum before ANY buy
   * Returns { valid: boolean, reason: string, momentum: object }
   */
  async validateBeforeBuy(mintAddress, alertCard) {
    const tokenName = alertCard?.tokenName || mintAddress.substring(0, 8);
    logInfo(`🔍 [MOMENTUM CHECK] Validating ${tokenName} before buy...`);

    try {
      // STEP 1: Get FRESH price data (bypass all caches)
      const freshData = await this.fetchFreshPriceData(mintAddress);
      
      if (!freshData || !freshData.price) {
        return {
          valid: false,
          reason: `Cannot fetch fresh price data - refusing to buy blind`,
          momentum: null
        };
      }

      // STEP 2: Get historical prices for comparison
      const priceHistory = this.getRecentPriceHistory(mintAddress);
      
      // STEP 3: Calculate momentum metrics
      const momentum = this.calculateMomentum(freshData, priceHistory, alertCard);
      
      // Log the momentum analysis
      logInfo(`📊 [MOMENTUM] ${tokenName}: ` + 
        `10s: ${momentum.change10s?.toFixed(1) || 'N/A'}%, ` +
        `30s: ${momentum.change30s?.toFixed(1) || 'N/A'}%, ` +
        `1m: ${momentum.change1m?.toFixed(1) || 'N/A'}%, ` +
        `From High: ${momentum.changeFromHigh?.toFixed(1) || 'N/A'}%`);

      // STEP 4: Check hard stops
      const validation = this.checkHardStops(momentum, alertCard);
      
      if (!validation.valid) {
        logWarning(`🚫 [BLOCKED] ${tokenName}: ${validation.reason}`);
        
        // Update the alert card with fresh momentum data for learning
        this.updateAlertCardMomentum(mintAddress, momentum);
      } else {
        logSuccess(`✅ [APPROVED] ${tokenName}: Momentum looks healthy`);
      }

      // Store this price snapshot for future comparisons
      this.recordPriceSnapshot(mintAddress, freshData);

      return {
        ...validation,
        momentum
      };

    } catch (error) {
      logError(`Momentum validation failed for ${tokenName}: ${error.message}`);
      
      // On error, be conservative - block the buy
      return {
        valid: false,
        reason: `Momentum validation error: ${error.message}`,
        momentum: null
      };
    }
  }

  /**
   * Fetch absolutely fresh price data (no cache)
   */
  async fetchFreshPriceData(mintAddress) {
    try {
      // Get fresh bonding curve data
      const bondingCurve = await fetchBondingCurveDataUncached(mintAddress);
      
      if (!bondingCurve || !bondingCurve.exists) {
        // Token may have graduated - check Dexscreener as fallback
        return await this.fetchDexscreenerPrice(mintAddress);
      }

      // Get holder count
      let holders = 0;
      try {
        holders = await heliusClient.getFullHolderCount(mintAddress);
      } catch (e) {
        logWarning(`Could not fetch holder count: ${e.message}`);
      }

      return {
        price: bondingCurve.currentPrice,
        marketCapSol: bondingCurve.marketCapSol,
        realSolReserves: bondingCurve.realSolReserves,
        holders,
        timestamp: Date.now(),
        source: 'bonding_curve'
      };

    } catch (error) {
      logWarning(`Fresh price fetch failed: ${error.message}`);
      return null;
    }
  }

  /**
   * Fallback to Dexscreener for graduated tokens
   */
  async fetchDexscreenerPrice(mintAddress) {
    try {
      const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mintAddress}`);
      const data = await response.json();
      
      if (data.pairs && data.pairs.length > 0) {
        const pair = data.pairs[0];
        return {
          price: parseFloat(pair.priceNative) || 0,
          marketCapSol: parseFloat(pair.marketCap) / 200 || 0, // Rough conversion
          holders: 0, // Dexscreener doesn't provide this
          timestamp: Date.now(),
          source: 'dexscreener'
        };
      }
    } catch (error) {
      logWarning(`Dexscreener fetch failed: ${error.message}`);
    }
    return null;
  }

  /**
   * Get recent price history from multiple sources
   */
  getRecentPriceHistory(mintAddress) {
    const history = [];
    const now = Date.now();

    // Source 1: Our own snapshots
    const ourSnapshots = this.priceSnapshots.get(mintAddress) || [];
    history.push(...ourSnapshots);

    // Source 2: realTimePriceMonitor history
    const monitorHistory = realTimePriceMonitor.getPriceHistory(mintAddress);
    if (monitorHistory && monitorHistory.length > 0) {
      history.push(...monitorHistory.map(h => ({
        timestamp: h.timestamp,
        price: h.price,
        marketCapSol: h.marketCapSOL,
        source: 'realtime_monitor'
      })));
    }

    // Source 3: Alert card's high price
    const alertCard = alertAggregator.getAlert(mintAddress);
    if (alertCard && alertCard.highPrice) {
      // Add the high price as a reference point
      history.push({
        timestamp: alertCard.created,
        price: alertCard.highPrice / 200, // Convert USD to SOL estimate
        isHighPrice: true,
        source: 'alert_high'
      });
    }

    // Sort by timestamp descending (newest first)
    history.sort((a, b) => b.timestamp - a.timestamp);

    // Filter to last 2 minutes
    return history.filter(h => now - h.timestamp < 120000);
  }

  /**
   * Calculate momentum metrics from price history
   */
  calculateMomentum(freshData, priceHistory, alertCard) {
    const now = freshData.timestamp;
    const currentPrice = freshData.price;

    const momentum = {
      currentPrice,
      timestamp: now,
      change10s: null,
      change30s: null,
      change1m: null,
      changeFromHigh: null,
      holders: freshData.holders,
      trend: 'unknown'
    };

    // Find prices at different time intervals
    const price10sAgo = this.findPriceAt(priceHistory, now - 10000);
    const price30sAgo = this.findPriceAt(priceHistory, now - 30000);
    const price1mAgo = this.findPriceAt(priceHistory, now - 60000);

    // Calculate percentage changes
    if (price10sAgo && price10sAgo > 0) {
      momentum.change10s = ((currentPrice - price10sAgo) / price10sAgo) * 100;
    }
    if (price30sAgo && price30sAgo > 0) {
      momentum.change30s = ((currentPrice - price30sAgo) / price30sAgo) * 100;
    }
    if (price1mAgo && price1mAgo > 0) {
      momentum.change1m = ((currentPrice - price1mAgo) / price1mAgo) * 100;
    }

    // Find high price from history or alert
    const highPrice = this.findHighPrice(priceHistory, alertCard);
    if (highPrice && highPrice > 0 && currentPrice < highPrice) {
      momentum.changeFromHigh = ((currentPrice - highPrice) / highPrice) * 100;
      momentum.highPrice = highPrice;
    }

    // Determine overall trend
    const changes = [momentum.change10s, momentum.change30s, momentum.change1m].filter(c => c !== null);
    if (changes.length > 0) {
      const avgChange = changes.reduce((a, b) => a + b, 0) / changes.length;
      if (avgChange < -10) momentum.trend = 'crashing';
      else if (avgChange < -3) momentum.trend = 'dumping';
      else if (avgChange < 0) momentum.trend = 'declining';
      else if (avgChange < 3) momentum.trend = 'stable';
      else if (avgChange < 10) momentum.trend = 'rising';
      else momentum.trend = 'pumping';
    }

    return momentum;
  }

  /**
   * Find price closest to a target timestamp
   */
  findPriceAt(history, targetTimestamp) {
    if (!history || history.length === 0) return null;

    let closest = null;
    let minDiff = Infinity;

    for (const snapshot of history) {
      const diff = Math.abs(snapshot.timestamp - targetTimestamp);
      // Only consider snapshots within 15 seconds of target
      if (diff < minDiff && diff < 15000) {
        minDiff = diff;
        closest = snapshot;
      }
    }

    return closest?.price || null;
  }

  /**
   * Find the highest price recorded
   */
  findHighPrice(history, alertCard) {
    let highPrice = 0;

    // Check alert card first
    if (alertCard?.highPrice) {
      // highPrice in alert is in USD, need to convert
      highPrice = alertCard.highPrice / 200; // Rough SOL conversion
    }

    // Check history for higher
    for (const snapshot of history) {
      if (snapshot.price && snapshot.price > highPrice) {
        highPrice = snapshot.price;
      }
    }

    return highPrice;
  }

  /**
   * Check all hard stop conditions
   */
  checkHardStops(momentum, alertCard) {
    // NEW: Check for "dead token recovery trap"
    // If the alert card's peak mcap is WAY higher than current, token already rugged
    if (alertCard?.highMarketCapSOL && momentum.currentPrice) {
      // Estimate current mcap (rough, but directionally correct)
      const estimatedCurrentMcap = momentum.currentPrice * 1000000000; // token supply assumption
      const peakMcap = alertCard.highMarketCapSOL;
      
      // If current mcap is less than 20% of peak, token is dead
      // Don't buy "recovery" candles on dead tokens
      if (alertCard.highMarketCapSOL > 10 && estimatedCurrentMcap < peakMcap * 0.2) {
        return {
          valid: false,
          reason: `Dead token trap: Mcap ~${(estimatedCurrentMcap/peakMcap*100).toFixed(0)}% of peak - recovery is fake`
        };
      }
    }
    
    // Also check: if alert card was marked as "crashed" or "dead", block it
    if (alertCard?.status === 'dead' || alertCard?.status === 'crashed') {
      return {
        valid: false,
        reason: `Token previously marked as ${alertCard.status} - don't chase dead cats`
      };
    }
    
    // Check 10-second crash
    if (momentum.change10s !== null && momentum.change10s < this.config.maxDrop10s) {
      return {
        valid: false,
        reason: `10s crash: ${momentum.change10s.toFixed(1)}% (threshold: ${this.config.maxDrop10s}%)`
      };
    }

    // Check 30-second dump
    if (momentum.change30s !== null && momentum.change30s < this.config.maxDrop30s) {
      return {
        valid: false,
        reason: `30s dump: ${momentum.change30s.toFixed(1)}% (threshold: ${this.config.maxDrop30s}%)`
      };
    }

    // Check 1-minute crash
    if (momentum.change1m !== null && momentum.change1m < this.config.maxDrop1m) {
      return {
        valid: false,
        reason: `1m crash: ${momentum.change1m.toFixed(1)}% (threshold: ${this.config.maxDrop1m}%)`
      };
    }

    // Check falling knife (down from high)
    if (momentum.changeFromHigh !== null && momentum.changeFromHigh < this.config.maxDropFromHigh) {
      return {
        valid: false,
        reason: `Falling knife: ${momentum.changeFromHigh.toFixed(1)}% from high (threshold: ${this.config.maxDropFromHigh}%)`
      };
    }

    // Check minimum holders
    if (momentum.holders && momentum.holders < this.config.minHolders) {
      return {
        valid: false,
        reason: `Too few holders: ${momentum.holders} (minimum: ${this.config.minHolders})`
      };
    }

    // Check trend
    if (momentum.trend === 'crashing' || momentum.trend === 'dumping') {
      return {
        valid: false,
        reason: `Negative trend detected: ${momentum.trend}`
      };
    }

    // All checks passed
    return { valid: true, reason: 'Momentum validated' };
  }

  /**
   * Record a price snapshot for future reference
   */
  recordPriceSnapshot(mintAddress, priceData) {
    if (!this.priceSnapshots.has(mintAddress)) {
      this.priceSnapshots.set(mintAddress, []);
    }

    const snapshots = this.priceSnapshots.get(mintAddress);
    snapshots.push({
      timestamp: priceData.timestamp,
      price: priceData.price,
      marketCapSol: priceData.marketCapSol,
      holders: priceData.holders,
      source: priceData.source
    });

    // Keep only last 2 minutes of data
    const cutoff = Date.now() - 120000;
    const filtered = snapshots.filter(s => s.timestamp > cutoff);
    this.priceSnapshots.set(mintAddress, filtered);
  }

  /**
   * Update alert card with fresh momentum data
   */
  updateAlertCardMomentum(mintAddress, momentum) {
    const alertCard = alertAggregator.getAlert(mintAddress);
    if (alertCard) {
      alertCard.priceChange10s = momentum.change10s || 0;
      alertCard.priceChange1m = momentum.change1m || 0;
      alertCard.priceChangeFromHigh = momentum.changeFromHigh || 0;
      alertCard.momentumTrend = momentum.trend;
      alertCard.momentumValidatedAt = Date.now();
    }
  }

  /**
   * Clean up old data
   */
  cleanup() {
    const now = Date.now();
    const cutoff = now - 300000; // 5 minutes

    for (const [mint, snapshots] of this.priceSnapshots.entries()) {
      const filtered = snapshots.filter(s => s.timestamp > cutoff);
      if (filtered.length === 0) {
        this.priceSnapshots.delete(mint);
      } else {
        this.priceSnapshots.set(mint, filtered);
      }
    }
  }

  /**
   * Get validator status
   */
  getStatus() {
    return {
      tokensTracked: this.priceSnapshots.size,
      config: this.config
    };
  }

  /**
   * Update config
   */
  updateConfig(newConfig) {
    this.config = { ...this.config, ...newConfig };
    logInfo('🛡️ Momentum Validator config updated');
  }
}

// Singleton export
export const momentumValidator = new MomentumValidator();
export default momentumValidator;
