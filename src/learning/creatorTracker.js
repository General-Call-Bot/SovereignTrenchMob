/**
 * Creator History Tracker - Phase 2
 *
 * Tracks creator wallet performance across token launches.
 * Identifies trusted creators and serial ruggers for signal generation.
 * Persists data to database for long-term learning.
 */

import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import db from '../database/connection.js';

class CreatorTracker {
  constructor() {
    // In-memory cache of creator stats
    this.creators = new Map(); // creatorWallet -> stats

    // Configuration
    this.minLaunchesForReputation = 3; // Need at least 3 launches to assess
    this.trustedWinRate = 0.6;         // 60%+ win rate = trusted
    this.serialRuggerRate = 0.3;       // 30%+ rug rate = serial rugger

    // Sync interval (save to DB every 5 minutes)
    this.syncInterval = null;

    logInfo('🧠 Creator Tracker initialized');
  }

  /**
   * Start background sync to database
   */
  async start() {
    // Load existing data from database
    await this.loadFromDatabase();

    // Start periodic sync
    this.syncInterval = setInterval(() => {
      this.syncToDatabase();
    }, 5 * 60 * 1000);

    logSuccess('🧠 Creator Tracker started with DB persistence');
  }

  /**
   * Stop background sync
   */
  stop() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }

    // Final sync
    this.syncToDatabase();
    logInfo('🧠 Creator Tracker stopped');
  }

  /**
   * Record an outcome for a creator
   * Called when outcome tracking completes for a token
   * @param {string} creatorWallet - Creator's wallet address
   * @param {Object} outcome - Outcome record from outcomeTracker
   */
  recordOutcome(creatorWallet, outcome) {
    if (!creatorWallet || creatorWallet.length < 32) {
      return; // Invalid wallet
    }

    let stats = this.creators.get(creatorWallet);
    if (!stats) {
      stats = {
        creatorWallet,
        totalLaunches: 0,
        winners: 0,
        elite: 0,
        quickProfits: 0,
        losers: 0,
        rugs: 0,
        totalMaxGain: 0,
        avgMaxGain: 0,
        reputation: 'unknown',
        lastLaunchTime: null,
        dirty: true // Needs DB sync
      };
      this.creators.set(creatorWallet, stats);
    }

    stats.totalLaunches++;
    stats.lastLaunchTime = Date.now();
    stats.dirty = true;

    // Count by outcome class
    const outcomeClass = outcome.outcomeClass || (outcome.wasWinner ? 'winner' : (outcome.wasRug ? 'rug' : 'loser'));

    switch (outcomeClass) {
      case 'elite':
        stats.elite++;
        stats.winners++;
        break;
      case 'winner':
        stats.winners++;
        break;
      case 'quick_profit':
        stats.quickProfits++;
        stats.winners++; // Count as winner for reputation
        break;
      case 'rug':
        stats.rugs++;
        break;
      default:
        stats.losers++;
    }

    // Track average max gain
    if (outcome.maxGain !== null && outcome.maxGain !== undefined) {
      stats.totalMaxGain += outcome.maxGain;
      stats.avgMaxGain = stats.totalMaxGain / stats.totalLaunches;
    }

    // Update reputation
    stats.reputation = this.calculateReputation(stats);

    // Log significant creators
    if (stats.totalLaunches >= this.minLaunchesForReputation) {
      if (stats.reputation === 'serial_rugger') {
        logWarning(`🚨 Serial rugger detected: ${creatorWallet.slice(0, 8)}... (${stats.rugs}/${stats.totalLaunches} rugs)`);
      } else if (stats.reputation === 'trusted') {
        logSuccess(`✅ Trusted creator: ${creatorWallet.slice(0, 8)}... (${stats.winners}/${stats.totalLaunches} winners)`);
      }
    }
  }

  /**
   * Get reputation data for a creator
   * @param {string} creatorWallet - Creator's wallet address
   * @returns {Object} Reputation data
   */
  getCreatorReputation(creatorWallet) {
    if (!creatorWallet || creatorWallet.length < 32) {
      return { known: false };
    }

    const stats = this.creators.get(creatorWallet);

    if (!stats || stats.totalLaunches < this.minLaunchesForReputation) {
      return { known: false };
    }

    const winRate = stats.winners / stats.totalLaunches;
    const rugRate = stats.rugs / stats.totalLaunches;
    const eliteRate = stats.elite / stats.totalLaunches;

    return {
      known: true,
      creatorWallet: stats.creatorWallet,
      winRate,
      rugRate,
      eliteRate,
      avgMaxGain: stats.avgMaxGain,
      launchCount: stats.totalLaunches,
      reputation: stats.reputation,
      lastLaunch: stats.lastLaunchTime
    };
  }

  /**
   * Calculate reputation based on stats
   */
  calculateReputation(stats) {
    if (stats.totalLaunches < this.minLaunchesForReputation) {
      return 'unknown';
    }

    const winRate = stats.winners / stats.totalLaunches;
    const rugRate = stats.rugs / stats.totalLaunches;

    // Serial rugger takes priority (even if they have some wins)
    if (rugRate >= this.serialRuggerRate) {
      return 'serial_rugger';
    }

    // Trusted requires consistent performance
    if (winRate >= this.trustedWinRate && stats.totalLaunches >= 5) {
      return 'trusted';
    }

    // Decent is above average
    if (winRate >= 0.4) {
      return 'decent';
    }

    return 'poor';
  }

  /**
   * Check if creator is known to be risky
   */
  isRiskyCreator(creatorWallet) {
    const rep = this.getCreatorReputation(creatorWallet);
    return rep.known && rep.reputation === 'serial_rugger';
  }

  /**
   * Check if creator is known to be trusted
   */
  isTrustedCreator(creatorWallet) {
    const rep = this.getCreatorReputation(creatorWallet);
    return rep.known && rep.reputation === 'trusted';
  }

  /**
   * Load creator history from database
   */
  async loadFromDatabase() {
    try {
      const result = await db.query(
        `SELECT * FROM creator_history ORDER BY total_tokens DESC LIMIT 1000`
      );

      if (result.rows.length > 0) {
        for (const row of result.rows) {
          const stats = {
            creatorWallet: row.creator_address,
            totalLaunches: parseInt(row.total_tokens) || 0,
            winners: parseInt(row.winners) || 0,
            elite: 0, // Not stored yet, will accumulate
            quickProfits: 0, // Not stored yet, will accumulate
            losers: 0, // Calculated
            rugs: parseInt(row.rug_count) || 0,
            totalMaxGain: 0,
            avgMaxGain: parseFloat(row.avg_max_gain) || 0,
            reputation: row.reputation || 'unknown',
            lastLaunchTime: row.last_token_time ? parseInt(row.last_token_time) : null,
            dirty: false
          };

          // Calculate losers from totals
          stats.losers = Math.max(0, stats.totalLaunches - stats.winners - stats.rugs);

          this.creators.set(stats.creatorWallet, stats);
        }

        logSuccess(`🧠 Loaded ${result.rows.length} creator histories from database`);
      }
    } catch (error) {
      logWarning(`Could not load creator history: ${error.message}`);
    }
  }

  /**
   * Sync dirty creator records to database
   */
  async syncToDatabase() {
    let synced = 0;

    for (const [wallet, stats] of this.creators.entries()) {
      if (!stats.dirty) continue;

      try {
        await db.query(
          `INSERT INTO creator_history (
            creator_address, total_tokens, winners, rug_count,
            avg_max_gain, reputation, last_token_time, cached_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
          ON CONFLICT (creator_address) DO UPDATE SET
            total_tokens = $2,
            winners = $3,
            rug_count = $4,
            avg_max_gain = $5,
            reputation = $6,
            last_token_time = $7,
            cached_at = NOW()`,
          [
            wallet,
            stats.totalLaunches,
            stats.winners,
            stats.rugs,
            stats.avgMaxGain,
            stats.reputation,
            stats.lastLaunchTime
          ]
        );

        stats.dirty = false;
        synced++;
      } catch (error) {
        logWarning(`Failed to sync creator ${wallet.slice(0, 8)}: ${error.message}`);
      }
    }

    if (synced > 0) {
      logInfo(`🧠 Synced ${synced} creator records to database`);
    }
  }

  /**
   * Get statistics summary
   */
  getStats() {
    const creators = Array.from(this.creators.values());
    const knownCreators = creators.filter(c => c.totalLaunches >= this.minLaunchesForReputation);

    const trusted = knownCreators.filter(c => c.reputation === 'trusted');
    const serial_ruggers = knownCreators.filter(c => c.reputation === 'serial_rugger');
    const decent = knownCreators.filter(c => c.reputation === 'decent');
    const poor = knownCreators.filter(c => c.reputation === 'poor');

    return {
      totalTracked: creators.length,
      knownCreators: knownCreators.length,
      trusted: trusted.length,
      serialRuggers: serial_ruggers.length,
      decent: decent.length,
      poor: poor.length,
      topTrusted: trusted
        .sort((a, b) => b.winners / b.totalLaunches - a.winners / a.totalLaunches)
        .slice(0, 5)
        .map(c => ({
          wallet: c.creatorWallet.slice(0, 8) + '...',
          winRate: ((c.winners / c.totalLaunches) * 100).toFixed(0) + '%',
          launches: c.totalLaunches
        })),
      topRuggers: serial_ruggers
        .sort((a, b) => b.rugs / b.totalLaunches - a.rugs / a.totalLaunches)
        .slice(0, 5)
        .map(c => ({
          wallet: c.creatorWallet.slice(0, 8) + '...',
          rugRate: ((c.rugs / c.totalLaunches) * 100).toFixed(0) + '%',
          launches: c.totalLaunches
        }))
    };
  }

  /**
   * Get all known serial ruggers (for filtering)
   */
  getSerialRuggers() {
    return Array.from(this.creators.values())
      .filter(c => c.reputation === 'serial_rugger')
      .map(c => c.creatorWallet);
  }

  /**
   * Get all trusted creators
   */
  getTrustedCreators() {
    return Array.from(this.creators.values())
      .filter(c => c.reputation === 'trusted')
      .map(c => c.creatorWallet);
  }
}

// Export singleton instance
export const creatorTracker = new CreatorTracker();
export default creatorTracker;
