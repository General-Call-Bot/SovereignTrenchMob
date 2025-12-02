// decisionEngine.js - Comprehensive decision engine for trading signals
// Evaluates tokens and produces actionable trading recommendations

import { logInfo, logWarning, logError } from '../utils/logger.js';
import db from '../database/connection.js';

/**
 * Evaluate a token and generate trading signals and recommendations
 * @param {Object} tokenData - Basic token data (name, address, meta trend, etc.)
 * @param {Object} marketSignals - Market analysis data from marketSignalAnalyzer
 * @param {Object} historicalContext - Historical performance data for similar tokens
 * @returns {Object} Comprehensive trading signal with reasoning and position sizing
 */
export async function evaluateToken(tokenData, marketSignals, historicalContext = null) {
  try {
    // If we're missing critical data, return a cautious signal
    if (!tokenData || !marketSignals) {
      return createCautionSignal('Incomplete token data');
    }
    
    // Extract key data points for evaluation
    const {
      mint_address: mintAddress,
      name: tokenName,
      metaTrend,
      trendStatus
    } = tokenData;
    
    // Default values if meta trend is not available
    const inMetaTrend = !!metaTrend;
    const metaStatus = trendStatus || 'none';
    
    const {
      marketHeat = 0,
      uniqueBuyers = 0,
      transactionsPerMinute = 0,
      hasPrice = false,
      priceUSD = 0,
      hasWhales = false,
      whaleCount = 0,
      largestWhale = 0,
      liquidityUSD = 0,
      rugRisk = 'unknown',
      lpBurned = false,
      lpLocked = false
    } = marketSignals;
    
    // Create standardized historical context if not provided
    const history = historicalContext || await getHistoricalContext(metaTrend);
    
    // Calculate opportunity score components
    const metaTrendScore = calculateMetaTrendScore(metaTrend, metaStatus);
    const marketScore = calculateMarketScore(marketHeat, uniqueBuyers, transactionsPerMinute);
    const liquidityScore = calculateLiquidityScore(liquidityUSD, rugRisk, lpBurned, lpLocked);
    const whaleScore = calculateWhaleScore(hasWhales, whaleCount, largestWhale, liquidityUSD);
    const historicalScore = calculateHistoricalScore(history, metaTrend, marketHeat);
    
    // Calculate total opportunity score (0-100)
    const opportunityScore = Math.round(
      (metaTrendScore * 0.35) +  // Meta trend status (35%)
      (marketScore * 0.30) +     // Market heat (30%)
      (liquidityScore * 0.20) +  // Liquidity safety (20%)
      (whaleScore * 0.10) +      // Whale activity (10%)
      (historicalScore * 0.05)   // Historical performance (5%)
    );
    
    // Generate detailed reasoning for the score
    const reasoning = generateReasoning(
      tokenName,
      metaTrend,
      metaStatus,
      marketHeat,
      uniqueBuyers,
      transactionsPerMinute,
      hasPrice,
      priceUSD,
      liquidityUSD,
      rugRisk,
      lpBurned,
      lpLocked,
      hasWhales,
      whaleCount,
      largestWhale,
      history
    );
    
    // Determine signal level based on opportunity score
    const signalLevel = determineSignalLevel(opportunityScore, inMetaTrend, liquidityUSD, rugRisk);
    
    // Calculate recommended position size
    const positionSize = calculatePositionSize(signalLevel, opportunityScore);
    
    // Create the final signal object
    const signal = {
      mintAddress,
      tokenName,
      metaTrend,
      trendStatus: metaStatus,
      signalLevel,
      opportunityScore,
      reasoning,
      positionSizePercent: positionSize,
      factors: {
        metaTrendScore,
        marketScore,
        liquidityScore,
        whaleScore,
        historicalScore
      },
      marketData: {
        marketHeat,
        uniqueBuyers,
        transactionsPerMinute,
        hasPrice,
        priceUSD,
        liquidityUSD,
        rugRisk,
        lpBurned,
        lpLocked,
        hasWhales,
        whaleCount,
        largestWhale
      },
      historicalContext: {
        baseGraduationRate: history.baseGraduationRate,
        themeGraduationRate: history.themeGraduationRate,
        similarTokensCount: history.similarTokensCount
      }
    };
    
    // Log the decision
    logDecision(signal);
    
    // Save to database
    await saveTradeSignal(signal);
    
    return signal;
    
  } catch (error) {
    logError(`Failed to evaluate token ${tokenData?.name || 'unknown'}:`, error.message);
    return createCautionSignal(`Error in evaluation: ${error.message}`);
  }
}

