/**
 * Weight Optimizer - Auto-adjusts signal weights based on trade outcomes
 * Uses historical trade data to identify which signals predict success
 * Runs every 30 minutes with the learning reporter
 */

import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import alertAggregator from '../analysis/alertAggregator.js';
import { tradeOutcomeTracker } from './tradeOutcomeTracker.js';
import db from '../database/connection.js';
import config from '../config.js';

class WeightOptimizer {
  constructor() {
    // Load settings from config
    const optimizerConfig = config.alerts?.weightOptimizer || {};

    // Weight adjustment constraints
    this.maxAdjustmentPercent = optimizerConfig.maxAdjustmentPercent || 20;
    this.minWeight = optimizerConfig.minWeight || 5;
    this.maxWeight = optimizerConfig.maxWeight || 50;
    this.minTradesForOptimization = optimizerConfig.minTradesForOptimization || 15;
    this.minOutcomesForOptimization = optimizerConfig.minOutcomesForOptimization || 20;

    // Weight history for rollback
    this.weightHistory = [];
    this.maxHistoryLength = 10;

    // Signal tracking for analysis
    this.signalPresenceInTrades = new Map(); // signalType -> { winners: count, losers: count }

    // Outcome-based learning (from outcomeTracker)
    this.outcomes = [];
    this.maxOutcomesInMemory = 200;
    this.recentAdjustments = [];
    this.maxRecentAdjustments = 20;

    // Signal statistics from outcome tracking
    this.signalStats = {};

    logInfo('🧠 Weight Optimizer initialized');
  }

  /**
   * Run optimization cycle
   * Called by learning reporter every 30 minutes
   */
  async runOptimization() {
    logInfo('🔄 Starting weight optimization cycle...');

    // Get trade history
    const trades = tradeOutcomeTracker.historicalTrades;

    if (trades.length < this.minTradesForOptimization) {
      logInfo(`⏳ Need ${this.minTradesForOptimization} trades for optimization, have ${trades.length}`);
      return null;
    }

    // Analyze signal presence in winners vs losers
    const signalAnalysis = this.analyzeSignalPresence(trades);

    // Calculate recommended adjustments
    const adjustments = this.calculateAdjustments(signalAnalysis);

    // Apply adjustments if there are any
    if (Object.keys(adjustments).length > 0) {
      const result = this.applyAdjustments(adjustments);
      return result;
    }

    logInfo('✅ No significant weight adjustments needed');
    return { adjustments: {}, message: 'No adjustments needed' };
  }

  /**
   * Analyze which signals are present in winning vs losing trades
   */
  analyzeSignalPresence(trades) {
    const winners = trades.filter(t => t.outcome === 'win' || t.outcome === 'big_win');
    const losers = trades.filter(t => t.outcome === 'loss' || t.outcome === 'big_loss');

    const signalAnalysis = {};

    // Get all signal types from current weights
    const signalTypes = Object.keys(alertAggregator.signalWeights);

    for (const signalType of signalTypes) {
      // Count presence in winners vs losers based on score components
      const winnerStats = this.countSignalPresence(winners, signalType);
      const loserStats = this.countSignalPresence(losers, signalType);

      const winnerPresenceRate = winners.length > 0 ? winnerStats.count / winners.length : 0;
      const loserPresenceRate = losers.length > 0 ? loserStats.count / losers.length : 0;

      // Calculate contribution correlation
      // Positive = signal correlates with wins, Negative = correlates with losses
      const presenceDiff = winnerPresenceRate - loserPresenceRate;

      signalAnalysis[signalType] = {
        currentWeight: alertAggregator.signalWeights[signalType],
        winnerPresenceRate,
        loserPresenceRate,
        presenceDiff,
        winnerAvgContribution: winnerStats.avgContribution,
        loserAvgContribution: loserStats.avgContribution,
        recommendation: this.getRecommendation(presenceDiff)
      };
    }

    // Also analyze score thresholds
    signalAnalysis._meta = {
      totalTrades: trades.length,
      winners: winners.length,
      losers: losers.length,
      winRate: (winners.length / trades.length) * 100,
      avgWinnerScore: this.average(winners.map(t => t.opportunityScore)),
      avgLoserScore: this.average(losers.map(t => t.opportunityScore)),
      avgWinnerMomentum: this.average(winners.map(t => t.momentumScore)),
      avgLoserMomentum: this.average(losers.map(t => t.momentumScore))
    };

    return signalAnalysis;
  }

