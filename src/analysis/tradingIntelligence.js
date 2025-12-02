/**
 * Trading Intelligence Module
 * Combines multiple data sources into actionable trading signals
 * Replaces theme detection with real trading intelligence
 */

import { logInfo, logWarning, logSuccess } from '../utils/logger.js';
import { creatorHistoryTracker } from '../learning/creatorHistoryTracker.js';
import { walletAnalyzer } from './walletAnalyzer.js';
import { detectWhales } from './whaleDetector.js';
import { getDexScreenerToken, getBirdeyeHolders } from '../utils/freeApiClients.js';

/**
 * Analyze trading intelligence for a token
 * @param {string} mintAddress - Token mint address
 * @param {Object} tokenData - Token data including creator address
 * @returns {Object} Complete trading intelligence object
 */
export async function analyzeTradingIntelligence(mintAddress, tokenData = {}) {
  const startTime = Date.now();

  try {
    // Gather all intelligence in parallel
    const [
      creatorProfile,
      holderData,
      whaleData,
      dexData,
      buyerComposition
    ] = await Promise.all([
      getCreatorData(tokenData.creator_address || tokenData.creatorAddress),
      getHolderData(mintAddress),
      getWhaleData(mintAddress),
      getDexData(mintAddress),
      getBuyerComposition(mintAddress)
    ]);

    // Calculate Rug Risk
    const rugRisk = calculateRugRisk(creatorProfile, holderData);

    // Calculate Whale Risk
    const whaleRisk = calculateWhaleRisk(holderData, whaleData);

    // Analyze Volume Pattern
    const volumePattern = analyzeVolumePattern(dexData);

    // Smart Money Detection
    const smartMoney = analyzeSmartMoney(buyerComposition);

    // Creator History Summary
    const creatorHistory = summarizeCreatorHistory(creatorProfile);

    // Generate final trading signal
    const signal = generateTradingSignal(rugRisk, whaleRisk, volumePattern, creatorHistory, smartMoney);

    const intelligence = {
      // Risk Assessments
      rugRisk,
      whaleRisk,

      // Buyer Analysis
      smartMoney,
      buyerQuality: buyerComposition?.quality || 'unknown',

      // Creator History
      creatorHistory,

      // Volume Analysis
      volumePattern,

      // Final Signal
      signal,

      // Metadata
      analyzedAt: Date.now(),
      analysisTimeMs: Date.now() - startTime
    };

    logSuccess(`📊 Trading intelligence for ${tokenData?.name || mintAddress.substring(0, 8)}: ${signal.action} (${intelligence.analysisTimeMs}ms)`);

    return intelligence;

  } catch (error) {
    logWarning(`Trading intelligence failed for ${mintAddress.substring(0, 8)}: ${error.message}`);
    return getDefaultIntelligence();
  }
}

/**
 * Get creator profile data
 */
async function getCreatorData(creatorAddress) {
  if (!creatorAddress) {
    return null;
  }

  try {
    return await creatorHistoryTracker.getCreatorProfile(creatorAddress);
  } catch (error) {
    logWarning(`Failed to get creator data: ${error.message}`);
    return null;
  }
}

/**
 * Get holder concentration data from Birdeye
 */
async function getHolderData(mintAddress) {
  try {
    const holders = await getBirdeyeHolders(mintAddress, 10);
    return holders;
  } catch (error) {
    logWarning(`Failed to get holder data: ${error.message}`);
    return { success: false };
  }
}

/**
 * Get whale detection data
 */
async function getWhaleData(mintAddress) {
  try {
    return await detectWhales(mintAddress);
  } catch (error) {
    logWarning(`Failed to get whale data: ${error.message}`);
    return { hasWhales: false, whaleCount: 0 };
  }
}

/**
 * Get DexScreener data for volume analysis
 */
