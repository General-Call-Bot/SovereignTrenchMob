/**
 * Real-Time Price & Volume Monitor
 * Continuously monitors actively tracked tokens for price spikes, volume surges,
 * graduation proximity, and holder acceleration
 *
 * This is what makes the bot ELITE - catching pumps WHILE they're happening
 */

import { fetchBondingCurveData } from './marketDataFetcher.js';
import { heliusClient } from '../utils/apiClients.js';
import { getSolPrice } from '../utils/freeApiClients.js';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import notificationManager from '../notifications/notificationManager.js';
import alertAggregator from './alertAggregator.js';

class RealTimePriceMonitor {
  constructor() {
    // Track price history for each token
    this.priceHistory = new Map(); // mintAddress -> [{timestamp, price, volume, holders}]

    // SOL price cache (refresh every 60 seconds)
    this.solPriceUSD = 0;
    this.solPriceLastFetch = 0;
    this.SOL_PRICE_CACHE_TTL = 60000; // 60 seconds

    // Monitor configuration
    this.config = {
      checkInterval: 10000, // Check every 10 seconds
      priceSpikethreshold: 10, // Alert on 10%+ price moves
      volumeSpikeMultiplier: 2, // Alert when volume is 2x average
      graduationProximitySOL: 5, // Alert when within 5 SOL of graduation
      holderAccelerationThreshold: 5, // Alert when 5+ new holders in short time
      holderAccelerationWindow: 30000 // 30 second window for holder acceleration
    };

    // Monitor state
    this.isRunning = false;
    this.monitorInterval = null;
    this.lastAlerts = new Map(); // Prevent spam - mintAddress -> lastAlertTimestamp
    this.alertCooldown = 60000; // 1 minute cooldown between similar alerts
  }

  /**
   * Start monitoring actively tracked tokens
   */
  start(tokenTracker) {
    if (this.isRunning) {
      logWarning('⚠️  Price monitor already running');
      return;
    }

    this.tokenTracker = tokenTracker;
    this.isRunning = true;

    logSuccess('🚀 Real-Time Price Monitor STARTED');
    logInfo(`   📊 Checking every ${this.config.checkInterval / 1000}s`);
    logInfo(`   📈 Price spike threshold: ${this.config.priceSpikethreshold}%`);
    logInfo(`   🌊 Volume spike multiplier: ${this.config.volumeSpikeMultiplier}x`);

    // Start monitoring loop
    this.monitorInterval = setInterval(() => {
      this.monitorAllActiveTokens();
    }, this.config.checkInterval);

    // Run immediately on start
    this.monitorAllActiveTokens();

    // AUTO CLEANUP: Clean inactive tokens and stale alert cooldowns every 5 minutes
    this.cleanupInterval = setInterval(() => {
      const activeTokens = this.tokenTracker?.getActivelyMonitoredTokens() || [];
      this.cleanup(activeTokens);
    }, 5 * 60 * 1000);
  }

  /**
   * Get current SOL price in USD (cached)
   */
  async getSolPriceUSD() {
    const now = Date.now();
    
    // Return cached price if fresh enough
    if (this.solPriceUSD > 0 && now - this.solPriceLastFetch < this.SOL_PRICE_CACHE_TTL) {
      return this.solPriceUSD;
    }

    try {
      const price = await getSolPrice();
      if (price && price > 0) {
        this.solPriceUSD = price;
        this.solPriceLastFetch = now;
        logInfo(`💰 SOL price updated: $${price.toFixed(2)}`);
        return price;
      }
    } catch (error) {
      logWarning(`Failed to fetch SOL price: ${error.message}`);
    }

    // Return cached price if fetch failed, or default
    return this.solPriceUSD > 0 ? this.solPriceUSD : 200; // Fallback to $200
  }

  /**
   * Stop monitoring
   */
  stop() {
    if (this.monitorInterval) {
      clearInterval(this.monitorInterval);
      this.monitorInterval = null;
    }
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.isRunning = false;
    logInfo('🛑 Real-Time Price Monitor stopped');
  }

