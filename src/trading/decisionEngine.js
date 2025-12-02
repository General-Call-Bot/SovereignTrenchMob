/**
 * Decision Engine - Autonomous Trading Brain
 *
 * Makes all trading decisions (entry & exit) based on:
 * - Alert composite scores
 * - Trading intelligence (rug risk, whale risk, volume patterns)
 * - Meta trend status
 * - Portfolio state
 * - Learning system insights
 *
 * CRITICAL: Same logic is used for paper AND live trading
 * Only the executor differs, not the decision-making
 */

import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import config from '../config.js';
import { paperExecutor } from './paperExecutor.js';
import { runtimeConfig } from '../config/runtimeConfig.js';

class DecisionEngine {
  constructor() {
    // Default configuration - can be overridden via config.js or API
    this.config = {
      // Entry thresholds
      minScoreToConsider: config.autonomous?.minScoreToConsider || 25,
      minScoreToBuy: config.autonomous?.minScoreToBuy || 35,
      maxPositions: config.autonomous?.maxPositions || 3,
      positionSizeSol: config.autonomous?.positionSizeSol || 0.5,
      maxPortfolioRisk: 0.3, // Max 30% of portfolio in any single position

      // Exit rules - LOOSENED for pump.fun volatility
      // These tokens swing 20-30% regularly, need room to breathe
      stopLossPercent: config.autonomous?.stopLossPercent || -20,  // Loosened to -20%
      takeProfitLevels: [
        { percent: 50, sellPortion: 0.50, triggered: false },   // At +50%: Sell 50% (secure some profit)
        { percent: 100, sellPortion: 0.50, triggered: false },  // At +100%: Sell another 50% of remaining
        // Remaining 25% rides with trailing stop
      ],
      trailingStopActivation: config.autonomous?.trailingStopActivation || 40, // Enable after +40%
      trailingStopDistance: config.autonomous?.trailingStopDistance || 20,      // 20% below high (was 15%)
      maxHoldTimeMinutes: 45, // Extended from 30

      // Risk filters
      maxRugRisk: 'MEDIUM',         // Skip if rug risk is HIGH or CRITICAL
      minBuyerQuality: 'Mixed',     // Skip if buyer quality is 'Suspicious'
      maxWhaleRisk: 'HIGH',         // Allow high whale risk (can be good or bad)
      minHolderCount: 10,           // Minimum holders to consider
      maxTop10HolderPercent: 50,    // Skip if top 10 hold more than 50%

      // Meta trend preferences
      preferHotTrends: true,        // Prefer tokens in hot/critical trends
      trendBonus: 10,               // Bonus score points for hot trend
      earlyPositionBonus: 5         // Bonus for being early in a trend
    };

    // Track skipped entries for learning
    this.skipReasons = new Map();

    // Track recent outcomes for adaptive behavior
    this.recentOutcomes = [];
    this.maxRecentOutcomes = 10;
    this.tempScoreBoost = 0;

    logInfo('Decision Engine initialized');
  }