  /**
   * Count how often a signal type appears in trades
   * Uses score breakdown to infer signal presence
   */
  countSignalPresence(trades, signalType) {
    let count = 0;
    let totalContribution = 0;

    for (const trade of trades) {
      // Check if this signal type was present
      // We can infer from score breakdown or raw signals
      let present = false;
      let contribution = 0;

      if (trade.scoreBreakdown) {
        // Check specific breakdown fields
        if (signalType === 'momentum_breakthrough' && trade.scoreBreakdown.momentum > 20) {
          present = true;
          contribution = trade.scoreBreakdown.momentum;
        }
        if (signalType === 'whale_launch' && trade.entryMarketCap > 50) {
          present = true;
          contribution = 25;
        }
        if (signalType === 'holder_acceleration' && trade.entryHolderCount > 50) {
          present = true;
          contribution = 15;
        }
      }

      // Also check if high score implies certain signals
      if (trade.opportunityScore >= 85) {
        // High scores typically have multiple signals
        if (signalType === 'price_spike' || signalType === 'volume_spike') {
          present = true;
          contribution = alertAggregator.signalWeights[signalType] * 0.8;
        }
      }

      // Buyer quality signals
      if (signalType === 'capital_rotation' && trade.rotationCount > 0) {
        present = true;
        contribution = Math.min(20, trade.rotationCount * 5);
      }

      if (present) {
        count++;
        totalContribution += contribution;
      }
    }

    return {
      count,
      avgContribution: count > 0 ? totalContribution / count : 0
    };
  }

  /**
   * Get recommendation based on presence difference
   */
  getRecommendation(presenceDiff) {
    if (presenceDiff > 0.2) return 'increase';
    if (presenceDiff < -0.2) return 'decrease';
    return 'maintain';
  }

  /**
   * Calculate actual weight adjustments
   */
  calculateAdjustments(signalAnalysis) {
    const adjustments = {};

    for (const [signalType, analysis] of Object.entries(signalAnalysis)) {
      if (signalType === '_meta') continue; // Skip metadata

      // Skip if no clear recommendation
      if (analysis.recommendation === 'maintain') continue;

      const currentWeight = analysis.currentWeight;
      let adjustment = 0;

      if (analysis.recommendation === 'increase') {
        // Increase weight proportional to win correlation
        adjustment = Math.min(
          currentWeight * (this.maxAdjustmentPercent / 100),
          currentWeight * analysis.presenceDiff * 0.5
        );
      } else if (analysis.recommendation === 'decrease') {
        // Decrease weight proportional to loss correlation
        adjustment = Math.max(
          -currentWeight * (this.maxAdjustmentPercent / 100),
          currentWeight * analysis.presenceDiff * 0.5
        );
      }

      // Only apply significant adjustments (>1 point)
      if (Math.abs(adjustment) >= 1) {
        const newWeight = Math.max(
          this.minWeight,
          Math.min(this.maxWeight, currentWeight + adjustment)
        );

        adjustments[signalType] = {
          oldWeight: currentWeight,
          newWeight: Math.round(newWeight),
          adjustment: Math.round(adjustment),
          reason: `${analysis.recommendation} (win rate diff: ${(analysis.presenceDiff * 100).toFixed(1)}%)`
        };
      }
    }

    return adjustments;
  }

  /**
   * Apply weight adjustments to alert aggregator
   */
  applyAdjustments(adjustments) {
    // Save current weights to history
    this.saveWeightHistory();

    // Apply each adjustment
    for (const [signalType, adjustment] of Object.entries(adjustments)) {
      alertAggregator.signalWeights[signalType] = adjustment.newWeight;
      logSuccess(`📊 ${signalType}: ${adjustment.oldWeight} → ${adjustment.newWeight} (${adjustment.reason})`);
    }

    // Log summary
    const summary = {
      timestamp: Date.now(),
      adjustmentsCount: Object.keys(adjustments).length,
      adjustments
    };

    logSuccess(`\n✅ Applied ${summary.adjustmentsCount} weight adjustment(s)`);

    // Save to database for persistence
    this.saveAdjustmentsToDatabase(summary);

    return summary;
  }