  /**
   * Monitor all actively tracked tokens
   */
  async monitorAllActiveTokens() {
    if (!this.tokenTracker) {
      // Silenced - too noisy
      // console.log(`❌ [DEBUG] realTimePriceMonitor: tokenTracker is NULL`);
      return;
    }

    const activeTokens = this.tokenTracker.getActivelyMonitoredTokens();

    // Debug: Log stats periodically (SILENCED - too noisy, use getStats() on demand instead)
    // const stats = this.tokenTracker.getStats();
    // console.log(`📊 [DEBUG] TokenTracker stats: viability=${stats.viabilityQueue}, light=${stats.lightMonitoring}, active=${stats.activeMonitoring}, filtered=${stats.filtered}`);

    if (activeTokens.length === 0) {
      // Silenced - too noisy
      // console.log(`⚠️ [DEBUG] realTimePriceMonitor: No active tokens to monitor (all still in viability/light stages?)`);
      return; // Nothing to monitor
    }

    // Only log periodically (every 6th check = once per minute at 10s intervals)
    if (!this._logCounter) this._logCounter = 0;
    this._logCounter++;
    if (this._logCounter % 6 === 0) {
      logInfo(`🔍 Monitoring ${activeTokens.length} active token(s)...`);
    }

    // Monitor each token in parallel
    const monitorPromises = activeTokens.map(tokenData =>
      this.monitorToken(tokenData)
    );

    await Promise.allSettled(monitorPromises);
  }

  /**
   * Monitor a single token for real-time signals
   */
  async monitorToken(tokenData) {
    const mintAddress = tokenData.token?.mint_address || tokenData.token?.mint;
    if (!mintAddress) return;

    try {
      // Fetch current bonding curve data
      const currentData = await fetchBondingCurveData(mintAddress);

      if (!currentData || !currentData.exists) {
        // Token may have graduated or been deleted
        return;
      }

      // Get current holder count (full count, not capped at 20)
      const currentHolders = await heliusClient.getFullHolderCount(mintAddress);

      // Build current snapshot
      const snapshot = {
        timestamp: Date.now(),
        price: currentData.currentPrice,
        marketCapSOL: currentData.marketCapSol,
        realSolReserves: currentData.realSolReserves,
        graduationProgress: currentData.graduationProgress,
        solNeededToGraduate: currentData.solNeededToGraduate,
        holders: currentHolders
      };

      // Get or initialize price history
      if (!this.priceHistory.has(mintAddress)) {
        this.priceHistory.set(mintAddress, []);
      }

      const history = this.priceHistory.get(mintAddress);
      history.push(snapshot);

      // Keep only last 100 snapshots (about 16 minutes at 10s intervals)
      if (history.length > 100) {
        history.shift();
      }

      // Run signal detection if we have enough history
      if (history.length >= 2) {
        await this.detectSignals(mintAddress, tokenData, snapshot, history);
      }

    } catch (error) {
      logWarning(`Failed to monitor ${mintAddress.substring(0, 8)}: ${error.message}`);
    }
  }

