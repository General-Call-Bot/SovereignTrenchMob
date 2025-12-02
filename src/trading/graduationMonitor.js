/**
 * Graduation Monitor - Performance Tracking for Paper-to-Live Transition
 *
 * Tracks paper trading performance and determines when the system
 * is ready to graduate to live trading.
 *
 * Criteria for graduation:
 * - Minimum number of trades
 * - Minimum win rate
 * - Minimum profit factor
 * - Maximum drawdown
 * - Minimum days of trading
 */

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import config from '../config.js';

class GraduationMonitor {
  constructor() {
    // Graduation criteria - configurable via config.js or API
    this.criteria = {
      minTrades: config.autonomous?.graduationMinTrades || 50,
      minWinRate: config.autonomous?.graduationMinWinRate || 40,      // 40%
      minProfitFactor: config.autonomous?.graduationMinProfitFactor || 1.3,
      maxDrawdown: config.autonomous?.graduationMaxDrawdown || 25,    // 25%
      minDaysTrading: config.autonomous?.graduationMinDays || 3,
    };

    // Weight for each criterion in final score
    this.weights = {
      trades: 15,
      winRate: 25,
      profitFactor: 30,
      drawdown: 20,
      daysActive: 10
    };

    logInfo('Graduation Monitor initialized');
  }

  /**
   * Check if paper trading is ready to graduate to live
   * @param {Object} paperStats - Stats from paperExecutor.getStats()
   * @returns {Object} Readiness assessment
   */
  checkReadiness(paperStats) {
    const results = {
      ready: false,
      score: 0,
      criteriaResults: {},
      strengths: [],
      weaknesses: [],
      recommendation: ''
    };

    // Extract values from stats
    const {
      totalTrades = 0,
      winRateNum = 0,
      profitFactor = 0,
      maxDrawdown = 0,
      daysActive = 0
    } = paperStats;

    // Parse values if they're strings
    const winRate = typeof winRateNum === 'string' ? parseFloat(winRateNum) : winRateNum;
    const days = typeof daysActive === 'string' ? parseFloat(daysActive) : daysActive;
    const pf = typeof profitFactor === 'string' ? parseFloat(profitFactor) : profitFactor;
    const dd = typeof maxDrawdown === 'string' ? parseFloat(maxDrawdown) : maxDrawdown;

    // Check each criterion
    results.criteriaResults.trades = {
      met: totalTrades >= this.criteria.minTrades,
      current: totalTrades,
      required: this.criteria.minTrades,
      progress: Math.min(100, (totalTrades / this.criteria.minTrades) * 100)
    };

    results.criteriaResults.winRate = {
      met: winRate >= this.criteria.minWinRate,
      current: winRate,
      required: this.criteria.minWinRate,
      progress: Math.min(100, (winRate / this.criteria.minWinRate) * 100)
    };

    results.criteriaResults.profitFactor = {
      met: pf >= this.criteria.minProfitFactor,
      current: pf,
      required: this.criteria.minProfitFactor,
      progress: Math.min(100, (pf / this.criteria.minProfitFactor) * 100)
    };

    results.criteriaResults.drawdown = {
      met: dd <= this.criteria.maxDrawdown,
      current: dd,
      required: this.criteria.maxDrawdown,
      progress: dd <= this.criteria.maxDrawdown ? 100 : Math.max(0, 100 - ((dd - this.criteria.maxDrawdown) * 5))
    };

    results.criteriaResults.daysActive = {
      met: days >= this.criteria.minDaysTrading,
      current: days,
      required: this.criteria.minDaysTrading,
      progress: Math.min(100, (days / this.criteria.minDaysTrading) * 100)
    };

    // Calculate overall score
    let weightedScore = 0;
    let totalWeight = 0;

    for (const [key, criterion] of Object.entries(results.criteriaResults)) {
      const weight = this.weights[key] || 10;
      weightedScore += (criterion.progress / 100) * weight;
      totalWeight += weight;
    }

    results.score = Math.round((weightedScore / totalWeight) * 100);

    // Determine strengths and weaknesses
    for (const [key, criterion] of Object.entries(results.criteriaResults)) {
      if (criterion.met) {
        results.strengths.push(this.formatCriterionName(key));
      } else {
        results.weaknesses.push(this.formatCriterionName(key));
      }
    }

    // Check if all criteria are met
    results.ready = Object.values(results.criteriaResults).every(c => c.met);

    // Generate recommendation
    results.recommendation = this.generateRecommendation(results);

    return results;
  }