async function getDexData(mintAddress) {
  try {
    return await getDexScreenerToken(mintAddress);
  } catch (error) {
    logWarning(`Failed to get DEX data: ${error.message}`);
    return { success: false };
  }
}

/**
 * Get buyer composition analysis
 */
async function getBuyerComposition(mintAddress) {
  try {
    return await walletAnalyzer.analyzeBuyerComposition(mintAddress);
  } catch (error) {
    logWarning(`Failed to get buyer composition: ${error.message}`);
    return null;
  }
}

/**
 * Calculate rug risk based on creator history and holder distribution
 */
function calculateRugRisk(creatorProfile, holderData) {
  let riskScore = 0;
  const reasons = [];

  // Creator risk factors
  if (creatorProfile) {
    // Prior rugs
    if (creatorProfile.ruggedTokens > 0) {
      riskScore += creatorProfile.ruggedTokens * 25;
      reasons.push(`${creatorProfile.ruggedTokens} prior rug(s)`);
    }

    // High rug rate
    if (creatorProfile.rugRate > 0.3) {
      riskScore += 30;
      reasons.push(`${(creatorProfile.rugRate * 100).toFixed(0)}% rug rate`);
    }

    // Serial launcher with low success
    if (creatorProfile.totalTokens >= 5 && creatorProfile.graduationRate < 0.1) {
      riskScore += 20;
      reasons.push(`Serial launcher, low success`);
    }

    // Fresh creator (neutral - could be good or bad)
    if (creatorProfile.totalTokens === 0) {
      reasons.push('New creator');
    }

    // Trusted creator (reduces risk)
    if (creatorProfile.riskLevel === 'trusted') {
      riskScore -= 30;
      reasons.push('Trusted creator history');
    }
  } else {
    reasons.push('Creator unknown');
    riskScore += 10;
  }

  // Holder concentration risk
  if (holderData?.success && holderData.concentrationPercent) {
    const concentration = holderData.concentrationPercent;

    if (concentration > 70) {
      riskScore += 40;
      reasons.push(`Top 10 hold ${concentration.toFixed(0)}%`);
    } else if (concentration > 50) {
      riskScore += 25;
      reasons.push(`Top 10 hold ${concentration.toFixed(0)}%`);
    } else if (concentration > 30) {
      riskScore += 10;
    }
  }

  // Determine level
  let level;
  if (riskScore >= 50) {
    level = 'HIGH';
  } else if (riskScore >= 25) {
    level = 'MEDIUM';
  } else {
    level = 'LOW';
  }

  return {
    level,
    score: Math.max(0, Math.min(100, riskScore)),
    reason: reasons.length > 0 ? reasons[0] : 'No risk factors',
    factors: reasons
  };
}

/**
 * Calculate whale risk based on holder concentration
 */
function calculateWhaleRisk(holderData, whaleData) {
  let topFivePercent = 0;
  let level = 'UNKNOWN';
  const reasons = [];

  // Calculate top 5 holder concentration
  if (holderData?.success && holderData.holders) {
    const topFive = holderData.holders.slice(0, 5);
    topFivePercent = topFive.reduce((sum, h) => sum + (h.share || 0), 0);

    if (topFivePercent > 60) {
      level = 'HIGH';
      reasons.push(`Top 5 wallets control ${topFivePercent.toFixed(0)}%`);
    } else if (topFivePercent > 35) {
      level = 'MEDIUM';
      reasons.push(`Top 5 wallets hold ${topFivePercent.toFixed(0)}%`);
    } else {
      level = 'LOW';
      reasons.push(`Well distributed: top 5 = ${topFivePercent.toFixed(0)}%`);
    }
  }

  // Add whale activity info
  if (whaleData?.hasWhales) {
    reasons.push(`${whaleData.whaleCount} whale wallet(s)`);
    if (whaleData.largestBuy > 5000) {
      reasons.push(`Largest: $${(whaleData.largestBuy / 1000).toFixed(1)}K`);
    }
  }

  return {
    level,
    topFivePercent: Math.round(topFivePercent),
    whaleCount: whaleData?.whaleCount || 0,
    largestBuy: whaleData?.largestBuy || 0,
    reason: reasons.length > 0 ? reasons[0] : 'No whale data',
    factors: reasons
  };
}

