import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import {
  fetchTokenMetrics,
  hasPositiveMomentum,
  calculateMarketCapGrowth,
  calculateHolderGrowth,
  calculateVelocity,
  calculateMomentumScore
} from './marketDataFetcher.js';
import tokenTracker from './tokenTracker.js';
import dataHealthMonitor from './dataHealthMonitor.js';
import walletAnalyzer from './walletAnalyzer.js';
import capitalFlowTracker from './capitalFlowTracker.js';
import { calculateOpportunityScore, logOpportunityScore } from './opportunityScorer.js';
import { notificationManager } from '../notifications/notificationManager.js';
import { tradeRecommender } from '../companion/tradeRecommender.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import config from '../config.js';

/**
 * STAGE ONE: Viability Check (15 seconds after launch)
 * Using REAL blockchain data to determine if token is alive
 */
export async function runViabilityCheck(mintAddress, tokenData) {
  logInfo(`🔍 Viability check: ${tokenData.token.name}`);
  
  const metrics = await fetchTokenMetrics(mintAddress);
  
  if (!metrics) {
    tokenTracker.filterToken(mintAddress, 'metrics_fetch_failed');
    logWarning(`❌ ${tokenData.token.name} - failed to fetch metrics`);
    return false;
  }
  
  // Real viability criteria based on actual blockchain state (RELAXED thresholds)
  const hasMinTransactions = metrics.transactionCount >= 3; // Lowered from 5
  const hasMinHolders = metrics.holderCount >= 2;           // Lowered from 3
  const hasRecentActivity = metrics.lastTransactionTime &&
    (Date.now() - metrics.lastTransactionTime) < 60000; // Active in last minute

  const isViable = hasMinTransactions && hasMinHolders && hasRecentActivity;

  if (!isViable) {
    logWarning(`❌ ${tokenData.token.name} failed viability check`);
    logWarning(`   Transactions: ${metrics.transactionCount} (need 3+)`);
    logWarning(`   Holders: ${metrics.holderCount} (need 2+)`);
    logWarning(`   Recent activity: ${hasRecentActivity ? 'Yes' : 'No'}`);
    tokenTracker.filterToken(mintAddress, 'failed_viability_insufficient_activity');
    return false;
  }
  
  // Token is viable - promote to light monitoring
  tokenTracker.promoteToLightMonitoring(mintAddress, metrics);
  logSuccess(`✅ ${tokenData.token.name} passed viability check`);
  logSuccess(`   ${metrics.holderCount} holders | ${metrics.transactionCount} transactions | Mcap: $${(metrics.marketCap || 0).toFixed(2)}`);

  // Broadcast to dashboard
  dashboardWebSocket.broadcastTokenFiltered(tokenData.token, 'viability');

  return true;
}

/**
 * STAGE TWO: Momentum Check (2 minutes after launch)
 * Using REAL market data to assess growth momentum
 */
export async function runMomentumCheck(mintAddress, tokenData) {
  logInfo(`📈 Momentum check: ${tokenData.token.name}`);
  
  const currentMetrics = await fetchTokenMetrics(mintAddress);
  
  if (!currentMetrics) {
    tokenTracker.filterToken(mintAddress, 'momentum_check_fetch_failed');
    return false;
  }
  
  // Build metrics history for analysis
  const metricsHistory = [
    { timestamp: tokenData.lastCheck, ...tokenData.initialMetrics },
    { timestamp: Date.now(), ...currentMetrics }
  ];
  
  // Calculate real growth metrics
  const marketCapGrowth = calculateMarketCapGrowth(metricsHistory);
  const holderGrowth = calculateHolderGrowth(metricsHistory);
  const velocity = calculateVelocity(metricsHistory);
  const momentumScore = calculateMomentumScore(metricsHistory);
  
  // Momentum criteria based on real market behavior
  const hasMomentum = momentumScore >= 50; // Score of 50+ indicates momentum
  
  if (!hasMomentum) {
    logWarning(`❌ ${tokenData.token.name} insufficient momentum (score: ${momentumScore}/100)`);
    logWarning(`   Market cap: ${marketCapGrowth.toFixed(1)}% | Holders: +${holderGrowth} | Velocity: ${velocity.toFixed(1)} tx/min`);
    tokenTracker.filterToken(mintAddress, 'insufficient_momentum');
    return false;
  }
  
  // Analyze buyer composition for tokens showing momentum
  if (hasMomentum && momentumScore >= 50) {
    logInfo(`🔍 Analyzing buyer quality for promising token...`);
    
    const buyerComposition = await walletAnalyzer.analyzeBuyerComposition(mintAddress);
    
    // Add buyer composition to token data
    tokenData.buyerComposition = buyerComposition;
    
    // Adjust momentum assessment based on buyer quality
    if (buyerComposition.quality === 'poor') {
      logWarning(`⚠️ Buyer quality is POOR (${buyerComposition.botPercentage}% bots) - reducing confidence`);
      // Still promote but flag the quality concern
    } else if (buyerComposition.quality === 'excellent') {
      logSuccess(`🌟 Buyer quality is EXCELLENT (${buyerComposition.smartMoneyCount} smart money wallets)`);
    }
    
    // Check for capital rotations into this token
    const rotationCount = capitalFlowTracker.getRotationCount(mintAddress);
    if (rotationCount > 0) {
      logSuccess(`💱 ${rotationCount} capital rotation(s) detected into this token`);
      tokenData.rotationCount = rotationCount;
      
      // Send capital rotation notification if significant
      if (rotationCount >= 2) {
        await notificationManager.alertCapitalRotation(tokenData.token, rotationCount);
      }
    }
  }

  // Strong momentum detected - promote to active monitoring
  tokenTracker.promoteToActiveMonitoring(mintAddress, currentMetrics);
  logSuccess(`✅ ${tokenData.token.name} shows STRONG momentum (score: ${momentumScore}/100)`);
  logSuccess(`   Market cap: ${marketCapGrowth > 0 ? '+' : ''}${marketCapGrowth.toFixed(1)}% | Holders: +${holderGrowth} | Velocity: ${velocity.toFixed(1)} tx/min`);
  logSuccess(`   🎯 PROMOTED to active monitoring - high-potential token`);
  
  // Send momentum breakthrough notification
  await notificationManager.alertMomentumBreakthrough(tokenData.token, {
    marketCapGrowth,
    holderGrowth,
    velocity
  });
  
  // Broadcast to dashboard
  dashboardWebSocket.broadcastTokenFiltered(tokenData.token, 'momentum');
  
  return true;
}

