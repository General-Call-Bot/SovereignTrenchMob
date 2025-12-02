/**
 * Alert Aggregator - Smart alert system that combines multiple signals per token
 * Prevents alert spam by grouping all signals for a token into a single "Alert Card"
 * Calculates composite scores based on signal types, AI confidence, and time decay
 */

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import { notificationManager } from '../notifications/notificationManager.js';
import { analyzeTradingIntelligence } from './tradingIntelligence.js';
import { earlyBuyerAnalyzer } from './earlyBuyerAnalyzer.js';
import { outcomeTracker } from '../learning/outcomeTracker.js';
import { bayesianEngine } from './bayesianSignalEngine.js';
import { decisionEngine } from '../trading/decisionEngine.js';
import { paperExecutor } from '../trading/paperExecutor.js';
import { runnerDetector } from './runnerDetector.js';
import config from '../config.js';
import { query } from '../database/connection.js';

class AlertAggregator {
  constructor() {
    // Active alerts: mintAddress -> Alert Card
    this.activeAlerts = new Map();

    // Load settings from config (with fallbacks for backwards compatibility)
    const alertConfig = config.alerts || {};
    const thresholds = alertConfig.thresholds || {};
    const decay = alertConfig.decay || {};
    const fatigue = alertConfig.fatigue || {};

    // Alert lifecycle (EXTENDED for better token tracking)
    this.alertTTL = decay.alertTTLMs || 1200000; // 20 minutes (was 10)

    // Cleanup interval: every 60 seconds
    this.cleanupInterval = null;

    // Decay recalculation interval: every 30 seconds
    this.decayInterval = null;

    // Signal decay half-life from config (EXTENDED for longer signal relevance)
    this.decayHalfLife = decay.halfLifeMs || 240000; // 4 minutes (was 2.5)

    // Notification thresholds from config
    this.criticalThreshold = thresholds.critical || 85;
    this.highThreshold = thresholds.high || 70;

    // Track alerts sent to avoid duplicates
    this.notifiedAlerts = new Map();

    // Alert fatigue protection from config
    this.alertHistory = [];
    this.fatigueWindowMs = fatigue.windowMs || 300000; // 5 minute window
    this.baseThresholdMultiplier = 1.0;
    this.maxThresholdMultiplier = fatigue.maxMultiplier || 1.3;
    this.fatigueAlertCountThreshold = fatigue.alertCountThreshold || 10;
    this.lastFatigueCheck = 0;

    // Notification cooldown from config
    this.notificationCooldown = alertConfig.cooldowns?.sameLevel || 300000;

    // Signal weights from config (with fallbacks)
    this.signalWeights = alertConfig.signalWeights || {
      price_spike: 30,
      whale_launch: 25,
      volume_spike: 20,
      holder_acceleration: 15,
      graduation_proximity: 10,
      large_position: 20,
      high_mcap_launch: 15,
      momentum_breakthrough: 25,
      capital_rotation: 20,
      high_value_opportunity: 25,
      dex_volume_spike: 15,
      liquidity_healthy: 10,
      price_divergence: 20,
      market_independent: 15,
      holder_concentration: -15,
      repeat_creator: -10,
      trusted_creator: 20,
      serial_rugger: -30 // Phase 2: Heavy penalty for known serial ruggers
    };

    // Death detection thresholds
    this.deathThresholds = {
      dumpFromHigh: -70,           // Dumped 70%+ from high = dead
      dumpWithDeadVolume: -50,     // 50% dump + low velocity = dead
      flashCrash10s: -30,          // -30% in 10 seconds = dead
      crash1m: -50,                // -50% in 1 minute = dead
      minVelocity: 1,              // Below this = dead volume
      liquidityPull: -40,          // 40%+ liquidity pulled = dead
    };

    // Rugged token log
    this.ruggedTokens = new Map(); // mintAddress -> rug info
    this.sessionRugCount = 0;
    this.sessionTokenCount = 0;

    // Scoring debug mode (enabled via setDebugScoring(true))
    this.debugScoring = false;

    // Dismissed tokens cache (loaded from database on startup)
    this.dismissedCache = new Set();

    // High-score alert callbacks (for autonomous trading)
    this.highScoreCallbacks = [];
    this.lastCallbackTime = new Map(); // Track when each token last triggered callbacks (for cooldown)
    this.CALLBACK_COOLDOWN = 5 * 60 * 1000; // 5 minutes - allows re-evaluation of moving tokens

    // Score distribution tracking
    this.scoreDistribution = {
      elite: 0,      // 90-100
      excellent: 0,  // 75-89
      good: 0,       // 60-74
      average: 0,    // 40-59
      poor: 0,       // 20-39
      terrible: 0,   // 0-19
      total: 0
    };

    logInfo(`🎯 Alert Aggregator initialized (decay: ${this.decayHalfLife/1000}s, critical: ${this.criticalThreshold}, high: ${this.highThreshold})`);
    logInfo(`💀 Death detection enabled: dump=${this.deathThresholds.dumpFromHigh}%, flash=${this.deathThresholds.flashCrash10s}%`);
  }

  /**
   * Calculate adaptive threshold multiplier based on recent alert volume
   * Returns a multiplier (1.0 to 1.3) that raises thresholds during high activity
   */
  calculateFatigueMultiplier() {
    const now = Date.now();

    // Clean old entries from alert history
    this.alertHistory = this.alertHistory.filter(
      entry => now - entry.timestamp < this.fatigueWindowMs
    );

    const alertCount = this.alertHistory.length;

    // If below threshold, no fatigue adjustment
    if (alertCount < this.fatigueAlertCountThreshold) {
      this.baseThresholdMultiplier = 1.0;
      return 1.0;
    }

    // Calculate multiplier: scales from 1.0 to maxThresholdMultiplier
    // Based on how many alerts above the threshold we have
    const excessAlerts = alertCount - this.fatigueAlertCountThreshold;
    const scaleFactor = Math.min(excessAlerts / 20, 1.0); // Max out at 30 excess alerts

    const multiplier = 1.0 + (this.maxThresholdMultiplier - 1.0) * scaleFactor;
    this.baseThresholdMultiplier = multiplier;

    // Log when fatigue is active (but not too frequently)
    if (now - this.lastFatigueCheck > 60000) {
      logInfo(`⚡ Alert fatigue active: ${alertCount} alerts in 5min, threshold multiplier: ${multiplier.toFixed(2)}x`);
      this.lastFatigueCheck = now;
    }

    return multiplier;
  }

  /**
   * Get effective thresholds with fatigue adjustment
   */
  getEffectiveThresholds() {
    const multiplier = this.calculateFatigueMultiplier();
    return {
      critical: Math.round(this.criticalThreshold * multiplier),
      high: Math.round(this.highThreshold * multiplier),
      multiplier: multiplier,
      alertsInWindow: this.alertHistory.length
    };
  }

  /**
   * Record an alert for fatigue tracking
   */
  recordAlertForFatigue(score) {
    this.alertHistory.push({
      timestamp: Date.now(),
      score: score
    });
  }

  /**
   * Start the aggregator service
   */
  start() {
    // Cleanup stale alerts every 60 seconds
    this.cleanupInterval = setInterval(() => {
      this.cleanupStaleAlerts();
    }, 60000);

    // Recalculate decayed scores every 30 seconds
    this.decayInterval = setInterval(() => {
      this.recalculateDecayedScores();
    }, 30000);

    // Refresh holder counts every 2 minutes for active alerts
    this.holderRefreshInterval = setInterval(() => {
      this.refreshHolderCounts();
    }, 120000);

    // Log score distribution every 5 minutes for calibration monitoring
    this.distributionLogInterval = setInterval(() => {
      if (this.scoreDistribution.total > 10) {
        this.logScoreDistribution();
      }
    }, 300000); // 5 minutes

    logSuccess('✅ Alert Aggregator started with TIERED SCORING (volume/holders/momentum/rug/whale/creator)');
    logInfo('📊 Score distribution logging enabled (every 5 min)');
    logInfo('👥 Holder count refresh enabled (every 2 min)');
  }

  /**
   * Stop the aggregator service
   */
  stop() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    if (this.decayInterval) {
      clearInterval(this.decayInterval);
      this.decayInterval = null;
    }

    if (this.holderRefreshInterval) {
      clearInterval(this.holderRefreshInterval);
      this.holderRefreshInterval = null;
    }

    if (this.distributionLogInterval) {
      clearInterval(this.distributionLogInterval);
      this.distributionLogInterval = null;
    }

    // Log final score distribution
    if (this.scoreDistribution.total > 0) {
      logInfo('📊 Final score distribution:');
      this.logScoreDistribution();
    }