  /**
   * Analyze entry opportunity
   * @param {Object} alertCard - Alert card from alertAggregator
   * @param {Object} marketContext - Context from marketContext.buildContext()
   * @param {Object} portfolio - Current portfolio state from paperExecutor/tradeExecutor
   * @returns {Object} Decision with action, confidence, reasoning, and params
   */
  async analyzeEntry(alertCard, marketContext, portfolio) {
    // === VALVE SWITCH: HARD BLOCK IF ANY POSITION EXISTS ===
    // This is the single source of truth - paperExecutor holds all position state
    // When in a position, War Mode handles everything. No new entries allowed.
    const currentPositions = paperExecutor.getPositions();
    if (currentPositions.size > 0) {
      return {
        action: 'HOLD',
        confidence: 0,
        reasoning: 'Already in position - max 1 position allowed (War Mode active)',
        params: {}
      };
    }

    // HARDCODED POSITION SIZE - 0.01 SOL for live trading validation
    // Reduced from 0.05 to minimize losses while validating strategy
    // TODO: Fix runtime config chain to properly read slider value
    const positionSizeToUse = 0.01;

    const decision = {
      action: 'SKIP',
      confidence: 0,
      reasoning: '',
      params: {
        size: positionSizeToUse,
        stopLoss: this.config.stopLossPercent,
        takeProfit: this.config.takeProfitLevels.map(tp => tp.percent),
        urgency: 'LOW'
      }
    };

    const reasons = [];
    let adjustedScore = alertCard.compositeScore;

    // === HARD FILTERS ===

    // 1. Score filter
    if (alertCard.compositeScore < this.config.minScoreToConsider) {
      decision.reasoning = `Score too low: ${alertCard.compositeScore} < ${this.config.minScoreToConsider}`;
      this.trackSkip(alertCard.mintAddress, 'low_score', decision.reasoning);
      return decision;
    }

    // 2. Position limit (redundant with valve switch above, but kept for safety)
    const portfolioPositionCount = portfolio.positions?.length || portfolio.positionCount || 0;
    if (portfolioPositionCount >= this.config.maxPositions) {
      decision.reasoning = `Max positions reached: ${portfolioPositionCount}/${this.config.maxPositions}`;
      this.trackSkip(alertCard.mintAddress, 'max_positions', decision.reasoning);
      return decision;
    }

    // 3. Balance check
    if (portfolio.balanceSOL < this.config.positionSizeSol * 1.1) { // 10% buffer
      decision.reasoning = `Insufficient balance: ${portfolio.balanceSOL?.toFixed(4)} SOL`;
      this.trackSkip(alertCard.mintAddress, 'insufficient_balance', decision.reasoning);
      return decision;
    }

    // 4. Rug risk filter
    const tradingIntel = alertCard.tradingIntelligence || {};
    const rugRisk = tradingIntel.rugRisk?.level || 'LOW';
    if (this.isRiskTooHigh(rugRisk, this.config.maxRugRisk)) {
      decision.reasoning = `Rug risk too high: ${rugRisk}`;
      this.trackSkip(alertCard.mintAddress, 'high_rug_risk', decision.reasoning);
      return decision;
    }

    // 5. Buyer quality filter
    const buyerQuality = tradingIntel.buyerQuality?.quality || 'Unknown';
    if (buyerQuality === 'Suspicious' || buyerQuality === 'Bot-dominated') {
      decision.reasoning = `Poor buyer quality: ${buyerQuality}`;
      this.trackSkip(alertCard.mintAddress, 'poor_buyers', decision.reasoning);
      return decision;
    }

    // 6. Holder concentration filter
    const top10Percent = tradingIntel.holderConcentration?.top10Percent || 0;
    if (top10Percent > this.config.maxTop10HolderPercent) {
      decision.reasoning = `Top 10 holders too concentrated: ${top10Percent.toFixed(0)}%`;
      this.trackSkip(alertCard.mintAddress, 'concentrated_holders', decision.reasoning);
      return decision;
    }

    // === MOMENTUM FILTERS (CRITICAL - Check BEFORE buying) ===
    // NOTE: These rely on alertCard having priceChange10s/1m populated
    // The momentumValidator in autonomousTrader does a FRESH check as backup

    // 7. Reject if price is actively crashing (last 10 seconds)
    const priceChange10s = alertCard.priceChange10s || 0;
    if (priceChange10s < -5) {
      decision.reasoning = `Price crashing: ${priceChange10s.toFixed(1)}% in 10s`;
      this.trackSkip(alertCard.mintAddress, 'price_crash_10s', decision.reasoning);
      return decision;
    }

    // 8. Reject if price dropped significantly in last minute
    const priceChange1m = alertCard.priceChange1m || alertCard.priceChange || 0;
    if (priceChange1m < -15) {
      decision.reasoning = `Price dumping: ${priceChange1m.toFixed(1)}% in 1m`;
      this.trackSkip(alertCard.mintAddress, 'price_dump_1m', decision.reasoning);
      return decision;
    }

    // 9. Reject if already down significantly from high (falling knife)
    const priceChangeFromHigh = alertCard.priceChangeFromHigh || 0;
    if (priceChangeFromHigh < -40) {
      decision.reasoning = `Down ${Math.abs(priceChangeFromHigh).toFixed(0)}% from high - likely rugging`;
      this.trackSkip(alertCard.mintAddress, 'falling_knife', decision.reasoning);
      return decision;
    }

    // 9b. NEW: Reject if momentum trend is negative (set by momentumValidator)
    const momentumTrend = alertCard.momentumTrend || 'unknown';
    if (momentumTrend === 'crashing' || momentumTrend === 'dumping') {
      decision.reasoning = `Negative momentum trend: ${momentumTrend}`;
      this.trackSkip(alertCard.mintAddress, 'negative_momentum', decision.reasoning);
      return decision;
    }

    // 10. Check card health status
    const healthStatus = alertCard.healthStatus || 'healthy';
    if (healthStatus === 'danger' || healthStatus === 'dead') {
      decision.reasoning = `Token health: ${healthStatus}`;
      this.trackSkip(alertCard.mintAddress, 'unhealthy_token', decision.reasoning);
      return decision;
    }

    // 10b. NEW: Check holder velocity - if holders are dropping, it's a rug
    const holderVelocity = alertCard.holderVelocity || 0;
    if (holderVelocity < -3) { // Losing more than 3 holders per interval
      decision.reasoning = `Holders dropping: ${holderVelocity} per interval`;
      this.trackSkip(alertCard.mintAddress, 'holders_dropping', decision.reasoning);
      return decision;
    }

    // 10c. NEW: Check if sell pressure is overwhelming
    const sellPressure = alertCard.consecutiveSells || 0;
    if (sellPressure >= 3) {
      decision.reasoning = `Heavy sell pressure: ${sellPressure} consecutive sells`;
      this.trackSkip(alertCard.mintAddress, 'heavy_sell_pressure', decision.reasoning);
      return decision;
    }

    // === SIGNAL AWARENESS (Read the actual signals!) ===

    // 11. Analyze bearish vs bullish signals
    const signals = alertCard.signals || [];
    const bearishSignals = signals.filter(s => {
      const type = (s.type || '').toLowerCase();
      const text = (s.description || s.text || '').toLowerCase();
      return type.includes('down') || type.includes('drop') || type.includes('dump') ||
             type.includes('sell') || type.includes('crash') || type.includes('decline') ||
             text.includes('dropping') || text.includes('dumping') || text.includes('crashing');
    });

    const bullishSignals = signals.filter(s => {
      const type = (s.type || '').toLowerCase();
      return type.includes('up') || type.includes('pump') || type.includes('buy') ||
             type.includes('momentum') || type.includes('breakthrough') || type.includes('surge') ||
             type.includes('spike');
    });

    // Reject if bearish signals dominate
    if (bearishSignals.length > bullishSignals.length && bearishSignals.length >= 2) {
      decision.reasoning = `Bearish signals (${bearishSignals.length}) > bullish (${bullishSignals.length})`;
      this.trackSkip(alertCard.mintAddress, 'bearish_signals', decision.reasoning);
      return decision;
    }

    // 12. Reject critical bearish signals
    const criticalBearish = signals.find(s => {
      const type = (s.type || '').toLowerCase();
      return type.includes('rug') || type.includes('crash') ||
             s.severity === 'critical' || s.severity === 'danger';
    });

    if (criticalBearish) {
      decision.reasoning = `Critical bearish: ${criticalBearish.type || 'unknown'}`;
      this.trackSkip(alertCard.mintAddress, 'critical_bearish', decision.reasoning);
      return decision;
    }

    // 13. Check buy/sell pressure
    const buySellRatio = tradingIntel.buySellRatio ||
                         alertCard.earlyBuyerAnalysis?.buySellRatio || 1;
    if (buySellRatio < 0.3) {
      decision.reasoning = `Heavy sell pressure: ratio ${buySellRatio.toFixed(2)}`;
      this.trackSkip(alertCard.mintAddress, 'sell_pressure', decision.reasoning);
      return decision;
    }

    // === SCORE ADJUSTMENTS ===

    // Meta trend bonus
    if (this.config.preferHotTrends && alertCard.metaTrend) {
      const trendStatus = alertCard.metaTrendStatus || alertCard.metaTrend.status;
      if (trendStatus === 'hot' || trendStatus === 'critical') {
        adjustedScore += this.config.trendBonus;
        reasons.push(`Hot trend bonus (+${this.config.trendBonus})`);
      }

      // Early position bonus (< 5 tokens in trend)
      const trendTokenCount = alertCard.metaTrend.tokensMatched?.length || 0;
      if (trendTokenCount < 5) {
        adjustedScore += this.config.earlyPositionBonus;
        reasons.push(`Early in trend (+${this.config.earlyPositionBonus})`);
      }
    }

    // Volume pattern bonus
    const volumePattern = tradingIntel.volumePattern?.type;
    if (volumePattern === 'Organic Growth') {
      adjustedScore += 5;
      reasons.push('Organic volume (+5)');
    } else if (volumePattern === 'Whale Driven') {
      adjustedScore -= 5;
      reasons.push('Whale-driven volume (-5)');
    }

    // Whale activity consideration
    const whaleRisk = tradingIntel.whaleRisk?.level || 'LOW';
    if (whaleRisk === 'CRITICAL') {
      adjustedScore -= 10;
      reasons.push('Critical whale risk (-10)');
    }

    // === MOMENTUM SCORE ADJUSTMENTS ===

    // Penalize for any bearish signals
    if (bearishSignals.length > 0) {
      const penalty = bearishSignals.length * 5;
      adjustedScore -= penalty;
      reasons.push(`Bearish signals (-${penalty})`);
    }

    // Bonus for strong bullish momentum
    if (bullishSignals.length >= 3) {
      adjustedScore += 5;
      reasons.push('Strong bullish (+5)');
    }

    // Bonus for positive price action
    if (priceChange10s > 5) {
      adjustedScore += 5;
      reasons.push(`Pumping +${priceChange10s.toFixed(1)}% (+5)`);
    } else if (priceChange10s > 0 && priceChange1m > 0) {
      adjustedScore += 3;
      reasons.push('Positive momentum (+3)');
    }

    // Penalty for slight dip (not disqualifying but concerning)
    if (priceChange10s < 0 && priceChange10s >= -5) {
      adjustedScore -= 3;
      reasons.push('Slight dip (-3)');
    }

    // Signal-based bonuses from trading intelligence
    const signal = tradingIntel.signal;
    if (signal) {
      if (signal.confidence > 80) {
        adjustedScore += 5;
        reasons.push(`High signal confidence (+5)`);
      }
    }

    // Learning system insight - check if this signal combo performs well
    if (marketContext?.learning) {
      const winRate = parseFloat(marketContext.learning.winRate) || 0;
      if (winRate > 50) {
        adjustedScore += 3;
        reasons.push(`Good session win rate (+3)`);
      }
    }

    // === ADAPTIVE BEHAVIOR ===
    const adaptiveBoost = this.tempScoreBoost || 0;
    const effectiveMinScore = this.config.minScoreToBuy + adaptiveBoost;

    if (adaptiveBoost > 0) {
      reasons.push(`Cautious mode (+${adaptiveBoost} threshold)`);
    }

    // === FINAL DECISION ===

    if (adjustedScore >= effectiveMinScore) {
      decision.action = 'BUY';
      decision.confidence = Math.min(100, adjustedScore);

      // HARDCODED: Use fixed 0.01 SOL position size for live trading validation
      // This overrides any score-based sizing
      decision.params.size = 0.01;
      
      // Set urgency based on score (for logging only, doesn't affect size)
      if (adjustedScore >= 90) {
        decision.params.urgency = 'HIGH';
      } else if (adjustedScore >= 85) {
        decision.params.urgency = 'MEDIUM';
      } else {
        decision.params.urgency = 'LOW';
      }

      // Build reasoning
      const reasonText = reasons.length > 0 ? ` [${reasons.join(', ')}]` : '';
      decision.reasoning = `Score ${alertCard.compositeScore} → ${adjustedScore} meets threshold${reasonText}`;

      logSuccess(`Decision: BUY ${alertCard.tokenName} | Score: ${adjustedScore} | Size: ${decision.params.size.toFixed(3)} SOL`);

    } else {
      decision.reasoning = `Adjusted score ${adjustedScore} below threshold ${effectiveMinScore}`;
      this.trackSkip(alertCard.mintAddress, 'below_threshold', decision.reasoning);
    }

    return decision;
  }

