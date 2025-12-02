/**
 * Outcome Tracker - Monitors alerted tokens and records what happened
 * Tracks price/holder changes at intervals: 5, 15, 60, 240 minutes
 * Feeds data to weightOptimizer for signal weight adjustments
 */

import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import { fetchBondingCurveData } from '../analysis/marketDataFetcher.js';
import { heliusClient } from '../utils/apiClients.js';
import { getSolPrice } from '../utils/freeApiClients.js';
import db from '../database/connection.js';
import crypto from 'crypto';
import { creatorTracker } from './creatorTracker.js';

class OutcomeTracker {
  constructor() {
    // Tracked alerts: mintAddress -> trackingRecord
    this.trackedAlerts = new Map();

    // Check intervals in minutes
    this.checkIntervals = [5, 15, 60, 240];

    // Scheduled checks: Map of timeoutId -> { mintAddress, intervalMinutes }
    this.scheduledChecks = new Map();

    // Background check interval
    this.backgroundInterval = null;

    // Completed outcomes for analysis (in-memory cache)
    this.completedOutcomes = [];
    this.maxCompletedCache = 100;

    // SOL price cache
    this.solPriceUSD = 0;
    this.solPriceLastFetch = 0;

    logInfo('📊 Outcome Tracker initialized');
  }

  /**
   * Generate unique alert ID
   */
  generateId() {
    return crypto.randomBytes(8).toString('hex');
  }

  /**
   * Get current SOL price (cached)
   */
  async getSolPriceUSD() {
    const now = Date.now();
    if (this.solPriceUSD > 0 && now - this.solPriceLastFetch < 60000) {
      return this.solPriceUSD;
    }

    try {
      const price = await getSolPrice();
      if (price && price > 0) {
        this.solPriceUSD = price;
        this.solPriceLastFetch = now;
        return price;
      }
    } catch (error) {
      logWarning(`Failed to fetch SOL price: ${error.message}`);
    }

    return this.solPriceUSD > 0 ? this.solPriceUSD : 200;
  }

  /**
   * Called when an alert is fired - start tracking the token
   * @param {Object} alertCard - The alert card from alertAggregator
   */
  async trackAlert(alertCard) {
    if (!alertCard || !alertCard.mintAddress) {
      logWarning('OutcomeTracker: Invalid alert card');
      return null;
    }

    const mintAddress = alertCard.mintAddress;

    // Don't track duplicates
    if (this.trackedAlerts.has(mintAddress)) {
      logInfo(`📊 Already tracking ${alertCard.tokenName || mintAddress.substring(0, 8)}`);
      return this.trackedAlerts.get(mintAddress);
    }

    // Build active signals list from alert card
    const activeSignals = (alertCard.signals || []).map(s => ({
      type: s.type,
      severity: s.severity,
      timestamp: s.timestamp
    }));

    const trackingRecord = {
      alertId: this.generateId(),
      mintAddress: mintAddress,
      tokenName: alertCard.tokenName || 'Unknown',
      tokenSymbol: alertCard.tokenSymbol || '???',
      alertedAt: Date.now(),

      // Snapshot at alert time
      initial: {
        price: alertCard.priceUSD || 0,
        priceSOL: alertCard.priceSOL || 0,
        mcap: alertCard.marketCapSOL || 0,
        holders: alertCard.holderCount || 0,
        compositeScore: alertCard.compositeScore || 0
      },

      // Signals present at alert time
      signals: activeSignals.map(s => s.type),
      signalDetails: activeSignals,
      signalAction: alertCard.tradingIntelligence?.signal?.action || null,
      rugRisk: alertCard.tradingIntelligence?.rugRisk?.level || null,
      volumePattern: alertCard.tradingIntelligence?.volumePattern?.type || null,

      // Phase 2: Signal contributions for learning
      signalContributions: alertCard.signalContributions || {},

      // Meta trend info
      metaTrend: alertCard.metaTrend || null,
      trendStatus: alertCard.trendStatus || null,

      // Phase 2: Creator address for reputation tracking
      creatorAddress: alertCard.creator || alertCard.creatorAddress || null,

      // Outcomes will be filled in at each interval
      outcomes: {},

      // Final metrics (filled when complete)
      maxGain: 0,
      maxLoss: 0,
      timeToMaxGain: null,  // Phase 2: Track when max gain occurred
      wasWinner: null,
      wasRug: null,
      outcomeClass: null,   // Phase 2: Multi-tier classification
      completed: false
    };

    this.trackedAlerts.set(mintAddress, trackingRecord);

    // Save to database
    await this.saveToDatabase(trackingRecord);

    // Schedule outcome checks
    this.scheduleChecks(mintAddress);

    logSuccess(`📊 Tracking started: ${trackingRecord.tokenName} (Score: ${trackingRecord.initial.compositeScore})`);

    return trackingRecord;
  }