/**
 * Calculate meta trend score component (0-100)
 */
function calculateMetaTrendScore(metaTrend, status) {
  if (!metaTrend) {
    return 30; // Base score for tokens not in a meta trend
  }
  
  // Score based on meta trend status
  switch (status) {
    case 'critical':
      return 100; // Maximum score for critical meta trends
    case 'hot':
      return 85; // High score for hot meta trends
    case 'emerging':
      return 70; // Good score for emerging meta trends
    case 'cooling':
      return 50; // Moderate score for cooling meta trends
    default:
      return 40; // Default score for tokens in a meta trend
  }
}

/**
 * Calculate market score component (0-100)
 */
function calculateMarketScore(marketHeat, uniqueBuyers, txPerMinute) {
  // Market heat is already 0-100
  const heatScore = marketHeat;
  
  // Calculate a buyer velocity factor (0-100)
  const buyerVelocityScore = Math.min(100, Math.round((uniqueBuyers * txPerMinute) / 5));
  
  // Weighted average (60% heat, 40% buyer velocity)
  return Math.round((heatScore * 0.6) + (buyerVelocityScore * 0.4));
}

/**
 * Calculate liquidity score component (0-100)
 */
function calculateLiquidityScore(liquidityUSD, rugRisk, lpBurned, lpLocked) {
  // If no liquidity, score is very low
  if (liquidityUSD <= 0) {
    return 10;
  }
  
  // Base score based on liquidity amount
  let liquidityAmount = 0;
  if (liquidityUSD >= 100000) liquidityAmount = 100;
  else if (liquidityUSD >= 50000) liquidityAmount = 80;
  else if (liquidityUSD >= 20000) liquidityAmount = 60;
  else if (liquidityUSD >= 10000) liquidityAmount = 50;
  else if (liquidityUSD >= 5000) liquidityAmount = 40;
  else if (liquidityUSD >= 1000) liquidityAmount = 30;
  else liquidityAmount = 20;
  
  // Adjust based on rug risk
  let riskMultiplier = 1.0;
  if (rugRisk === 'low' || lpBurned) {
    riskMultiplier = 1.25; // Bonus for low risk/burned LP
  } else if (rugRisk === 'high') {
    riskMultiplier = 0.6; // Penalty for high risk
  } else if (lpLocked) {
    riskMultiplier = 1.1; // Smaller bonus for locked LP
  }
  
  // Calculate final score
  const score = Math.round(liquidityAmount * riskMultiplier);
  
  // Ensure the score is within 0-100 range
  return Math.min(100, Math.max(0, score));
}

/**
 * Calculate whale score component (0-100)
 */
function calculateWhaleScore(hasWhales, whaleCount, largestWhale, liquidityUSD) {
  if (!hasWhales || whaleCount <= 0) {
    return 50; // Neutral if no whales
  }
  
  // Base score for whale presence
  let whaleBase = 60;
  
  // Adjust based on number of whales (more whales = better)
  if (whaleCount >= 5) whaleBase += 20;
  else if (whaleCount >= 3) whaleBase += 10;
  
  // Calculate whale to liquidity ratio
  // If a single whale has more than 50% of liquidity, that's risky
  let whaleRiskFactor = 0;
  if (liquidityUSD > 0 && largestWhale > 0) {
    const whaleRatio = largestWhale / liquidityUSD;
    if (whaleRatio > 0.5) whaleRiskFactor = -30;
    else if (whaleRatio > 0.3) whaleRiskFactor = -20;
    else if (whaleRatio > 0.1) whaleRiskFactor = -10;
  }
  
  // Calculate final score
  const score = whaleBase + whaleRiskFactor;
  
  // Ensure the score is within 0-100 range
  return Math.min(100, Math.max(0, score));
}

