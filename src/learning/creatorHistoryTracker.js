/**
 * Creator History Tracker - Tracks token creator performance over time
 * Identifies repeat creators, rug patterns, and successful launch histories
 * Used to add context signals to alert aggregator
 */

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import db from '../database/connection.js';
import config from '../config.js';

class CreatorHistoryTracker {
  constructor() {
    // Load settings from config
    const creatorConfig = config.creatorTracking || {};

    // In-memory cache of creator data
    this.creatorCache = new Map();

    // Cache TTL from config
    this.cacheTTL = creatorConfig.cacheTTLMs || 3600000; // 1 hour

    // Risk thresholds from config
    this.rugThreshold = creatorConfig.rugThreshold || 3;
    this.repeatThreshold = creatorConfig.repeatThreshold || 5;
    this.successThreshold = creatorConfig.successThreshold || 0.4;

    // Time windows from config
    this.recentWindowMs = creatorConfig.recentWindowMs || 604800000; // 7 days

    logInfo('📜 Creator History Tracker initialized');
  }

  /**
   * Get or create creator profile
   * @param {string} creatorAddress - Creator wallet address
   * @returns {Object} Creator profile with history and risk assessment
   */
  async getCreatorProfile(creatorAddress) {
    if (!creatorAddress) return null;

    // Check cache first
    const cached = this.creatorCache.get(creatorAddress);
    if (cached && Date.now() - cached.lastUpdate < this.cacheTTL) {
      return cached;
    }

    // Build profile from database
    const profile = await this.buildCreatorProfile(creatorAddress);

    // Cache it
    this.creatorCache.set(creatorAddress, profile);

    return profile;
  }

  /**
   * Build creator profile from database
   */
  async buildCreatorProfile(creatorAddress) {
    const now = Date.now();

    try {
      // Get all tokens by this creator
      const tokensResult = await db.query(
        `SELECT mint_address, name, symbol, created_at,
                graduated, market_cap_sol, holder_count,
                is_rug, rug_type
         FROM tokens
         WHERE creator_address = $1
         ORDER BY created_at DESC`,
        [creatorAddress]
      );

      const tokens = tokensResult.rows || [];

      // Calculate metrics
      const totalTokens = tokens.length;
      const graduatedTokens = tokens.filter(t => t.graduated).length;
      const ruggedTokens = tokens.filter(t => t.is_rug).length;
      const recentTokens = tokens.filter(t =>
        Date.now() - new Date(t.created_at).getTime() < this.recentWindowMs
      );

      // Calculate graduation rate
      const graduationRate = totalTokens > 0 ? graduatedTokens / totalTokens : 0;

      // Calculate rug rate
      const rugRate = totalTokens > 0 ? ruggedTokens / totalTokens : 0;

      // Calculate average market cap of successful tokens
      const successfulTokens = tokens.filter(t => t.graduated || t.market_cap_sol > 50);
      const avgMarketCap = successfulTokens.length > 0
        ? successfulTokens.reduce((sum, t) => sum + (t.market_cap_sol || 0), 0) / successfulTokens.length
        : 0;

      // Determine risk level
      const riskAssessment = this.assessCreatorRisk({
        totalTokens,
        ruggedTokens,
        rugRate,
        recentTokens: recentTokens.length,
        graduationRate
      });

      const profile = {
        address: creatorAddress,
        lastUpdate: now,

        // Token history
        totalTokens,
        graduatedTokens,
        ruggedTokens,
        recentLaunches: recentTokens.length,

        // Performance metrics
        graduationRate,
        rugRate,
        avgMarketCap,

        // Recent tokens for context
        recentTokenNames: recentTokens.slice(0, 5).map(t => t.name),

        // Risk assessment
        riskLevel: riskAssessment.level,
        riskScore: riskAssessment.score,
        riskFactors: riskAssessment.factors,

        // Signals for alert aggregator
        signals: this.generateCreatorSignals(riskAssessment, {
          totalTokens,
          graduationRate,
          recentLaunches: recentTokens.length
        })
      };

      return profile;

    } catch (error) {
      logWarning(`Failed to build creator profile: ${error.message}`);
      return this.getDefaultProfile(creatorAddress);
    }
  }