  /**
   * Schedule outcome checks at configured intervals
   */
  scheduleChecks(mintAddress) {
    for (const intervalMinutes of this.checkIntervals) {
      const delayMs = intervalMinutes * 60 * 1000;

      const timeoutId = setTimeout(async () => {
        await this.checkOutcome(mintAddress, intervalMinutes);
        this.scheduledChecks.delete(timeoutId);
      }, delayMs);

      this.scheduledChecks.set(timeoutId, { mintAddress, intervalMinutes });
    }

    logInfo(`📊 Scheduled ${this.checkIntervals.length} outcome checks for ${mintAddress.substring(0, 8)}`);
  }

  /**
   * Check outcome at a specific interval
   */
  async checkOutcome(mintAddress, intervalMinutes) {
    const record = this.trackedAlerts.get(mintAddress);
    if (!record) {
      logWarning(`📊 No tracking record for ${mintAddress.substring(0, 8)}`);
      return;
    }

    logInfo(`📊 Checking ${intervalMinutes}min outcome for ${record.tokenName}...`);

    try {
      // Fetch current data
      const currentData = await this.fetchCurrentPrice(mintAddress);

      if (!currentData) {
        // Token might be gone - mark as potential rug
        record.outcomes[`${intervalMinutes}min`] = {
          price: 0,
          change: -100,
          holders: 0,
          mcap: 0,
          checkedAt: Date.now(),
          rugged: true,
          fetchFailed: true
        };
      } else {
        // Calculate changes
        const priceChange = record.initial.price > 0
          ? ((currentData.price - record.initial.price) / record.initial.price) * 100
          : 0;

        const holderChange = currentData.holders - record.initial.holders;

        const outcome = {
          price: currentData.price,
          priceSOL: currentData.priceSOL,
          change: priceChange,
          holders: currentData.holders,
          holderChange: holderChange,
          mcap: currentData.mcap,
          liquidity: currentData.liquidity,
          checkedAt: Date.now(),
          rugged: false
        };

        // Detect rug - price crashed to near zero or no liquidity
        if (currentData.price === 0 || currentData.liquidity === 0 || priceChange <= -90) {
          outcome.rugged = true;
          logWarning(`📊 RUG DETECTED: ${record.tokenName} at ${intervalMinutes}min (${priceChange.toFixed(1)}%)`);
        }

        record.outcomes[`${intervalMinutes}min`] = outcome;

        // Phase 2: Track max gain and time to max gain
        if (priceChange > record.maxGain) {
          record.maxGain = priceChange;
          record.timeToMaxGain = Date.now() - record.alertedAt;
        }
        if (priceChange < record.maxLoss) {
          record.maxLoss = priceChange;
        }

        logInfo(`📊 ${record.tokenName} @ ${intervalMinutes}min: ${priceChange >= 0 ? '+' : ''}${priceChange.toFixed(1)}% (${holderChange >= 0 ? '+' : ''}${holderChange} holders)`);
      }

      // Update database
      await this.updateDatabase(record);

      // After final check (240min), finalize the record
      if (intervalMinutes === 240) {
        await this.finalizeRecord(record);
      }

    } catch (error) {
      logError(`📊 Failed to check outcome for ${record.tokenName}: ${error.message}`);

      // Record the failure
      record.outcomes[`${intervalMinutes}min`] = {
        price: null,
        change: null,
        checkedAt: Date.now(),
        error: error.message
      };
    }
  }