  /**
   * Save current weights to history for potential rollback
   */
  saveWeightHistory() {
    const snapshot = {
      timestamp: Date.now(),
      weights: { ...alertAggregator.signalWeights }
    };

    this.weightHistory.push(snapshot);

    // Keep only last N snapshots
    if (this.weightHistory.length > this.maxHistoryLength) {
      this.weightHistory.shift();
    }
  }

  /**
   * Rollback to previous weights
   */
  rollbackWeights(stepsBack = 1) {
    const index = this.weightHistory.length - stepsBack - 1;

    if (index < 0 || index >= this.weightHistory.length) {
      logWarning('⚠️ Cannot rollback: insufficient history');
      return false;
    }

    const snapshot = this.weightHistory[index];

    // Restore weights
    for (const [signalType, weight] of Object.entries(snapshot.weights)) {
      alertAggregator.signalWeights[signalType] = weight;
    }

    logSuccess(`↩️ Rolled back weights to ${new Date(snapshot.timestamp).toLocaleString()}`);
    return true;
  }

  /**
   * Get current weights summary
   */
  getWeightsSummary() {
    return {
      currentWeights: { ...alertAggregator.signalWeights },
      historyLength: this.weightHistory.length,
      lastOptimization: this.weightHistory.length > 0
        ? this.weightHistory[this.weightHistory.length - 1].timestamp
        : null
    };
  }

  /**
   * Save adjustments to database
   */
  async saveAdjustmentsToDatabase(summary) {
    try {
      await db.query(
        `INSERT INTO weight_adjustments (timestamp, adjustments, weights_after)
         VALUES ($1, $2, $3)`,
        [
          new Date(summary.timestamp),
          JSON.stringify(summary.adjustments),
          JSON.stringify(alertAggregator.signalWeights)
        ]
      );
    } catch (error) {
      // Table might not exist yet - that's OK
      logWarning(`Could not save weight adjustments to database: ${error.message}`);
    }
  }

  /**
   * Load weight history from database
   */
  async loadWeightHistoryFromDatabase() {
    try {
      const result = await db.query(
        `SELECT timestamp, weights_after FROM weight_adjustments
         ORDER BY timestamp DESC LIMIT $1`,
        [this.maxHistoryLength]
      );

      if (result.rows.length > 0) {
        // Apply most recent weights
        const latest = result.rows[0];
        const weights = JSON.parse(latest.weights_after);

        for (const [signalType, weight] of Object.entries(weights)) {
          if (alertAggregator.signalWeights.hasOwnProperty(signalType)) {
            alertAggregator.signalWeights[signalType] = weight;
          }
        }

        logSuccess(`📊 Loaded optimized weights from ${new Date(latest.timestamp).toLocaleString()}`);
      }
    } catch (error) {
      // Table might not exist yet - use defaults
      logInfo('Using default signal weights (no history found)');
    }
  }

  /**
   * Generate optimization report
   */
  generateReport() {
    const trades = tradeOutcomeTracker.historicalTrades;
    const analysis = trades.length >= this.minTradesForOptimization
      ? this.analyzeSignalPresence(trades)
      : null;

    const report = {
      status: trades.length >= this.minTradesForOptimization ? 'ready' : 'gathering_data',
      tradesAnalyzed: trades.length,
      minTradesRequired: this.minTradesForOptimization,
      currentWeights: this.getWeightsSummary(),
      signalAnalysis: analysis,
      recommendations: analysis
        ? Object.entries(analysis)
            .filter(([k, v]) => k !== '_meta' && v.recommendation !== 'maintain')
            .map(([k, v]) => ({
              signal: k,
              action: v.recommendation,
              currentWeight: v.currentWeight,
              winPresence: (v.winnerPresenceRate * 100).toFixed(1) + '%',
              lossPresence: (v.loserPresenceRate * 100).toFixed(1) + '%'
            }))
        : []
    };

    return report;
  }

