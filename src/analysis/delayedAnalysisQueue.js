// delayedAnalysisQueue.js - Queues tokens for delayed market signal analysis
// Waits 60 seconds after token launch before analyzing on-chain activity

import { analyzeMarketSignals } from './marketSignalAnalyzer.js';
import { updateTokenThemeWithMarketSignals } from '../database/queries.js';
import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { broadcastTokenUpdate } from '../web/webServer.js';
import { recordToken, checkViralWithPrice } from './notificationEngine.js';
import contextManager from './contextManager.js';
import { fusePerception } from './perceptionFusion.js';
import { getTemporalContext } from './temporalContext.js';
import { evaluateToken } from './decisionEngine.js';

// Queue to hold tokens waiting for analysis
const analysisQueue = new Map();

// Track which tokens are being processed
const processingTokens = new Set();

// Track heat scores for trend analysis (60s vs 120s)
const heatHistory = new Map(); // { mint: { heat60s, heat120s, timestamp } }

// Track prices for trend analysis (60s vs 120s)
const priceHistory = new Map(); // { mint: { price60s, price120s, timestamp } }

/**
 * Add a token to the delayed analysis queue
 * @param {Object} tokenData - Token data from initial detection
 */
export function queueForDelayedAnalysis(tokenData) {
  const { mint, name, symbol, creator_address, theme, launched_at } = tokenData;
  
  // Store minimal data needed for re-analysis
  const queuedData = {
    mint,
    name,
    symbol,
    creator_address,
    initialTheme: theme,
    launched_at: launched_at || new Date(),
    queuedAt: Date.now()
  };
  
  analysisQueue.set(mint, queuedData);
  
  // Schedule analysis for 60 seconds from now
  setTimeout(async () => {
    await processDelayedAnalysis(mint);
  }, 60000); // 60 seconds
  
  logInfo(`⏰ Queued "${name}" for market signal analysis in 60s`);
}

/**
 * Process a token's delayed market analysis
 */