  /**
   * Detect real-time signals from price/volume data
   */
  async detectSignals(mintAddress, tokenData, current, history) {
    const alerts = [];

    // Get previous snapshot (1 interval ago)
    const previous = history[history.length - 2];

    // SIGNAL 1: Price Spike Detection (10%+ move)
    const priceChange = ((current.price - previous.price) / previous.price) * 100;

    if (Math.abs(priceChange) >= this.config.priceSpikethreshold) {
      const direction = priceChange > 0 ? 'UP' : 'DOWN';
      const emoji = priceChange > 0 ? '🚀' : '📉';

      alerts.push({
        type: 'price_spike',
        severity: Math.abs(priceChange) >= 25 ? 'critical' : 'high',
        message: `${emoji} PRICE ${direction}: ${tokenData.token.name} ${priceChange > 0 ? '+' : ''}${priceChange.toFixed(1)}% in ${this.config.checkInterval / 1000}s`,
        data: {
          priceChange,
          oldPrice: previous.price,
          newPrice: current.price
        }
      });
    }

    // SIGNAL 2: Volume Spike (SOL reserves growing rapidly)
    const solAdded = current.realSolReserves - previous.realSolReserves;

    if (solAdded > 0) {
      // Calculate average SOL added per interval from history
      const avgSolPerInterval = this.calculateAverageSOLInflow(history);

      if (avgSolPerInterval > 0 && solAdded >= avgSolPerInterval * this.config.volumeSpikeMultiplier) {
        alerts.push({
          type: 'volume_spike',
          severity: 'high',
          message: `📊 VOLUME SPIKE: ${solAdded.toFixed(2)} SOL added to ${tokenData.token.name} (${this.config.volumeSpikeMultiplier}x average)`,
          data: {
            solAdded,
            averageSOL: avgSolPerInterval
          }
        });
      }
    }

    // SIGNAL 3: Graduation Proximity
    if (current.solNeededToGraduate <= this.config.graduationProximitySOL &&
        current.solNeededToGraduate > 0) {
      alerts.push({
        type: 'graduation_proximity',
        severity: current.solNeededToGraduate <= 2 ? 'critical' : 'high',
        message: `🎓 NEAR GRADUATION: ${tokenData.token.name} needs only ${current.solNeededToGraduate.toFixed(2)} SOL (${current.graduationProgress.toFixed(1)}% complete)`,
        data: {
          solNeeded: current.solNeededToGraduate,
          progress: current.graduationProgress
        }
      });
    }

    // SIGNAL 4: Holder Acceleration (rapid holder growth)
    const holderGrowth = await this.detectHolderAcceleration(mintAddress, current, history);

    if (holderGrowth) {
      alerts.push({
        type: 'holder_acceleration',
        severity: holderGrowth.newHolders >= 10 ? 'critical' : 'high',
        message: `👥 HOLDER SURGE: ${holderGrowth.newHolders} new holders in ${holderGrowth.timeWindow}s for ${tokenData.token.name}`,
        data: holderGrowth
      });
    }

    // SIGNAL 5: Momentum Breakthrough (multiple positive signals at once)
    // Requires: price up + volume + holder growth = strong momentum
    const hasPriceUp = priceChange >= 5;
    const hasVolumeInflow = solAdded >= 0.5;
    const hasHolderGrowth = holderGrowth && holderGrowth.newHolders >= 3;
    const positiveSignals = [hasPriceUp, hasVolumeInflow, hasHolderGrowth].filter(Boolean).length;

    if (positiveSignals >= 2 && hasPriceUp) {
      // Avoid duplicate if we already have individual alerts
      const hasRecentBreakthrough = this.lastAlerts.get(`${mintAddress}_momentum_breakthrough`);
      const cooldownOk = !hasRecentBreakthrough || (Date.now() - hasRecentBreakthrough > 120000); // 2 min cooldown

      if (cooldownOk) {
        const components = [];
        if (hasPriceUp) components.push(`+${priceChange.toFixed(1)}% price`);
        if (hasVolumeInflow) components.push(`+${solAdded.toFixed(2)} SOL`);
        if (hasHolderGrowth) components.push(`+${holderGrowth.newHolders} holders`);

        alerts.push({
          type: 'momentum_breakthrough',
          severity: positiveSignals === 3 ? 'critical' : 'high',
          message: `📈 MOMENTUM BREAKTHROUGH: ${tokenData.token.name} - ${components.join(', ')}`,
          data: {
            priceChange,
            solAdded,
            holderGrowth: holderGrowth?.newHolders || 0,
            signalCount: positiveSignals
          }
        });
      }
    }

    // Send all alerts with current snapshot data
    for (const alert of alerts) {
      await this.sendAlert(mintAddress, tokenData, alert, current);
    }
  }