  // Helper
  average(arr) {
    const valid = arr.filter(x => x !== null && x !== undefined && !isNaN(x));
    if (valid.length === 0) return 0;
    return valid.reduce((sum, val) => sum + val, 0) / valid.length;
  }

  // ============================================
  // OUTCOME-BASED LEARNING METHODS
  // (Integrated with OutcomeTracker)
  // ============================================

  /**
   * Process a completed outcome from outcomeTracker
   * Called when an alert's tracking period completes (after 240min)
   * @param {Object} record - Completed tracking record from outcomeTracker
   */
  async processCompletedOutcome(record) {
    if (!record || !record.signals || record.signals.length === 0) {
      return;
    }

    // Add to analysis queue
    this.outcomes.push(record);

    // Keep memory usage bounded
    if (this.outcomes.length > this.maxOutcomesInMemory) {
      this.outcomes.shift();
    }

    // Phase 2: Log with outcome class
    const outcomeClass = record.outcomeClass || (record.wasWinner ? 'winner' : (record.wasRug ? 'rug' : 'loser'));
    logInfo(`🧠 Processing outcome: ${record.tokenName} → ${outcomeClass.toUpperCase()}`);

    // Update signal statistics incrementally using Phase 2 data
    this.updateSignalStatsPhase2(record);

    // Run optimization if we have enough data
    if (this.outcomes.length >= this.minOutcomesForOptimization) {
      await this.runOutcomeOptimization();
    }
  }

  /**
   * Update signal statistics from a single outcome (legacy)
   */
  updateSignalStats(record) {
    for (const signal of record.signals) {
      if (!this.signalStats[signal]) {
        this.signalStats[signal] = {
          wins: 0,
          losses: 0,
          rugs: 0,
          total: 0,
          avgMaxGain: 0,
          avgMaxLoss: 0,
          totalGain: 0,
          totalLoss: 0
        };
      }

      const stats = this.signalStats[signal];
      stats.total++;

      if (record.wasWinner) {
        stats.wins++;
      } else if (record.wasRug) {
        stats.rugs++;
      } else {
        stats.losses++;
      }

      // Track average gains/losses
      if (record.maxGain !== null) {
        stats.totalGain += record.maxGain;
        stats.avgMaxGain = stats.totalGain / stats.total;
      }
      if (record.maxLoss !== null) {
        stats.totalLoss += record.maxLoss;
        stats.avgMaxLoss = stats.totalLoss / stats.total;
      }
    }
  }

  /**
   * Phase 2: Update signal statistics using direct signal contributions
   * Uses signalContributions from alert card instead of inferring presence
   */
  updateSignalStatsPhase2(record) {
    // Use signalContributions if available (Phase 2), fall back to signals array
    const contributions = record.signalContributions || {};
    const hasContributions = Object.keys(contributions).length > 0;

    const signalsToProcess = hasContributions
      ? Object.keys(contributions)
      : record.signals || [];

    for (const signal of signalsToProcess) {
      if (!this.signalStats[signal]) {
        this.signalStats[signal] = {
          total: 0,
          elite: 0,
          winners: 0,
          quickProfits: 0,
          positive: 0,
          losers: 0,
          rugs: 0,
          totalContribution: 0,
          avgContribution: 0,
          avgMaxGain: 0,
          totalGain: 0,
          // Legacy compatibility
          wins: 0,
          losses: 0
        };
      }

      const stats = this.signalStats[signal];
      stats.total++;

      // Track contribution if available
      if (hasContributions && contributions[signal]) {
        stats.totalContribution += contributions[signal].contribution || 0;
        stats.avgContribution = stats.totalContribution / stats.total;
      }

      // Count by Phase 2 outcome class
      const outcomeClass = record.outcomeClass || (record.wasWinner ? 'winner' : (record.wasRug ? 'rug' : 'loser'));

      switch (outcomeClass) {
        case 'elite':
          stats.elite++;
          stats.winners++;
          stats.wins++; // Legacy
          break;
        case 'winner':
          stats.winners++;
          stats.wins++; // Legacy
          break;
        case 'quick_profit':
          stats.quickProfits++;
          stats.wins++; // Legacy (count as win)
          break;
        case 'positive':
          stats.positive++;
          break;
        case 'rug':
          stats.rugs++;
          break;
        default:
          stats.losers++;
          stats.losses++; // Legacy
      }

      // Track average gains
      if (record.maxGain !== null && record.maxGain !== undefined) {
        stats.totalGain += record.maxGain;
        stats.avgMaxGain = stats.totalGain / stats.total;
      }
    }
  }