  /**
   * Assess creator risk based on history
   */
  assessCreatorRisk({ totalTokens, ruggedTokens, rugRate, recentTokens, graduationRate }) {
    let score = 50; // Neutral starting point
    const factors = [];

    // Rug history (major negative)
    if (ruggedTokens >= this.rugThreshold) {
      score -= 40;
      factors.push(`${ruggedTokens} rugged tokens (high risk)`);
    } else if (ruggedTokens > 0) {
      score -= ruggedTokens * 10;
      factors.push(`${ruggedTokens} rugged token(s)`);
    }

    // Rug rate
    if (rugRate > 0.5) {
      score -= 25;
      factors.push(`${(rugRate * 100).toFixed(0)}% rug rate`);
    }

    // Serial launcher (moderate concern)
    if (totalTokens >= this.repeatThreshold) {
      if (graduationRate < 0.2) {
        score -= 20;
        factors.push(`Serial launcher: ${totalTokens} tokens, low success`);
      } else {
        score -= 5;
        factors.push(`Experienced: ${totalTokens} tokens launched`);
      }
    }

    // Recent activity spike (possible farming)
    if (recentTokens >= 3) {
      score -= 15;
      factors.push(`${recentTokens} tokens in last 7 days`);
    }

    // Positive: Good graduation rate
    if (totalTokens >= 3 && graduationRate >= this.successThreshold) {
      score += 25;
      factors.push(`${(graduationRate * 100).toFixed(0)}% graduation rate`);
    }

    // First-time creator (neutral/slight positive - fresh)
    if (totalTokens === 1) {
      factors.push('First token from this creator');
    }

    // Determine level
    let level;
    if (score >= 70) level = 'trusted';
    else if (score >= 40) level = 'neutral';
    else if (score >= 20) level = 'caution';
    else level = 'high_risk';

    return {
      level,
      score: Math.max(0, Math.min(100, score)),
      factors
    };
  }

  /**
   * Generate signals for alert aggregator based on creator profile
   */
  generateCreatorSignals(riskAssessment, metrics) {
    const signals = [];

    // High risk creator signal (negative)
    if (riskAssessment.level === 'high_risk') {
      signals.push({
        type: 'repeat_creator',
        severity: 'warning',
        message: `⚠️ High-risk creator: ${riskAssessment.factors[0]}`,
        data: {
          riskScore: riskAssessment.score,
          factors: riskAssessment.factors
        }
      });
    }

    // Caution signal
    if (riskAssessment.level === 'caution' && metrics.totalTokens >= 3) {
      signals.push({
        type: 'repeat_creator',
        severity: 'info',
        message: `⚡ Repeat creator: ${metrics.totalTokens} previous tokens`,
        data: {
          totalTokens: metrics.totalTokens,
          graduationRate: metrics.graduationRate
        }
      });
    }

    // Trusted creator signal (positive)
    if (riskAssessment.level === 'trusted') {
      signals.push({
        type: 'trusted_creator',
        severity: 'high',
        message: `✅ Trusted creator: ${(metrics.graduationRate * 100).toFixed(0)}% success rate`,
        data: {
          riskScore: riskAssessment.score,
          graduationRate: metrics.graduationRate
        }
      });
    }

    return signals;
  }

  /**
   * Get default profile for new/unknown creators
   */
  getDefaultProfile(creatorAddress) {
    return {
      address: creatorAddress,
      lastUpdate: Date.now(),
      totalTokens: 0,
      graduatedTokens: 0,
      ruggedTokens: 0,
      recentLaunches: 0,
      graduationRate: 0,
      rugRate: 0,
      avgMarketCap: 0,
      recentTokenNames: [],
      riskLevel: 'unknown',
      riskScore: 50,
      riskFactors: ['No history available'],
      signals: []
    };
  }

  /**
   * Record a new token launch for a creator
   */
  async recordTokenLaunch(creatorAddress, tokenData) {
    if (!creatorAddress) return;

    try {
      // Invalidate cache for this creator
      this.creatorCache.delete(creatorAddress);

      // Log for visibility
      logInfo(`📜 Recording token launch for creator ${creatorAddress.substring(0, 8)}...`);

    } catch (error) {
      logWarning(`Failed to record token launch: ${error.message}`);
    }
  }

  /**
   * Record a rug pull event
   */
  async recordRugPull(creatorAddress, mintAddress, rugType) {
    if (!creatorAddress) return;

    try {
      // Update token as rugged
      await db.query(
        `UPDATE tokens SET is_rug = true, rug_type = $1
         WHERE mint_address = $2`,
        [rugType, mintAddress]
      );

      // Invalidate cache
      this.creatorCache.delete(creatorAddress);

      logWarning(`🚨 Rug pull recorded for creator ${creatorAddress.substring(0, 8)}`);

    } catch (error) {
      logWarning(`Failed to record rug pull: ${error.message}`);
    }
  }

  /**
   * Record a graduation event
   */
  async recordGraduation(creatorAddress, mintAddress) {
    if (!creatorAddress) return;

    try {
      // Update token as graduated
      await db.query(
        `UPDATE tokens SET graduated = true, graduated_at = NOW()
         WHERE mint_address = $1`,
        [mintAddress]
      );

      // Invalidate cache
      this.creatorCache.delete(creatorAddress);

      logSuccess(`🎓 Graduation recorded for creator ${creatorAddress.substring(0, 8)}`);

    } catch (error) {
      logWarning(`Failed to record graduation: ${error.message}`);
    }
  }

  /**
   * Get summary stats for all tracked creators
   */
  getStats() {
    return {
      cachedCreators: this.creatorCache.size,
      cacheHitRate: 'N/A' // Would need to track hits/misses
    };
  }

  /**
   * Clear cache (useful for testing or memory management)
   */
  clearCache() {
    this.creatorCache.clear();
    logInfo('📜 Creator history cache cleared');
  }
}

// Export singleton
export const creatorHistoryTracker = new CreatorHistoryTracker();
export default creatorHistoryTracker;