  /**
   * Calculate transaction velocity (tx/min) from price history
   */
  calculateVelocity(mintAddress) {
    const history = this.priceHistory.get(mintAddress);
    if (!history || history.length < 2) return 0;

    // Count price changes in last 60 seconds as proxy for transaction velocity
    const now = Date.now();
    const recentHistory = history.filter(h => now - h.timestamp < 60000);
    
    if (recentHistory.length < 2) return 0;
    
    // Each snapshot interval (10s) where price changed indicates activity
    let changes = 0;
    for (let i = 1; i < recentHistory.length; i++) {
      if (recentHistory[i].price !== recentHistory[i-1].price) {
        changes++;
      }
    }
    
    // Convert to per-minute rate
    const timeSpanMinutes = (now - recentHistory[0].timestamp) / 60000;
    return timeSpanMinutes > 0 ? Math.round(changes / timeSpanMinutes * 10) / 10 : 0;
  }

  /**
   * Calculate average SOL inflow per interval
   */
  calculateAverageSOLInflow(history) {
    if (history.length < 3) return 0;

    let totalInflow = 0;
    let intervals = 0;

    for (let i = 1; i < history.length; i++) {
      const inflow = history[i].realSolReserves - history[i - 1].realSolReserves;
      if (inflow > 0) {
        totalInflow += inflow;
        intervals++;
      }
    }

    return intervals > 0 ? totalInflow / intervals : 0;
  }

  /**
   * Detect holder acceleration (rapid holder growth)
   */
  async detectHolderAcceleration(mintAddress, current, history) {
    // Find snapshot from 30 seconds ago (or closest)
    const targetTime = current.timestamp - this.config.holderAccelerationWindow;

    let baselineSnapshot = null;
    let closestTimeDiff = Infinity;

    for (const snapshot of history) {
      const timeDiff = Math.abs(snapshot.timestamp - targetTime);
      if (timeDiff < closestTimeDiff) {
        closestTimeDiff = timeDiff;
        baselineSnapshot = snapshot;
      }
    }

    if (!baselineSnapshot) return null;

    const holderGrowth = current.holders - baselineSnapshot.holders;
    const timeWindow = (current.timestamp - baselineSnapshot.timestamp) / 1000;

    if (holderGrowth >= this.config.holderAccelerationThreshold) {
      return {
        newHolders: holderGrowth,
        timeWindow: Math.round(timeWindow),
        oldHolderCount: baselineSnapshot.holders,
        currentHolderCount: current.holders,
        rate: holderGrowth / (timeWindow / 60) // Holders per minute
      };
    }

    return null;
  }