  /**
   * Fetch current price and market data for a token
   */
  async fetchCurrentPrice(mintAddress) {
    try {
      // Get bonding curve data
      const bondingData = await fetchBondingCurveData(mintAddress);

      if (!bondingData || !bondingData.exists) {
        // Token may have graduated to DEX - try to get basic info
        return null;
      }

      // Get holder count
      let holderCount = 0;
      try {
        const holderData = await heliusClient.getTokenAccounts(mintAddress);
        holderCount = holderData?.holderCount || 0;
      } catch (e) {
        // Holder fetch failed, continue with 0
      }

      // Get SOL price for USD conversion
      const solPrice = await this.getSolPriceUSD();
      const priceUSD = (bondingData.currentPrice || 0) * solPrice;

      return {
        price: priceUSD,
        priceSOL: bondingData.currentPrice || 0,
        mcap: bondingData.marketCapSol || 0,
        holders: holderCount,
        liquidity: bondingData.realSolReserves || 0,
        graduationProgress: bondingData.graduationProgress || 0
      };

    } catch (error) {
      logWarning(`📊 Price fetch failed for ${mintAddress.substring(0, 8)}: ${error.message}`);
      return null;
    }
  }

  /**
   * Phase 2: Multi-tier outcome classification
   * Replaces simple 50%+ winner definition
   */
  classifyOutcome(record) {
    const maxGain = record.maxGain || 0;
    const timeToMaxGain = record.timeToMaxGain || Infinity;
    const finalGain = record.outcomes['240min']?.change || 0;

    // ELITE: 100%+ gain at any point
    if (maxGain >= 100) return 'elite';

    // WINNER: 50%+ gain OR 30%+ with quick timing (<15 min)
    if (maxGain >= 50) return 'winner';
    if (maxGain >= 30 && timeToMaxGain <= 15 * 60 * 1000) return 'winner';

    // QUICK_PROFIT: 20%+ gain within 5 minutes (scalp opportunity)
    if (maxGain >= 20 && timeToMaxGain <= 5 * 60 * 1000) return 'quick_profit';

    // POSITIVE: Any profitable outcome at 240min
    if (finalGain > 0) return 'positive';

    // RUG: Already tracked separately
    if (record.wasRug) return 'rug';

    // LOSER: Everything else
    return 'loser';
  }

  /**
   * Finalize a tracking record after all checks complete
   */
  async finalizeRecord(record) {
    const outcomes = Object.values(record.outcomes).filter(o => o && o.change !== null);

    if (outcomes.length === 0) {
      logWarning(`📊 No valid outcomes for ${record.tokenName}`);
      record.completed = true;
      return;
    }

    // Calculate final metrics (max values already tracked during checkOutcome)
    const changes = outcomes.map(o => o.change).filter(c => c !== null && !isNaN(c));

    // Ensure maxGain/maxLoss are set (fallback for records started before Phase 2)
    if (record.maxGain === 0 && changes.length > 0) {
      record.maxGain = Math.max(...changes);
    }
    if (record.maxLoss === 0 && changes.length > 0) {
      record.maxLoss = Math.min(...changes);
    }

    record.wasRug = outcomes.some(o => o.rugged);

    // Phase 2: Multi-tier classification
    record.outcomeClass = this.classifyOutcome(record);

    // Backwards compatibility: wasWinner based on new tiers
    record.wasWinner = ['elite', 'winner', 'quick_profit'].includes(record.outcomeClass);
    record.completed = true;

    // Update database
    await this.updateDatabase(record);

    // Add to completed outcomes cache
    this.completedOutcomes.push(record);
    if (this.completedOutcomes.length > this.maxCompletedCache) {
      this.completedOutcomes.shift();
    }

    // Log summary with Phase 2 outcome class
    const classEmoji = {
      elite: '🏆',
      winner: '✅',
      quick_profit: '⚡',
      positive: '📈',
      rug: '💀',
      loser: '📉'
    };
    const emoji = classEmoji[record.outcomeClass] || '📊';
    logSuccess(`${emoji} OUTCOME: ${record.tokenName} → ${record.outcomeClass.toUpperCase()}`);
    logInfo(`   Max Gain: ${record.maxGain?.toFixed(1)}% | Time to Max: ${record.timeToMaxGain ? Math.round(record.timeToMaxGain / 60000) + 'min' : 'N/A'}`);
    logInfo(`   Max Loss: ${record.maxLoss?.toFixed(1)}% | Rugged: ${record.wasRug}`);
    logInfo(`   Signals: ${record.signals.join(', ')}`);

    // Trigger learning - import dynamically to avoid circular dependency
    try {
      const { weightOptimizer } = await import('./weightOptimizer.js');
      await weightOptimizer.processCompletedOutcome(record);
    } catch (error) {
      logWarning(`📊 Failed to trigger learning: ${error.message}`);
    }

    // Phase 2: Update creator reputation tracking
    if (record.creatorAddress) {
      try {
        creatorTracker.recordOutcome(record.creatorAddress, record);
      } catch (error) {
        logWarning(`📊 Failed to update creator tracking: ${error.message}`);
      }
    }

    // Remove from active tracking after a delay
    setTimeout(() => {
      this.trackedAlerts.delete(record.mintAddress);
    }, 60000);
  }