  /**
   * Analyze exit for existing position
   * @param {Object} position - Position from paperExecutor/tradeExecutor
   * @param {Object} marketContext - Context from marketContext.buildContext()
   * @returns {Object} Decision with action, confidence, reasoning, and params
   */
  async analyzeExit(position, marketContext) {
    const decision = {
      action: 'HOLD',
      confidence: 0,
      reasoning: '',
      params: {
        percent: 100,
        trigger: 'none'
      }
    };

    const pnlPercent = position.pnlPercent || 0;
    const holdTimeMs = Date.now() - position.entryTime;
    const holdTimeMinutes = holdTimeMs / 60000;
    const drawdownFromHigh = position.drawdownFromHigh || 0;

    // === STOP LOSS CHECK ===
    if (pnlPercent <= this.config.stopLossPercent) {
      decision.action = 'SELL';
      decision.confidence = 95;
      decision.params.percent = 100;
      decision.params.trigger = 'stop_loss';
      decision.reasoning = `Stop loss triggered: ${pnlPercent.toFixed(1)}% <= ${this.config.stopLossPercent}%`;
      logWarning(`Exit Decision: STOP LOSS on ${position.tokenName} at ${pnlPercent.toFixed(1)}%`);
      return decision;
    }

    // === RUG PATTERN DETECTION ===
    // Check for consecutive sells pattern - LOOSENED to 10 sells
    if (position.consecutiveSells >= 10 || pnlPercent <= -50) {
      decision.action = 'SELL';
      decision.confidence = 90;
      decision.params.percent = 100;
      decision.params.trigger = 'rug_pattern';
      decision.reasoning = `Rug pattern detected: ${position.consecutiveSells || 0} consecutive sells, P&L: ${pnlPercent.toFixed(1)}%`;
      logWarning(`Exit Decision: RUG PATTERN on ${position.tokenName}`);
      return decision;
    }

    // === TAKE PROFIT LADDER ===
    for (const tp of this.config.takeProfitLevels) {
      // Check if this level hasn't been hit and current P&L exceeds it
      const positionTPs = position.takeProfitHits || [];
      const alreadyHit = positionTPs.includes(tp.percent);

      if (!alreadyHit && pnlPercent >= tp.percent) {
        decision.action = 'PARTIAL_SELL';
        decision.confidence = 85;
        decision.params.percent = Math.round(tp.sellPortion * 100);
        decision.params.trigger = 'take_profit';
        decision.params.tpLevel = tp.percent;
        decision.reasoning = `Take profit ${tp.percent}%: Selling ${decision.params.percent}% at ${pnlPercent.toFixed(1)}%`;
        logSuccess(`Exit Decision: TP${tp.percent} on ${position.tokenName} - selling ${decision.params.percent}%`);
        return decision;
      }
    }

    // === TRAILING STOP ===
    if (pnlPercent >= this.config.trailingStopActivation && drawdownFromHigh !== 0) {
      const trailingThreshold = -this.config.trailingStopDistance;

      if (drawdownFromHigh <= trailingThreshold) {
        decision.action = 'SELL';
        decision.confidence = 80;
        decision.params.percent = 100;
        decision.params.trigger = 'trailing_stop';
        decision.reasoning = `Trailing stop: Gave back ${Math.abs(drawdownFromHigh).toFixed(1)}% from high (threshold: ${this.config.trailingStopDistance}%)`;
        logInfo(`Exit Decision: TRAILING STOP on ${position.tokenName} | Drawdown: ${drawdownFromHigh.toFixed(1)}%`);
        return decision;
      }
    }

    // === TIME-BASED EXIT ===
    if (holdTimeMinutes >= this.config.maxHoldTimeMinutes) {
      // Only exit on time if we're not significantly up
      if (pnlPercent < 30) {
        decision.action = 'SELL';
        decision.confidence = 60;
        decision.params.percent = 100;
        decision.params.trigger = 'time_limit';
        decision.reasoning = `Max hold time exceeded: ${holdTimeMinutes.toFixed(0)}min at ${pnlPercent.toFixed(1)}%`;
        logInfo(`Exit Decision: TIME EXIT on ${position.tokenName} after ${holdTimeMinutes.toFixed(0)}min`);
        return decision;
      }
    }

    // === MOMENTUM DYING CHECK ===
    // If we're up but velocity is negative and we've given back more than half our gains
    if (pnlPercent > 0 && pnlPercent < position.highPnlPercent * 0.5) {
      // We've lost more than half our peak gains
      if (pnlPercent < 10) { // And we're barely positive now
        decision.action = 'SELL';
        decision.confidence = 65;
        decision.params.percent = 100;
        decision.params.trigger = 'momentum_dying';
        decision.reasoning = `Momentum dying: Was up ${position.highPnlPercent?.toFixed(1)}%, now only ${pnlPercent.toFixed(1)}%`;
        logInfo(`Exit Decision: MOMENTUM DYING on ${position.tokenName}`);
        return decision;
      }
    }

    // === HOLD ===
    decision.reasoning = `Holding: P&L ${pnlPercent.toFixed(1)}%, Hold time ${holdTimeMinutes.toFixed(0)}min`;

    return decision;
  }