/**
 * Calculate historical score component (0-100)
 * Note: This is less important with meta trend detection
 */
function calculateHistoricalScore(historicalContext, metaTrend, marketHeat) {
  // Base score from 40-80 depending on market heat
  const baseScore = 40 + (marketHeat * 0.4);
  
  // Add bonus for tokens in meta trends - patterns have better graduation rates
  let metaTrendBonus = 0;
  if (metaTrend) {
    metaTrendBonus = 20;
  }
  
  // Calculate final score
  const score = Math.round(baseScore + metaTrendBonus);
  
  // Ensure the score is within 0-100 range
  return Math.min(100, Math.max(0, score));
}

/**
 * Determine signal level based on opportunity score
 */
function determineSignalLevel(opportunityScore, inMetaTrend, liquidityUSD, rugRisk) {
  // Apply safety restrictions first
  
  // If not in a meta trend, cap at WATCH - we prioritize meta trends
  if (!inMetaTrend) {
    if (opportunityScore >= 50) return 'WATCH';
    return opportunityScore >= 30 ? 'CAUTION' : 'AVOID';
  }
  
  // If no liquidity, cap at CAUTION
  if (liquidityUSD <= 0) {
    return opportunityScore >= 20 ? 'CAUTION' : 'AVOID';
  }
  
  // If high rug risk, cap at WATCH
  if (rugRisk === 'high') {
    if (opportunityScore >= 60) return 'WATCH';
    return opportunityScore >= 20 ? 'CAUTION' : 'AVOID';
  }
  
  // Normal signal determination based on opportunity score
  if (opportunityScore >= 80) return 'STRONG_BUY';
  if (opportunityScore >= 60) return 'BUY';
  if (opportunityScore >= 40) return 'WATCH';
  if (opportunityScore >= 20) return 'CAUTION';
  return 'AVOID';
}

/**
 * Calculate recommended position size based on signal level and score
 */
function calculatePositionSize(signalLevel, opportunityScore) {
  switch (signalLevel) {
    case 'STRONG_BUY':
      // 3-5% depending on how strong the score is
      return 3 + (Math.min(opportunityScore - 80, 20) / 10);
    
    case 'BUY':
      // 1-3% depending on how strong the score is
      return 1 + (Math.min(opportunityScore - 60, 20) / 10);
    
    case 'WATCH':
    case 'CAUTION':
    case 'AVOID':
      return 0;
    
    default:
      return 0;
  }
}

/**
 * Generate detailed reasoning for the recommendation
 */
