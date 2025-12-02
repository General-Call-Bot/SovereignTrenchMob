/**
 * Market Context Builder - Aggregates real-time market intelligence for AI Companion
 * Provides comprehensive context about current market state, patterns, and learning insights
 */

import { logInfo, logWarning } from '../utils/logger.js';
import { outcomeTracker } from '../learning/outcomeTracker.js';
import { weightOptimizer } from '../learning/weightOptimizer.js';
import { userPositionTracker } from '../learning/userPositionTracker.js';
import { getActivePositions, getPositionStats, getMode } from '../trading/positionAccessor.js';
import alertAggregator from '../analysis/alertAggregator.js';
import metaTrendTracker from '../analysis/metaTrendTracker.js';
import db from '../database/connection.js';

class MarketContext {
  constructor() {
    // Session tracking
    this.sessionStart = Date.now();
    this.alertCount = 0;
    this.criticalCount = 0;
    this.scoreSum = 0;

    // Cache for expensive queries
    this.cache = new Map();
    this.cacheExpiry = 30000; // 30 second cache

    logInfo('🧠 Market Context Builder initialized');
  }

  /**
   * Build comprehensive market context for AI responses
   */
  async buildContext() {
    return {
      // Current session stats
      session: await this.getSessionStats(),

      // Pattern analysis
      patterns: await this.getPatternAnalysis(),

      // Active market state
      market: await this.getMarketState(),

      // Learning insights
      learning: await this.getLearningInsights(),

      // Active positions
      positions: await this.getPositionsContext(),

      // Timestamp
      timestamp: Date.now()
    };
  }

  /**
   * Get current session statistics
   */
  async getSessionStats() {
    const alerts = alertAggregator.getAllAlerts();
    const stats = alertAggregator.getStats();

    return {
      startTime: this.sessionStart,
      uptime: this.formatUptime(Date.now() - this.sessionStart),
      alertsGenerated: stats.totalAlerts,
      criticalAlerts: stats.criticalAlerts,
      highAlerts: stats.highAlerts,
      avgScore: stats.averageScore,
      totalSignals: stats.totalSignals,
      fatigue: stats.fatigue
    };
  }

  /**
   * Get pattern analysis from historical data
   */
  async getPatternAnalysis() {
    const cached = this.getFromCache('patterns');
    if (cached) return cached;

    const patterns = {
      topPerformingSignals: await this.getTopSignals(),
      worstSignals: await this.getWorstSignals(),
      hotThemes: await this.getHotThemes(),
      avgHoldTime: await this.getAvgWinnerHoldTime(),
      bestTimeOfDay: await this.getBestTimes(),
      recentWinners: await this.getRecentWinners()
    };

    this.setCache('patterns', patterns);
    return patterns;
  }

  /**
   * Get current market state
   */
  async getMarketState() {
    const alerts = alertAggregator.getAllAlerts();
    const trends = metaTrendTracker.getActiveTrends();

    return {
      activeAlerts: alerts.length,
      activeAlertsSummary: alerts.slice(0, 5).map(a => ({
        name: a.tokenName,
        score: a.compositeScore,
        signals: a.signalCount,
        metaTrend: a.metaTrend
      })),
      recentGraduations: await this.getRecentGraduations(),
      recentRugs: await this.getRecentRugs(),
      whaleActivity: await this.getWhaleActivity(),
      volumeTrend: await this.getOverallVolume(),
      activeTrends: trends.slice(0, 5).map(t => ({
        name: t.name,
        status: t.status,
        tokenCount: t.tokensMatched.length
      })),
      marketSentiment: this.calculateMarketSentiment(alerts, trends)
    };
  }

  /**
   * Get learning system insights
   */
  async getLearningInsights() {
    const cached = this.getFromCache('learning');
    if (cached) return cached;

    const stats = weightOptimizer.getOutcomeLearningStats();
    const outcomeStats = outcomeTracker.getStats();

    const insights = {
      winRate: stats.winRate,
      totalTracked: stats.totalTracked,
      winners: stats.winners,
      losers: stats.losers,
      rugs: stats.rugs,
      rugRate: stats.rugRate,
      activeTracking: outcomeStats.activeTracking,
      recentWeightChanges: stats.recentAdjustments.slice(-5),
      topSignals: stats.topSignals.slice(0, 5),
      worstSignals: stats.worstSignals.slice(0, 5),
      improvingSignals: await this.getImprovingSignals(),
      decliningSignals: await this.getDecliningSignals()
    };

    this.setCache('learning', insights);
    return insights;
  }