  /**
   * Check if a risk level exceeds the maximum allowed
   */
  isRiskTooHigh(actual, maximum) {
    const riskLevels = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
    const actualIndex = riskLevels.indexOf(actual);
    const maxIndex = riskLevels.indexOf(maximum);
    return actualIndex > maxIndex;
  }

  /**
   * Track skipped entries for learning/debugging
   */
  trackSkip(mintAddress, reason, details) {
    this.skipReasons.set(mintAddress, {
      reason,
      details,
      timestamp: Date.now()
    });

    // Keep only last 100 skips
    if (this.skipReasons.size > 100) {
      const oldest = this.skipReasons.keys().next().value;
      this.skipReasons.delete(oldest);
    }
  }

  /**
   * Get skip statistics
   */
  getSkipStats() {
    const stats = {};
    for (const [, data] of this.skipReasons) {
      stats[data.reason] = (stats[data.reason] || 0) + 1;
    }
    return stats;
  }

  /**
   * Record trade outcome for adaptive learning
   * Call this when a position closes
   */
  recordOutcome(mintAddress, pnlPercent) {
    const outcome = pnlPercent >= 5 ? 'win' :
                    pnlPercent < -30 ? 'rug' :
                    pnlPercent < 0 ? 'loss' : 'breakeven';

    this.recentOutcomes.push({
      mintAddress,
      outcome,
      pnlPercent,
      timestamp: Date.now()
    });

    // Keep only recent outcomes
    while (this.recentOutcomes.length > this.maxRecentOutcomes) {
      this.recentOutcomes.shift();
    }

    // Count recent bad outcomes
    const recentRugs = this.recentOutcomes.filter(o => o.outcome === 'rug').length;
    const recentBad = this.recentOutcomes.filter(o =>
      o.outcome === 'loss' || o.outcome === 'rug'
    ).length;

    // Adaptive behavior: tighten criteria after losses
    if (recentRugs >= 2) {
      this.tempScoreBoost = 15;
      logWarning(`🛡️ DEFENSIVE MODE: ${recentRugs} rugs - requiring +15 score`);
    } else if (recentBad >= 3) {
      this.tempScoreBoost = 10;
      logWarning(`🛡️ CAUTIOUS MODE: ${recentBad} losses - requiring +10 score`);
    } else if (recentBad >= 2) {
      this.tempScoreBoost = 5;
      logInfo(`📊 Slightly cautious: ${recentBad} losses - requiring +5 score`);
    } else {
      this.tempScoreBoost = 0;
    }

    logInfo(`📊 Trade outcome: ${outcome} (${pnlPercent.toFixed(1)}%) | Recent: ${this.recentOutcomes.length} trades, ${recentBad} losses`);
  }

  // === CONFIG MANAGEMENT ===

  updateConfig(newConfig) {
    this.config = {
      ...this.config,
      ...newConfig
    };
    logInfo('Decision Engine config updated');
  }

  getConfig() {
    return { ...this.config };
  }

  /**
   * Update take profit levels
   */
  setTakeProfitLevels(levels) {
    this.config.takeProfitLevels = levels.map(tp => ({
      percent: tp.percent,
      sellPortion: tp.sellPortion,
      triggered: false
    }));
    logInfo(`Take profit levels updated: ${levels.map(tp => tp.percent + '%').join(', ')}`);
  }

  /**
   * Get engine status
   */
  getStatus() {
    return {
      config: this.config,
      skipStats: this.getSkipStats(),
      recentSkips: Array.from(this.skipReasons.entries()).slice(-10)
    };
  }
}

// Singleton instance
export const decisionEngine = new DecisionEngine();
export default decisionEngine;