function generateReasoning(
  tokenName,
  metaTrend,
  metaStatus,
  marketHeat,
  uniqueBuyers,
  txPerMinute,
  hasPrice,
  priceUSD,
  liquidityUSD,
  rugRisk,
  lpBurned,
  lpLocked,
  hasWhales,
  whaleCount,
  largestWhale,
  history
) {
  const reasoningParts = [];
  
  // Meta trend reasoning
  if (metaTrend) {
    switch (metaStatus) {
      case 'critical':
        reasoningParts.push(`Part of CRITICAL meta trend: ${metaTrend} (highest priority).`);
        break;
      case 'hot':
        reasoningParts.push(`Part of HOT meta trend: ${metaTrend} (high priority).`);
        break;
      case 'emerging':
        reasoningParts.push(`Part of EMERGING meta trend: ${metaTrend} (moderate priority).`);
        break;
      case 'cooling':
        reasoningParts.push(`Part of COOLING meta trend: ${metaTrend} (fading priority).`);
        break;
      default:
        reasoningParts.push(`Part of meta trend: ${metaTrend}.`);
    }
  } else {
    reasoningParts.push(`Not part of any active meta trend.`);
  }
  
  // Market activity reasoning
  if (marketHeat >= 85) {
    reasoningParts.push(`Exceptional market heat (${marketHeat}/100) indicating viral interest.`);
  } else if (marketHeat >= 70) {
    reasoningParts.push(`Strong market heat (${marketHeat}/100) with solid buying activity.`);
  } else if (marketHeat >= 50) {
    reasoningParts.push(`Moderate market heat (${marketHeat}/100) with decent activity.`);
  } else {
    reasoningParts.push(`Low market heat (${marketHeat}/100) with minimal buying activity.`);
  }
  
  // Buyer activity
  if (uniqueBuyers > 0) {
    reasoningParts.push(`${uniqueBuyers} unique buyers with ${txPerMinute.toFixed(1)} transactions per minute.`);
  }
  
  // Price information
  if (hasPrice) {
    reasoningParts.push(`Current price: $${priceUSD.toFixed(6)}.`);
  } else {
    reasoningParts.push(`No price data available yet.`);
  }
  
  // Liquidity and safety reasoning
  if (liquidityUSD > 0) {
    const safetyStatus = lpBurned ? 'burned (maximum safety)' : 
                         lpLocked ? 'locked (good safety)' : 'not locked or burned (caution)';
    
    reasoningParts.push(`$${liquidityUSD.toFixed(2)} in liquidity with LP ${safetyStatus}.`);
    reasoningParts.push(`Rug risk assessment: ${rugRisk.toUpperCase()}.`);
  } else {
    reasoningParts.push(`No liquidity data available - trade with extreme caution.`);
  }
  
  // Whale information
  if (hasWhales) {
    reasoningParts.push(`${whaleCount} whale wallet${whaleCount !== 1 ? 's' : ''} detected with largest buy of $${largestWhale.toFixed(2)}.`);
  } else {
    reasoningParts.push(`No whale activity detected.`);
  }
  
  // Meta trend graduation probability
  if (metaTrend && (metaStatus === 'hot' || metaStatus === 'critical')) {
    reasoningParts.push(`Tokens in ${metaStatus.toUpperCase()} meta trends have elevated graduation probability.`);
  }
  
  // Risk statement
  let riskStatement = 'Primary risks: ';
  const risks = [];
  
  if (!metaTrend) risks.push('not in active meta trend');
  if (liquidityUSD < 5000) risks.push('low liquidity');
  if (rugRisk === 'high') risks.push('high rug potential');
  if (whaleCount > 3) risks.push('concentrated whale holdings');
  if (uniqueBuyers < 15) risks.push('low buyer count');
  
  if (risks.length > 0) {
    riskStatement += risks.join(', ') + '.';
  } else {
    riskStatement += 'standard market volatility.';
  }
  
  reasoningParts.push(riskStatement);
  
  // Combine all reasoning parts
  return reasoningParts.join(' ');
}

/**
 * Create a cautious signal for when data is incomplete
 */
function createCautionSignal(reason) {
  return {
    signalLevel: 'CAUTION',
    opportunityScore: 30,
    reasoning: `Insufficient data for proper analysis: ${reason}`,
    positionSizePercent: 0,
    factors: {
      metaTrendScore: 30,
      marketScore: 30,
      liquidityScore: 30,
      whaleScore: 30,
      historicalScore: 30
    }
  };
}

/**
 * Get historical context for a meta trend
 * Note: Using same function but ignoring theme specifics
 */
async function getHistoricalContext(metaTrend) {
  try {
    // Default values if we can't get historical data
    const defaultContext = {
      baseGraduationRate: 0.02, // 2% baseline graduation rate
      themeGraduationRate: 0.02, // Default to baseline
      similarTokensCount: 0
    };
    
    // Just use 'ALL' for baseline in meta-trend system
    const baselineQuery = `
      SELECT 
        AVG(graduation_rate) as base_rate
      FROM 
        theme_snapshots 
      WHERE 
        theme = 'ALL' AND 
        time_window = '24h'
      GROUP BY 
        snapshot_time
      ORDER BY 
        snapshot_time DESC 
      LIMIT 1
    `;
    
    const baselineResult = await db.query(baselineQuery);
    
    // Provide simplified historical context for meta trend system
    const baseRate = baselineResult.rows.length > 0 ? 
      parseFloat(baselineResult.rows[0].base_rate) || defaultContext.baseGraduationRate :
      defaultContext.baseGraduationRate;
    
    // For meta trend tokens, we assume higher graduation rates
    const metaGradRate = metaTrend ? baseRate * 1.5 : baseRate;
    
    return {
      baseGraduationRate: baseRate,
      themeGraduationRate: metaGradRate,
      similarTokensCount: 0
    };
    
  } catch (error) {
    logWarning(`Failed to get historical context: ${error.message}`);
    return {
      baseGraduationRate: 0.02,
      themeGraduationRate: 0.02,
      similarTokensCount: 0
    };
  }
}