  /**
   * Phase 2: Analyze signal correlation directly from signalContributions
   * Replaces inference-based countSignalPresence method
   */
  analyzeSignalCorrelation(outcomes) {
    const signalStats = {};

    for (const outcome of outcomes) {
      // Use ACTUAL signal contributions, not inferred
      const contributions = outcome.signalContributions || {};
      const signalsPresent = Object.keys(contributions).length > 0
        ? Object.keys(contributions)
        : outcome.signals || [];

      for (const signalType of signalsPresent) {
        if (!signalStats[signalType]) {
          signalStats[signalType] = {
            total: 0,
            elite: 0,
            winners: 0,
            quickProfits: 0,
            positive: 0,
            losers: 0,
            rugs: 0,
            totalContribution: 0,
            avgContribution: 0
          };
        }

        const stats = signalStats[signalType];
        stats.total++;

        // Track contribution if available
        if (contributions[signalType]) {
          stats.totalContribution += contributions[signalType].contribution || 0;
        }

        // Count by outcome class
        const outcomeClass = outcome.outcomeClass || (outcome.wasWinner ? 'winner' : (outcome.wasRug ? 'rug' : 'loser'));

        switch (outcomeClass) {
          case 'elite': stats.elite++; stats.winners++; break;
          case 'winner': stats.winners++; break;
          case 'quick_profit': stats.quickProfits++; break;
          case 'positive': stats.positive++; break;
          case 'rug': stats.rugs++; break;
          default: stats.losers++;
        }
      }
    }

    // Calculate averages and win rates
    for (const [signal, stats] of Object.entries(signalStats)) {
      stats.avgContribution = stats.total > 0 ? stats.totalContribution / stats.total : 0;
      stats.winRate = stats.total > 0 ? (stats.winners + stats.quickProfits) / stats.total : 0;
      stats.eliteRate = stats.total > 0 ? stats.elite / stats.total : 0;
      stats.rugRate = stats.total > 0 ? stats.rugs / stats.total : 0;

      // Quality score: weights win rate, penalizes rugs, rewards elite
      stats.qualityScore = (stats.winRate * 100) + (stats.eliteRate * 20) - (stats.rugRate * 50);
    }

    return signalStats;
  }

