/**
 * Bayesian Signal Engine
 * Phase 4: Probabilistic signal combination using Bayesian inference
 *
 * Features:
 * - Proper Bayesian probability combination (not simple averaging)
 * - Dynamic prior updates based on outcome learning
 * - Market regime detection (bull/bear/neutral/volatile)
 * - Signal correlation handling
 * - Confidence intervals for composite scores
 */

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import fs from 'fs';
import path from 'path';

class BayesianSignalEngine {
  constructor() {
    // Signal priors: P(success | signal present)
    // These are updated from outcome learning
    this.signalPriors = {
      // Meta trend signals
      meta_critical: 0.65,
      meta_hot: 0.55,
      meta_emerging: 0.45,

      // Position signals
      position_early: 0.60,      // First 3 in trend
      position_middle: 0.50,
      position_late: 0.35,

      // Buyer quality signals
      buyers_excellent: 0.70,
      buyers_good: 0.55,
      buyers_mixed: 0.40,
      buyers_poor: 0.25,

      // Momentum signals
      momentum_strong: 0.60,
      momentum_moderate: 0.50,
      momentum_weak: 0.35,

      // Volume signals
      volume_spike: 0.55,
      volume_sustained: 0.60,
      volume_declining: 0.35,

      // Holder signals
      holders_growing: 0.55,
      holders_stable: 0.45,
      holders_declining: 0.30,

      // Bot detection
      low_bot_activity: 0.60,
      high_bot_activity: 0.30,

      // Price action
      price_breakout: 0.55,
      price_consolidating: 0.50,
      price_dumping: 0.20
    };

    // Base rate P(success) - overall market success rate
    this.baseRate = 0.35; // Only ~35% of meme coins succeed

    // Signal correlations (reduce weight for correlated signals)
    this.correlations = {
      'meta_critical,position_early': 0.6,
      'buyers_excellent,low_bot_activity': 0.7,
      'momentum_strong,volume_spike': 0.65,
      'holders_growing,momentum_strong': 0.5
    };

    // Market regime detection
    this.marketRegime = 'NEUTRAL';
    this.regimeHistory = [];
    this.regimeMultipliers = {
      BULL: { success: 1.15, risk: 0.85 },
      BEAR: { success: 0.75, risk: 1.25 },
      NEUTRAL: { success: 1.0, risk: 1.0 },
      VOLATILE: { success: 0.90, risk: 1.40 }
    };

    // Recent signal performance tracking
    this.recentOutcomes = [];
    this.MAX_RECENT_OUTCOMES = 200;

    // Persistence
    this.dataDir = path.join(process.cwd(), 'data');
    this.priorsPath = path.join(this.dataDir, 'bayesian_priors.json');

    this.loadPriors();
  }

  /**
   * Calculate composite probability using Bayesian combination
   * @param {object} signals - Active signals for this token
   * @returns {object} Composite score with confidence
   */
  calculateBayesianScore(signals) {
    const activeSignals = this.extractActiveSignals(signals);

    if (activeSignals.length === 0) {
      return {
        probability: this.baseRate,
        confidence: 0.3,
        grade: 'D',
        signals: [],
        reasoning: 'No active signals detected'
      };
    }

    // Start with base rate as prior
    let logOdds = this.toLogOdds(this.baseRate);

    const contributingSignals = [];

    // Apply each signal using log-odds (proper Bayesian combination)
    for (const signal of activeSignals) {
      const prior = this.signalPriors[signal.id] || 0.5;

      // Calculate likelihood ratio
      // LR = P(signal | success) / P(signal | failure)
      // Approximated from our win rate data
      const likelihoodRatio = prior / (1 - prior);

      // Apply correlation discount for correlated signals
      const discount = this.getCorrelationDiscount(signal.id, contributingSignals);

      // Update log odds
      const adjustedLR = Math.pow(likelihoodRatio, discount);
      logOdds += Math.log(adjustedLR);

      contributingSignals.push({
        id: signal.id,
        prior: prior,
        weight: signal.weight || 1.0,
        contribution: Math.log(adjustedLR),
        discount
      });
    }

    // Convert back to probability
    let probability = this.fromLogOdds(logOdds);

    // Apply market regime adjustment
    probability = this.applyRegimeAdjustment(probability);

    // Calculate confidence based on signal count and agreement
    const confidence = this.calculateConfidence(contributingSignals, probability);

    // Calculate confidence interval
    const interval = this.calculateConfidenceInterval(probability, confidence, activeSignals.length);

    // Grade based on probability and confidence
    const grade = this.calculateGrade(probability, confidence);

    return {
      probability,
      probabilityPercent: (probability * 100).toFixed(1),
      confidence,
      confidencePercent: (confidence * 100).toFixed(0),
      grade,
      interval,
      signalCount: activeSignals.length,
      signals: contributingSignals,
      marketRegime: this.marketRegime,
      baseRate: this.baseRate,
      reasoning: this.generateReasoning(contributingSignals, probability, confidence)
    };
  }