  /**
   * Save tracking record to database
   */
  async saveToDatabase(record) {
    try {
      await db.query(
        `INSERT INTO alert_outcomes (
          id, mint_address, token_name, alerted_at,
          initial_price, initial_mcap, initial_holders, composite_score,
          signals, signal_action, rug_risk, volume_pattern,
          outcomes, completed, signal_contributions, outcome_class, time_to_max_gain
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
        ON CONFLICT (id) DO NOTHING`,
        [
          record.alertId,
          record.mintAddress,
          record.tokenName,
          record.alertedAt,
          record.initial.price,
          record.initial.mcap,
          record.initial.holders,
          record.initial.compositeScore,
          JSON.stringify(record.signals),
          record.signalAction,
          record.rugRisk,
          record.volumePattern,
          JSON.stringify(record.outcomes),
          record.completed ? 1 : 0,
          JSON.stringify(record.signalContributions || {}),
          record.outcomeClass,
          record.timeToMaxGain
        ]
      );
    } catch (error) {
      logWarning(`📊 Failed to save to database: ${error.message}`);
    }
  }

  /**
   * Update existing tracking record in database
   */
  async updateDatabase(record) {
    try {
      await db.query(
        `UPDATE alert_outcomes SET
          outcomes = $1,
          max_gain = $2,
          max_loss = $3,
          was_winner = $4,
          was_rug = $5,
          completed = $6,
          outcome_class = $7,
          time_to_max_gain = $8
        WHERE id = $9`,
        [
          JSON.stringify(record.outcomes),
          record.maxGain,
          record.maxLoss,
          record.wasWinner ? 1 : 0,
          record.wasRug ? 1 : 0,
          record.completed ? 1 : 0,
          record.outcomeClass,
          record.timeToMaxGain,
          record.alertId
        ]
      );
    } catch (error) {
      logWarning(`📊 Failed to update database: ${error.message}`);
    }
  }

  /**
   * Load incomplete tracking records from database (on startup)
   */
  async loadFromDatabase() {
    try {
      const result = await db.query(
        `SELECT * FROM alert_outcomes WHERE completed = 0 ORDER BY alerted_at DESC LIMIT 50`
      );

      if (result.rows.length > 0) {
        logInfo(`📊 Loading ${result.rows.length} incomplete tracking records...`);

        for (const row of result.rows) {
          const record = {
            alertId: row.id,
            mintAddress: row.mint_address,
            tokenName: row.token_name,
            alertedAt: parseInt(row.alerted_at),
            initial: {
              price: parseFloat(row.initial_price) || 0,
              mcap: parseFloat(row.initial_mcap) || 0,
              holders: parseInt(row.initial_holders) || 0,
              compositeScore: parseInt(row.composite_score) || 0
            },
            signals: JSON.parse(row.signals || '[]'),
            signalAction: row.signal_action,
            rugRisk: row.rug_risk,
            volumePattern: row.volume_pattern,
            outcomes: JSON.parse(row.outcomes || '{}'),
            maxGain: row.max_gain,
            maxLoss: row.max_loss,
            wasWinner: row.was_winner === 1,
            wasRug: row.was_rug === 1,
            completed: row.completed === 1
          };

          // Calculate remaining checks needed
          const age = Date.now() - record.alertedAt;
          const ageMinutes = age / 60000;

          // Only resume tracking if alert is less than 4 hours old
          if (ageMinutes < 240) {
            this.trackedAlerts.set(record.mintAddress, record);

            // Schedule remaining checks
            for (const intervalMinutes of this.checkIntervals) {
              if (ageMinutes < intervalMinutes && !record.outcomes[`${intervalMinutes}min`]) {
                const delayMs = (intervalMinutes - ageMinutes) * 60 * 1000;

                if (delayMs > 0) {
                  const timeoutId = setTimeout(async () => {
                    await this.checkOutcome(record.mintAddress, intervalMinutes);
                    this.scheduledChecks.delete(timeoutId);
                  }, delayMs);

                  this.scheduledChecks.set(timeoutId, { mintAddress: record.mintAddress, intervalMinutes });
                }
              }
            }
          }
        }

        logSuccess(`📊 Resumed tracking ${this.trackedAlerts.size} alerts`);
      }
    } catch (error) {
      logWarning(`📊 Failed to load from database: ${error.message}`);
    }
  }