async function processDelayedAnalysis(mintAddress) {
  // Check if already processing
  if (processingTokens.has(mintAddress)) {
    return;
  }
  
  // Get queued data
  const queuedData = analysisQueue.get(mintAddress);
  if (!queuedData) {
    return; // Token was removed from queue
  }
  
  processingTokens.add(mintAddress);
  
  try {
    logInfo(`🔍 Analyzing market signals for "${queuedData.name}"...`);
    
    // Get market signals from blockchain
    const marketSignals = await analyzeMarketSignals(mintAddress, queuedData.name);
    
    // SPEED OPTIMIZATION: Skip re-analyzing theme, just add market data
    // The initial theme is already good - we just want to enrich it with market signals

    // Get current temporal context (now async)
    const temporalContext = await getTemporalContext();
    
    // Get token data to re-fuse perception with market signals
    const tokenData = {
      mint: mintAddress,
      name: queuedData.name,
      symbol: queuedData.symbol,
      creator_address: queuedData.creator_address,
      initialTheme: queuedData.initialTheme
    };
    
    // Retrieve token from context manager if available
    const tokenInMemory = contextManager.getRecentTokens().find(
      entry => entry.token.mintAddress === mintAddress
    );
    
    // Get the original theme data to re-fuse
    const originalPerception = tokenInMemory?.analysis || null;
    const themeResult = originalPerception ? {
      theme: originalPerception.theme,
      confidence: originalPerception.confidence,
      reasoning: originalPerception.reasoning,
      visionAnalysis: originalPerception.visionAnalysis
    } : {
      theme: queuedData.initialTheme,
      confidence: 0.75, // Default confidence
      reasoning: 'Initial theme classification'
    };
    
    // Get any social data that might be available
    const socialAnalysis = originalPerception?.socialScore ? {
      score: originalPerception.socialScore,
      website: tokenInMemory?.token?.website,
      telegram: tokenInMemory?.token?.telegram,
      twitter: tokenInMemory?.token?.twitter
    } : null;
    
    // Re-fuse perception with market signals for enhanced understanding
    const unifiedPerception = await fusePerception(
      tokenData,
      themeResult,
      marketSignals,
      socialAnalysis,
      originalPerception?.visionAnalysis || null,
      temporalContext
    );
    
    // Get relevant context for strategic decision-making
    const relevantContext = contextManager.getRelevantContext(tokenData);
    
    // Evaluate token for trading signals with enhanced context
    const decision = await evaluateToken(
      tokenData, 
      marketSignals, 
      relevantContext
    );
    
    // Update database with enhanced perception data
    const updateData = {
      mint: mintAddress,
      theme: unifiedPerception.primaryTheme,
      confidence: unifiedPerception.confidence,
      marketHeat: marketSignals.marketHeat,
      uniqueBuyers: marketSignals.uniqueBuyers,
      txVelocity: marketSignals.transactionsPerMinute,
      signalAgreement: unifiedPerception.signalAgreement?.score || null,
      signalConflicts: unifiedPerception.signalAgreement?.conflicts?.join('; ') || null,
      qualityAssessment: unifiedPerception.qualityAssessment?.recommendedAction || null,
      temporalRelevance: unifiedPerception.signals?.temporalRelevance?.isSeasonal || false,
      seasonalEvent: unifiedPerception.signals?.temporalRelevance?.relevantEvent || null,
      reasoning: unifiedPerception.perceptionSummary,
      // Include decision engine output
      signalLevel: decision?.signalLevel || null,
      opportunityScore: decision?.opportunityScore || null,
      tradingReasoning: decision?.reasoning || null
    };
    
    await updateTokenThemeWithMarketSignals(updateData);
    
    // Broadcast update to web dashboard with FULL enhanced market data
    broadcastTokenUpdate({
      mint: mintAddress,
      name: queuedData.name,
      theme: queuedData.initialTheme, // Keep original theme
      confidence: 0.85, // Market-validated confidence
      marketHeat: marketSignals.marketHeat,
      interpretation: marketSignals.interpretation,
      uniqueBuyers: marketSignals.uniqueBuyers || 0,
      txVelocity: marketSignals.transactionsPerMinute || 0,
      // ENHANCED FEATURES
      priceUSD: marketSignals.priceUSD || 0,
      hasPrice: marketSignals.hasPrice || false,
      whaleCount: marketSignals.whaleCount || 0,
      largestWhale: marketSignals.largestWhale || 0,
      hasWhales: marketSignals.hasWhales || false,
      liquidityUSD: marketSignals.liquidityUSD || 0,
      rugRisk: marketSignals.rugRisk || 'unknown',
      lpBurned: marketSignals.lpBurned || false,
      lpLocked: marketSignals.lpLocked || false,
      // HEAT TREND (will be null on first check, arrow on second check)
      heatTrend: null // No trend yet (first check at 60s)
    });
    
    // Store 60s heat score for trend analysis
    heatHistory.set(mintAddress, {
      heat60s: marketSignals.marketHeat,
      heat120s: null,
      timestamp: Date.now()
    });
    
    // Store 60s price for price trend analysis
    if (marketSignals.hasPrice) {
      priceHistory.set(mintAddress, {
        price60s: marketSignals.priceUSD,
        price120s: null,
        timestamp: Date.now()
      });
    }
    
    // Schedule SECOND check at 120s (60 seconds from now) for trend analysis
    setTimeout(async () => {
      await processHeatTrendAnalysis(mintAddress, queuedData.name);
    }, 60000); // Another 60 seconds (total = 120s from launch)
    
    // Record with market data for viral token detection
    recordToken({
      mint: mintAddress,
      name: queuedData.name,
      theme: queuedData.initialTheme,
      marketHeat: marketSignals.marketHeat,
      uniqueBuyers: marketSignals.uniqueBuyers || 0
    });
    
    // Update token in context manager with market signals and updated perception
    if (tokenInMemory) {
      tokenInMemory.analysis.marketSignals = marketSignals;
      tokenInMemory.analysis.decisionSignal = decision?.signalLevel || null;
      tokenInMemory.analysis.confidence = unifiedPerception.confidence;
      tokenInMemory.analysis.reasoning = unifiedPerception.perceptionSummary;
      contextManager.addToken(tokenInMemory.token, tokenInMemory.analysis);
    }
    
    // Log result with enhanced perception and decision
    if (marketSignals.hasData) {
      const emoji = marketSignals.marketHeat >= 60 ? '🔥' : marketSignals.marketHeat >= 30 ? '📈' : '📉';
      const signalEmoji = decision?.signalLevel === 'STRONG_BUY' ? '🚀' : 
                        decision?.signalLevel === 'BUY' ? '💰' : 
                        decision?.signalLevel === 'WATCH' ? '👀' : 
                        decision?.signalLevel === 'CAUTION' ? '⚠️' : '❌';
      
      logSuccess(`${emoji} "${queuedData.name}" → ${unifiedPerception.perceptionSummary}`);
      
      if (decision) {
        logInfo(`   ${signalEmoji} Signal: ${decision.signalLevel} | Score: ${decision.opportunityScore}/100`);
      }
    } else {
      logWarning(`⚠️ "${queuedData.name}" → No market data available yet`);
    }
    
  } catch (error) {
    logWarning(`Failed delayed analysis for ${queuedData.name}: ${error.message}`);
  } finally {
    // Cleanup
    analysisQueue.delete(mintAddress);
    processingTokens.delete(mintAddress);
  }
}

/**
 * Process heat AND price trend analysis at 120s
 * Compares heat and price at 60s vs 120s to show momentum
 */