  /**
   * Extract active signals from token data
   */
  extractActiveSignals(signals) {
    const active = [];

    // Meta trend status
    if (signals.metaStatus === 'CRITICAL') {
      active.push({ id: 'meta_critical', weight: 1.2 });
    } else if (signals.metaStatus === 'HOT') {
      active.push({ id: 'meta_hot', weight: 1.0 });
    } else if (signals.metaStatus === 'EMERGING') {
      active.push({ id: 'meta_emerging', weight: 0.8 });
    }

    // Position in trend
    if (signals.positionInTrend !== undefined) {
      if (signals.positionInTrend <= 3) {
        active.push({ id: 'position_early', weight: 1.1 });
      } else if (signals.positionInTrend <= 8) {
        active.push({ id: 'position_middle', weight: 1.0 });
      } else {
        active.push({ id: 'position_late', weight: 0.9 });
      }
    }

    // Buyer quality
    if (signals.buyerQuality === 'Excellent') {
      active.push({ id: 'buyers_excellent', weight: 1.2 });
    } else if (signals.buyerQuality === 'Good') {
      active.push({ id: 'buyers_good', weight: 1.0 });
    } else if (signals.buyerQuality === 'Mixed') {
      active.push({ id: 'buyers_mixed', weight: 0.8 });
    } else if (signals.buyerQuality === 'Poor') {
      active.push({ id: 'buyers_poor', weight: 0.6 });
    }

    // Momentum
    if (signals.momentum !== undefined) {
      if (signals.momentum > 0.5) {
        active.push({ id: 'momentum_strong', weight: 1.1 });
      } else if (signals.momentum > 0) {
        active.push({ id: 'momentum_moderate', weight: 1.0 });
      } else {
        active.push({ id: 'momentum_weak', weight: 0.8 });
      }
    }

    // Volume
    if (signals.volumeSpike) {
      active.push({ id: 'volume_spike', weight: 1.0 });
    }
    if (signals.volumeSustained) {
      active.push({ id: 'volume_sustained', weight: 1.1 });
    }
    if (signals.volumeDeclining) {
      active.push({ id: 'volume_declining', weight: 0.7 });
    }

    // Holder growth
    if (signals.holderGrowth !== undefined) {
      if (signals.holderGrowth > 5) {
        active.push({ id: 'holders_growing', weight: 1.0 });
      } else if (signals.holderGrowth >= 0) {
        active.push({ id: 'holders_stable', weight: 0.9 });
      } else {
        active.push({ id: 'holders_declining', weight: 0.7 });
      }
    }

    // Bot activity
    if (signals.botPercentage !== undefined) {
      if (signals.botPercentage < 20) {
        active.push({ id: 'low_bot_activity', weight: 1.1 });
      } else if (signals.botPercentage > 50) {
        active.push({ id: 'high_bot_activity', weight: 0.6 });
      }
    }

    // Price action
    if (signals.priceBreakout) {
      active.push({ id: 'price_breakout', weight: 1.0 });
    }
    if (signals.priceDumping) {
      active.push({ id: 'price_dumping', weight: 0.5 });
    }

    return active;
  }

  /**
   * Get correlation discount for a signal
   */
  getCorrelationDiscount(signalId, existingSignals) {
    let maxCorrelation = 0;

    for (const existing of existingSignals) {
      const key1 = `${signalId},${existing.id}`;
      const key2 = `${existing.id},${signalId}`;
      const correlation = this.correlations[key1] || this.correlations[key2] || 0;
      maxCorrelation = Math.max(maxCorrelation, correlation);
    }

    // Reduce contribution based on correlation
    // 0.7 correlation → 0.65 weight (35% discount)
    return 1 - (maxCorrelation * 0.5);
  }

  /**
   * Apply market regime adjustment
   */
  applyRegimeAdjustment(probability) {
    const multiplier = this.regimeMultipliers[this.marketRegime].success;
    // Apply multiplier but cap at reasonable bounds
    return Math.max(0.05, Math.min(0.95, probability * multiplier));
  }