/**
 * STAGE THREE: Active Monitoring Updates
 * Continuous metric tracking for high-potential tokens
 */
export async function updateActiveToken(mintAddress, tokenData) {
  const currentMetrics = await fetchTokenMetrics(mintAddress);
  
  if (!currentMetrics) {
    logWarning(`⚠️  Failed to update metrics for ${tokenData.token.name} - may filter if persists`);
    return false;
  }
  
  // Update the metrics history
  tokenTracker.updateActiveMetrics(mintAddress, currentMetrics);
  
  // Get full metrics history for momentum analysis
  const fullTokenData = tokenTracker.activeMonitoring.get(mintAddress);
  if (!fullTokenData) return false;
  
  const metricsHistory = fullTokenData.metricsHistory;
  const momentumScore = calculateMomentumScore(metricsHistory);
  const stillHasMomentum = hasPositiveMomentum(metricsHistory);
  
  // Log significant changes
  if (metricsHistory.length >= 2) {
    const recent = metricsHistory[metricsHistory.length - 1];
    const previous = metricsHistory[metricsHistory.length - 2];
    
    const mcapChange = recent.marketCap - previous.marketCap;
    const holderChange = recent.holderCount - previous.holderCount;
    
    if (Math.abs(mcapChange) > previous.marketCap * 0.1 || holderChange >= 3) {
      // Significant change worth logging
      logInfo(`📊 ${tokenData.token.name} update:`);
      logInfo(`   Market cap: $${recent.marketCap.toFixed(2)} (${mcapChange > 0 ? '+' : ''}${mcapChange.toFixed(2)})`);
      logInfo(`   Holders: ${recent.holderCount} (${holderChange > 0 ? '+' : ''}${holderChange})`);
      logInfo(`   Momentum score: ${momentumScore}/100`);
    }
  }
  
  // Check if losing momentum
  if (!stillHasMomentum && momentumScore < 30) {
    logWarning(`❄️  ${tokenData.token.name} losing momentum (score dropped to ${momentumScore}/100)`);
    // Could implement cooling period or immediate filtering
    tokenTracker.filterToken(mintAddress, 'momentum_lost');
    return false;
  }

  // Calculate opportunity score for actively monitored tokens
  const tokenWithScore = {
    ...tokenData,
    momentumScore,
    metricsHistory
  };

  const opportunityData = calculateOpportunityScore(tokenWithScore);

  // Log high-scoring opportunities
  if (opportunityData.score >= config.notifications.thresholds.highValueScore) {
    logSuccess(`🚨 HIGH-VALUE OPPORTUNITY: ${tokenData.token.name}`);
    logOpportunityScore(tokenData.token.name, opportunityData);
    
    // Send high-value opportunity notification
    await notificationManager.alertHighValueOpportunity(
      tokenData.token, 
      opportunityData
    );
    
    // Generate formal trade recommendation for exceptional opportunities (85+)
    if (opportunityData.score >= 85) {
      const currentPrice = metricsHistory[metricsHistory.length - 1]?.price || 
                          metricsHistory[metricsHistory.length - 1]?.marketCap / 1000000 || 
                          1.0; // Fallback price
      
      const recommendation = await tradeRecommender.generateRecommendation(
        tokenData.token,
        opportunityData,
        currentPrice
      );
      
      // Broadcast to dashboard
      dashboardWebSocket.broadcastRecommendation(recommendation);
      
      // Broadcast opportunity detection
      dashboardWebSocket.broadcastOpportunityDetected({
        tokenName: tokenData.token.name,
        mintAddress: mintAddress,
        opportunityScore: opportunityData.score,
        grade: opportunityData.grade,
        metaTrend: tokenData.metaTrend,
        confidence: recommendation.confidenceLevel
      });
    }
  } else if (opportunityData.score >= 75) {
    // Broadcast high-scoring opportunities even if not recommendation-worthy
    dashboardWebSocket.broadcastOpportunityDetected({
      tokenName: tokenData.token.name,
      mintAddress: mintAddress,
      opportunityScore: opportunityData.score,
      grade: opportunityData.grade,
      metaTrend: tokenData.metaTrend,
      confidence: 'MODERATE'
    });
  }

  // Store opportunity score for future reference
  tokenData.opportunityScore = opportunityData.score;
  tokenData.opportunityGrade = opportunityData.grade;
  
  return true;
}