  /**
   * Get positions context - Mode-aware (paper/live/shadow)
   * Uses positionAccessor to return positions from the correct source
   */
  async getPositionsContext() {
    // Use unified position accessor - returns paper positions in paper mode,
    // live positions in live mode, or both in shadow mode
    const positions = getActivePositions();
    const stats = getPositionStats();
    const mode = getMode();

    return {
      active: positions,
      count: positions.length,
      totalPnL: stats.totalPnLUSD || stats.totalPnLSOL * 200, // Fallback calc
      avgPnL: stats.totalPnLPercent || 0,
      winRate: stats.winRate || '0',
      closedCount: stats.closedPositions || stats.totalTrades || 0,
      winners: stats.totalWinners || stats.wins || 0,
      losers: stats.totalLosers || stats.losses || 0,
      mode: mode, // Include mode for context
      source: stats.source // 'paper', 'live', or 'shadow'
    };
  }

  // ============================================
  // PATTERN ANALYSIS METHODS
  // ============================================

  /**
   * Get top performing signals from recent outcomes
   */
  async getTopSignals() {
    const stats = weightOptimizer.getOutcomeLearningStats();
    return stats.topSignals.slice(0, 5).map(s => ({
      name: this.formatSignalName(s.signal),
      winRate: `${s.winRate}%`,
      sampleSize: s.total
    }));
  }

  /**
   * Get worst performing signals
   */
  async getWorstSignals() {
    const stats = weightOptimizer.getOutcomeLearningStats();
    return stats.worstSignals.slice(0, 5).map(s => ({
      name: this.formatSignalName(s.signal),
      winRate: `${s.winRate}%`,
      rugRate: `${s.rugRate}%`,
      sampleSize: s.total
    }));
  }

  /**
   * Get hot themes from meta trend tracker
   */
  async getHotThemes() {
    const trends = metaTrendTracker.getActiveTrends();
    const hotTrends = trends
      .filter(t => t.status === 'hot' || t.status === 'critical')
      .sort((a, b) => b.tokensMatched.length - a.tokensMatched.length)
      .slice(0, 5);

    return hotTrends.map(t => ({
      name: t.name,
      status: t.status,
      tokens: t.tokensMatched.length
    }));
  }

  /**
   * Get average hold time for winners
   */
  async getAvgWinnerHoldTime() {
    try {
      const result = await db.query(
        `SELECT AVG(hold_time_ms) as avg_hold FROM user_trades WHERE was_winner = 1`
      );

      if (result.rows[0]?.avg_hold) {
        const minutes = Math.round(result.rows[0].avg_hold / 60000);
        return `${minutes} minutes`;
      }
    } catch (error) {
      // Table might not exist
    }

    return 'N/A';
  }

  /**
   * Get best performing times of day
   */
  async getBestTimes() {
    try {
      const result = await db.query(`
        SELECT
          EXTRACT(HOUR FROM to_timestamp(alerted_at / 1000)) as hour,
          COUNT(*) as total,
          SUM(CASE WHEN was_winner = 1 THEN 1 ELSE 0 END) as winners
        FROM alert_outcomes
        WHERE completed = 1
        GROUP BY hour
        HAVING COUNT(*) >= 3
        ORDER BY (SUM(CASE WHEN was_winner = 1 THEN 1 ELSE 0 END)::float / COUNT(*)) DESC
        LIMIT 3
      `);

      if (result.rows.length > 0) {
        return result.rows.map(r => {
          const hour = parseInt(r.hour);
          const ampm = hour >= 12 ? 'PM' : 'AM';
          const displayHour = hour > 12 ? hour - 12 : (hour === 0 ? 12 : hour);
          return `${displayHour}${ampm}`;
        }).join(', ');
      }
    } catch (error) {
      // Table might not exist
    }

    return 'N/A';
  }

  /**
   * Get recent winners for "best calls" query
   */
  async getRecentWinners() {
    try {
      const result = await db.query(`
        SELECT token_name, initial_price, max_gain, alerted_at
        FROM alert_outcomes
        WHERE completed = 1 AND was_winner = 1 AND max_gain > 30
        ORDER BY alerted_at DESC
        LIMIT 5
      `);

      return result.rows.map(r => ({
        name: r.token_name,
        peakGain: `+${parseFloat(r.max_gain).toFixed(0)}%`,
        alertedAt: r.alerted_at
      }));
    } catch (error) {
      return [];
    }
  }

  // ============================================
  // MARKET STATE METHODS
  // ============================================

  /**
   * Get recent graduations (tokens that hit DEX)
   */
  async getRecentGraduations() {
    try {
      const result = await db.query(`
        SELECT token_name, alerted_at
        FROM alert_outcomes
        WHERE completed = 1 AND max_gain >= 100
        AND alerted_at > $1
        ORDER BY alerted_at DESC
        LIMIT 5
      `, [Date.now() - 3600000]); // Last hour

      return result.rows.map(r => r.token_name);
    } catch (error) {
      return [];
    }
  }