  /**
   * Run weight optimization based on outcome data
   * Phase 2: Uses direct signal correlation instead of inference
   */
  async runOutcomeOptimization() {
    logInfo('🧠 Running Phase 2 outcome-based weight optimization...');

    // Phase 2: Use direct signal correlation analysis
    const signalStats = this.analyzeSignalCorrelation(this.outcomes);

    // Count outcome classes
    const eliteCount = this.outcomes.filter(o => o.outcomeClass === 'elite').length;
    const winnerCount = this.outcomes.filter(o => o.outcomeClass === 'winner').length;
    const quickProfitCount = this.outcomes.filter(o => o.outcomeClass === 'quick_profit').length;
    const rugCount = this.outcomes.filter(o => o.outcomeClass === 'rug' || o.wasRug).length;
    const loserCount = this.outcomes.length - eliteCount - winnerCount - quickProfitCount - rugCount;

    logInfo(`   📊 Outcomes: ${eliteCount} elite, ${winnerCount} winners, ${quickProfitCount} quick profits, ${loserCount} losers, ${rugCount} rugs`);

    // Calculate and apply adjustments
    const adjustments = [];

    for (const [signal, stats] of Object.entries(signalStats)) {
      // Need at least 5 occurrences for statistical significance
      if (stats.total < 5) continue;

      // Current weight
      const currentWeight = alertAggregator.signalWeights[signal];
      if (currentWeight === undefined) continue;

      // Phase 2: Calculate adjustment based on quality score
      let adjustment = 0;
      let reason = '';

      // Elite rate bonus (signals that find 100%+ winners)
      if (stats.eliteRate > 0.15) {
        adjustment += currentWeight * 0.25; // +25% for elite-finding signals
        reason = `elite finder (${(stats.eliteRate * 100).toFixed(0)}% elite)`;
      }
      // High win rate bonus
      else if (stats.winRate > 0.4) {
        adjustment = currentWeight * 0.2; // +20%
        reason = `high win rate (${(stats.winRate * 100).toFixed(0)}%)`;
      }
      // Low win rate penalty
      else if (stats.winRate < 0.2) {
        adjustment = currentWeight * -0.2; // -20%
        reason = `low win rate (${(stats.winRate * 100).toFixed(0)}%)`;
      }

      // Heavy penalty for high rug correlation
      if (stats.rugRate > 0.3) {
        adjustment -= currentWeight * 0.3; // Additional -30%
        reason = `high rug rate (${(stats.rugRate * 100).toFixed(0)}%)`;
      }

      // Apply bounds
      const newWeight = Math.max(
        this.minWeight,
        Math.min(this.maxWeight, currentWeight + adjustment)
      );

      // Only apply significant adjustments (>1 point)
      if (Math.abs(newWeight - currentWeight) >= 1) {
        alertAggregator.signalWeights[signal] = Math.round(newWeight);

        const adjustmentRecord = {
          signal,
          oldWeight: currentWeight,
          newWeight: Math.round(newWeight),
          winRate: (stats.winRate * 100).toFixed(0),
          eliteRate: (stats.eliteRate * 100).toFixed(0),
          rugRate: (stats.rugRate * 100).toFixed(0),
          qualityScore: stats.qualityScore.toFixed(1),
          avgContribution: stats.avgContribution.toFixed(1),
          sampleSize: stats.total,
          reason,
          timestamp: Date.now()
        };

        adjustments.push(adjustmentRecord);

        logSuccess(`📊 ${signal}: ${currentWeight} → ${Math.round(newWeight)} (${reason}, n=${stats.total})`);
      }
    }

    // Save adjustments to history
    if (adjustments.length > 0) {
      this.recentAdjustments.push(...adjustments);
      if (this.recentAdjustments.length > this.maxRecentAdjustments) {
        this.recentAdjustments = this.recentAdjustments.slice(-this.maxRecentAdjustments);
      }

      // Save to database
      await this.saveOutcomeAdjustments(adjustments);

      logSuccess(`\n✅ Applied ${adjustments.length} weight adjustment(s) based on ${this.outcomes.length} outcomes`);
    } else {
      logInfo('✅ No significant weight adjustments needed');
    }

    return adjustments;
  }

  /**
   * Save outcome-based adjustments to database
   */
  async saveOutcomeAdjustments(adjustments) {
    try {
      await db.query(
        `INSERT INTO weight_adjustments (timestamp, adjustments, weights_after, source)
         VALUES ($1, $2, $3, $4)`,
        [
          new Date(),
          JSON.stringify(adjustments),
          JSON.stringify(alertAggregator.signalWeights),
          'outcome_tracker'
        ]
      );
    } catch (error) {
      // Table might not have source column yet - try without it
      try {
        await db.query(
          `INSERT INTO weight_adjustments (timestamp, adjustments, weights_after)
           VALUES ($1, $2, $3)`,
          [
            new Date(),
            JSON.stringify(adjustments),
            JSON.stringify(alertAggregator.signalWeights)
          ]
        );
      } catch (e) {
        logWarning(`Could not save outcome adjustments: ${e.message}`);
      }
    }
  }

