import { calculateMomentumScore } from './marketDataFetcher.js';
import { logInfo, logSuccess } from '../utils/logger.js';

/**
 * Calculate comprehensive opportunity score (0-100)
 * Combines momentum, meta trend strength, and wallet intelligence
 */
export function calculateOpportunityScore(tokenData) {
  let score = 0;
  const breakdown = {};
  
  // Component 1: Momentum (0-35 points)
  const momentumScore = tokenData.momentumScore || calculateMomentumScore(tokenData.metricsHistory || []);
  const momentumPoints = Math.min(35, (momentumScore / 100) * 35);
  score += momentumPoints;
  breakdown.momentum = momentumPoints.toFixed(1);
  
  // Component 2: Meta Trend Strength (0-25 points - BONUS)
  // Tokens can score high without meta trends, this is just a bonus
  if (tokenData.trendStatus === 'critical') {
    score += 25;
    breakdown.metaTrend = '25 (critical meta)';
  } else if (tokenData.trendStatus === 'hot') {
    score += 18;
    breakdown.metaTrend = '18 (hot meta)';
  } else if (tokenData.trendStatus === 'emerging') {
    score += 10;
    breakdown.metaTrend = '10 (emerging meta)';
  } else {
    breakdown.metaTrend = '0 (no meta - organic)';
  }
  
  // Component 3: Position in Trend (0-15 points)
  // Early positions score higher (tokens 1-5 in trend are best)
  const position = tokenData.positionInTrend || 999;
  if (position <= 3) {
    score += 15; // Very early
  } else if (position <= 5) {
    score += 12; // Early
  } else if (position <= 8) {
    score += 8; // Mid-trend
  } else {
    score += 3; // Late to trend
  }
  breakdown.position = position <= 3 ? 15 : (position <= 5 ? 12 : (position <= 8 ? 8 : 3));
  
  // Component 4: Buyer Quality (0-25 points)
  if (tokenData.buyerComposition) {
    const bc = tokenData.buyerComposition;
    
    if (bc.quality === 'excellent') {
      score += 25;
      breakdown.buyerQuality = 25;
    } else if (bc.quality === 'good') {
      score += 18;
      breakdown.buyerQuality = 18;
    } else if (bc.quality === 'mixed') {
      score += 10;
      breakdown.buyerQuality = 10;
    } else {
      score += 5; // Poor quality still gets minimal points
      breakdown.buyerQuality = 5;
    }
    
    // Bonus for capital rotations
    if (tokenData.rotationCount && tokenData.rotationCount > 0) {
      const rotationBonus = Math.min(10, tokenData.rotationCount * 3);
      score += rotationBonus;
      breakdown.rotationBonus = rotationBonus;
    }
  } else {
    breakdown.buyerQuality = 0;
  }
  
  // Cap at 100
  score = Math.min(100, Math.round(score));
  
  return {
    score,
    breakdown,
    grade: getGrade(score)
  };
}

function getGrade(score) {
  if (score >= 85) return 'A+ (Exceptional)';
  if (score >= 75) return 'A (Excellent)';
  if (score >= 65) return 'B (Good)';
  if (score >= 50) return 'C (Moderate)';
  return 'D (Weak)';
}

export function logOpportunityScore(tokenName, opportunityData) {
  const { score, breakdown, grade } = opportunityData;
  
  logSuccess(`🎯 OPPORTUNITY SCORE: ${score}/100 - Grade: ${grade}`);
  logInfo(`   Momentum: ${breakdown.momentum}/35`);
  logInfo(`   Meta Trend: ${breakdown.metaTrend}/25`);
  logInfo(`   Position: ${breakdown.position}/15`);
  logInfo(`   Buyer Quality: ${breakdown.buyerQuality}/25`);
  if (breakdown.rotationBonus) {
    logInfo(`   Rotation Bonus: +${breakdown.rotationBonus}`);
  }
}