  /**
   * Calculate confidence based on signal agreement
   */
  calculateConfidence(signals, probability) {
    if (signals.length === 0) return 0.3;

    // More signals = more confidence
    const countFactor = Math.min(1, signals.length / 6);

    // Higher agreement = more confidence
    const avgContribution = signals.reduce((sum, s) => sum + s.contribution, 0) / signals.length;
    const agreementFactor = Math.min(1, Math.abs(avgContribution) / 1.5);

    // Extreme probabilities have lower confidence (more uncertain)
    const extremityPenalty = 1 - Math.abs(probability - 0.5) * 0.4;

    return (countFactor * 0.4 + agreementFactor * 0.4 + extremityPenalty * 0.2);
  }

  /**
   * Calculate confidence interval
   */
  calculateConfidenceInterval(probability, confidence, sampleSize) {
    // Wilson score interval approximation
    const z = 1.96; // 95% CI
    const n = Math.max(10, sampleSize * 10); // Pseudo sample size
    const p = probability;

    const denominator = 1 + z * z / n;
    const center = p + z * z / (2 * n);
    const spread = z * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n);

    const lower = Math.max(0, (center - spread) / denominator);
    const upper = Math.min(1, (center + spread) / denominator);

    return {
      lower: (lower * 100).toFixed(1),
      upper: (upper * 100).toFixed(1)
    };
  }

  /**
   * Calculate grade from probability and confidence
   */
  calculateGrade(probability, confidence) {
    const score = probability * 0.7 + confidence * 0.3;

    if (score >= 0.75) return 'A+';
    if (score >= 0.65) return 'A';
    if (score >= 0.55) return 'B+';
    if (score >= 0.45) return 'B';
    if (score >= 0.35) return 'C';
    if (score >= 0.25) return 'D';
    return 'F';
  }

  /**
   * Generate human-readable reasoning
   */
  generateReasoning(signals, probability, confidence) {
    const parts = [];

    // Sort by contribution (absolute value)
    const sorted = [...signals].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));

    // Top positive signals
    const positive = sorted.filter(s => s.contribution > 0).slice(0, 3);
    if (positive.length > 0) {
      const names = positive.map(s => s.id.replace(/_/g, ' ')).join(', ');
      parts.push(`Positive: ${names}`);
    }

    // Top negative signals
    const negative = sorted.filter(s => s.contribution < 0).slice(0, 2);
    if (negative.length > 0) {
      const names = negative.map(s => s.id.replace(/_/g, ' ')).join(', ');
      parts.push(`Concerns: ${names}`);
    }

    // Market regime note
    if (this.marketRegime !== 'NEUTRAL') {
      parts.push(`Market: ${this.marketRegime.toLowerCase()}`);
    }

    return parts.join(' | ') || 'Insufficient signal data';
  }

  // ===========================================
  // MARKET REGIME DETECTION
  // ===========================================

  /**
   * Update market regime based on recent market data
   */
  updateMarketRegime(marketData) {
    const {
      overallTrendVelocity = 0,
      activeMetaCount = 0,
      recentWinRate = 0.35,
      volatilityIndex = 0.5
    } = marketData;

    let newRegime = 'NEUTRAL';

    // High volatility overrides other signals
    if (volatilityIndex > 0.8) {
      newRegime = 'VOLATILE';
    }
    // Bull market indicators
    else if (overallTrendVelocity > 0.3 && activeMetaCount >= 3 && recentWinRate > 0.45) {
      newRegime = 'BULL';
    }
    // Bear market indicators
    else if (overallTrendVelocity < -0.2 || recentWinRate < 0.25) {
      newRegime = 'BEAR';
    }

    // Only change regime if it's different and we have enough data
    if (newRegime !== this.marketRegime) {
      this.regimeHistory.push({
        from: this.marketRegime,
        to: newRegime,
        timestamp: Date.now(),
        indicators: marketData
      });

      logInfo(`Market regime changed: ${this.marketRegime} → ${newRegime}`);
      this.marketRegime = newRegime;
    }

    return this.marketRegime;
  }

  /**
   * Get regime-adjusted base rate
   */
  getAdjustedBaseRate() {
    const multiplier = this.regimeMultipliers[this.marketRegime].success;
    return this.baseRate * multiplier;
  }

  // ===========================================
  // LEARNING & PRIOR UPDATES
  // ===========================================

  /**
   * Record outcome for learning
   */
  recordOutcome(signals, wasSuccessful, gainPercent = 0) {
    const activeSignals = this.extractActiveSignals(signals);

    const outcome = {
      signals: activeSignals.map(s => s.id),
      wasSuccessful,
      gainPercent,
      marketRegime: this.marketRegime,
      timestamp: Date.now()
    };

    this.recentOutcomes.push(outcome);
    if (this.recentOutcomes.length > this.MAX_RECENT_OUTCOMES) {
      this.recentOutcomes.shift();
    }

    // Update priors if we have enough data
    if (this.recentOutcomes.length >= 50) {
      this.updatePriors();
    }
  }

  /**
   * Update signal priors based on recent outcomes
   */
  updatePriors() {
    const signalStats = new Map();

    // Count successes and totals for each signal
    for (const outcome of this.recentOutcomes) {
      for (const signalId of outcome.signals) {
        if (!signalStats.has(signalId)) {
          signalStats.set(signalId, { successes: 0, total: 0 });
        }
        const stats = signalStats.get(signalId);
        stats.total++;
        if (outcome.wasSuccessful) {
          stats.successes++;
        }
      }
    }

    // Update priors with smoothing
    for (const [signalId, stats] of signalStats) {
      if (stats.total >= 10) { // Only update with enough samples
        const observedRate = stats.successes / stats.total;
        const currentPrior = this.signalPriors[signalId] || 0.5;

        // Bayesian update with smoothing (don't swing too fast)
        // New prior = 70% old + 30% observed
        const newPrior = currentPrior * 0.7 + observedRate * 0.3;

        // Clamp to reasonable range
        this.signalPriors[signalId] = Math.max(0.1, Math.min(0.9, newPrior));
      }
    }

    // Update base rate
    const totalOutcomes = this.recentOutcomes.length;
    const totalSuccesses = this.recentOutcomes.filter(o => o.wasSuccessful).length;
    if (totalOutcomes >= 30) {
      const observedBaseRate = totalSuccesses / totalOutcomes;
      this.baseRate = this.baseRate * 0.7 + observedBaseRate * 0.3;
      this.baseRate = Math.max(0.15, Math.min(0.6, this.baseRate));
    }

    logInfo(`Bayesian priors updated from ${totalOutcomes} outcomes`);
    this.savePriors();
  }

  // ===========================================
  // UTILITY METHODS
  // ===========================================

  /**
   * Convert probability to log odds
   */
  toLogOdds(p) {
    return Math.log(p / (1 - p));
  }

  /**
   * Convert log odds to probability
   */
  fromLogOdds(logOdds) {
    return 1 / (1 + Math.exp(-logOdds));
  }

  /**
   * Get stats for debugging/display
   */
  getStats() {
    return {
      baseRate: this.baseRate,
      marketRegime: this.marketRegime,
      recentOutcomes: this.recentOutcomes.length,
      signalCount: Object.keys(this.signalPriors).length,
      regimeHistory: this.regimeHistory.slice(-5),
      topPriors: Object.entries(this.signalPriors)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([signal, prior]) => ({ signal, prior: (prior * 100).toFixed(1) }))
    };
  }

  // ===========================================
  // PERSISTENCE
  // ===========================================

  /**
   * Save priors to file
   */
  savePriors() {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }

      const data = {
        signalPriors: this.signalPriors,
        baseRate: this.baseRate,
        recentOutcomes: this.recentOutcomes.slice(-100),
        savedAt: Date.now()
      };

      fs.writeFileSync(this.priorsPath, JSON.stringify(data, null, 2));
    } catch (error) {
      logWarning(`Failed to save Bayesian priors: ${error.message}`);
    }
  }

  /**
   * Load priors from file
   */
  loadPriors() {
    try {
      if (fs.existsSync(this.priorsPath)) {
        const data = JSON.parse(fs.readFileSync(this.priorsPath, 'utf8'));

        if (data.signalPriors) {
          Object.assign(this.signalPriors, data.signalPriors);
        }
        if (data.baseRate) {
          this.baseRate = data.baseRate;
        }
        if (data.recentOutcomes) {
          this.recentOutcomes = data.recentOutcomes;
        }

        logSuccess('Bayesian priors loaded from file');
      }
    } catch (error) {
      logWarning(`Failed to load Bayesian priors: ${error.message}`);
    }
  }
}

// Singleton instance
export const bayesianEngine = new BayesianSignalEngine();
export default bayesianEngine;