  /**
   * Load historical outcomes from database
   */
  async loadOutcomesFromDatabase(limit = 100) {
    try {
      const result = await db.query(
        `SELECT * FROM alert_outcomes WHERE completed = 1 ORDER BY alerted_at DESC LIMIT $1`,
        [limit]
      );

      if (result.rows.length > 0) {
        this.outcomes = result.rows.map(row => ({
          alertId: row.id,
          mintAddress: row.mint_address,
          tokenName: row.token_name,
          signals: JSON.parse(row.signals || '[]'),
          maxGain: parseFloat(row.max_gain) || 0,
          maxLoss: parseFloat(row.max_loss) || 0,
          wasWinner: row.was_winner === 1,
          wasRug: row.was_rug === 1
        }));

        // Rebuild signal stats from loaded outcomes
        this.signalStats = {};
        for (const outcome of this.outcomes) {
          this.updateSignalStats(outcome);
        }

        logSuccess(`🧠 Loaded ${this.outcomes.length} historical outcomes for learning`);
      }
    } catch (error) {
      logWarning(`Could not load outcomes from database: ${error.message}`);
    }
  }

  /**
   * Get outcome-based learning statistics
   */
  getOutcomeLearningStats() {
    const totalOutcomes = this.outcomes.length;
    const winners = this.outcomes.filter(o => o.wasWinner).length;
    const rugs = this.outcomes.filter(o => o.wasRug).length;
    const losers = totalOutcomes - winners - rugs;

    // Find best and worst performing signals
    const signalPerformance = Object.entries(this.signalStats)
      .filter(([_, stats]) => stats.total >= 5)
      .map(([signal, stats]) => ({
        signal,
        winRate: ((stats.wins / stats.total) * 100).toFixed(1),
        rugRate: ((stats.rugs / stats.total) * 100).toFixed(1),
        total: stats.total,
        avgGain: stats.avgMaxGain?.toFixed(1) || '0.0'
      }))
      .sort((a, b) => parseFloat(b.winRate) - parseFloat(a.winRate));

    return {
      totalTracked: totalOutcomes,
      winners,
      losers,
      rugs,
      winRate: totalOutcomes > 0 ? ((winners / totalOutcomes) * 100).toFixed(1) : '0.0',
      rugRate: totalOutcomes > 0 ? ((rugs / totalOutcomes) * 100).toFixed(1) : '0.0',
      topSignals: signalPerformance.slice(0, 5),
      worstSignals: signalPerformance.slice(-5).reverse(),
      recentAdjustments: this.recentAdjustments.slice(-10),
      signalStats: this.signalStats
    };
  }

  /**
   * Generate a comprehensive learning report
   */
  generateOutcomeReport() {
    const stats = this.getOutcomeLearningStats();

    logSuccess('\n🧠 === OUTCOME LEARNING REPORT ===');
    logInfo(`   Total Tracked: ${stats.totalTracked}`);
    logInfo(`   Win Rate: ${stats.winRate}% (${stats.winners} winners)`);
    logInfo(`   Rug Rate: ${stats.rugRate}% (${stats.rugs} rugs)`);
    logInfo('');

    if (stats.topSignals.length > 0) {
      logInfo('🏆 Top Performing Signals:');
      for (const sig of stats.topSignals) {
        logInfo(`   ${sig.signal}: ${sig.winRate}% win rate (n=${sig.total})`);
      }
      logInfo('');
    }

    if (stats.worstSignals.length > 0) {
      logInfo('⚠️ Worst Performing Signals:');
      for (const sig of stats.worstSignals) {
        logInfo(`   ${sig.signal}: ${sig.winRate}% win rate, ${sig.rugRate}% rug (n=${sig.total})`);
      }
      logInfo('');
    }

    if (stats.recentAdjustments.length > 0) {
      logInfo('📊 Recent Weight Adjustments:');
      for (const adj of stats.recentAdjustments.slice(-5)) {
        logInfo(`   ${adj.signal}: ${adj.oldWeight} → ${adj.newWeight} (${adj.reason})`);
      }
    }

    logSuccess('================================\n');

    return stats;
  }
}

// Export singleton
export const weightOptimizer = new WeightOptimizer();
export default weightOptimizer;