/**
 * Analyze volume pattern from DEX data
 */
function analyzeVolumePattern(dexData) {
  if (!dexData?.success) {
    return {
      type: 'UNKNOWN',
      buyRatio: 0,
      reason: 'No volume data available'
    };
  }

  const buys = dexData.txns24h?.buys || 0;
  const sells = dexData.txns24h?.sells || 0;
  const total = buys + sells;

  if (total === 0) {
    return {
      type: 'UNKNOWN',
      buyRatio: 0,
      buys: 0,
      sells: 0,
      reason: 'No transactions'
    };
  }

  const buyRatio = sells > 0 ? buys / sells : buys;

  let type;
  let reason;

  if (buyRatio >= 2.0) {
    type = 'ACCUMULATION';
    reason = `Strong buying: ${buyRatio.toFixed(1)}:1 buy/sell`;
  } else if (buyRatio >= 1.2) {
    type = 'ACCUMULATION';
    reason = `Buyers dominant: ${buyRatio.toFixed(1)}:1`;
  } else if (buyRatio <= 0.5) {
    type = 'DISTRIBUTION';
    reason = `Heavy selling: ${(1/buyRatio).toFixed(1)}:1 sell/buy`;
  } else if (buyRatio <= 0.8) {
    type = 'DISTRIBUTION';
    reason = `Sellers dominant: ${(1/buyRatio).toFixed(1)}:1`;
  } else {
    type = 'NEUTRAL';
    reason = `Balanced: ${buyRatio.toFixed(1)}:1`;
  }

  return {
    type,
    buyRatio: Math.round(buyRatio * 10) / 10,
    buys,
    sells,
    volume24h: dexData.volume24h || 0,
    reason
  };
}

/**
 * Analyze smart money presence
 */
function analyzeSmartMoney(buyerComposition) {
  if (!buyerComposition) {
    return {
      count: 0,
      wallets: [],
      quality: 'unknown'
    };
  }

  return {
    count: buyerComposition.smartMoneyCount || 0,
    wallets: [], // Would contain wallet addresses if tracked
    botCount: buyerComposition.botCount || 0,
    retailCount: buyerComposition.retailCount || 0,
    quality: buyerComposition.quality || 'unknown'
  };
}

/**
 * Summarize creator history
 */
function summarizeCreatorHistory(creatorProfile) {
  if (!creatorProfile) {
    return {
      totalTokens: 0,
      graduated: 0,
      rugged: 0,
      successRate: 0,
      riskLevel: 'unknown'
    };
  }

  return {
    totalTokens: creatorProfile.totalTokens || 0,
    graduated: creatorProfile.graduatedTokens || 0,
    rugged: creatorProfile.ruggedTokens || 0,
    successRate: creatorProfile.graduationRate || 0,
    riskLevel: creatorProfile.riskLevel || 'unknown',
    recentLaunches: creatorProfile.recentLaunches || 0
  };
}

/**
 * Generate final trading signal based on all intelligence
 */