  /**
   * Get recent rugs
   */
  async getRecentRugs() {
    try {
      const result = await db.query(`
        SELECT token_name, max_loss
        FROM alert_outcomes
        WHERE completed = 1 AND was_rug = 1
        AND alerted_at > $1
        ORDER BY alerted_at DESC
        LIMIT 5
      `, [Date.now() - 3600000]); // Last hour

      return result.rows.map(r => ({
        name: r.token_name,
        loss: `${parseFloat(r.max_loss).toFixed(0)}%`
      }));
    } catch (error) {
      return [];
    }
  }

  /**
   * Get whale activity level
   */
  async getWhaleActivity() {
    const alerts = alertAggregator.getAllAlerts();
    let whaleSignals = 0;

    for (const alert of alerts) {
      const hasWhaleSignal = alert.signals.some(s =>
        s.type === 'whale_launch' || s.type === 'large_position'
      );
      if (hasWhaleSignal) whaleSignals++;
    }

    if (whaleSignals >= 5) return { level: 'high', count: whaleSignals };
    if (whaleSignals >= 2) return { level: 'moderate', count: whaleSignals };
    return { level: 'low', count: whaleSignals };
  }

  /**
   * Get overall volume trend
   */
  async getOverallVolume() {
    const alerts = alertAggregator.getAllAlerts();
    const recentAlerts = alerts.filter(a => Date.now() - a.lastUpdate < 600000); // Last 10 min
    const olderAlerts = alerts.filter(a =>
      Date.now() - a.lastUpdate >= 600000 &&
      Date.now() - a.lastUpdate < 1200000
    ); // 10-20 min ago

    if (recentAlerts.length > olderAlerts.length * 1.3) return 'increasing';
    if (recentAlerts.length < olderAlerts.length * 0.7) return 'decreasing';
    return 'stable';
  }

  /**
   * Calculate overall market sentiment
   */
  calculateMarketSentiment(alerts, trends) {
    let score = 50; // Neutral

    // Factor in alert quality
    const criticalCount = alerts.filter(a => a.compositeScore >= 85).length;
    const highCount = alerts.filter(a => a.compositeScore >= 70 && a.compositeScore < 85).length;
    score += criticalCount * 3;
    score += highCount * 1;

    // Factor in trend activity
    const hotTrends = trends.filter(t => t.status === 'hot' || t.status === 'critical').length;
    score += hotTrends * 5;

    // Cap at 0-100
    score = Math.max(0, Math.min(100, score));

    if (score >= 70) return 'bullish';
    if (score >= 50) return 'neutral';
    return 'cautious';
  }

  // ============================================
  // LEARNING INSIGHT METHODS
  // ============================================

  /**
   * Get signals that are improving (weight increased recently)
   */
  async getImprovingSignals() {
    const adjustments = weightOptimizer.recentAdjustments || [];
    return adjustments
      .filter(a => a.newWeight > a.oldWeight)
      .slice(-5)
      .map(a => this.formatSignalName(a.signal));
  }

  /**
   * Get signals that are declining (weight decreased recently)
   */
  async getDecliningSignals() {
    const adjustments = weightOptimizer.recentAdjustments || [];
    return adjustments
      .filter(a => a.newWeight < a.oldWeight)
      .slice(-5)
      .map(a => this.formatSignalName(a.signal));
  }

  // ============================================
  // UTILITY METHODS
  // ============================================

  /**
   * Format signal name for display
   */
  formatSignalName(signal) {
    if (!signal) return 'Unknown';
    return signal
      .replace(/_/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase());
  }

  /**
   * Format uptime
   */
  formatUptime(ms) {
    const hours = Math.floor(ms / 3600000);
    const minutes = Math.floor((ms % 3600000) / 60000);

    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
  }

  /**
   * Get from cache
   */
  getFromCache(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > this.cacheExpiry) {
      this.cache.delete(key);
      return null;
    }
    return entry.data;
  }

  /**
   * Set cache
   */
  setCache(key, data) {
    this.cache.set(key, {
      data,
      timestamp: Date.now()
    });
  }

  /**
   * Track alert for session stats
   */
  trackAlert(score) {
    this.alertCount++;
    this.scoreSum += score;
    if (score >= 85) this.criticalCount++;
  }

  /**
   * Reset session
   */
  resetSession() {
    this.sessionStart = Date.now();
    this.alertCount = 0;
    this.criticalCount = 0;
    this.scoreSum = 0;
    this.cache.clear();
  }
}

// Export singleton
export const marketContext = new MarketContext();
export default marketContext;