    logInfo('🛑 Alert Aggregator stopped');
  }

  /**
   * Refresh holder counts for active alerts
   * Called every 2 minutes to keep holder data current
   */
  async refreshHolderCounts() {
    const { heliusClient } = await import('../utils/apiClients.js');
    const alerts = Array.from(this.activeAlerts.values());

    // Only refresh fresh alerts (last 10 min)
    const freshAlerts = alerts.filter(a => Date.now() - a.lastUpdate < 600000);

    if (freshAlerts.length === 0) return;

    let updatedCount = 0;

    for (const alert of freshAlerts.slice(0, 20)) {
      try {
        const holderCount = await heliusClient.getFullHolderCount(alert.mintAddress);

        if (holderCount > 0 && holderCount !== alert.holderCount) {
          alert.holderCount = holderCount;
          alert.holders = holderCount;
          this.broadcastCardUpdate(alert);
          updatedCount++;
        }
      } catch (error) {
        // Silent fail - don't spam logs
      }

      // Rate limit: 200ms between calls
      await new Promise(r => setTimeout(r, 200));
    }

    if (updatedCount > 0) {
      logInfo(`👥 Refreshed holder counts for ${updatedCount} alert(s)`);
    }
  }

  /**
   * Recalculate scores for all alerts due to signal decay
   * Broadcasts updates when scores change significantly
   */
  recalculateDecayedScores() {
    let updatedCount = 0;

    for (const [mintAddress, card] of this.activeAlerts.entries()) {
      const oldScore = card.compositeScore;
      const newScore = this.calculateCompositeScore(card);

      // Only broadcast if score changed by 5+ points
      if (Math.abs(newScore - oldScore) >= 5) {
        card.compositeScore = newScore;
        // Also recalculate Bayesian score
        this.calculateBayesianScore(card);
        this.broadcastCardUpdate(card);
        updatedCount++;

        // Check if score dropped below thresholds (for logging)
        if (oldScore >= this.criticalThreshold && newScore < this.criticalThreshold) {
          logInfo(`📉 ${card.tokenName} dropped below critical (${oldScore} → ${newScore})`);
        }
      } else if (newScore !== oldScore) {
        // Still update the score even if we don't broadcast
        card.compositeScore = newScore;
      }
    }

    if (updatedCount > 0) {
      logInfo(`🔄 Decay recalculation: ${updatedCount} alert(s) updated`);
    }
  }

  /**
   * Add or update a signal for a token
   * @param {Object} options - Signal data
   * @param {string} options.mintAddress - Token mint address
   * @param {Object} options.signal - Signal object with type, severity, message, data
   * @param {Object} options.tokenData - Full token data (name, symbol, theme, etc)
   * @param {boolean} options.isRunner - Mark as runner (boosted to top)
   * @param {string} options.runnerType - Runner type: ATH_BREAKOUT, HOLDER_SURGE, MILESTONE
   * @param {number} options.runnerMultiplier - Multiplier value (e.g., 5 for 5x)
   */
  addSignal(options) {
    const { mintAddress, signal, tokenData, isRunner, runnerType, runnerMultiplier } = options;

    if (!mintAddress || !signal) {
      logWarning('⚠️ Alert aggregator: Missing mintAddress or signal');
      return null;
    }

    // Check if token is dismissed - skip processing
    if (this.isDismissed(mintAddress)) {
      return null;
    }

    // Get or create alert card
    let card = this.activeAlerts.get(mintAddress);

    if (!card) {
      // Create new alert card
      card = this.createAlertCard(mintAddress, tokenData);
      this.activeAlerts.set(mintAddress, card);

      logInfo(`📌 New alert card created for ${card.tokenName || mintAddress.substring(0, 8)}`);
    }

    // Set runner properties if this is a runner re-injection
    if (isRunner) {
      card.isRunner = true;
      card.runnerType = runnerType;
      card.runnerMultiplier = runnerMultiplier;
      logSuccess(`🏃 Runner detected: ${card.tokenName} (${runnerType} ${runnerMultiplier || ''}x)`);
    }

    // Add signal to card (check for duplicates)
    const isDuplicate = card.signals.some(s =>
      s.type === signal.type &&
      Math.abs(s.timestamp - Date.now()) < 30000 // Within 30s
    );

    if (!isDuplicate) {
      const previousScore = card.compositeScore;
      const isNewCard = card.signals.length === 0;
      const signalTimestamp = Date.now();

      card.signals.push({
        ...signal,
        timestamp: signalTimestamp
      });

      card.signalCount = card.signals.length;
      card.lastUpdate = signalTimestamp;

      // Recalculate composite score with decay (also updates signal.currentContribution)
      card.compositeScore = this.calculateCompositeScore(card);

      // Calculate Bayesian score (Phase 4)
      this.calculateBayesianScore(card);

      // Build signalContributions map for learning system (Phase 2)
      // This tracks each signal type's actual contribution at time of addition
      if (!card.signalContributions) card.signalContributions = {};
      const addedSignal = card.signals[card.signals.length - 1];
      card.signalContributions[signal.type] = {
        contribution: addedSignal.currentContribution || 0,
        severity: signal.severity,
        timestamp: signalTimestamp,
        weight: this.signalWeights[signal.type] || 5,
        decayMultiplier: addedSignal.decayMultiplier || 1.0
      };

      // Update token data if provided
      if (tokenData) {
        this.enrichCardWithTokenData(card, tokenData);
      }

      logSuccess(`✅ Signal added: ${signal.type} for ${card.tokenName} (Score: ${card.compositeScore})`);

      // Broadcast update to dashboard
      this.broadcastCardUpdate(card);

      // Fetch trading intelligence asynchronously for new cards
      // Don't await - let it complete in background
      if (isNewCard && tokenData) {
        this.fetchTradingIntelligence(card, tokenData).catch(err => {
          logWarning(`Trading intelligence fetch failed: ${err.message}`);
        });

        // Also fetch early buyer analysis
        this.fetchEarlyBuyerAnalysis(card, tokenData).catch(err => {
          logWarning(`Early buyer analysis fetch failed: ${err.message}`);
        });
      }

      // Check for threshold crossings and send notifications
      this.checkAndNotify(card, previousScore);

      return card;
    } else {
      logWarning(`⚠️ Duplicate signal ignored: ${signal.type} for ${card.tokenName}`);
      return card;
    }
  }

  /**
   * Register a callback for high-score alerts (used by autonomous trading)
   * @param {Function} callback - Function to call with alert card when score >= 80
   */
  onHighScoreAlert(callback) {
    if (typeof callback === 'function') {
      this.highScoreCallbacks.push(callback);
      logInfo(`Registered high-score alert callback (total: ${this.highScoreCallbacks.length})`);
    }
  }

  /**
   * Trigger high-score callbacks for autonomous trading
   * Uses cooldown (5 min) to allow re-evaluation of tokens still moving in market
   */
  triggerHighScoreCallbacks(card) {
    const mintAddress = card.mintAddress;

    // Check cooldown - allow re-evaluation after 5 minutes
    const lastTime = this.lastCallbackTime.get(mintAddress) || 0;
    if (Date.now() - lastTime < this.CALLBACK_COOLDOWN) {
      return; // Still in cooldown period
    }

    // Update last callback time
    this.lastCallbackTime.set(mintAddress, Date.now());

    // Call all registered callbacks
    for (const callback of this.highScoreCallbacks) {
      try {
        callback(card);
      } catch (error) {
        logWarning(`High-score callback error: ${error.message}`);
      }
    }
  }

  /**
   * Add a trending token alert (from external APIs like Dexscreener)
   * These are tokens that are already running, not just launched
   * @param {string} mintAddress - Token mint address
   * @param {Object} trendingData - Data from trending scanner
   */
  addTrendingAlert(mintAddress, trendingData) {
    if (!mintAddress || !trendingData) {
      logWarning('⚠️ Missing mintAddress or trendingData for trending alert');
      return null;
    }

    // Check if token is dismissed
    if (this.isDismissed(mintAddress)) {
      return null;
    }

    // Get or create alert card
    let card = this.activeAlerts.get(mintAddress);

    if (!card) {
      // Create new alert card for trending token
      card = {
        mintAddress: mintAddress,
        tokenName: trendingData.tokenName || 'Unknown',
        tokenSymbol: trendingData.tokenSymbol || '???',
        signals: [],
        signalCount: 0,
        compositeScore: 0,
        bayesianScore: null,
        priceUSD: trendingData.priceUSD || 0,
        marketCapUSD: trendingData.marketCapUSD || 0,
        volumeUSD: trendingData.volumeUSD || 0,
        priceChange1h: trendingData.priceChange1h || 0,
        priceChange24h: trendingData.priceChange24h || 0,
        highPrice: trendingData.priceUSD || 0,
        launchPrice: 0, // Unknown for trending tokens
        healthStatus: 'healthy',
        deathPenalty: 0,
        tradingIntelligence: null,
        metaTrend: null,
        source: 'TRENDING', // Mark as trending source
        axiomUrl: `https://axiom.trade/meme/${mintAddress}?chain=sol`,
        pumpUrl: `https://trade.padre.gg/trade/solana/${mintAddress}`,
        dexscreenerUrl: `https://dexscreener.com/solana/${mintAddress}`,
        created: Date.now(),
        lastUpdate: Date.now()
      };

      this.activeAlerts.set(mintAddress, card);
      logInfo(`📈 New TRENDING alert card: ${card.tokenName}`);
    }

    // Add trending signal
    if (trendingData.signals && trendingData.signals.length > 0) {
      for (const signal of trendingData.signals) {
        card.signals.push({
          ...signal,
          timestamp: signal.timestamp || Date.now()
        });
      }
    } else {
      // Default trending signal
      card.signals.push({
        type: 'trending_external',
        strength: Math.min(100, 50 + (trendingData.priceChange1h || 0)),
        timestamp: Date.now(),
        details: {
          priceChange1h: trendingData.priceChange1h,
          volumeUSD: trendingData.volumeUSD,
          source: trendingData.source || 'external'
        }
      });
    }

    card.signalCount = card.signals.length;
    card.lastUpdate = Date.now();

    // Calculate score (trending tokens get bonus for external validation)
    card.compositeScore = this.calculateCompositeScore(card);

    // Add trending bonus (external validation is valuable)
    const trendingBonus = 15;
    card.compositeScore = Math.min(100, card.compositeScore + trendingBonus);

    // Broadcast update
    this.broadcastCardUpdate(card);

    // Check notifications
    this.checkAndNotify(card, 0);

    return card;
  }

  /**
   * Check threshold crossings and send multi-channel notifications
   * Uses adaptive thresholds based on alert fatigue
   */
  checkAndNotify(card, previousScore) {
    const currentScore = card.compositeScore;
    const mintAddress = card.mintAddress;
    const now = Date.now();

    // Get adaptive thresholds (may be raised during high activity)
    const thresholds = this.getEffectiveThresholds();

    // Record this alert for fatigue tracking
    this.recordAlertForFatigue(currentScore);

    // Trigger high-score callbacks for autonomous trading
    // Use decision engine's configured threshold (default 35) instead of hardcoded 80
    const minScoreForCallback = decisionEngine?.config?.minScoreToConsider || 35;
    if (currentScore >= minScoreForCallback && this.highScoreCallbacks.length > 0) {
      this.triggerHighScoreCallbacks(card);
    }

    // Get or create notification tracking for this token
    if (!this.notifiedAlerts.has(mintAddress)) {
      this.notifiedAlerts.set(mintAddress, { critical: 0, high: 0 });
    }
    const notifyState = this.notifiedAlerts.get(mintAddress);

    // Cooldown from config
    const cooldown = this.notificationCooldown;

    // CRITICAL threshold crossing (adaptive, normally 85+)
    if (currentScore >= thresholds.critical) {
      // Only notify if: crossed threshold OR first time at critical OR cooldown expired
      const crossedUp = previousScore < thresholds.critical;
      const cooldownExpired = (now - notifyState.critical) > cooldown;

      if (crossedUp || (notifyState.critical === 0) || cooldownExpired) {
        this.sendCriticalNotification(card, thresholds);
        notifyState.critical = now;
      }
    }
    // HIGH threshold crossing (adaptive, normally 70-84)
    else if (currentScore >= thresholds.high) {
      const crossedUp = previousScore < thresholds.high;
      const cooldownExpired = (now - notifyState.high) > cooldown;

      if (crossedUp || (notifyState.high === 0) || cooldownExpired) {
        this.sendHighNotification(card, thresholds);
        notifyState.high = now;
      }
    }
  }

  /**
   * Send critical alert notification (all channels)
   */
  async sendCriticalNotification(card, thresholds = null) {
    const fatigueInfo = thresholds && thresholds.multiplier > 1.0
      ? ` [Fatigue: ${thresholds.multiplier.toFixed(2)}x]`
      : '';
    logSuccess(`🚨 CRITICAL ALERT: ${card.tokenName} (Score: ${card.compositeScore})${fatigueInfo}`);

    // Start tracking this alert for outcome learning
    try {
      await outcomeTracker.trackAlert(card);
    } catch (error) {
      logWarning(`Failed to start outcome tracking: ${error.message}`);
    }

    // Build token data for notification manager
    const tokenData = {
      name: card.tokenName,
      symbol: card.tokenSymbol,
      mint_address: card.mintAddress,
      metaTrend: card.metaTrend,
      trendStatus: card.trendStatus,
      market_cap_sol: card.marketCapSOL,
      priceUSD: card.priceUSD
    };

    // Build opportunity score object
    const opportunityScore = {
      score: card.compositeScore,
      grade: card.compositeScore >= 85 ? 'A+' : 'A',
      breakdown: {
        signals: card.signalCount,
        aiConfidence: card.aiConfidence,
        trendStatus: card.trendStatus,
        fatigueMultiplier: thresholds?.multiplier || 1.0,
        effectiveThreshold: thresholds?.critical || this.criticalThreshold
      }
    };

    // Send to all channels via notification manager
    try {
      await notificationManager.alertHighValueOpportunity(tokenData, opportunityScore);
    } catch (error) {
      logWarning(`Failed to send critical notification: ${error.message}`);
    }
  }

  /**
   * Send high alert notification (Telegram/Discord only, no desktop)
   */
  async sendHighNotification(card, thresholds = null) {
    const fatigueInfo = thresholds && thresholds.multiplier > 1.0
      ? ` [Fatigue: ${thresholds.multiplier.toFixed(2)}x]`
      : '';
    logInfo(`📢 HIGH ALERT: ${card.tokenName} (Score: ${card.compositeScore})${fatigueInfo}`);

    const message = `📢 HIGH VALUE ALERT\n` +
      `Token: ${card.tokenName} (${card.tokenSymbol})\n` +
      `Score: ${card.compositeScore}/100\n` +
      `Signals: ${card.signalCount}\n` +
      `Meta: ${card.metaTrend || 'N/A'}\n` +
      `🔗 trade.padre.gg/trade/solana/${card.mintAddress}`;

    try {
      // Send to Telegram and Discord only (no desktop for high alerts)
      await Promise.all([
        notificationManager.sendTelegram(message),
        notificationManager.sendDiscord(message, { color: 0xf59e0b }) // Orange
      ]);
    } catch (error) {
      logWarning(`Failed to send high notification: ${error.message}`);
    }
  }

  /**
   * Create a new alert card for a token
   */
  createAlertCard(mintAddress, tokenData) {
    return {
      mintAddress: mintAddress,
      tokenName: tokenData?.name || 'Unknown Token',
      tokenSymbol: tokenData?.symbol || '???',

      // Signals array
      signals: [],
      signalCount: 0,

      // Scoring
      compositeScore: 0,

      // Bayesian scoring (Phase 4)
      bayesianScore: null, // Will be populated with full Bayesian analysis

      // Market Data
      priceUSD: tokenData?.priceUSD || 0,
      priceSOL: (tokenData?.priceUSD || 0) / (config?.solPriceUSD || 200),
      marketCapSOL: tokenData?.market_cap_sol || tokenData?.marketCapSol || 0,
      priceChange: tokenData?.priceChangePercent || 0,
      priceChange10s: tokenData?.priceChange10s || 0,
      priceChange1m: tokenData?.priceChange1m || 0,
      liquidityChange: tokenData?.liquidityChange || 0,

      // Price tracking for death detection
      highPrice: tokenData?.priceUSD || 0,      // Track all-time high
      launchPrice: tokenData?.priceUSD || 0,    // Track launch price
      priceChangeFromHigh: 0,                   // % change from high

      // Health status
      healthStatus: 'healthy',  // healthy, warning, danger, dead
      deathPenalty: 0,          // Score penalty from death indicators

      // Activity metrics
      uniqueBuyers: tokenData?.uniqueBuyers || 0,
      txVelocity: tokenData?.txVelocity || 0,
      holderCount: tokenData?.holders || tokenData?.holderCount || 0,
      whaleCount: tokenData?.whaleCount || 0,

      // Trading Intelligence (populated async)
      tradingIntelligence: null,

      // Early Buyer Analysis (populated async)
      earlyBuyerAnalysis: null,

      // Creator address (for dev association detection)
      creatorAddress: tokenData?.creator_address || tokenData?.creatorAddress || null,

      // Meta Trend
      metaTrend: tokenData?.metaTrend || null,
      trendStatus: tokenData?.trendStatus || null,

      // URLs
      axiomUrl: `https://axiom.trade/meme/${mintAddress}?chain=sol`,
      pumpUrl: `https://trade.padre.gg/trade/solana/${mintAddress}`,
      dexscreenerUrl: `https://dexscreener.com/solana/${mintAddress}`,

      // Lifecycle
      created: Date.now(),
      lastUpdate: Date.now()
    };
  }

  /**
   * Enrich card with latest token data
   * Returns false if token is dead and was removed
   */
  enrichCardWithTokenData(card, tokenData) {
    if (!tokenData) return true;

    // Feed to runner detector for long-term tracking
    runnerDetector.recordToken({
      mintAddress: card.mintAddress,
      tokenName: card.tokenName,
      tokenSymbol: card.tokenSymbol,
      marketCapSol: tokenData.market_cap_sol || tokenData.marketCapSol || card.marketCapSOL,
      holderCount: tokenData.holders || tokenData.holderCount || card.holderCount,
    });

    // Update market data
    if (tokenData.priceUSD) {
      card.priceUSD = tokenData.priceUSD;
      card.priceSOL = tokenData.priceUSD / (config?.solPriceUSD || 200);

      // Track high price (ATH)
      if (tokenData.priceUSD > (card.highPrice || 0)) {
        card.highPrice = tokenData.priceUSD;
      }

      // Calculate price change from high
      if (card.highPrice > 0) {
        card.priceChangeFromHigh = ((card.priceUSD - card.highPrice) / card.highPrice) * 100;
      }
    }

    if (tokenData.market_cap_sol || tokenData.marketCapSol) {
      card.marketCapSOL = tokenData.market_cap_sol || tokenData.marketCapSol;
    }
    if (tokenData.priceChangePercent !== undefined) card.priceChange = tokenData.priceChangePercent;
    if (tokenData.priceChange10s !== undefined) card.priceChange10s = tokenData.priceChange10s;
    if (tokenData.priceChange1m !== undefined) card.priceChange1m = tokenData.priceChange1m;
    if (tokenData.liquidityChange !== undefined) card.liquidityChange = tokenData.liquidityChange;

    // Update activity metrics
    if (tokenData.uniqueBuyers) card.uniqueBuyers = tokenData.uniqueBuyers;
    if (tokenData.txVelocity !== undefined) card.txVelocity = tokenData.txVelocity;
    if (tokenData.holders || tokenData.holderCount) {
      card.holderCount = tokenData.holders || tokenData.holderCount;
    }
    if (tokenData.whaleCount) card.whaleCount = tokenData.whaleCount;

    // Update trading intelligence if provided
    if (tokenData.tradingIntelligence) {
      card.tradingIntelligence = tokenData.tradingIntelligence;
    }

    // Update meta trend
    if (tokenData.metaTrend) card.metaTrend = tokenData.metaTrend;
    if (tokenData.trendStatus) card.trendStatus = tokenData.trendStatus;

    // Preserve/update creator address for learning system
    if (tokenData.creatorAddress || tokenData.creator_address || tokenData.creator) {
      card.creatorAddress = tokenData.creatorAddress || tokenData.creator_address || tokenData.creator;
    }

    // Check for death
    const deathCheck = this.isTokenDead(card);
    card.healthStatus = this.getCardHealthStatus(card);

    if (deathCheck.dead) {
      // Token is dead - remove it
      this.handleDeadToken(card, deathCheck.reason);
      return false; // Signal that card was removed
    }

    return true; // Card is still alive
  }

  /**
   * Fetch and attach trading intelligence to a card
   * Called asynchronously after card creation
   */
  async fetchTradingIntelligence(card, tokenData) {
    try {
      const intelligence = await analyzeTradingIntelligence(card.mintAddress, tokenData);
      card.tradingIntelligence = intelligence;

      // Broadcast the update with new intelligence
      this.broadcastCardUpdate(card);

      return intelligence;
    } catch (error) {
      logWarning(`Failed to fetch trading intelligence for ${card.tokenName}: ${error.message}`);
      return null;
    }
  }

  /**
   * Fetch and attach early buyer analysis to a card
   * Analyzes first 15 buyers for dev associations, bot detection, and behavior
   */
  async fetchEarlyBuyerAnalysis(card, tokenData) {
    try {
      const creatorAddress = tokenData?.creator_address ||
                            tokenData?.creatorAddress ||
                            card.creatorAddress;

      const analysis = await earlyBuyerAnalyzer.analyzeEarlyBuyers(
        card.mintAddress,
        creatorAddress
      );

      card.earlyBuyerAnalysis = analysis;

      // Recalculate score with new early buyer data
      const previousScore = card.compositeScore;
      card.compositeScore = this.calculateCompositeScore(card);

      // Broadcast the update with new analysis
      this.broadcastCardUpdate(card);

      // Log significant findings
      if (analysis.summary.devCount > 0) {
        logWarning(`⚠️ ${card.tokenName}: ${analysis.summary.devCount} dev-associated early buyer(s) detected`);
      }
      if (analysis.summary.botPercent > 50) {
        logWarning(`🤖 ${card.tokenName}: ${analysis.summary.botPercent}% of early buyers are bots`);
      }
      if (analysis.qualityScore >= 70) {
        logSuccess(`✅ ${card.tokenName}: Good early buyer quality (${analysis.qualityScore}/100)`);
      }

      return analysis;
    } catch (error) {
      logWarning(`Failed to fetch early buyer analysis for ${card.tokenName}: ${error.message}`);
      return null;
    }
  }

  /**
   * Calculate composite score using TIERED SCORING SYSTEM
   * Each category has a max contribution to prevent score inflation
   *
   * TIER BREAKDOWN (total = 100 max):
   * - Volume/Velocity: 0-20 points (transaction activity)
   * - Holders: 0-20 points (buyer quality & growth)
   * - Momentum: 0-20 points (price action & signals)
   * - Rug Risk: 0-15 points (safety score - inverted)
   * - Whale Activity: 0-15 points (smart money & distribution)
   * - Creator/Meta: 0-10 points (creator trust + trend alignment)
   */
  calculateCompositeScore(card) {
    const now = Date.now();
    let totalFreshness = 0;
    let signalCount = 0;

    // Calculate signal freshness and decay (for UI display)
    card.signals.forEach(signal => {
      const age = now - (signal.timestamp || now);
      const decayMultiplier = Math.pow(0.5, age / this.decayHalfLife);
      totalFreshness += decayMultiplier;
      signalCount++;
      signal.decayMultiplier = decayMultiplier;
    });
    card.signalFreshness = signalCount > 0 ? totalFreshness / signalCount : 0;

    // Calculate each tier
    const volumeScore = this.calculateVolumeTier(card);              // 0-20
    const holderScore = this.calculateHolderTier(card);              // 0-20
    const momentumScore = this.calculateMomentumTier(card);          // 0-20
    const rugRiskScore = this.calculateRugRiskTier(card);            // 0-15
    const whaleScore = this.calculateWhaleTier(card);                // 0-15
    const creatorScore = this.calculateCreatorTier(card);            // 0-10
    const earlyBuyerScore = this.calculateEarlyBuyerTier(card);      // -20 to +10

    // Store breakdown for debugging/UI
    card.scoreBreakdown = {
      volume: volumeScore,
      holders: holderScore,
      momentum: momentumScore,
      rugRisk: rugRiskScore,
      whale: whaleScore,
      creator: creatorScore,
      earlyBuyers: earlyBuyerScore
    };

    // Base score from tiers
    let score = volumeScore + holderScore + momentumScore + rugRiskScore + whaleScore + creatorScore + earlyBuyerScore;

    // DEATH PENALTIES - Applied after tier calculation
    const deathPenalty = this.calculateDeathPenalty(card);
    if (deathPenalty > 0) {
      score -= deathPenalty;
      card.deathPenalty = deathPenalty;
    }

    // Final score (0-100)
    const finalScore = Math.min(100, Math.max(0, Math.round(score)));

    // Track score in distribution
    this.trackScoreDistribution(finalScore);

    // Add interpretation to card
    card.scoreInterpretation = this.getScoreInterpretation(finalScore);

    // DEBUG LOGGING - Log score distributions
    if (this.debugScoring) {
      console.log(`📊 [SCORE] ${card.tokenName || card.mintAddress?.slice(0,8)}: ${finalScore}/100 (${card.scoreInterpretation.label})`);
      console.log(`   Volume=${volumeScore}/20, Holders=${holderScore}/20, Momentum=${momentumScore}/20`);
      console.log(`   RugRisk=${rugRiskScore}/15, Whale=${whaleScore}/15, Creator=${creatorScore}/10`);
      if (deathPenalty > 0) console.log(`   DeathPenalty=-${deathPenalty}`);
    }

    return finalScore;
  }

  /**
   * VOLUME/VELOCITY TIER (0-20 points)
   * Measures transaction activity and trading volume
   */
  calculateVolumeTier(card) {
    let score = 0;
    const velocity = card.txVelocity || 0;
    const uniqueBuyers = card.uniqueBuyers || 0;

    // Transaction velocity scoring (0-12 points)
    // velocity = trades per 10 seconds
    if (velocity >= 10) score += 12;        // Exceptional: 60+ trades/min
    else if (velocity >= 5) score += 10;    // Very high: 30+ trades/min
    else if (velocity >= 2) score += 7;     // Good: 12+ trades/min
    else if (velocity >= 1) score += 4;     // Moderate: 6+ trades/min
    else if (velocity >= 0.5) score += 2;   // Low: 3+ trades/min
    // Below 0.5 = 0 points (dead volume)

    // Unique buyers bonus (0-8 points)
    if (uniqueBuyers >= 100) score += 8;     // Excellent distribution
    else if (uniqueBuyers >= 50) score += 6;
    else if (uniqueBuyers >= 25) score += 4;
    else if (uniqueBuyers >= 10) score += 2;
    // Below 10 = 0 points

    // Check for volume_spike signal (bonus if present and fresh)
    const volumeSignal = card.signals.find(s => s.type === 'volume_spike' || s.type === 'dex_volume_spike');
    if (volumeSignal && volumeSignal.decayMultiplier > 0.5) {
      score = Math.min(20, score + 2); // Small fresh signal bonus
    }

    return Math.min(20, score);
  }

  /**
   * HOLDER TIER (0-20 points)
   * Measures holder count, growth, and quality
   */
  calculateHolderTier(card) {
    let score = 0;
    const holders = card.holderCount || 0;
    const holderGrowth = card.holderGrowth || 0;

    // Base holder count scoring (0-10 points)
    if (holders >= 500) score += 10;        // Strong community
    else if (holders >= 200) score += 8;
    else if (holders >= 100) score += 6;
    else if (holders >= 50) score += 4;
    else if (holders >= 20) score += 2;
    // Below 20 = 0 points (too early/risky)

    // Holder growth rate (0-6 points)
    // holderGrowth is % change
    if (holderGrowth >= 50) score += 6;      // Explosive growth
    else if (holderGrowth >= 25) score += 4;
    else if (holderGrowth >= 10) score += 2;
    else if (holderGrowth < 0) score -= 2;   // Penalty for declining holders

    // Buyer quality from trading intelligence (0-4 points)
    const buyerQuality = card.tradingIntelligence?.buyerQuality;
    if (buyerQuality === 'Excellent' || buyerQuality === 'Good') score += 4;
    else if (buyerQuality === 'Mixed') score += 2;
    // 'Poor' or undefined = 0 points

    // Check for holder_acceleration signal
    const holderSignal = card.signals.find(s => s.type === 'holder_acceleration');
    if (holderSignal && holderSignal.decayMultiplier > 0.5) {
      score = Math.min(20, score + 2);
    }

    return Math.min(20, Math.max(0, score));
  }

  /**
   * MOMENTUM TIER (0-20 points)
   * Measures price action and momentum signals
   */
  calculateMomentumTier(card) {
    let score = 0;
    const priceChange = card.priceChange || 0;
    const priceChange10s = card.priceChange10s || 0;

    // Price action scoring (0-10 points)
    // Positive price action is good, but not too explosive (could be pump)
    if (priceChange >= 50 && priceChange < 200) score += 10;   // Strong momentum
    else if (priceChange >= 20) score += 8;
    else if (priceChange >= 10) score += 6;
    else if (priceChange >= 5) score += 4;
    else if (priceChange >= 0) score += 2;
    else if (priceChange < -10) score -= 4;  // Penalty for dumping

    // Recent momentum (0-6 points)
    // 10-second price change shows immediate momentum
    if (priceChange10s >= 5 && priceChange10s < 30) score += 6;
    else if (priceChange10s >= 2) score += 4;
    else if (priceChange10s >= 0) score += 2;
    else if (priceChange10s < -5) score -= 2;  // Penalty for flash dump

    // Momentum signals (0-4 points)
    const momentumSignals = ['price_spike', 'momentum_breakthrough', 'price_divergence'];
    const freshMomentumSignals = card.signals.filter(s =>
      momentumSignals.includes(s.type) && s.decayMultiplier > 0.5
    ).length;
    score += Math.min(4, freshMomentumSignals * 2);

    return Math.min(20, Math.max(0, score));
  }

  /**
   * RUG RISK TIER (0-15 points)
   * Inverted scoring: LOW risk = HIGH points
   */
  calculateRugRiskTier(card) {
    let score = 15; // Start at max, subtract for risk factors

    const rugRisk = card.tradingIntelligence?.rugRisk;
    const botPercentage = card.tradingIntelligence?.botPercentage || 30;

    // Rug risk level assessment
    if (rugRisk?.level === 'HIGH') {
      score -= 12; // Major penalty
    } else if (rugRisk?.level === 'MEDIUM') {
      score -= 6;
    } else if (rugRisk?.level === 'LOW') {
      score -= 0; // Keep full points
    } else {
      score -= 4; // Unknown = moderate penalty
    }

    // Bot percentage penalty
    if (botPercentage >= 70) score -= 4;     // Bot-dominated
    else if (botPercentage >= 50) score -= 2;
    // Below 50% = no penalty

    // Negative signals penalty
    const negativeSignals = ['holder_concentration', 'serial_rugger'];
    const hasNegative = card.signals.some(s => negativeSignals.includes(s.type));
    if (hasNegative) score -= 3;

    // Liquidity check
    if (card.liquidityChange < -20) score -= 3;

    return Math.min(15, Math.max(0, score));
  }

  /**
   * WHALE TIER (0-15 points)
   * Measures smart money activity and distribution
   */
  calculateWhaleTier(card) {
    let score = 0;
    const whaleCount = card.whaleCount || 0;
    const whaleRisk = card.tradingIntelligence?.whaleRisk;

    // Whale activity scoring (0-8 points)
    // Some whale activity is good (smart money), too much is risky
    if (whaleCount >= 3 && whaleCount <= 10) score += 8;  // Ideal: smart money interest
    else if (whaleCount >= 1 && whaleCount <= 15) score += 6;
    else if (whaleCount > 15) score += 2;  // Too concentrated
    // 0 whales = 0 points (no smart money interest)

    // Whale risk assessment (0-4 points)
    if (whaleRisk?.level === 'LOW') score += 4;        // Good distribution
    else if (whaleRisk?.level === 'MEDIUM') score += 2;
    else if (whaleRisk?.level === 'HIGH') score -= 2;  // Penalty

    // Whale signals (0-3 points)
    const whaleSignal = card.signals.find(s => s.type === 'whale_launch' || s.type === 'large_position');
    if (whaleSignal && whaleSignal.decayMultiplier > 0.5) {
      score += 3;
    }

    return Math.min(15, Math.max(0, score));
  }

  /**
   * CREATOR/META TIER (0-10 points)
   * Measures creator trust and meta trend alignment
   */
  calculateCreatorTier(card) {
    let score = 0;

    // Creator trust signals (0-6 points)
    const hasTrustedCreator = card.signals.some(s => s.type === 'trusted_creator');
    const hasRepeatCreator = card.signals.some(s => s.type === 'repeat_creator');
    const hasSerialRugger = card.signals.some(s => s.type === 'serial_rugger');

    if (hasSerialRugger) {
      score -= 6; // Heavy penalty - known bad actor
    } else if (hasTrustedCreator) {
      score += 6; // Known good creator
    } else if (hasRepeatCreator) {
      score += 2; // Repeat creator (neutral-positive)
    }
    // Unknown creator = 0 points

    // Meta trend alignment (0-4 points)
    if (card.trendStatus === 'critical') {
      score += 4; // Riding a critical trend
    } else if (card.trendStatus === 'hot') {
      score += 3;
    } else if (card.trendStatus === 'emerging') {
      score += 2;
    } else if (card.metaTrend) {
      score += 1; // Has a meta trend, but not hot
    }
    // No meta = 0 points

    return Math.min(10, Math.max(0, score));
  }

  /**
   * EARLY BUYER TIER (-20 to +10 points)
   * Analyzes first 15 buyers for dev associations, bot activity, and behavior
   * Can be negative (penalties) or positive (bonuses)
   */
  calculateEarlyBuyerTier(card) {
    const analysis = card.earlyBuyerAnalysis;

    // No analysis yet = neutral (0)
    if (!analysis || !analysis.summary) {
      return 0;
    }

    let score = 0;
    const summary = analysis.summary;

    // DEV ASSOCIATIONS - Heavy penalty for insider trading
    if (summary.devCount >= 3) {
      score -= 20; // Multiple dev-linked wallets = major red flag
    } else if (summary.devCount === 2) {
      score -= 15;
    } else if (summary.devCount === 1) {
      score -= 8;
    }
    // 0 dev associations = no penalty

    // BOT PERCENTAGE - Bots are neutral to slightly negative
    if (summary.botPercent > 70) {
      score -= 8; // Bot-dominated = suspicious
    } else if (summary.botPercent > 50) {
      score -= 4;
    } else if (summary.botPercent > 30) {
      score -= 2;
    }
    // Below 30% bots = no penalty

    // ORGANIC BUYERS - Good sign
    if (summary.organicPercent >= 70) {
      score += 10; // Strong organic interest
    } else if (summary.organicPercent >= 50) {
      score += 6;
    } else if (summary.organicPercent >= 30) {
      score += 3;
    }
    // Below 30% organic = no bonus

    // DUMPING BEHAVIOR - Early sellers are bad sign
    if (summary.dumpingPercent > 40) {
      score -= 10; // Many early holders dumping = bad
    } else if (summary.dumpingPercent > 25) {
      score -= 5;
    } else if (summary.dumpingPercent > 10) {
      score -= 2;
    }
    // Below 10% dumping = no penalty

    // HOLDER RETENTION - Bonus if most are holding
    const holdingPercent = summary.totalBuyers > 0
      ? (summary.holdingCount / summary.totalBuyers) * 100
      : 0;

    if (holdingPercent >= 80) {
      score += 5; // Strong diamond hands
    } else if (holdingPercent >= 60) {
      score += 2;
    }

    // HIGH RISK CONCENTRATION - Penalty if too many high-risk wallets
    const highRiskPercent = summary.totalBuyers > 0
      ? (summary.highRiskCount / summary.totalBuyers) * 100
      : 0;

    if (highRiskPercent > 50) {
      score -= 8;
    } else if (highRiskPercent > 30) {
      score -= 4;
    }

    // Clamp to reasonable range
    return Math.max(-20, Math.min(10, score));
  }

  /**
   * Calculate Bayesian score for a card (Phase 4)
   * Provides probabilistic signal combination with confidence intervals
   */
  calculateBayesianScore(card) {
    // Extract signals in format expected by Bayesian engine
    const signalData = {
      metaStatus: card.trendStatus?.toUpperCase(),
      positionInTrend: card.positionInTrend,
      buyerQuality: card.tradingIntelligence?.buyerQuality ||
        (card.uniqueBuyers > 20 ? 'Good' : 'Mixed'),
      momentum: card.txVelocity > 0.5 ? 0.6 : (card.txVelocity > 0 ? 0.3 : -0.2),
      holderGrowth: card.holderGrowth || 0,
      botPercentage: card.tradingIntelligence?.botPercentage || 30,
      volumeSpike: card.signals.some(s => s.type === 'volume_spike'),
      volumeSustained: card.signals.some(s => s.type === 'dex_volume_spike'),
      priceBreakout: card.signals.some(s => s.type === 'price_spike'),
      priceDumping: card.priceChange < -20
    };

    // Get Bayesian analysis
    const bayesian = bayesianEngine.calculateBayesianScore(signalData);

    // Store on card
    card.bayesianScore = bayesian;

    return bayesian;
  }

  /**
   * Record outcome for Bayesian learning
   * Called when a trade result is known
   */
  recordBayesianOutcome(mintAddress, wasSuccessful, gainPercent = 0) {
    const card = this.activeAlerts.get(mintAddress);
    if (!card) return;

    const signalData = {
      metaStatus: card.trendStatus?.toUpperCase(),
      positionInTrend: card.positionInTrend,
      buyerQuality: card.tradingIntelligence?.buyerQuality || 'Mixed',
      momentum: card.txVelocity > 0.5 ? 0.6 : (card.txVelocity > 0 ? 0.3 : -0.2),
      holderGrowth: card.holderGrowth || 0,
      botPercentage: card.tradingIntelligence?.botPercentage || 30
    };

    bayesianEngine.recordOutcome(signalData, wasSuccessful, gainPercent);
  }

  /**
   * Get Bayesian engine stats for display
   */
  getBayesianStats() {
    return bayesianEngine.getStats();
  }

  /**
   * Update market regime in Bayesian engine
   */
  updateMarketRegime(marketData) {
    return bayesianEngine.updateMarketRegime(marketData);
  }

  // ============================================
  // DEATH DETECTION SYSTEM
  // ============================================

  /**
   * Check if a token is dead (rugged/dumped beyond recovery)
   * @param {Object} card - Alert card with market data
   * @returns {Object} { dead: boolean, reason: string, severity: string }
   */
  isTokenDead(card) {
    // Calculate price change from high
    const priceChangeFromHigh = card.highPrice && card.highPrice > 0
      ? ((card.priceUSD - card.highPrice) / card.highPrice) * 100
      : 0;

    const velocity = card.txVelocity || 0;
    const priceChange = card.priceChange || 0;
    const priceChange10s = card.priceChange10s || 0;
    const priceChange1m = card.priceChange1m || priceChange;
    const liquidityChange = card.liquidityChange || 0;

    // Hard dumps from peak - DEAD
    if (priceChangeFromHigh <= this.deathThresholds.dumpFromHigh) {
      return { dead: true, reason: `Dumped ${Math.abs(priceChangeFromHigh).toFixed(0)}% from high`, severity: 'critical' };
    }

    // 50% dump with dead volume - DEAD
    if (priceChangeFromHigh <= this.deathThresholds.dumpWithDeadVolume && velocity < this.deathThresholds.minVelocity) {
      return { dead: true, reason: `Dumped ${Math.abs(priceChangeFromHigh).toFixed(0)}% with dead volume`, severity: 'critical' };
    }

    // Flash crash in 10 seconds - DEAD (rug in progress)
    if (priceChange10s <= this.deathThresholds.flashCrash10s) {
      return { dead: true, reason: `Flash crash ${priceChange10s.toFixed(0)}% in 10s`, severity: 'critical' };
    }

    // Crash in 1 minute - DEAD
    if (priceChange1m <= this.deathThresholds.crash1m) {
      return { dead: true, reason: `Crashed ${Math.abs(priceChange1m).toFixed(0)}% in 1 minute`, severity: 'critical' };
    }

    // No volume + declining price - DEAD
    if (velocity < this.deathThresholds.minVelocity && priceChange < 0) {
      return { dead: true, reason: 'No volume + declining price', severity: 'warning' };
    }

    // Liquidity pull - DEAD
    if (liquidityChange <= this.deathThresholds.liquidityPull) {
      return { dead: true, reason: `Liquidity pulled ${Math.abs(liquidityChange).toFixed(0)}%+`, severity: 'critical' };
    }

    // Check warning states (not dead yet, but concerning)
    if (priceChangeFromHigh <= -50) {
      return { dead: false, warning: 'danger', reason: `Down ${Math.abs(priceChangeFromHigh).toFixed(0)}% from high` };
    }
    if (priceChangeFromHigh <= -30) {
      return { dead: false, warning: 'warning', reason: `Down ${Math.abs(priceChangeFromHigh).toFixed(0)}% from high` };
    }

    return { dead: false };
  }

  /**
   * Handle a dead token - remove from feed and log
   * @param {Object} card - The dead alert card
   * @param {string} reason - Reason for death
   */
  handleDeadToken(card, reason) {
    const mintAddress = card.mintAddress;
    const symbol = card.tokenSymbol || card.tokenName || mintAddress.slice(0, 8);

    logWarning(`💀 [Death Detection] ${symbol} is dead: ${reason}`);

    // Log to rugged tokens
    this.ruggedTokens.set(mintAddress, {
      mint: mintAddress,
      symbol: symbol,
      tokenName: card.tokenName,
      reason: reason,
      priceAtDeath: card.priceUSD,
      highPrice: card.highPrice,
      priceChangeFromHigh: card.highPrice ? ((card.priceUSD - card.highPrice) / card.highPrice) * 100 : 0,
      timestamp: Date.now(),
      signals: card.signals?.slice(0, 5) || [] // Keep last 5 signals for analysis
    });

    this.sessionRugCount++;

    // Broadcast removal event
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('token_dead', {
        mintAddress: mintAddress,
        symbol: symbol,
        reason: reason,
        timestamp: Date.now()
      });
    }

    // Remove from active alerts
    this.activeAlerts.delete(mintAddress);

    // Broadcast removal
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('alert_card_removed', {
        mintAddress: mintAddress
      });
    }

    return true;
  }

  /**
   * Calculate death penalty for composite score
   * Applied before a token is fully dead to lower its ranking
   */
  calculateDeathPenalty(card) {
    let penalty = 0;

    // Calculate price change from high
    const priceChangeFromHigh = card.highPrice && card.highPrice > 0
      ? ((card.priceUSD - card.highPrice) / card.highPrice) * 100
      : 0;

    const priceChange = card.priceChange || 0;
    const velocity = card.txVelocity || 0;

    // Dump from high penalties
    if (priceChangeFromHigh <= -50) {
      penalty += 40; // Massive penalty for dumped tokens
    } else if (priceChangeFromHigh <= -30) {
      penalty += 25;
    } else if (priceChangeFromHigh <= -20) {
      penalty += 15;
    }

    // Negative price action penalty
    if (priceChange < -20) {
      penalty += 20;
    } else if (priceChange < -10) {
      penalty += 10;
    }

    // Velocity death penalty
    if (velocity < 2) {
      penalty += 15; // Dead volume
    } else if (velocity < 5) {
      penalty += 5;
    }

    return penalty;
  }

  /**
   * Get rugged token stats
   */
  getRugStats() {
    const rugRate = this.sessionTokenCount > 0
      ? (this.sessionRugCount / this.sessionTokenCount * 100)
      : 0;

    return {
      sessionRugCount: this.sessionRugCount,
      sessionTokenCount: this.sessionTokenCount,
      rugRate: rugRate.toFixed(1),
      recentRugs: Array.from(this.ruggedTokens.values())
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 10) // Last 10 rugs
    };
  }

  /**
   * Get health status for a card (for UI styling)
   */
  getCardHealthStatus(card) {
    const deathCheck = this.isTokenDead(card);

    if (deathCheck.dead) {
      return 'dead';
    }
    if (deathCheck.warning === 'danger') {
      return 'danger';
    }
    if (deathCheck.warning === 'warning') {
      return 'warning';
    }
    return 'healthy';
  }

  /**
   * Broadcast card update via WebSocket
   */
  broadcastCardUpdate(card) {
    console.log(`📡 [DEBUG] broadcastCardUpdate called for ${card.tokenName || card.mintAddress?.slice(0,8)}, score=${card.compositeScore}`);
    if (dashboardWebSocket) {
      console.log(`📡 [DEBUG] Calling dashboardWebSocket.broadcast('alert_card_update')`);
      dashboardWebSocket.broadcast('alert_card_update', {
        card: card,
        timestamp: Date.now()
      });
    } else {
      console.log(`❌ [DEBUG] dashboardWebSocket is NULL - cannot broadcast!`);
    }
  }

  /**
   * Clean up stale alerts (older than TTL)
   * IMPORTANT: Never expire alerts for tokens we have positions in or high-mcap runners
   */
  cleanupStaleAlerts() {
    const now = Date.now();
    let removedCount = 0;
    let preservedCount = 0;
    const solPriceUSD = config.solPriceUSD || 200;

    for (const [mintAddress, card] of this.activeAlerts.entries()) {
      const age = now - card.lastUpdate;

      if (age > this.alertTTL) {
        // CHECK: Do we have a paper position in this token?
        const hasPosition = paperExecutor.getPosition(mintAddress) !== null;

        // CHECK: Is this a high-mcap token that could be a runner?
        const mcapUSD = (card.marketCapSOL || 0) * solPriceUSD;
        const isHighMcap = mcapUSD > 50000; // Over 50K mcap

        // CHECK: Is this marked as a runner?
        const isRunner = card.isRunner === true;

        if (hasPosition || isHighMcap || isRunner) {
          // NEVER expire position tokens or potential runners
          card.lastUpdate = now; // Refresh TTL
          card.isPositionToken = hasPosition;
          card.aged = true; // Mark as aged but preserved
          preservedCount++;
          continue; // Skip removal
        }

        this.activeAlerts.delete(mintAddress);
        removedCount++;

        // Broadcast removal
        if (dashboardWebSocket) {
          dashboardWebSocket.broadcast('alert_card_removed', {
            mintAddress: mintAddress,
            timestamp: now
          });
        }
      }
    }

    if (removedCount > 0 || preservedCount > 0) {
      let msg = `🧹 Cleaned up ${removedCount} stale alert(s)`;
      if (preservedCount > 0) {
        msg += ` (preserved ${preservedCount} position/runner token(s))`;
      }
      logInfo(msg);
    }

    // Also cleanup notification tracking and alert history
    this.cleanupNotifiedAlerts();
    this.cleanupAlertHistory();
  }

  /**
   * Clean up old notification tracking entries (1-hour TTL)
   * Prevents notifiedAlerts Map from growing indefinitely
   */
  cleanupNotifiedAlerts() {
    const now = Date.now();
    const NOTIFIED_TTL = 60 * 60 * 1000; // 1 hour
    let removed = 0;

    for (const [mintAddress, timestamps] of this.notifiedAlerts.entries()) {
      const latestAlert = Math.max(timestamps.critical || 0, timestamps.high || 0);
      if (now - latestAlert > NOTIFIED_TTL) {
        this.notifiedAlerts.delete(mintAddress);
        removed++;
      }
    }

    if (removed > 0) {
      logInfo(`🧹 Cleaned ${removed} old notification records (notifiedAlerts: ${this.notifiedAlerts.size})`);
    }
  }

  /**
   * Keep alertHistory array bounded to prevent memory growth
   */
  cleanupAlertHistory() {
    const MAX_ALERT_HISTORY = 500;
    if (this.alertHistory.length > MAX_ALERT_HISTORY) {
      const removed = this.alertHistory.length - MAX_ALERT_HISTORY;
      this.alertHistory = this.alertHistory.slice(-MAX_ALERT_HISTORY);
      logInfo(`🧹 Trimmed alertHistory: removed ${removed} old entries (now: ${this.alertHistory.length})`);
    }
  }

  /**
   * Get all active alerts
   */
  getAllAlerts() {
    return Array.from(this.activeAlerts.values());
  }

  /**
   * Get alert by mint address
   */
  getAlert(mintAddress) {
    return this.activeAlerts.get(mintAddress) || null;
  }

  /**
   * Get stats including fatigue information
   */
  getStats() {
    const alerts = this.getAllAlerts();
    const thresholds = this.getEffectiveThresholds();

    return {
      totalAlerts: alerts.length,
      criticalAlerts: alerts.filter(a => a.compositeScore >= thresholds.critical).length,
      highAlerts: alerts.filter(a => a.compositeScore >= thresholds.high && a.compositeScore < thresholds.critical).length,
      averageScore: alerts.length > 0
        ? Math.round(alerts.reduce((sum, a) => sum + a.compositeScore, 0) / alerts.length)
        : 0,
      totalSignals: alerts.reduce((sum, a) => sum + a.signalCount, 0),
      // Fatigue protection stats
      fatigue: {
        alertsInWindow: thresholds.alertsInWindow,
        multiplier: thresholds.multiplier,
        effectiveCriticalThreshold: thresholds.critical,
        effectiveHighThreshold: thresholds.high,
        isActive: thresholds.multiplier > 1.0
      },
      // Score distribution (new tiered scoring)
      scoreDistribution: this.getScoreDistribution()
    };
  }

  // ============================================
  // SCORE INTERPRETATION & TRACKING
  // ============================================

  /**
   * Enable/disable debug scoring logs
   */
  setDebugScoring(enabled) {
    this.debugScoring = enabled;
    logInfo(`📊 Score debugging ${enabled ? 'ENABLED' : 'DISABLED'}`);
  }

  /**
   * Get human-readable score interpretation
   * @param {number} score - Composite score (0-100)
   * @returns {Object} { label, color, description }
   */
  getScoreInterpretation(score) {
    if (score >= 90) {
      return {
        label: 'ELITE',
        emoji: '🔥',
        color: '#22c55e',
        description: 'Exceptional opportunity - all signals aligned'
      };
    } else if (score >= 75) {
      return {
        label: 'EXCELLENT',
        emoji: '⭐',
        color: '#84cc16',
        description: 'Strong opportunity with multiple positive signals'
      };
    } else if (score >= 60) {
      return {
        label: 'GOOD',
        emoji: '✅',
        color: '#eab308',
        description: 'Solid opportunity worth monitoring'
      };
    } else if (score >= 40) {
      return {
        label: 'AVERAGE',
        emoji: '➖',
        color: '#f97316',
        description: 'Mixed signals - proceed with caution'
      };
    } else if (score >= 20) {
      return {
        label: 'POOR',
        emoji: '⚠️',
        color: '#ef4444',
        description: 'Weak signals - high risk'
      };
    } else {
      return {
        label: 'AVOID',
        emoji: '💀',
        color: '#7f1d1d',
        description: 'Multiple red flags - avoid'
      };
    }
  }

  /**
   * Track score in distribution
   * Call this when a new score is calculated
   */
  trackScoreDistribution(score) {
    this.scoreDistribution.total++;

    if (score >= 90) this.scoreDistribution.elite++;
    else if (score >= 75) this.scoreDistribution.excellent++;
    else if (score >= 60) this.scoreDistribution.good++;
    else if (score >= 40) this.scoreDistribution.average++;
    else if (score >= 20) this.scoreDistribution.poor++;
    else this.scoreDistribution.terrible++;
  }

  /**
   * Get score distribution stats
   * Useful for calibration verification
   */
  getScoreDistribution() {
    const total = this.scoreDistribution.total || 1; // Prevent division by zero
    return {
      ...this.scoreDistribution,
      percentages: {
        elite: ((this.scoreDistribution.elite / total) * 100).toFixed(1) + '%',
        excellent: ((this.scoreDistribution.excellent / total) * 100).toFixed(1) + '%',
        good: ((this.scoreDistribution.good / total) * 100).toFixed(1) + '%',
        average: ((this.scoreDistribution.average / total) * 100).toFixed(1) + '%',
        poor: ((this.scoreDistribution.poor / total) * 100).toFixed(1) + '%',
        terrible: ((this.scoreDistribution.terrible / total) * 100).toFixed(1) + '%'
      }
    };
  }

  /**
   * Log score distribution summary
   * Call periodically to verify calibration
   */
  logScoreDistribution() {
    const dist = this.getScoreDistribution();
    console.log('');
    console.log('═══════════════════════════════════════════');
    console.log('📊 SCORE DISTRIBUTION REPORT');
    console.log('═══════════════════════════════════════════');
    console.log(`Total tokens scored: ${dist.total}`);
    console.log('');
    console.log(`🔥 ELITE (90-100):     ${dist.elite.toString().padStart(4)} (${dist.percentages.elite})`);
    console.log(`⭐ EXCELLENT (75-89):  ${dist.excellent.toString().padStart(4)} (${dist.percentages.excellent})`);
    console.log(`✅ GOOD (60-74):       ${dist.good.toString().padStart(4)} (${dist.percentages.good})`);
    console.log(`➖ AVERAGE (40-59):    ${dist.average.toString().padStart(4)} (${dist.percentages.average})`);
    console.log(`⚠️ POOR (20-39):       ${dist.poor.toString().padStart(4)} (${dist.percentages.poor})`);
    console.log(`💀 AVOID (0-19):       ${dist.terrible.toString().padStart(4)} (${dist.percentages.terrible})`);
    console.log('═══════════════════════════════════════════');
    console.log('');

    // Calibration check
    const elitePercent = (this.scoreDistribution.elite / (dist.total || 1)) * 100;
    if (elitePercent > 10) {
      console.log('⚠️ WARNING: Elite (90+) scores > 10% - scoring may be too generous!');
    } else if (elitePercent < 1 && dist.total > 50) {
      console.log('✅ CALIBRATION HEALTHY: Elite scores are rare as intended');
    }
  }

  /**
   * Reset score distribution (for testing/new sessions)
   */
  resetScoreDistribution() {
    this.scoreDistribution = {
      elite: 0,
      excellent: 0,
      good: 0,
      average: 0,
      poor: 0,
      terrible: 0,
      total: 0
    };
    logInfo('📊 Score distribution reset');
  }

  // ============================================
  // TOKEN DISMISSAL & RUG MARKING SYSTEM
  // ============================================

  /**
   * Load dismissed tokens from database on startup
   * Populates the in-memory cache for fast lookups
   */
  async loadDismissedTokens() {
    try {
      const result = await query('SELECT mint_address FROM dismissed_tokens');
      this.dismissedCache = new Set(result.rows.map(r => r.mint_address));
      logInfo(`📋 Loaded ${this.dismissedCache.size} dismissed tokens from database`);
    } catch (error) {
      logWarning(`Failed to load dismissed tokens: ${error.message}`);
      this.dismissedCache = new Set();
    }
  }

  /**
   * Check if a token is dismissed (should be skipped)
   * @param {string} mintAddress - Token mint address
   * @returns {boolean} True if token is dismissed
   */
  isDismissed(mintAddress) {
    return this.dismissedCache.has(mintAddress);
  }

  /**
   * Dismiss an alert - remove from active alerts and persist to database
   * @param {string} mintAddress - Token mint address
   * @param {string} reason - Reason for dismissal ('dismissed', 'manual_rug', 'auto_rug')
   * @param {string} notes - Optional notes about the dismissal
   * @returns {Object} Result with success status
   */
  async dismissAlert(mintAddress, reason = 'dismissed', notes = '') {
    const card = this.activeAlerts.get(mintAddress);

    // Save to database for persistence (even if card doesn't exist in memory)
    try {
      await query(`
        INSERT INTO dismissed_tokens (mint_address, token_name, token_symbol, reason, signals_at_dismissal, score_at_dismissal, notes)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (mint_address) DO UPDATE SET
          reason = $4,
          notes = $7,
          dismissed_at = NOW()
      `, [
        mintAddress,
        card?.tokenName || 'Unknown',
        card?.tokenSymbol || '???',
        reason,
        card ? JSON.stringify(card.signals?.slice(0, 10)) : null,
        card?.compositeScore || 0,
        notes
      ]);

      // Add to in-memory cache
      this.dismissedCache.add(mintAddress);

      // Remove from active alerts if exists
      if (card) {
        this.activeAlerts.delete(mintAddress);
      }

      // Broadcast removal to all clients
      if (dashboardWebSocket) {
        dashboardWebSocket.broadcast('alert_card_removed', {
          mintAddress,
          reason,
          timestamp: Date.now()
        });
      }

      logInfo(`🚫 Dismissed: ${card?.tokenName || mintAddress.slice(0, 8)} (${reason})`);
      return { success: true };

    } catch (error) {
      logWarning(`Failed to dismiss token: ${error.message}`);
      return { success: false, error: error.message };
    }
  }

  /**
   * Mark a token as a rug - affects the learning system
   * Records the outcome for signal weight optimization
   * @param {string} mintAddress - Token mint address
   * @param {string} notes - Optional notes about why it's a rug
   * @returns {Object} Result with success status
   */
  async markAsRug(mintAddress, notes = '') {
    const card = this.activeAlerts.get(mintAddress);

    if (!card) {
      return { success: false, error: 'Alert not found' };
    }

    // Record as rug outcome for learning system
    try {
      await outcomeTracker.recordOutcome(mintAddress, {
        outcome: 'rug',
        source: 'manual',
        wasRug: 1,
        wasWinner: 0,
        maxGain: 0,
        maxLoss: card.priceChangeFromHigh || -100,
        signals: card.signals?.map(s => s.type) || [],
        signalContributions: card.signalContributions || {},
        compositeScore: card.compositeScore,
        notes
      });

      logInfo(`🚨 Marked as rug: ${card.tokenName} - recorded for learning`);
    } catch (error) {
      logWarning(`Failed to record rug outcome: ${error.message}`);
    }

    // Dismiss with manual_rug reason
    return this.dismissAlert(mintAddress, 'manual_rug', notes);
  }

  /**
   * Restore a dismissed token (undo dismissal)
   * @param {string} mintAddress - Token mint address
   * @returns {Object} Result with success status
   */
  async restoreDismissed(mintAddress) {
    try {
      await query('DELETE FROM dismissed_tokens WHERE mint_address = $1', [mintAddress]);
      this.dismissedCache.delete(mintAddress);

      logInfo(`✅ Restored dismissed token: ${mintAddress.slice(0, 8)}`);
      return { success: true };
    } catch (error) {
      logWarning(`Failed to restore token: ${error.message}`);
      return { success: false, error: error.message };
    }
  }

  /**
   * Get list of dismissed tokens
   * @param {number} limit - Max number to return
   * @returns {Array} List of dismissed token records
   */
  async getDismissedTokens(limit = 100) {
    try {
      const result = await query(
        'SELECT * FROM dismissed_tokens ORDER BY dismissed_at DESC LIMIT $1',
        [limit]
      );
      return result.rows;
    } catch (error) {
      logWarning(`Failed to get dismissed tokens: ${error.message}`);
      return [];
    }
  }

  /**
   * Update alert aggregator thresholds from runtime config
   * @param {Object} alertSettings - Settings object with threshold values
   */
  updateThresholds(alertSettings) {
    if (alertSettings.criticalThreshold !== undefined) {
      this.criticalThreshold = alertSettings.criticalThreshold;
    }
    if (alertSettings.highThreshold !== undefined) {
      this.highThreshold = alertSettings.highThreshold;
    }
    if (alertSettings.decayHalfLifeMs !== undefined) {
      this.decayHalfLife = alertSettings.decayHalfLifeMs;
    }
    if (alertSettings.alertTTLMs !== undefined) {
      this.alertTTL = alertSettings.alertTTLMs;
    }

    logInfo(`⚙️ Alert thresholds updated: critical=${this.criticalThreshold}, high=${this.highThreshold}`);
  }

  /**
   * Update signal weights from runtime config
   * @param {Object} weights - Signal weights object
   */
  updateSignalWeights(weights) {
    if (weights && typeof weights === 'object') {
      this.signalWeights = { ...this.signalWeights, ...weights };
      logInfo(`⚙️ Signal weights updated: ${Object.keys(weights).length} weights modified`);
    }
  }
}

// Export singleton instance
const alertAggregator = new AlertAggregator();
export default alertAggregator;