  /**
   * Compare paper and live trading performance
   * @param {Object} paperStats - Paper trading stats
   * @param {Object} liveStats - Live trading stats (if available)
   * @returns {Object} Comparison analysis
   */
  comparePerformance(paperStats, liveStats) {
    if (!liveStats || !liveStats.totalTrades) {
      return {
        paperBetter: true,
        comparison: [],
        recommendation: 'No live trading data available for comparison.'
      };
    }

    const comparison = [];
    let paperPoints = 0;
    let livePoints = 0;

    // Compare win rates
    const paperWinRate = parseFloat(paperStats.winRateNum) || 0;
    const liveWinRate = parseFloat(liveStats.winRateNum) || 0;
    comparison.push({
      metric: 'Win Rate',
      paper: `${paperWinRate.toFixed(1)}%`,
      live: `${liveWinRate.toFixed(1)}%`,
      difference: (paperWinRate - liveWinRate).toFixed(1),
      winner: paperWinRate >= liveWinRate ? 'paper' : 'live'
    });
    if (paperWinRate >= liveWinRate) paperPoints++; else livePoints++;

    // Compare profit factor
    const paperPF = parseFloat(paperStats.profitFactor) || 0;
    const livePF = parseFloat(liveStats.profitFactor) || 0;
    comparison.push({
      metric: 'Profit Factor',
      paper: paperPF.toFixed(2),
      live: livePF.toFixed(2),
      difference: (paperPF - livePF).toFixed(2),
      winner: paperPF >= livePF ? 'paper' : 'live'
    });
    if (paperPF >= livePF) paperPoints++; else livePoints++;

    // Compare max drawdown (lower is better)
    const paperDD = parseFloat(paperStats.maxDrawdown) || 0;
    const liveDD = parseFloat(liveStats.maxDrawdown) || 0;
    comparison.push({
      metric: 'Max Drawdown',
      paper: `${paperDD.toFixed(1)}%`,
      live: `${liveDD.toFixed(1)}%`,
      difference: (liveDD - paperDD).toFixed(1), // Positive = paper is better
      winner: paperDD <= liveDD ? 'paper' : 'live'
    });
    if (paperDD <= liveDD) paperPoints++; else livePoints++;

    // Compare total P&L
    const paperPnL = parseFloat(paperStats.totalPnLPercent) || 0;
    const livePnL = parseFloat(liveStats.totalPnLPercent) || 0;
    comparison.push({
      metric: 'Total P&L',
      paper: `${paperPnL >= 0 ? '+' : ''}${paperPnL.toFixed(1)}%`,
      live: `${livePnL >= 0 ? '+' : ''}${livePnL.toFixed(1)}%`,
      difference: (paperPnL - livePnL).toFixed(1),
      winner: paperPnL >= livePnL ? 'paper' : 'live'
    });
    if (paperPnL >= livePnL) paperPoints++; else livePoints++;

    const paperBetter = paperPoints >= livePoints;

    let recommendation = '';
    if (paperBetter && paperPoints - livePoints >= 2) {
      recommendation = 'Paper trading is significantly outperforming live trading. Consider analyzing why live execution differs.';
    } else if (!paperBetter && livePoints - paperPoints >= 2) {
      recommendation = 'Live trading is outperforming paper trading! The system handles real market conditions well.';
    } else {
      recommendation = 'Paper and live performance are similar. The system is executing consistently.';
    }

    return {
      paperBetter,
      paperPoints,
      livePoints,
      comparison,
      recommendation
    };
  }

  /**
   * Get graduation progress as a percentage
   * @param {Object} paperStats - Paper trading stats
   * @returns {number} Progress percentage 0-100
   */
  getProgressPercent(paperStats) {
    const readiness = this.checkReadiness(paperStats);
    return readiness.score;
  }

  /**
   * Format criterion name for display
   */
  formatCriterionName(key) {
    const names = {
      trades: 'Trade Count',
      winRate: 'Win Rate',
      profitFactor: 'Profit Factor',
      drawdown: 'Drawdown Control',
      daysActive: 'Days Trading'
    };
    return names[key] || key;
  }

  /**
   * Generate recommendation text based on results
   */
  generateRecommendation(results) {
    if (results.ready) {
      return 'All graduation criteria met! The paper trading system has demonstrated consistent performance. Consider transitioning to live trading with small position sizes.';
    }

    if (results.score >= 80) {
      return `Almost ready (${results.score}%). Focus on: ${results.weaknesses.join(', ')}.`;
    }

    if (results.score >= 50) {
      return `Making progress (${results.score}%). Key areas to improve: ${results.weaknesses.join(', ')}.`;
    }

    return `More paper trading needed (${results.score}%). Continue refining the strategy and building trade history.`;
  }

  // === CONFIG MANAGEMENT ===

  /**
   * Update graduation criteria
   * @param {Object} newCriteria - New criteria values
   */
  updateCriteria(newCriteria) {
    this.criteria = {
      ...this.criteria,
      ...newCriteria
    };
    logInfo('Graduation criteria updated');
  }

  /**
   * Get current criteria
   */
  getCriteria() {
    return { ...this.criteria };
  }

  /**
   * Get full status including criteria and weights
   */
  getStatus() {
    return {
      criteria: this.criteria,
      weights: this.weights
    };
  }
}

// Singleton instance
export const graduationMonitor = new GraduationMonitor();
export default graduationMonitor;