  /**
   * Load completed outcomes from database for analysis
   */
  async loadCompletedOutcomes(limit = 100) {
    try {
      const result = await db.query(
        `SELECT * FROM alert_outcomes WHERE completed = 1 ORDER BY alerted_at DESC LIMIT $1`,
        [limit]
      );

      return result.rows.map(row => ({
        alertId: row.id,
        mintAddress: row.mint_address,
        tokenName: row.token_name,
        alertedAt: parseInt(row.alerted_at),
        signals: JSON.parse(row.signals || '[]'),
        signalAction: row.signal_action,
        rugRisk: row.rug_risk,
        outcomes: JSON.parse(row.outcomes || '{}'),
        maxGain: parseFloat(row.max_gain) || 0,
        maxLoss: parseFloat(row.max_loss) || 0,
        wasWinner: row.was_winner === 1,
        wasRug: row.was_rug === 1,
        // Phase 2 fields
        signalContributions: row.signal_contributions ? JSON.parse(row.signal_contributions) : {},
        outcomeClass: row.outcome_class || (row.was_winner === 1 ? 'winner' : 'loser'),
        timeToMaxGain: row.time_to_max_gain ? parseInt(row.time_to_max_gain) : null
      }));
    } catch (error) {
      logWarning(`📊 Failed to load completed outcomes: ${error.message}`);
      return [];
    }
  }

  /**
   * Start background check process
   */
  startBackgroundChecks() {
    // Load any incomplete records from database
    this.loadFromDatabase();

    // Run a cleanup every 5 minutes to remove stale entries
    this.backgroundInterval = setInterval(() => {
      this.cleanup();
    }, 300000);

    logSuccess('📊 Outcome Tracker background checks started');
  }

  /**
   * Stop background checks
   */
  stop() {
    if (this.backgroundInterval) {
      clearInterval(this.backgroundInterval);
      this.backgroundInterval = null;
    }

    // Clear all scheduled checks
    for (const timeoutId of this.scheduledChecks.keys()) {
      clearTimeout(timeoutId);
    }
    this.scheduledChecks.clear();

    logInfo('📊 Outcome Tracker stopped');
  }

  /**
   * Clean up old tracking records
   */
  cleanup() {
    const now = Date.now();
    const maxAge = 5 * 60 * 60 * 1000; // 5 hours
    let cleaned = 0;

    for (const [mintAddress, record] of this.trackedAlerts.entries()) {
      if (record.completed || (now - record.alertedAt > maxAge)) {
        this.trackedAlerts.delete(mintAddress);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      logInfo(`📊 Cleaned up ${cleaned} old tracking records`);
    }
  }

  /**
   * Get tracking statistics
   */
  getStats() {
    const records = Array.from(this.trackedAlerts.values());
    const completed = this.completedOutcomes;

    const winners = completed.filter(r => r.wasWinner);
    const rugs = completed.filter(r => r.wasRug);

    return {
      activeTracking: records.length,
      completedTotal: completed.length,
      winnerCount: winners.length,
      rugCount: rugs.length,
      winRate: completed.length > 0
        ? ((winners.length / completed.length) * 100).toFixed(1)
        : '0.0',
      rugRate: completed.length > 0
        ? ((rugs.length / completed.length) * 100).toFixed(1)
        : '0.0',
      scheduledChecks: this.scheduledChecks.size
    };
  }

  /**
   * Get all active tracking records
   */
  getActiveRecords() {
    return Array.from(this.trackedAlerts.values());
  }

  /**
   * Get completed outcomes (in-memory cache)
   */
  getCompletedOutcomes() {
    return this.completedOutcomes;
  }
}

// Export singleton instance
export const outcomeTracker = new OutcomeTracker();
export default outcomeTracker;