/**
 * Log decision to console in a clear format
 */
function logDecision(signal) {
  const {
    tokenName,
    metaTrend,
    trendStatus,
    signalLevel,
    opportunityScore,
    marketData
  } = signal;
  
  let emoji = '📊';
  switch (signalLevel) {
    case 'STRONG_BUY': emoji = '🚀'; break;
    case 'BUY': emoji = '💰'; break;
    case 'WATCH': emoji = '👀'; break;
    case 'CAUTION': emoji = '⚠️'; break;
    case 'AVOID': emoji = '🛑'; break;
  }
  
  logInfo(`${emoji} DECISION: "${tokenName}"`);
  logInfo(`   Signal: ${signalLevel} (Score: ${opportunityScore}/100)`);
  
  if (metaTrend) {
    logInfo(`   Meta Trend: ${metaTrend} (${trendStatus.toUpperCase()})`);
  } else {
    logInfo(`   Meta Trend: None detected`);
  }
  
  logInfo(`   Market Heat: ${marketData.marketHeat} | Buyers: ${marketData.uniqueBuyers} | Tx/min: ${marketData.transactionsPerMinute.toFixed(1)}`);
  
  if (marketData.liquidityUSD > 0) {
    logInfo(`   Liquidity: $${marketData.liquidityUSD.toFixed(2)} | Rug Risk: ${marketData.rugRisk}`);
  }
  
  if (marketData.hasWhales) {
    logInfo(`   Whales: ${marketData.whaleCount} | Largest: $${marketData.largestWhale.toFixed(2)}`);
  }
  
  if (signal.positionSizePercent > 0) {
    logInfo(`   Position Size: ${signal.positionSizePercent.toFixed(1)}% of portfolio`);
  }
}

/**
 * Save trade signal to database
 */
async function saveTradeSignal(signal) {
  try {
    // Validate required fields to avoid NOT NULL constraint violations
    if (!signal.mintAddress) {
      logError('Cannot save trade signal: missing token_mint value');
      return;
    }
    
    // Ensure opportunity score exists and is a valid number
    const opportunityScore = typeof signal.opportunityScore === 'number' ? 
      signal.opportunityScore : 
      (signal.opportunityScore ? parseInt(signal.opportunityScore) : 50);
    
    // Ensure we have a signal level
    const signalLevel = signal.signalLevel || 'CAUTION';

    const query = `
      INSERT INTO trade_signals (
        token_mint,
        signal_level,
        opportunity_score,
        meta_trend,
        trend_status,
        reasoning,
        position_size_percent,
        factors,
        created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
      ON CONFLICT (token_mint)
      DO UPDATE SET
        signal_level = $2,
        opportunity_score = $3,
        meta_trend = $4,
        trend_status = $5,
        reasoning = $6,
        position_size_percent = $7,
        factors = $8,
        created_at = NOW()
    `;
    
    const params = [
      signal.mintAddress,
      signalLevel,
      opportunityScore,
      signal.metaTrend || null,
      signal.trendStatus || null,
      signal.reasoning || '',
      signal.positionSizePercent || 0,
      JSON.stringify(signal.factors || {})
    ];
    
    await db.query(query, params);
    
  } catch (error) {
    logError(`Failed to save trade signal: ${error.message}`);
  }
}

export default { evaluateToken };