function generateTradingSignal(rugRisk, whaleRisk, volumePattern, creatorHistory, smartMoney) {
  let score = 50; // Neutral starting point
  const positives = [];
  const negatives = [];

  // Rug Risk (major factor)
  if (rugRisk.level === 'HIGH') {
    score -= 35;
    negatives.push('High rug risk');
  } else if (rugRisk.level === 'MEDIUM') {
    score -= 15;
    negatives.push('Moderate rug risk');
  } else if (rugRisk.level === 'LOW') {
    score += 10;
    positives.push('Low rug risk');
  }

  // Whale Risk
  if (whaleRisk.level === 'HIGH') {
    score -= 20;
    negatives.push('High whale concentration');
  } else if (whaleRisk.level === 'LOW') {
    score += 10;
    positives.push('Good distribution');
  }

  // Volume Pattern
  if (volumePattern.type === 'ACCUMULATION') {
    score += 20;
    positives.push('Accumulation pattern');
  } else if (volumePattern.type === 'DISTRIBUTION') {
    score -= 25;
    negatives.push('Distribution pattern');
  }

  // Creator History
  if (creatorHistory.riskLevel === 'trusted') {
    score += 20;
    positives.push('Trusted creator');
  } else if (creatorHistory.rugged > 0) {
    score -= 20;
    negatives.push('Creator has rugged before');
  }

  // Smart Money
  if (smartMoney.count >= 3) {
    score += 15;
    positives.push(`${smartMoney.count} smart money wallets`);
  } else if (smartMoney.quality === 'poor') {
    score -= 10;
    negatives.push('Bot-heavy buying');
  }

  // Determine action
  let action;
  let reason;

  if (score >= 70) {
    action = 'BUY';
    reason = positives.length > 0 ? positives[0] : 'Strong signals';
  } else if (score >= 45) {
    action = 'WATCH';
    // Pick the most important factor to watch
    if (whaleRisk.level === 'HIGH') {
      reason = 'Wait for holder distribution';
    } else if (volumePattern.type === 'NEUTRAL') {
      reason = 'Wait for volume direction';
    } else if (rugRisk.level === 'MEDIUM') {
      reason = 'Monitor for rug signals';
    } else {
      reason = 'Monitor for entry point';
    }
  } else {
    action = 'AVOID';
    reason = negatives.length > 0 ? negatives[0] : 'Too risky';
  }

  return {
    action,
    score: Math.max(0, Math.min(100, score)),
    reason,
    positives,
    negatives
  };
}

/**
 * Get default intelligence when analysis fails
 */
function getDefaultIntelligence() {
  return {
    rugRisk: { level: 'UNKNOWN', score: 0, reason: 'Analysis failed', factors: [] },
    whaleRisk: { level: 'UNKNOWN', topFivePercent: 0, reason: 'Analysis failed', factors: [] },
    smartMoney: { count: 0, wallets: [], quality: 'unknown' },
    buyerQuality: 'unknown',
    creatorHistory: { totalTokens: 0, graduated: 0, rugged: 0, successRate: 0, riskLevel: 'unknown' },
    volumePattern: { type: 'UNKNOWN', buyRatio: 0, reason: 'Analysis failed' },
    signal: { action: 'WATCH', score: 50, reason: 'Insufficient data' },
    analyzedAt: Date.now(),
    analysisTimeMs: 0
  };
}

/**
 * Quick risk check - fast version for filtering
 * Returns true if token should be avoided immediately
 */
export async function quickRiskCheck(mintAddress, tokenData = {}) {
  try {
    const creatorAddress = tokenData.creator_address || tokenData.creatorAddress;

    if (creatorAddress) {
      const profile = await creatorHistoryTracker.getCreatorProfile(creatorAddress);

      // Immediate reject if known rugger
      if (profile && profile.ruggedTokens >= 2) {
        return {
          shouldAvoid: true,
          reason: `Creator has ${profile.ruggedTokens} rugged tokens`
        };
      }

      // Immediate reject if very high rug rate
      if (profile && profile.rugRate > 0.5 && profile.totalTokens >= 3) {
        return {
          shouldAvoid: true,
          reason: `Creator rug rate: ${(profile.rugRate * 100).toFixed(0)}%`
        };
      }
    }

    return { shouldAvoid: false, reason: null };

  } catch (error) {
    return { shouldAvoid: false, reason: null };
  }
}

export default {
  analyzeTradingIntelligence,
  quickRiskCheck
};