  /**
   * Send alert with cooldown to prevent spam
   * @param {string} mintAddress - Token mint address
   * @param {Object} tokenData - Token tracking data from tokenTracker
   * @param {Object} alert - Alert signal data
   * @param {Object} currentSnapshot - Current market snapshot (price, holders, marketCap, etc.)
   */
  async sendAlert(mintAddress, tokenData, alert, currentSnapshot = null) {
    const alertKey = `${mintAddress}_${alert.type}`;
    const lastAlert = this.lastAlerts.get(alertKey) || 0;
    const now = Date.now();

    // Check cooldown (except for critical alerts)
    if (alert.severity !== 'critical' && now - lastAlert < this.alertCooldown) {
      return; // Skip - too soon since last alert of this type
    }

    // Update last alert time
    this.lastAlerts.set(alertKey, now);

    // Log to console
    const severityColor = alert.severity === 'critical' ? '\x1b[31m' : '\x1b[33m';
    logSuccess(`${severityColor}${alert.message}\x1b[0m`);

    // Get current SOL price for USD conversion
    const solPriceUSD = await this.getSolPriceUSD();
    console.log('SOL Price:', solPriceUSD);

    // Convert bonding curve price (SOL per token) to USD
    const priceInSOL = currentSnapshot?.price || 0;
    const priceInUSD = priceInSOL * solPriceUSD;
    console.log('Price conversion:', { priceInSOL, solPriceUSD, priceInUSD });
    
    // Convert market cap SOL to USD
    const mcapSOL = currentSnapshot?.marketCapSOL || 0;
    const mcapUSD = mcapSOL * solPriceUSD;

    // Build enriched token data for alert aggregator
    // Merge basic token info with current market snapshot
    const baseToken = tokenData.token || tokenData;
    const enrichedTokenData = {
      ...baseToken,
      // Add current market data from snapshot - NOW IN USD!
      priceUSD: priceInUSD,
      priceSOL: priceInSOL,
      marketCapSol: mcapSOL,
      market_cap_sol: mcapSOL,
      marketCapUSD: mcapUSD,
      holders: currentSnapshot?.holders || 0,
      holderCount: currentSnapshot?.holders || 0,
      // Calculate velocity from history if available
      txVelocity: this.calculateVelocity(mintAddress),
      // Track price change from alert data if available
      priceChangePercent: alert.data?.priceChange || 0,
      // Meta trend data
      metaTrend: tokenData.metaTrend || null,
      trendStatus: tokenData.trendStatus || null,
      // Graduation progress
      graduationProgress: currentSnapshot?.graduationProgress || 0,
      solNeededToGraduate: currentSnapshot?.solNeededToGraduate || 0,
      // SOL price used for conversion
      solPriceUSD: solPriceUSD
    };

    // Send to alert aggregator (primary alert system)
    const alertCard = alertAggregator.addSignal({
      mintAddress: mintAddress,
      signal: alert,
      tokenData: enrichedTokenData
    });

    // Desktop notification only for critical scores (85+)
    if (alertCard && alertCard.compositeScore >= 85) {
      const typeEmoji = {
        price_spike: '🚀',
        volume_spike: '📊',
        graduation_proximity: '🎓',
        holder_acceleration: '👥'
      }[alert.type] || '⚡';

      await notificationManager.sendDesktop(
        `${typeEmoji} Critical Alert`,
        `${tokenData.token?.name || 'Token'}: Check alerts dashboard (Score: ${alertCard.compositeScore})`,
        {
          mintAddress: mintAddress,
          useButtons: true
        }
      );
    }
  }

  /**
   * Get current monitoring stats
   */
  getStats() {
    return {
      isRunning: this.isRunning,
      tokensMonitored: this.priceHistory.size,
      totalSnapshots: Array.from(this.priceHistory.values()).reduce((sum, history) => sum + history.length, 0),
      alertsSent: this.lastAlerts.size
    };
  }

  /**
   * Get price history for a specific token
   */
  getPriceHistory(mintAddress) {
    return this.priceHistory.get(mintAddress) || [];
  }

  /**
   * Clear old data for tokens no longer being monitored
   */
  cleanup(activeTokens) {
    const activeMints = new Set(
      activeTokens.map(t => t.token?.mint_address || t.token?.mint)
    );

    // Remove price history for tokens no longer active
    for (const mintAddress of this.priceHistory.keys()) {
      if (!activeMints.has(mintAddress)) {
        this.priceHistory.delete(mintAddress);
        logInfo(`🧹 Cleaned up price history for ${mintAddress.substring(0, 8)}`);
      }
    }

    // Also cleanup old lastAlerts entries
    this.cleanupLastAlerts();
  }

  /**
   * Clean up old lastAlerts entries to prevent memory growth
   * Removes entries older than 30 minutes (well past cooldown period)
   */
  cleanupLastAlerts() {
    const now = Date.now();
    const ALERT_COOLDOWN_TTL = 30 * 60 * 1000; // 30 minutes
    let removed = 0;

    for (const [key, timestamp] of this.lastAlerts.entries()) {
      if (now - timestamp > ALERT_COOLDOWN_TTL) {
        this.lastAlerts.delete(key);
        removed++;
      }
    }

    if (removed > 0) {
      logInfo(`🧹 Cleaned ${removed} old alert cooldown entries (lastAlerts: ${this.lastAlerts.size})`);
    }
  }
}

// Export singleton instance
const realTimePriceMonitor = new RealTimePriceMonitor();
export default realTimePriceMonitor;