async function processHeatTrendAnalysis(mintAddress, tokenName) {
  try {
    // Get stored 60s heat score
    const heatHist = heatHistory.get(mintAddress);
    if (!heatHist) {
      return; // No history stored, skip
    }
    
    logInfo(`📈 Checking trends (heat + price) for "${tokenName}"...`);
    
    // Get token from context manager if available
    const tokenInMemory = contextManager.getRecentTokens().find(
      entry => entry.token.mintAddress === mintAddress
    );
    
    // Re-analyze market signals at 120s
    const marketSignals = await analyzeMarketSignals(mintAddress, tokenName);
    
    if (!marketSignals.hasData) {
      logWarning(`⚠️ No market data for trend analysis on "${tokenName}"`);
      return;
    }
    
    // ===== HEAT TREND CALCULATION =====
    heatHist.heat120s = marketSignals.marketHeat;
    const heatChange = heatHist.heat120s - heatHist.heat60s;
    let heatTrend = '→'; // Flat (no change)
    
    if (heatChange > 5) {
      heatTrend = '↑'; // Heating up (>5 point increase)
    } else if (heatChange < -5) {
      heatTrend = '↓'; // Cooling down (>5 point decrease)
    }
    
    // ===== PRICE TREND CALCULATION =====
    let priceTrend = null;
    let priceChange = 0;
    let priceChangePercent = 0;
    
    const priceHist = priceHistory.get(mintAddress);
    if (priceHist && marketSignals.hasPrice) {
      // Store 120s price
      priceHist.price120s = marketSignals.priceUSD;
      
      // Calculate price change
      priceChange = priceHist.price120s - priceHist.price60s;
      priceChangePercent = (priceChange / priceHist.price60s) * 100;
      
      // Determine price trend arrow
      if (priceChangePercent > 10) {
        priceTrend = '📈'; // Pumping (+10% or more)
      } else if (priceChangePercent < -10) {
        priceTrend = '📉'; // Dumping (-10% or more)
      } else {
        priceTrend = '→'; // Stable
      }
    }
    
    // Get market mood from context manager
    const marketMood = contextManager.getMarketMood();
    
    // Prepare broadcast data with enhanced context
    const broadcastData = {
      mint: mintAddress,
      name: tokenName,
      marketHeat: marketSignals.marketHeat,
      interpretation: marketSignals.interpretation,
      uniqueBuyers: marketSignals.uniqueBuyers || 0,
      txVelocity: marketSignals.transactionsPerMinute || 0,
      // HEAT TREND
      heatTrend: heatTrend, // ↑ ↓ or →
      heatChange: heatChange, // Numeric change for UI
      // PRICE DATA & TREND
      priceUSD: marketSignals.priceUSD || 0,
      hasPrice: marketSignals.hasPrice || false,
      priceTrend: priceTrend, // 📈 📉 or →
      priceChange: priceChange, // Absolute dollar change
      priceChangePercent: priceChangePercent, // Percentage change
      // MARKET MOOD CONTEXT
      marketMood: marketMood.interpretation,
      marketActivity: marketMood.activityLevel,
      themeDiversity: marketMood.themeDiversity
    };
    
    // Add any decision signal if token was evaluated
    if (tokenInMemory?.analysis?.decisionSignal) {
      broadcastData.signalLevel = tokenInMemory.analysis.decisionSignal;
    }
    
    // Broadcast update with enhanced context
    broadcastTokenUpdate(broadcastData);
    
    // Log trends
    const heatEmoji = heatTrend === '↑' ? '🚀' : heatTrend === '↓' ? '📉' : '➡️';
    const priceLog = priceTrend ? 
      ` | Price: ${priceTrend} ${priceChangePercent > 0 ? '+' : ''}${priceChangePercent.toFixed(1)}%` : '';
    
    logInfo(`${heatEmoji} "${tokenName}" heat: ${heatHist.heat60s} → ${heatHist.heat120s} (${heatChange > 0 ? '+' : ''}${heatChange})${priceLog}`);
    
    // Check if token is viral (with price validation) - send AI notification if yes
    checkViralWithPrice({
      mint: mintAddress,
      name: tokenName,
      marketHeat: marketSignals.marketHeat,
      uniqueBuyers: marketSignals.uniqueBuyers || 0,
      priceChangePercent: priceChangePercent,
      priceUSD: marketSignals.priceUSD || 0,
      hasPrice: marketSignals.hasPrice || false,
      heatTrend: heatTrend
    });
    
    // Cleanup old history after 5 minutes to prevent memory leak
    setTimeout(() => {
      heatHistory.delete(mintAddress);
      priceHistory.delete(mintAddress);
    }, 5 * 60 * 1000);
    
  } catch (error) {
    logWarning(`Failed heat trend analysis for ${tokenName}: ${error.message}`);
  }
}

/**
 * Get queue statistics
 */
export function getQueueStats() {
  return {
    queueSize: analysisQueue.size,
    processing: processingTokens.size
  };
}

/**
 * Clear the queue (for testing)
 */
export function clearQueue() {
  analysisQueue.clear();
  processingTokens.clear();
}

export default { queueForDelayedAnalysis, getQueueStats, clearQueue };
