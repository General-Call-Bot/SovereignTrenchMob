import express from 'express';
import metaTrendTracker from '../analysis/metaTrendTracker.js';
import tokenTracker from '../analysis/tokenTracker.js';
import { logInfo, logWarning, logSuccess } from '../utils/logger.js';
import { tradeOutcomeTracker } from '../learning/tradeOutcomeTracker.js';
import { outcomeTracker } from '../learning/outcomeTracker.js';
import { weightOptimizer } from '../learning/weightOptimizer.js';
import { userPositionTracker } from '../learning/userPositionTracker.js';
import { tradeRecommender } from '../companion/tradeRecommender.js';
import tradeExecutionWorkflow from '../companion/tradeExecutionWorkflow.js';
import portfolioManager from '../companion/portfolioManager.js';
import alertAggregator from '../analysis/alertAggregator.js';
import { companionChat } from '../ai/companionChat.js';
import { marketContext } from '../ai/marketContext.js';
import config from '../config.js';
import { runtimeConfig } from '../config/runtimeConfig.js';

// Phase 4: Wallet and trading imports
import { walletManager } from '../wallet/walletManager.js';
import { tradeExecutor } from '../trading/tradeExecutor.js';
import { getSolPrice } from '../utils/freeApiClients.js';
import { autoExitManager } from '../trading/autoExitManager.js';

// Mode system imports
import { modeManager } from '../modes/modeManager.js';
import { scanningMode } from '../modes/scanningMode.js';
import { warMode } from '../modes/warMode.js';

// Autonomous trading imports
import { autonomousTrader } from '../trading/autonomousTrader.js';
import { decisionEngine } from '../trading/decisionEngine.js';
import { executionRouter } from '../trading/executionRouter.js';
import { paperExecutor } from '../trading/paperExecutor.js';
import { graduationMonitor } from '../trading/graduationMonitor.js';
import { trailingStopManager } from '../trading/trailingStopManager.js';
import { getActivePositions, getPosition, getPositionStats, getMode } from '../trading/positionAccessor.js';

/**
 * Dashboard API - Expose intelligence data to frontend
 */

const router = express.Router();

// Pool address cache for GeckoTerminal (reduces API calls)
const poolAddressCache = new Map();
const POOL_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

// System status endpoint - provides overall health and statistics
router.get('/status', (req, res) => {
  const metaStats = metaTrendTracker.getTrendSummary();
  const trackerStats = tokenTracker.getStats();
  const portfolioStats = portfolioManager.getPortfolioSummary();
  const modeStats = modeManager.getStats();
  const scanStats = scanningMode.getStats();

  res.json({
    connected: true,
    timestamp: Date.now(),
    mode: {
      current: modeStats.currentMode,
      isWarMode: modeStats.isWarMode,
      activePosition: modeStats.activePosition,
      warModeCount: modeStats.warModeCount
    },
    scanning: {
      currentlyTracking: scanStats.currentlyTracking,
      maxTokens: scanStats.maxTokens,
      isPaused: scanStats.isPaused,
      lifeConfirmed: scanStats.lifeConfirmedCount,
      tokensAdded: scanStats.tokensAdded,
      tokensDiscarded: scanStats.tokensDiscarded
    },
    metaTrends: {
      active: metaStats.totalActive,
      critical: metaStats.critical,
      hot: metaStats.hot,
      emerging: metaStats.emerging
    },
    filtering: {
      viabilityQueue: trackerStats.viabilityQueue,
      lightMonitoring: trackerStats.lightMonitoring,
      activeMonitoring: trackerStats.activeMonitoring,
      filtered: trackerStats.filtered
    },
    portfolio: {
      activePositions: portfolioStats.openPositions,
      allocatedCapital: portfolioStats.allocatedCapital,
      availableCapital: portfolioStats.availableCapital,
      totalPnLPercent: portfolioStats.totalPnLPercent
    }
  });
});

// Mode status endpoint - get current mode and war mode position details
router.get('/mode', (req, res) => {
  const modeStats = modeManager.getStats();
  const scanStats = scanningMode.getStats();
  const warPosition = warMode.getPositionSummary();

  res.json({
    mode: modeStats.currentMode,
    isWarMode: modeStats.isWarMode,
    scanning: {
      isPaused: scanStats.isPaused,
      tracked: scanStats.currentlyTracking,
      maxTokens: scanStats.maxTokens,
      lifeConfirmed: scanStats.lifeConfirmedCount
    },
    war: warPosition ? {
      active: true,
      ...warPosition
    } : {
      active: false
    },
    timestamp: Date.now()
  });
});

// Force reset mode to scanning (use when stuck)
router.post('/mode/force-reset', (req, res) => {
  console.log(`🔄 [API] Force reset mode requested`);
  const wasWarMode = modeManager.isWarMode();
  const result = modeManager.forceResetToScanningMode();

  // Also resume scanning mode
  scanningMode.resume();

  res.json({
    success: result,
    previousMode: wasWarMode ? 'WAR' : 'SCANNING',
    currentMode: modeManager.getMode(),
    message: result ? 'Mode reset to SCANNING' : 'Reset failed'
  });
});

// Debug diagnostics endpoint
router.get('/debug/diagnostics', (req, res) => {
  const modeStats = modeManager.getStats();
  const scanStats = scanningMode.getStats();
  const trackerStats = tokenTracker.getStats();
  const alertStats = {
    activeAlerts: alertAggregator.activeAlerts?.size || 0,
    notifiedAlerts: alertAggregator.notifiedAlerts?.size || 0,
    alertHistory: alertAggregator.alertHistory?.length || 0
  };

  console.log(`🔍 [API] Diagnostics requested`);

  res.json({
    timestamp: Date.now(),
    mode: {
      current: modeStats.currentMode,
      isWarMode: modeStats.isWarMode,
      activePosition: modeStats.activePosition
    },
    scanning: {
      isPaused: scanStats.isPaused,
      tracked: scanStats.currentlyTracking,
      maxTokens: scanStats.maxTokens,
      tokensAdded: scanStats.tokensAdded,
      tokensDiscarded: scanStats.tokensDiscarded,
      lifeConfirmed: scanStats.lifeConfirmed
    },
    tokenTracker: {
      viabilityQueue: trackerStats.viabilityQueue,
      lightMonitoring: trackerStats.lightMonitoring,
      activeMonitoring: trackerStats.activeMonitoring,
      filtered: trackerStats.filtered
    },
    alerts: alertStats,
    diagnosis: getDiagnosis(modeStats, scanStats, trackerStats, alertStats)
  });
});

// Helper function to diagnose common issues
function getDiagnosis(modeStats, scanStats, trackerStats, alertStats) {
  const issues = [];

  if (modeStats.isWarMode) {
    issues.push('⚔️ WAR MODE ACTIVE - Analysis is paused. Use /api/dashboard/mode/force-reset to reset.');
  }

  if (scanStats.isPaused) {
    issues.push('⏸️ Scanning Mode is paused - Not accepting new tokens.');
  }

  if (trackerStats.activeMonitoring === 0) {
    if (trackerStats.viabilityQueue > 0 || trackerStats.lightMonitoring > 0) {
      issues.push(`📊 No tokens in active monitoring yet. ${trackerStats.viabilityQueue} in queue, ${trackerStats.lightMonitoring} in light monitoring. Wait for them to graduate.`);
    } else {
      issues.push('📭 No tokens being tracked at all. Check pump.fun WebSocket connection.');
    }
  }

  if (alertStats.activeAlerts === 0 && trackerStats.activeMonitoring > 0) {
    issues.push('⚠️ Tokens are being monitored but no alerts yet. Wait for price/volume signals.');
  }

  if (issues.length === 0) {
    issues.push('✅ System appears healthy. Alerts should be flowing to dashboard.');
  }

  return issues;
}

// Test alert endpoint - inject a test alert to verify pipeline
router.post('/debug/test-alert', (req, res) => {
  console.log(`🧪 [API] Test alert requested`);

  const testMint = `TEST_${Date.now()}`;
  const testCard = {
    mintAddress: testMint,
    tokenName: 'TEST TOKEN',
    tokenSymbol: 'TEST',
    compositeScore: 75,
    signals: [
      { type: 'test_signal', severity: 'high', message: 'Test signal to verify pipeline', timestamp: Date.now() }
    ],
    signalCount: 1,
    lastUpdate: Date.now(),
    createdAt: Date.now(),
    metaTrend: null,
    priceUSD: 0.000001,
    marketCapSol: 10
  };

  // Add to alertAggregator
  alertAggregator.activeAlerts.set(testMint, testCard);

  // Broadcast via WebSocket
  alertAggregator.broadcastCardUpdate(testCard);

  res.json({
    success: true,
    message: 'Test alert injected and broadcasted',
    testMint,
    note: 'Check your dashboard for the test alert. It will expire in 10 minutes.'
  });
});

// Get scanning mode tokens
router.get('/scanning/tokens', (req, res) => {
  const tokens = scanningMode.getTrackedTokens();
  const stats = scanningMode.getStats();

  res.json({
    tokens: tokens.map(t => ({
      mintAddress: t.mintAddress,
      tokenName: t.tokenName,
      tokenSymbol: t.tokenSymbol,
      lifeConfirmed: t.lifeConfirmed,
      metaTrend: t.metaTrend,
      holderGrowth: t.currentHolders - t.initialHolders,
      mcapGrowth: t.initialMcap > 0
        ? ((t.currentMcap - t.initialMcap) / t.initialMcap) * 100
        : 0,
      ageSeconds: Math.round((Date.now() - t.addedAt) / 1000),
      lastUpdate: t.lastUpdate
    })),
    stats
  });
});

// Meta trends endpoint - returns all active trends with details
router.get('/meta-trends', (req, res) => {
  const trends = metaTrendTracker.getActiveTrends();
  
  res.json({
    trends: trends.map(trend => {
      const ageMinutes = Math.round((Date.now() - trend.startedAt) / 60000);
      const velocity = trend.tokensMatched.length / Math.max(1, ageMinutes);
      
      return {
        name: trend.name,
        status: trend.status,
        tokenCount: trend.tokensMatched.length,
        ageMinutes,
        velocity,
        description: trend.description,
        tokens: trend.tokensMatched.slice(-10).map(t => ({
          name: t.name,
          mintAddress: t.mintAddress,
          timestamp: t.timestamp
        }))
      };
    })
  });
});

// Opportunities endpoint - returns high-scoring tokens
router.get('/opportunities', (req, res) => {
  const activeTokens = tokenTracker.getActivelyMonitoredTokens();
  
  const opportunities = activeTokens
    .filter(t => t.opportunityScore && t.opportunityScore >= 65)
    .sort((a, b) => b.opportunityScore - a.opportunityScore)
    .slice(0, 20)
    .map(t => ({
      mintAddress: t.token.mint_address,
      tokenName: t.token.name,
      opportunityScore: t.opportunityScore,
      grade: t.opportunityGrade,
      scoreBreakdown: t.scoreBreakdown || {},
      metaTrend: t.metaTrend,
      trendStatus: t.trendStatus,
      positionInTrend: t.positionInTrend,
      buyerQuality: t.buyerComposition?.quality,
      botPercentage: t.buyerComposition?.botPercentage,
      rotationCount: t.rotationCount || 0,
      currentPrice: t.currentPrice,
      marketCap: t.marketCap,
      holderCount: t.holderCount,
      lastUpdate: t.lastUpdate
    }));
  
  res.json({ opportunities });
});

// Active positions endpoint - returns current positions with P&L
// FIXED: Use positionAccessor for mode-aware position retrieval (paper/live/shadow)
router.get('/positions', (req, res) => {
  const positions = getActivePositions();
  const stats = getPositionStats();
  const mode = getMode();
  
  res.json({
    positions: positions.map(pos => ({
      id: pos.id || `${mode}_${pos.mintAddress}`,
      tokenName: pos.tokenName,
      tokenSymbol: pos.tokenSymbol,
      mintAddress: pos.mintAddress,
      entryPrice: pos.entryPrice,
      entryPriceSOL: pos.entryPriceSOL,
      currentPrice: pos.currentPrice,
      currentPriceSOL: pos.currentPriceSOL,
      highPrice: pos.highPrice,
      highPriceSOL: pos.highPriceSOL,
      plPercent: pos.pnlPercent,
      pnlPercent: pos.pnlPercent,
      plAmount: pos.pnlSOL,
      pnlSOL: pos.pnlSOL,
      drawdownPercent: pos.drawdownPercent,
      drawdownFromHigh: pos.drawdownFromHigh,
      positionSize: pos.amountSOL,
      amountSOL: pos.amountSOL,
      tokensHeld: pos.tokensHeld,
      holdTime: pos.holdTimeMs || (Date.now() - (pos.entryTime || Date.now())),
      holdTimeMs: pos.holdTimeMs,
      entryTime: pos.entryTime,
      metaTrend: pos.metaTrend,
      compositeScore: pos.compositeScore,
      velocity: pos.velocity || pos.currentVelocity,
      holders: pos.holders || pos.currentHolders,
      status: pos.status || 'active',
      source: pos.source || mode,
      type: pos.type || mode
    })),
    stats,
    mode,
    count: positions.length
  });
});

// Recommendations endpoint - returns active trade recommendations
router.get('/recommendations', (req, res) => {
  const recommendations = tradeRecommender.getActiveRecommendations();
  
  res.json({
    recommendations: recommendations.map(rec => ({
      id: rec.id,
      tokenName: rec.tokenName,
      mintAddress: rec.mintAddress,
      action: rec.recommendedAction,
      confidence: rec.confidenceLevel,
      opportunityScore: rec.opportunityScore,
      scoreGrade: rec.scoreGrade,
      currentPrice: rec.currentPrice,
      suggestedPositionSize: rec.suggestedPositionSize,
      stopLoss: rec.suggestedStopLoss,
      takeProfit: rec.suggestedTakeProfit,
      reasons: rec.reasons,
      risks: rec.risks,
      metaTrend: rec.metaTrend,
      timestamp: rec.timestamp
    }))
  });
});

// Learning insights endpoint - returns performance statistics
router.get('/learning', (req, res) => {
  const analysis = tradeOutcomeTracker.analyzeSignalPerformance();
  
  if (!analysis) {
    return res.json({ insufficient_data: true });
  }
  
  res.json({
    totalTrades: analysis.totalTrades,
    winRate: analysis.winRate,
    avgScoreWinners: analysis.avgScoreWinners,
    avgScoreLosers: analysis.avgScoreLosers,
    avgPositionWinners: analysis.avgPositionWinners,
    avgPositionLosers: analysis.avgPositionLosers,
    buyerQualityWinRates: {
      excellent: analysis.excellentBuyerWinRate,
      good: analysis.goodBuyerWinRate,
      mixed: analysis.mixedBuyerWinRate,
      poor: analysis.poorBuyerWinRate
    }
  });
});

// Portfolio summary endpoint
router.get('/portfolio', (req, res) => {
  const summary = portfolioManager.getPortfolioSummary();
  
  res.json(summary);
});

// Workflows endpoint - returns active trade execution workflows
router.get('/workflows', (req, res) => {
  const workflows = tradeExecutionWorkflow.getAllWorkflows();

  res.json({
    workflows: workflows.map(wf => ({
      id: wf.id,
      tokenName: wf.tokenName,
      mintAddress: wf.mintAddress,
      stage: wf.stage,
      status: wf.status,
      entryComplete: wf.entryComplete,
      exitComplete: wf.exitComplete,
      positionSize: wf.positionSize,
      riskProfile: wf.riskProfile,
      targetEntryPrice: wf.targetEntryPrice,
      currentPrice: wf.currentPrice,
      entryPrice: wf.entryPrice,
      stopLossPrice: wf.stopLossPrice,
      takeProfitPrice: wf.takeProfitPrice,
      currentPnLPercent: wf.currentPnLPercent,
      lastUpdate: wf.lastUpdate,
      metaTrend: wf.metaTrend,
      startTime: wf.startTime,
      entryTime: wf.entryTime,
      exitTime: wf.exitTime,
      milestones: wf.milestones
    }))
  });
});

// ============================================
// LEARNING SYSTEM ENDPOINTS
// ============================================

// Learning stats endpoint - returns outcome tracking and signal performance data
router.get('/learning/stats', (req, res) => {
  // Get outcome tracker stats
  const outcomeStats = outcomeTracker.getStats();

  // Get weight optimizer stats
  const learningStats = weightOptimizer.getOutcomeLearningStats();

  // Get current signal weights
  const currentWeights = alertAggregator.signalWeights;

  res.json({
    tracking: {
      activeTracking: outcomeStats.activeTracking,
      scheduledChecks: outcomeStats.scheduledChecks,
      completedTotal: outcomeStats.completedTotal
    },
    performance: {
      totalTracked: learningStats.totalTracked,
      winRate: learningStats.winRate,
      rugRate: learningStats.rugRate,
      winners: learningStats.winners,
      losers: learningStats.losers,
      rugs: learningStats.rugs
    },
    signals: {
      topSignals: learningStats.topSignals,
      worstSignals: learningStats.worstSignals,
      currentWeights: currentWeights
    },
    adjustments: learningStats.recentAdjustments,
    timestamp: Date.now()
  });
});

// Active tracking records endpoint - shows what alerts are currently being tracked
router.get('/learning/tracking', (req, res) => {
  const records = outcomeTracker.getActiveRecords();

  res.json({
    count: records.length,
    records: records.map(r => ({
      alertId: r.alertId,
      tokenName: r.tokenName,
      mintAddress: r.mintAddress,
      alertedAt: r.alertedAt,
      ageMinutes: Math.round((Date.now() - r.alertedAt) / 60000),
      initialScore: r.initial?.compositeScore || 0,
      signals: r.signals,
      outcomesRecorded: Object.keys(r.outcomes || {}).length,
      outcomes: r.outcomes
    }))
  });
});

// Completed outcomes endpoint - shows historical outcome data
router.get('/learning/outcomes', async (req, res) => {
  const limit = parseInt(req.query.limit) || 50;

  try {
    const outcomes = await outcomeTracker.loadCompletedOutcomes(limit);

    res.json({
      count: outcomes.length,
      outcomes: outcomes.map(o => ({
        alertId: o.alertId,
        tokenName: o.tokenName,
        mintAddress: o.mintAddress,
        alertedAt: o.alertedAt,
        signals: o.signals,
        maxGain: o.maxGain,
        maxLoss: o.maxLoss,
        wasWinner: o.wasWinner,
        wasRug: o.wasRug
      }))
    });
  } catch (error) {
    res.json({ error: error.message, outcomes: [] });
  }
});

// Signal performance endpoint - detailed signal analysis
router.get('/learning/signals', (req, res) => {
  const stats = weightOptimizer.getOutcomeLearningStats();

  res.json({
    signalStats: stats.signalStats,
    currentWeights: alertAggregator.signalWeights,
    topPerformers: stats.topSignals,
    worstPerformers: stats.worstSignals
  });
});

// Force optimization endpoint - manually trigger weight optimization
router.post('/learning/optimize', async (req, res) => {
  try {
    const adjustments = await weightOptimizer.runOutcomeOptimization();

    res.json({
      success: true,
      adjustments: adjustments || [],
      newWeights: alertAggregator.signalWeights
    });
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

// ============================================
// USER POSITION TRACKING ENDPOINTS
// ============================================

// Enter a new position ("I'm In This" button)
router.post('/positions/enter', async (req, res) => {
  try {
    const { mintAddress, entryPrice, amount, amountType, tokenData } = req.body;

    console.log('[DEBUG] /positions/enter received:', JSON.stringify({ mintAddress, entryPrice, amount, amountType, tokenData }, null, 2));

    // Validate required fields - use explicit checks to allow entryPrice of 0
    const missingFields = [];
    if (!mintAddress) missingFields.push('mintAddress');
    if (entryPrice === undefined || entryPrice === null) missingFields.push('entryPrice');
    if (!amount || amount <= 0) missingFields.push('amount');

    if (missingFields.length > 0) {
      console.log('[DEBUG] Missing fields:', missingFields);
      return res.status(400).json({
        success: false,
        error: `Missing required fields: ${missingFields.join(', ')}`
      });
    }

    // Ensure tokenData is a valid object with required fields
    const safeTokenData = tokenData && typeof tokenData === 'object' ? { ...tokenData } : {};

    // Ensure tokenName exists (fallback to "Unknown" if missing)
    if (!safeTokenData.tokenName && !safeTokenData.name) {
      safeTokenData.tokenName = 'Unknown';
      safeTokenData.tokenSymbol = '???';
    }
    console.log('[DEBUG] safeTokenData:', safeTokenData);

    const position = await userPositionTracker.enterPosition({
      mintAddress,
      entryPrice: parseFloat(entryPrice),
      amount: parseFloat(amount),
      amountType: amountType || 'SOL',
      tokenData: safeTokenData
    });

    // Validate position was created successfully
    if (!position) {
      console.error('❌ Failed to create position - position object is null');
      return res.status(400).json({
        success: false,
        error: 'Failed to create position'
      });
    }

    // === ACTIVATE WAR MODE ===
    console.log(`\n⚔️ ═══════════════════════════════════════════════════`);
    console.log(`⚔️  ACTIVATING WAR MODE FOR: ${position.tokenName || 'Unknown'}`);
    console.log(`⚔️ ═══════════════════════════════════════════════════\n`);

    // Pause scanning - focus 100% on this position
    console.log('⚔️ [1/3] Pausing scanning mode...');
    scanningMode.pause();
    console.log('⚔️ [1/3] ✓ Scanning mode paused');

    // Enter War Mode in mode manager
    console.log('⚔️ [2/3] Entering war mode in mode manager...');
    await modeManager.enterWarMode({
      mintAddress,
      tokenName: position.tokenName,
      entryPrice: parseFloat(entryPrice),
      amount: parseFloat(amount)
    });
    console.log('⚔️ [2/3] ✓ Mode manager in WAR mode');

    // Activate War Mode for real-time trade tracking
    // CRITICAL: Pass tokenName from position since safeTokenData may be empty
    console.log('⚔️ [3/3] Activating war mode trade tracking...');
    const warModeTokenData = {
      ...safeTokenData,
      tokenName: position.tokenName,
      tokenSymbol: position.tokenSymbol || safeTokenData.tokenSymbol || '???'
    };
    console.log('⚔️ [3/3] tokenData for warMode:', warModeTokenData);

    await warMode.activate(
      mintAddress,
      warModeTokenData,
      parseFloat(entryPrice),
      parseFloat(amount)
    );
    console.log('⚔️ [3/3] ✓ War mode activated with trade stream subscription');

    res.json({
      success: true,
      position,
      mode: 'WAR',
      message: `Entered position in ${position.tokenName} - WAR MODE ACTIVATED`
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Exit a position
router.post('/positions/exit', async (req, res) => {
  try {
    const { mintAddress, exitPrice } = req.body;

    if (!mintAddress) {
      return res.status(400).json({
        success: false,
        error: 'Missing required field: mintAddress'
      });
    }

    const mode = executionRouter.getMode();
    let result;
    
    // Route to correct executor based on mode
    if (mode === 'paper' || mode === 'shadow') {
      // Check if position exists in paper executor
      const paperPosition = paperExecutor.getPosition(mintAddress);
      if (paperPosition) {
        // Manual sell - sell 100% at current price
        result = paperExecutor.executeSell(
          mintAddress,
          100, // 100% of position
          paperPosition.currentPrice || exitPrice,
          'manual_exit'
        );
        
        if (result.success) {
          // Deactivate War Mode if active
          let exitData = null;
          if (warMode.isActive() && warMode.position?.mintAddress === mintAddress) {
            exitData = await warMode.deactivate(paperPosition.currentPrice);
          }
          
          // Resume scanning
          scanningMode.resume();
          
          return res.json({
            success: true,
            position: result,
            mode: 'SCANNING',
            source: 'paper',
            message: `PAPER: Exited ${paperPosition.tokenName} with ${result.pnlPercent >= 0 ? '+' : ''}${result.pnlPercent?.toFixed(1) || 0}%`
          });
        }
      }
    }
    
    if (mode === 'live' || mode === 'shadow') {
      // Live exit via userPositionTracker
      const position = await userPositionTracker.exitPosition(
        mintAddress,
        exitPrice ? parseFloat(exitPrice) : null
      );

      // === DEACTIVATE WAR MODE ===
      let exitData = null;
      if (warMode.isActive() && warMode.position?.mintAddress === mintAddress) {
        exitData = await warMode.deactivate(position.exitPrice);
      }

      // Exit War Mode in mode manager
      await modeManager.exitWarMode({
        pnlPercent: position.pnlPercent,
        exitPrice: position.exitPrice,
        ...exitData
      });

      // Resume scanning
      scanningMode.resume();

      return res.json({
        success: true,
        position,
        mode: 'SCANNING',
        source: 'live',
        message: `LIVE: Exited ${position.tokenName} with ${position.pnlPercent >= 0 ? '+' : ''}${position.pnlPercent.toFixed(1)}%`
      });
    }
    
    res.status(404).json({ success: false, error: 'No position found for this mint address' });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Partial sell (take profits)
router.post('/positions/partial-sell', async (req, res) => {
  try {
    const { mintAddress, percent } = req.body;

    if (!mintAddress || !percent) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: mintAddress, percent'
      });
    }

    const position = userPositionTracker.getPosition(mintAddress);
    if (!position) {
      return res.status(404).json({
        success: false,
        error: 'Position not found'
      });
    }

    // For now, simulate partial sell by logging and returning info
    // In real trading, this would execute a sell order
    const sellAmount = (position.amountSOL || 0) * (percent / 100);
    const pnlPercent = position.pnlPercent || 0;
    const pnlSOL = (sellAmount * pnlPercent) / 100;

    res.json({
      success: true,
      tokenName: position.tokenName,
      percentSold: percent,
      amountSoldSOL: sellAmount,
      pnlPercent: pnlPercent,
      pnlSOL: pnlSOL,
      message: `Sold ${percent}% of ${position.tokenName} at ${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(1)}% (${pnlSOL >= 0 ? '+' : ''}${pnlSOL.toFixed(4)} SOL)`
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Get all active positions - Mode-aware (paper/live/shadow)
router.get('/positions/active', (req, res) => {
  // Use unified position accessor - returns positions from correct source
  const positions = getActivePositions();
  const stats = getPositionStats();
  const mode = getMode();

  res.json({
    count: positions.length,
    positions,
    stats,
    mode, // Include current mode
    source: stats.source // 'paper', 'live', or 'shadow'
  });
});

// Get position by mint address - Mode-aware
router.get('/positions/:mintAddress', (req, res) => {
  // Use unified position accessor - checks both paper and live based on mode
  const position = getPosition(req.params.mintAddress);

  if (!position) {
    return res.status(404).json({
      success: false,
      error: 'Position not found'
    });
  }

  res.json({ success: true, position, source: position.source });
});

// Get trade history
router.get('/positions/history', async (req, res) => {
  const limit = parseInt(req.query.limit) || 50;

  try {
    const trades = await userPositionTracker.loadTradeHistory(limit);
    const stats = userPositionTracker.getStats();

    res.json({
      count: trades.length,
      trades,
      stats
    });
  } catch (error) {
    res.json({ error: error.message, trades: [] });
  }
});

// Get position stats
router.get('/positions/stats', (req, res) => {
  const stats = userPositionTracker.getStats();
  res.json(stats);
});

// ============================================
// PRICE CHART DATA ENDPOINT
// ============================================

// Get historical chart data (OHLCV candles) using GeckoTerminal API
router.get('/chart/history/:mintAddress', async (req, res) => {
  const { mintAddress } = req.params;
  const timeframe = parseInt(req.query.timeframe) || 1; // 1, 5, or 15 minutes

  console.log(`[Chart API] Fetching GeckoTerminal history for ${mintAddress.slice(0, 8)}... (${timeframe}m)`);

  try {
    // Step 1: Get pool address (check cache first)
    let poolAddress = null;
    const cached = poolAddressCache.get(mintAddress);

    if (cached && Date.now() - cached.timestamp < POOL_CACHE_TTL) {
      poolAddress = cached.address;
      console.log(`[Chart API] Using cached pool: ${poolAddress.slice(0, 8)}...`);
    } else {
      // Fetch pool address from GeckoTerminal
      const poolsUrl = `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mintAddress}/pools`;
      console.log(`[Chart API] Fetching pools from: ${poolsUrl}`);

      const poolsRes = await fetch(poolsUrl);
      const poolsData = await poolsRes.json();

      console.log(`[Chart API] GeckoTerminal pools response:`, poolsData.data?.length || 0, 'pools found');

      if (!poolsData.data?.length) {
        console.log('[Chart API] No pools found on GeckoTerminal');
        return res.json({ success: false, error: 'No liquidity pool found', candles: [] });
      }

      // Get the first (most liquid) pool
      poolAddress = poolsData.data[0].attributes?.address;

      if (!poolAddress) {
        // Try alternate structure
        poolAddress = poolsData.data[0].id?.split('_')[1];
      }

      if (!poolAddress) {
        console.log('[Chart API] Could not extract pool address from response');
        return res.json({ success: false, error: 'Could not find pool address', candles: [] });
      }

      // Cache the pool address
      poolAddressCache.set(mintAddress, { address: poolAddress, timestamp: Date.now() });
      console.log(`[Chart API] Cached new pool: ${poolAddress.slice(0, 8)}...`);
    }

    // Step 2: Fetch OHLCV candles from the pool
    const ohlcvUrl = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${poolAddress}/ohlcv/minute?aggregate=${timeframe}&limit=100`;
    console.log(`[Chart API] Fetching OHLCV from: ${ohlcvUrl}`);

    const ohlcvRes = await fetch(ohlcvUrl);
    const ohlcvData = await ohlcvRes.json();

    console.log(`[Chart API] GeckoTerminal OHLCV response:`, ohlcvData.data?.attributes?.ohlcv_list?.length || 0, 'candles');

    if (!ohlcvData.data?.attributes?.ohlcv_list?.length) {
      console.log('[Chart API] No OHLCV data returned');
      return res.json({ success: false, error: 'No candle data available', candles: [] });
    }

    // Step 3: Format for Lightweight Charts
    // GeckoTerminal format: [timestamp_ms, open, high, low, close, volume]
    const rawCandles = ohlcvData.data.attributes.ohlcv_list;

    const candles = rawCandles.map(c => ({
      time: Math.floor(c[0] / 1000), // Convert ms to seconds for Lightweight Charts
      open: parseFloat(c[1]),
      high: parseFloat(c[2]),
      low: parseFloat(c[3]),
      close: parseFloat(c[4]),
      volume: parseFloat(c[5]) || 0
    })).sort((a, b) => a.time - b.time); // Sort ascending by time

    // Create volume bars
    const volumes = candles.map(c => ({
      time: c.time,
      value: c.volume,
      color: c.close >= c.open ? '#22c55e33' : '#ef444433'
    }));

    // Log first and last candle for debugging
    console.log(`[Chart API] Formatted ${candles.length} candles`);
    console.log(`[Chart API] First candle:`, candles[0]);
    console.log(`[Chart API] Last candle:`, candles[candles.length - 1]);
    console.log(`[Chart API] Price range: $${Math.min(...candles.map(c => c.low)).toFixed(10)} - $${Math.max(...candles.map(c => c.high)).toFixed(10)}`);

    res.json({
      success: true,
      candles,
      volumes,
      source: 'geckoterminal',
      pool: poolAddress
    });
  } catch (error) {
    console.error('[Chart API] GeckoTerminal error:', error);
    res.json({ success: false, error: error.message, candles: [] });
  }
});

// ============================================
// TRADE ANALYTICS ENDPOINT (Phase 3)
// ============================================

// Analytics endpoint - comprehensive trade history analysis
router.get('/analytics', async (req, res) => {
  const days = parseInt(req.query.days) || 30;
  const metaTrend = req.query.metaTrend;

  try {
    // Load trade history
    const trades = await userPositionTracker.loadTradeHistory(500);
    const cutoffDate = Date.now() - (days * 24 * 60 * 60 * 1000);

    // Filter by date range and optionally by meta trend
    let filteredTrades = trades.filter(t => t.entryTime >= cutoffDate);
    if (metaTrend) {
      filteredTrades = filteredTrades.filter(t => t.metaTrend === metaTrend);
    }

    // Calculate summary stats
    const totalTrades = filteredTrades.length;
    const winners = filteredTrades.filter(t => (t.pnlPercent || 0) > 0);
    const losers = filteredTrades.filter(t => (t.pnlPercent || 0) <= 0);
    const winRate = totalTrades > 0 ? ((winners.length / totalTrades) * 100).toFixed(1) : '0';

    const totalPnLSOL = filteredTrades.reduce((sum, t) => sum + (t.pnlSOL || 0), 0);
    const totalPnLUSD = filteredTrades.reduce((sum, t) => sum + (t.pnlUSD || 0), 0);
    const avgHoldTimeMs = totalTrades > 0
      ? filteredTrades.reduce((sum, t) => sum + (t.holdTimeMs || 0), 0) / totalTrades
      : 0;

    // Find best and worst trades
    const sortedByPnl = [...filteredTrades].sort((a, b) => (b.pnlPercent || 0) - (a.pnlPercent || 0));
    const bestTrade = sortedByPnl[0] || null;
    const worstTrade = sortedByPnl[sortedByPnl.length - 1] || null;

    // Build time series (daily aggregation)
    const dailyMap = new Map();
    let cumulativePnL = 0;

    for (const trade of filteredTrades.sort((a, b) => a.entryTime - b.entryTime)) {
      const date = new Date(trade.entryTime).toISOString().split('T')[0];
      if (!dailyMap.has(date)) {
        dailyMap.set(date, {
          date,
          trades: 0,
          wins: 0,
          losses: 0,
          pnlSOL: 0,
          pnlUSD: 0,
          cumulativePnL: 0
        });
      }
      const day = dailyMap.get(date);
      day.trades++;
      if ((trade.pnlPercent || 0) > 0) day.wins++;
      else day.losses++;
      day.pnlSOL += trade.pnlSOL || 0;
      day.pnlUSD += trade.pnlUSD || 0;
      cumulativePnL += trade.pnlSOL || 0;
      day.cumulativePnL = cumulativePnL;
    }
    const timeSeries = Array.from(dailyMap.values());

    // Breakdown by meta trend
    const byMetaTrend = {};
    for (const trade of filteredTrades) {
      const trend = trade.metaTrend || 'Unknown';
      if (!byMetaTrend[trend]) {
        byMetaTrend[trend] = { trades: 0, wins: 0, pnlSOL: 0, avgPnlPercent: 0, totalPnlPercent: 0 };
      }
      byMetaTrend[trend].trades++;
      if ((trade.pnlPercent || 0) > 0) byMetaTrend[trend].wins++;
      byMetaTrend[trend].pnlSOL += trade.pnlSOL || 0;
      byMetaTrend[trend].totalPnlPercent += trade.pnlPercent || 0;
    }
    for (const trend of Object.keys(byMetaTrend)) {
      const data = byMetaTrend[trend];
      data.winRate = data.trades > 0 ? ((data.wins / data.trades) * 100).toFixed(1) : '0';
      data.avgPnlPercent = data.trades > 0 ? (data.totalPnlPercent / data.trades).toFixed(1) : '0';
      delete data.totalPnlPercent;
    }

    // Breakdown by signal (from outcome tracker data)
    const outcomeStats = weightOptimizer.getOutcomeLearningStats();
    const bySignal = {};
    if (outcomeStats.signalStats) {
      for (const [signal, stats] of Object.entries(outcomeStats.signalStats)) {
        bySignal[signal] = {
          occurrences: stats.total || 0,
          winRate: stats.winRate ? (stats.winRate * 100).toFixed(1) : '0',
          avgPnl: stats.avgGain?.toFixed(1) || '0',
          eliteRate: stats.eliteRate ? (stats.eliteRate * 100).toFixed(1) : '0'
        };
      }
    }

    // Risk metrics
    let maxConsecutiveWins = 0, maxConsecutiveLosses = 0;
    let currentWinStreak = 0, currentLossStreak = 0;
    let winGains = [], lossGains = [];
    let maxDrawdown = 0, currentDrawdown = 0, peak = 0;

    for (const trade of filteredTrades.sort((a, b) => a.entryTime - b.entryTime)) {
      const pnl = trade.pnlPercent || 0;

      // Track streaks
      if (pnl > 0) {
        currentWinStreak++;
        currentLossStreak = 0;
        maxConsecutiveWins = Math.max(maxConsecutiveWins, currentWinStreak);
        winGains.push(pnl);
      } else {
        currentLossStreak++;
        currentWinStreak = 0;
        maxConsecutiveLosses = Math.max(maxConsecutiveLosses, currentLossStreak);
        lossGains.push(Math.abs(pnl));
      }

      // Track drawdown
      peak = Math.max(peak, cumulativePnL);
      currentDrawdown = peak > 0 ? ((peak - cumulativePnL) / peak) * 100 : 0;
      maxDrawdown = Math.max(maxDrawdown, currentDrawdown);
    }

    const averageWin = winGains.length > 0
      ? (winGains.reduce((a, b) => a + b, 0) / winGains.length).toFixed(1)
      : '0';
    const averageLoss = lossGains.length > 0
      ? (lossGains.reduce((a, b) => a + b, 0) / lossGains.length).toFixed(1)
      : '0';

    const totalGains = winGains.reduce((a, b) => a + b, 0);
    const totalLosses = lossGains.reduce((a, b) => a + b, 0);
    const profitFactor = totalLosses > 0 ? (totalGains / totalLosses).toFixed(2) : 'N/A';

    res.json({
      summary: {
        totalTrades,
        winRate,
        winners: winners.length,
        losers: losers.length,
        totalPnLSOL: totalPnLSOL.toFixed(4),
        totalPnLUSD: totalPnLUSD.toFixed(2),
        avgHoldTimeMs: Math.round(avgHoldTimeMs),
        avgHoldTimeFormatted: formatDuration(avgHoldTimeMs),
        bestTrade: bestTrade ? {
          token: bestTrade.tokenName,
          pnlPercent: bestTrade.pnlPercent?.toFixed(1),
          pnlSOL: bestTrade.pnlSOL?.toFixed(4)
        } : null,
        worstTrade: worstTrade ? {
          token: worstTrade.tokenName,
          pnlPercent: worstTrade.pnlPercent?.toFixed(1),
          pnlSOL: worstTrade.pnlSOL?.toFixed(4)
        } : null
      },
      timeSeries,
      byMetaTrend,
      bySignal,
      riskMetrics: {
        profitFactor,
        maxConsecutiveWins,
        maxConsecutiveLosses,
        averageWin,
        averageLoss,
        maxDrawdown: maxDrawdown.toFixed(1)
      },
      filters: {
        days,
        metaTrend: metaTrend || null
      },
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Helper function to format duration
function formatDuration(ms) {
  if (!ms || ms <= 0) return '0m';
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainingMins = minutes % 60;
  if (hours < 24) return `${hours}h ${remainingMins}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

// ============================================
// AI CHAT ENDPOINT (Full Market Intelligence)
// ============================================

// Enhanced chat endpoint with full market context
router.post('/chat', async (req, res) => {
  try {
    const { message } = req.body;

    if (!message) {
      return res.status(400).json({
        success: false,
        error: 'Missing message'
      });
    }

    // Use the new CompanionChat with full market context
    const response = await companionChat.processMessage(message);

    res.json({
      success: true,
      response: response.text,
      context: response.context,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Market context endpoint - get full context for debugging/display
router.get('/context', async (req, res) => {
  try {
    const context = await marketContext.buildContext();
    res.json({
      success: true,
      context,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================
// WALLET MANAGEMENT ENDPOINTS (Phase 4)
// ============================================

// Get wallet status
router.get('/wallet/status', (req, res) => {
  const status = walletManager.getStatus();
  res.json({
    success: true,
    ...status,
    timestamp: Date.now()
  });
});

// Create new wallet
router.post('/wallet/create', async (req, res) => {
  try {
    const { password } = req.body;

    if (!password) {
      return res.status(400).json({
        success: false,
        error: 'Password is required'
      });
    }

    const result = await walletManager.createWallet(password);

    res.json({
      success: true,
      ...result,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Unlock existing wallet
router.post('/wallet/unlock', async (req, res) => {
  try {
    const { password } = req.body;

    if (!password) {
      return res.status(400).json({
        success: false,
        error: 'Password is required'
      });
    }

    const publicKey = await walletManager.loadWallet(password);

    res.json({
      success: true,
      publicKey,
      message: 'Wallet unlocked successfully',
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Lock wallet
router.post('/wallet/lock', (req, res) => {
  walletManager.lockWallet();

  res.json({
    success: true,
    message: 'Wallet locked',
    timestamp: Date.now()
  });
});

// Get wallet balance
router.get('/wallet/balance', async (req, res) => {
  try {
    const balance = await walletManager.getBalance();
    const publicKey = walletManager.getPublicKey();

    res.json({
      success: true,
      publicKey: publicKey?.toBase58(),
      balanceSOL: balance,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Get token balance
router.get('/wallet/token/:mintAddress', async (req, res) => {
  try {
    const balance = await walletManager.getTokenBalance(req.params.mintAddress);

    res.json({
      success: true,
      mintAddress: req.params.mintAddress,
      balance,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Export private key (requires password verification)
router.post('/wallet/export', async (req, res) => {
  try {
    const { password } = req.body;

    if (!password) {
      return res.status(400).json({
        success: false,
        error: 'Password is required for export'
      });
    }

    const privateKey = await walletManager.exportPrivateKey(password);

    res.json({
      success: true,
      privateKey,
      format: 'base58',
      warning: 'Keep this key secure! Anyone with this key has full control of your wallet.',
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Delete wallet (requires password verification)
router.post('/wallet/delete', async (req, res) => {
  try {
    const { password } = req.body;

    if (!password) {
      return res.status(400).json({
        success: false,
        error: 'Password is required to delete wallet'
      });
    }

    await walletManager.deleteWallet(password);

    res.json({
      success: true,
      message: 'Wallet deleted permanently',
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Refresh session (prevent timeout)
router.post('/wallet/refresh', (req, res) => {
  walletManager.refreshSession();

  res.json({
    success: true,
    message: 'Session refreshed',
    timestamp: Date.now()
  });
});

// ============================================
// TRADING CONTROLS - Live Dashboard Adjustments
// ============================================

// Get current trading settings
router.get('/trading/settings', (req, res) => {
  const settings = runtimeConfig.get('trading') || {};
  const mode = executionRouter.getMode();
  const walletUnlocked = walletManager.isUnlocked();
  
  // Return flat structure that frontend expects
  res.json({
    success: true,
    mode: mode,
    currentMode: mode,
    positionSize: settings.positionSize || 0.375,
    autoTradingEnabled: settings.enabled ?? true,
    walletUnlocked,
    walletStatus: walletUnlocked ? 'unlocked' : 'locked',
    walletAddress: walletUnlocked ? walletManager.getPublicKey()?.toBase58() : null,
    minScore: settings.minScore || 35,
    maxPositions: settings.maxPositions || 1,
    stopLossPercent: settings.stopLossPercent || -20,
    settings: settings,
    timestamp: Date.now()
  });
});

// Update trading settings (position size, mode, etc.)
router.post('/trading/settings', async (req, res) => {
  try {
    const { positionSize, mode, enabled, minScore, maxPositions, stopLossPercent } = req.body;
    
    const updates = {};
    
    // Validate and apply position size (0.01 - 2.0 SOL)
    if (positionSize !== undefined) {
      const size = parseFloat(positionSize);
      if (size < 0.01 || size > 2.0) {
        return res.status(400).json({ 
          success: false, 
          error: 'Position size must be between 0.01 and 2.0 SOL' 
        });
      }
      updates['trading.positionSize'] = size;
    }
    
    // Validate and apply mode
    if (mode !== undefined) {
      if (!['paper', 'live', 'shadow'].includes(mode)) {
        return res.status(400).json({ 
          success: false, 
          error: 'Mode must be paper, live, or shadow' 
        });
      }
      
      // If switching to live mode, require wallet to be unlocked
      if (mode === 'live' && !walletManager.isUnlocked()) {
        return res.status(400).json({ 
          success: false, 
          error: 'Wallet must be unlocked to enable live trading' 
        });
      }
      
      updates['trading.mode'] = mode;
      executionRouter.setMode(mode);
    }
    
    // Validate enabled toggle
    if (enabled !== undefined) {
      updates['trading.enabled'] = !!enabled;
    }
    
    // Validate min score (1-100)
    if (minScore !== undefined) {
      const score = parseInt(minScore);
      if (score < 1 || score > 100) {
        return res.status(400).json({ 
          success: false, 
          error: 'Min score must be between 1 and 100' 
        });
      }
      updates['trading.minScore'] = score;
    }
    
    // Validate max positions (1-5)
    if (maxPositions !== undefined) {
      const max = parseInt(maxPositions);
      if (max < 1 || max > 5) {
        return res.status(400).json({ 
          success: false, 
          error: 'Max positions must be between 1 and 5' 
        });
      }
      updates['trading.maxPositions'] = max;
    }
    
    // Validate stop loss (-50 to -1)
    if (stopLossPercent !== undefined) {
      const sl = parseFloat(stopLossPercent);
      if (sl > -1 || sl < -50) {
        return res.status(400).json({ 
          success: false, 
          error: 'Stop loss must be between -1% and -50%' 
        });
      }
      updates['trading.stopLossPercent'] = sl;
    }
    
    // Apply all updates
    await runtimeConfig.setMultiple(updates);
    
    // Log the change
    logInfo(`📊 Trading settings updated: ${JSON.stringify(updates)}`);
    
    res.json({
      success: true,
      message: 'Trading settings updated',
      updates,
      currentSettings: runtimeConfig.get('trading'),
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Quick toggle: Enable/disable auto trading
router.post('/trading/toggle', async (req, res) => {
  try {
    const current = runtimeConfig.get('trading.enabled');
    const newValue = !current;
    
    await runtimeConfig.set('trading.enabled', newValue);
    
    logInfo(`🔄 Auto trading ${newValue ? 'ENABLED' : 'DISABLED'}`);
    
    res.json({
      success: true,
      enabled: newValue,
      message: `Auto trading ${newValue ? 'enabled' : 'disabled'}`,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Quick switch: Paper <-> Live mode
router.post('/trading/mode/:mode', async (req, res) => {
  try {
    const { mode } = req.params;
    
    if (!['paper', 'live', 'shadow'].includes(mode)) {
      return res.status(400).json({ 
        success: false, 
        error: 'Mode must be paper, live, or shadow' 
      });
    }
    
    // If switching to live, require wallet
    if (mode === 'live' && !walletManager.isUnlocked()) {
      return res.status(400).json({ 
        success: false, 
        error: 'Unlock wallet first to enable live trading',
        walletRequired: true
      });
    }
    
    await runtimeConfig.set('trading.mode', mode);
    executionRouter.setMode(mode);
    
    logInfo(`🔄 Trading mode switched to: ${mode.toUpperCase()}`);
    
    res.json({
      success: true,
      mode,
      message: `Switched to ${mode} trading mode`,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Quick adjust: Position size
router.post('/trading/position-size/:size', async (req, res) => {
  try {
    const size = parseFloat(req.params.size);
    
    if (isNaN(size) || size < 0.01 || size > 2.0) {
      return res.status(400).json({ 
        success: false, 
        error: 'Position size must be between 0.01 and 2.0 SOL' 
      });
    }
    
    await runtimeConfig.set('trading.positionSize', size);
    
    logInfo(`📊 Position size set to: ${size} SOL`);
    
    res.json({
      success: true,
      positionSize: size,
      message: `Position size set to ${size} SOL`,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// ============================================
// TRADE EXECUTION ENDPOINTS (Phase 4)
// ============================================

// Get trade executor status
router.get('/trade/status', (req, res) => {
  const status = tradeExecutor.getStatus();
  res.json({
    success: true,
    ...status,
    timestamp: Date.now()
  });
});

// Get quote for a swap
router.get('/trade/quote', async (req, res) => {
  try {
    const { inputMint, outputMint, amount, slippageBps } = req.query;

    if (!inputMint || !outputMint || !amount) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: inputMint, outputMint, amount'
      });
    }

    const quote = await tradeExecutor.getQuote(
      inputMint,
      outputMint,
      parseInt(amount),
      slippageBps ? parseInt(slippageBps) : null
    );

    res.json(quote);
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Execute buy (SOL -> Token)
router.post('/trade/buy', async (req, res) => {
  try {
    const { tokenMint, solAmount, slippageBps, dryRun } = req.body;

    if (!tokenMint || !solAmount) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: tokenMint, solAmount'
      });
    }

    const result = await tradeExecutor.buy(tokenMint, parseFloat(solAmount), {
      slippageBps: slippageBps ? parseInt(slippageBps) : undefined,
      dryRun: dryRun === true
    });

    // Auto-create position if buy was successful (Phase 5)
    if (result.success && result.trade && !dryRun) {
      try {
        const tokensReceivedRaw = result.trade.tokensReceived || 0;
        const solSpent = result.trade.solSpent || parseFloat(solAmount);

        // Get SOL price in USD for proper entry price calculation
        const solPriceUSD = await getSolPrice() || 200; // Fallback to $200 if fetch fails

        // Token decimals - most SPL tokens use 6, some use 9
        // For pump.fun tokens, it's typically 6 decimals
        const decimals = 6;
        const actualTokenAmount = tokensReceivedRaw / Math.pow(10, decimals);

        // Calculate entry price in USD per token
        // entryPrice = (SOL spent * SOL price in USD) / actual token amount
        let entryPriceUSD = 0;
        if (actualTokenAmount > 0) {
          entryPriceUSD = (solSpent * solPriceUSD) / actualTokenAmount;
        }

        // Sanity check: if entry price is still 0 or invalid, try to get from quote
        if (!entryPriceUSD || entryPriceUSD <= 0 || !isFinite(entryPriceUSD)) {
          console.warn(`⚠️ Could not calculate valid entry price. solSpent=${solSpent}, tokens=${actualTokenAmount}`);
          // Use a fallback calculation based on the quote's price impact
          // This prevents 0 entry price issues
          entryPriceUSD = solSpent * solPriceUSD * 0.001; // Rough estimate as last resort
        }

        // Create position with type 'real' to indicate it was bought through app
        const position = await userPositionTracker.enterPosition({
          mintAddress: tokenMint,
          entryPrice: entryPriceUSD,
          amount: solSpent,
          amountType: 'SOL',
          tokenData: {
            name: result.trade.tokenName || 'Token',
            symbol: result.trade.tokenSymbol || tokenMint.slice(0, 6),
            mintAddress: tokenMint
          },
          type: 'real',
          txSignature: result.signature,
          tokenAmount: actualTokenAmount
        });

        console.log(`✅ Auto-created REAL position for ${tokenMint} (${actualTokenAmount.toFixed(2)} tokens @ $${entryPriceUSD.toFixed(8)})`);
        result.positionCreated = !!position;
        result.entryPriceUSD = entryPriceUSD;
      } catch (positionError) {
        console.error('Failed to auto-create position:', positionError.message);
        // Don't fail the buy - just note the position creation failed
        result.positionCreated = false;
        result.positionError = positionError.message;
      }
    }

    res.json(result);
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Execute sell (Token -> SOL)
router.post('/trade/sell', async (req, res) => {
  try {
    const { tokenMint, tokenAmount, decimals, slippageBps, dryRun } = req.body;

    if (!tokenMint || !tokenAmount) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: tokenMint, tokenAmount'
      });
    }

    const result = await tradeExecutor.sell(tokenMint, parseFloat(tokenAmount), {
      decimals: decimals ? parseInt(decimals) : 6,
      slippageBps: slippageBps ? parseInt(slippageBps) : undefined,
      dryRun: dryRun === true
    });

    res.json(result);
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Sell percentage of holdings
router.post('/trade/sell-percent', async (req, res) => {
  try {
    const { tokenMint, percent, slippageBps, dryRun } = req.body;

    if (!tokenMint || !percent) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: tokenMint, percent'
      });
    }

    const result = await tradeExecutor.sellPercent(tokenMint, parseFloat(percent), {
      slippageBps: slippageBps ? parseInt(slippageBps) : undefined,
      dryRun: dryRun === true
    });

    res.json(result);
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Get current token price
router.get('/trade/price/:tokenMint', async (req, res) => {
  try {
    const decimals = req.query.decimals ? parseInt(req.query.decimals) : 6;
    const price = await tradeExecutor.getPrice(req.params.tokenMint, decimals);

    if (!price) {
      return res.status(404).json({
        success: false,
        error: 'Could not fetch price'
      });
    }

    res.json({
      success: true,
      tokenMint: req.params.tokenMint,
      ...price,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Get trade history
router.get('/trade/history', (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  const history = tradeExecutor.getTradeHistory(limit);

  res.json({
    success: true,
    count: history.length,
    trades: history,
    timestamp: Date.now()
  });
});

// Calculate P/L for a position
router.post('/trade/pnl', async (req, res) => {
  try {
    const { tokenMint, entryPriceSOL, holdingAmount, decimals } = req.body;

    if (!tokenMint || !entryPriceSOL || !holdingAmount) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: tokenMint, entryPriceSOL, holdingAmount'
      });
    }

    const pnl = await tradeExecutor.calculatePnL(
      tokenMint,
      parseFloat(entryPriceSOL),
      parseFloat(holdingAmount),
      decimals ? parseInt(decimals) : 6
    );

    if (!pnl) {
      return res.status(404).json({
        success: false,
        error: 'Could not calculate P/L'
      });
    }

    res.json({
      success: true,
      ...pnl,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Update trade settings
router.post('/trade/settings', (req, res) => {
  try {
    const { slippageBps, priorityFee } = req.body;

    if (slippageBps !== undefined) {
      tradeExecutor.setSlippage(parseInt(slippageBps));
    }

    if (priorityFee !== undefined) {
      tradeExecutor.setPriorityFee(parseFloat(priorityFee));
    }

    res.json({
      success: true,
      settings: {
        slippageBps: tradeExecutor.defaultSlippageBps,
        priorityFee: tradeExecutor.priorityFee
      },
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// ============================================
// POSITION SELL ENDPOINTS (Phase 5)
// ============================================

/**
 * Sell position by percentage (25%, 50%, 100%)
 * Updates position tracker and logs exit decision
 */
router.post('/position/sell', async (req, res) => {
  try {
    const { mintAddress, percent, slippageBps, trigger = 'MANUAL' } = req.body;

    if (!mintAddress || !percent) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: mintAddress, percent'
      });
    }

    const sellPercent = parseFloat(percent);
    if (sellPercent < 1 || sellPercent > 100) {
      return res.status(400).json({
        success: false,
        error: 'Percent must be between 1 and 100'
      });
    }

    // Get position data before sell
    const position = userPositionTracker.activePositions.get(mintAddress);
    if (!position) {
      return res.status(404).json({
        success: false,
        error: 'No active position found for this token'
      });
    }

    // Get AI analysis for logging
    const aiAnalysis = autoExitManager.generateExitAnalysis(position);

    // Execute sell with higher slippage for safety (default 5% = 500 bps)
    const result = await tradeExecutor.sellPercent(mintAddress, sellPercent, {
      slippageBps: slippageBps ? parseInt(slippageBps) : 500
    });

    if (result.success) {
      // Calculate exit price from trade result
      const solPriceUSD = await getSolPrice() || 200;
      const solReceived = result.trade?.solReceived || 0;
      const tokensSold = result.trade?.tokensSold || 0;
      const exitPriceUSD = tokensSold > 0 ? (solReceived * solPriceUSD) / tokensSold : position.currentPrice;

      // Log exit decision for ML training
      await autoExitManager.logExitDecision({
        mintAddress,
        tokenName: position.tokenName,
        action: 'SELL',
        trigger,
        sellPercent,
        position,
        exitPrice: exitPriceUSD,
        solReceived,
        aiRecommendation: aiAnalysis?.recommendation,
        aiConfidence: aiAnalysis?.confidence,
        userAgreedWithAi: aiAnalysis?.recommendation === 'SELL' || aiAnalysis?.recommendation === 'TAKE_PROFIT'
      });

      // Update or close position
      if (sellPercent >= 100) {
        // Full exit - close position
        await userPositionTracker.exitPosition(mintAddress, exitPriceUSD);
        autoExitManager.clearPositionRuleState(mintAddress);
      } else {
        // Partial exit - update position
        const remainingPercent = 100 - sellPercent;
        position.amountSOL = position.amountSOL * (remainingPercent / 100);
        position.amountUSD = position.amountUSD * (remainingPercent / 100);
        position.tokenAmount = (position.tokenAmount || 0) * (remainingPercent / 100);

        // Broadcast position update
        userPositionTracker.broadcastPositionUpdate(position, 'partial_sell');
      }

      // Calculate final P/L
      const pnlSOL = solReceived - (position.amountSOL * (sellPercent / 100));
      const pnlUSD = pnlSOL * solPriceUSD;
      const pnlPercent = position.pnlPercent || 0;

      res.json({
        success: true,
        trade: result.trade,
        signature: result.signature,
        sellPercent,
        solReceived,
        exitPrice: exitPriceUSD,
        pnl: {
          percent: pnlPercent,
          sol: pnlSOL,
          usd: pnlUSD
        },
        positionClosed: sellPercent >= 100,
        aiAnalysis,
        timestamp: Date.now()
      });
    } else {
      res.status(400).json({
        success: false,
        error: result.error || 'Sell failed'
      });
    }
  } catch (error) {
    console.error('Position sell error:', error);
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Get AI exit analysis for a position
 */
router.get('/position/analysis/:mintAddress', (req, res) => {
  try {
    const position = userPositionTracker.activePositions.get(req.params.mintAddress);

    if (!position) {
      return res.status(404).json({
        success: false,
        error: 'Position not found'
      });
    }

    const analysis = autoExitManager.generateExitAnalysis(position);

    res.json({
      success: true,
      mintAddress: req.params.mintAddress,
      tokenName: position.tokenName,
      analysis,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// ============================================
// AUTO-EXIT SETTINGS ENDPOINTS
// ============================================

/**
 * Get auto-exit settings
 */
router.get('/auto-exit/settings', (req, res) => {
  res.json({
    success: true,
    settings: autoExitManager.getSettings(),
    timestamp: Date.now()
  });
});

/**
 * Update auto-exit settings
 */
router.post('/auto-exit/settings', (req, res) => {
  try {
    const settings = autoExitManager.updateSettings(req.body);
    res.json({
      success: true,
      settings,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Get exit decision history/stats
 */
router.get('/auto-exit/stats', async (req, res) => {
  try {
    const stats = await autoExitManager.getExitStats();
    res.json({
      success: true,
      stats,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Manually trigger auto-exit check for a position
 */
router.post('/auto-exit/check/:mintAddress', async (req, res) => {
  try {
    const position = userPositionTracker.activePositions.get(req.params.mintAddress);

    if (!position) {
      return res.status(404).json({
        success: false,
        error: 'Position not found'
      });
    }

    const exitRule = await autoExitManager.checkAutoExitRules(position);

    if (exitRule) {
      // Execute the auto-exit
      const result = await autoExitManager.executeAutoExit(
        req.params.mintAddress,
        exitRule.trigger,
        exitRule.sellPercent,
        exitRule.reason
      );

      res.json({
        success: true,
        triggered: true,
        rule: exitRule,
        result,
        timestamp: Date.now()
      });
    } else {
      res.json({
        success: true,
        triggered: false,
        message: 'No auto-exit rules triggered',
        timestamp: Date.now()
      });
    }
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// ============================================
// TRAILING STOP ENDPOINTS
// ============================================

/**
 * Enable/disable/update trailing stop for a position
 */
router.post('/positions/:mintAddress/trailing-stop', (req, res) => {
  try {
    const { mintAddress } = req.params;
    const { enabled, activationPercent, trailPercent, mode } = req.body;

    if (enabled === false) {
      trailingStopManager.removePosition(mintAddress);
      return res.json({ success: true, message: 'Trailing stop disabled' });
    }

    // Get current position data (check both paper and live)
    const position = paperExecutor.getPosition(mintAddress) ||
                     userPositionTracker.activePositions.get(mintAddress);

    if (!position) {
      return res.status(404).json({ error: 'Position not found' });
    }

    trailingStopManager.addPosition({
      mintAddress,
      tokenName: position.tokenName,
      entryPrice: position.entryPrice,
      currentPrice: position.currentPrice || position.entryPrice,
      tokenAmount: position.tokensHeld || position.tokenAmount || 0,
      mode: mode || 'MANUAL',
      activationPercent: activationPercent || 20,
      trailPercent: trailPercent || 10
    });

    res.json({
      success: true,
      message: 'Trailing stop enabled',
      settings: { activationPercent, trailPercent, mode }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Get trailing stop status for a position
 */
router.get('/positions/:mintAddress/trailing-stop', (req, res) => {
  const { mintAddress } = req.params;
  const status = trailingStopManager.getPosition(mintAddress);
  res.json({
    enabled: !!status,
    ...status
  });
});

/**
 * Get all trailing stop positions
 */
router.get('/trailing-stops', (req, res) => {
  const positions = trailingStopManager.getAllPositions();
  const stats = trailingStopManager.getStats();
  res.json({
    success: true,
    positions,
    stats,
    timestamp: Date.now()
  });
});

// ============================================
// SETTINGS & TOKEN MANAGEMENT ENDPOINTS (Phase 6)
// ============================================

/**
 * Get all runtime settings
 */
router.get('/settings', (req, res) => {
  res.json({
    success: true,
    settings: runtimeConfig.getAll(),
    timestamp: Date.now()
  });
});

/**
 * Update runtime settings
 * Body can contain dot-notation keys: { "alerts.criticalThreshold": 90 }
 * Or nested objects: { alerts: { criticalThreshold: 90 } }
 */
router.put('/settings', async (req, res) => {
  try {
    const updates = req.body;

    if (!updates || Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No settings provided'
      });
    }

    // Flatten nested objects to dot notation if needed
    const flatUpdates = {};
    const flatten = (obj, prefix = '') => {
      for (const [key, value] of Object.entries(obj)) {
        const fullKey = prefix ? `${prefix}.${key}` : key;
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          flatten(value, fullKey);
        } else {
          flatUpdates[fullKey] = value;
        }
      }
    };
    flatten(updates);

    // Apply all updates
    await runtimeConfig.setMultiple(flatUpdates);

    // Apply alert thresholds to alertAggregator if changed
    const alertSettings = runtimeConfig.get('alerts');
    if (alertSettings) {
      alertAggregator.updateThresholds(alertSettings);
    }

    // Apply signal weights if changed
    const signalWeights = runtimeConfig.get('signals.weights');
    if (signalWeights) {
      alertAggregator.updateSignalWeights(signalWeights);
    }

    res.json({
      success: true,
      settings: runtimeConfig.getAll(),
      appliedKeys: Object.keys(flatUpdates),
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Reset all settings to defaults
 */
router.post('/settings/reset', async (req, res) => {
  try {
    await runtimeConfig.reset();

    // Reset alertAggregator to defaults
    alertAggregator.updateThresholds(runtimeConfig.get('alerts'));
    alertAggregator.updateSignalWeights(runtimeConfig.get('signals.weights'));

    res.json({
      success: true,
      message: 'Settings reset to defaults',
      settings: runtimeConfig.getAll(),
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Dismiss an alert/token (hide from view)
 */
router.post('/alerts/dismiss', async (req, res) => {
  try {
    const { mintAddress, reason, notes } = req.body;

    if (!mintAddress) {
      return res.status(400).json({
        success: false,
        error: 'Missing required field: mintAddress'
      });
    }

    const result = await alertAggregator.dismissAlert(
      mintAddress,
      reason || 'dismissed',
      notes || null
    );

    res.json({
      success: true,
      ...result,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Mark a token as rug (affects learning system)
 */
router.post('/alerts/mark-rug', async (req, res) => {
  try {
    const { mintAddress, notes } = req.body;

    if (!mintAddress) {
      return res.status(400).json({
        success: false,
        error: 'Missing required field: mintAddress'
      });
    }

    const result = await alertAggregator.markAsRug(mintAddress, notes || null);

    res.json({
      success: true,
      ...result,
      message: 'Token marked as rug - learning system updated',
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Get list of dismissed tokens
 */
router.get('/alerts/dismissed', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 100;
    const dismissed = await alertAggregator.getDismissedTokens(limit);

    res.json({
      success: true,
      count: dismissed.length,
      dismissed,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Restore a dismissed token
 */
router.post('/alerts/restore', async (req, res) => {
  try {
    const { mintAddress } = req.body;

    if (!mintAddress) {
      return res.status(400).json({
        success: false,
        error: 'Missing required field: mintAddress'
      });
    }

    const result = await alertAggregator.restoreDismissed(mintAddress);

    res.json({
      success: true,
      restored: result,
      mintAddress,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// ============================================
// AUTONOMOUS TRADING ENDPOINTS (Paper & Live)
// ============================================

/**
 * Get autonomous trader status
 */
router.get('/autonomous/status', (req, res) => {
  try {
    const status = autonomousTrader.getStatus();
    const graduation = graduationMonitor.checkReadiness(paperExecutor.getStats());

    res.json({
      success: true,
      status,
      graduation,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Start autonomous trading
 */
router.post('/autonomous/start', async (req, res) => {
  try {
    const result = await autonomousTrader.start();
    res.json({
      success: true,
      ...result,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Stop autonomous trading
 */
router.post('/autonomous/stop', (req, res) => {
  try {
    const result = autonomousTrader.stop();
    res.json({
      success: true,
      ...result,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Set autonomous trading mode (paper/live/shadow)
 */
router.post('/autonomous/mode', (req, res) => {
  try {
    const { mode } = req.body;

    if (!mode || !['paper', 'live', 'shadow'].includes(mode)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid mode. Must be: paper, live, or shadow'
      });
    }

    const newMode = executionRouter.setMode(mode);

    res.json({
      success: true,
      mode: newMode,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Get paper portfolio
 */
router.get('/autonomous/portfolio', (req, res) => {
  try {
    const portfolio = paperExecutor.getPortfolio();
    const stats = paperExecutor.getStats();

    res.json({
      success: true,
      portfolio,
      stats,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Get paper trade history
 */
router.get('/autonomous/trades', (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const trades = paperExecutor.getTradeHistory(limit);

    res.json({
      success: true,
      count: trades.length,
      trades,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Get decision engine config
 */
router.get('/autonomous/config', (req, res) => {
  try {
    res.json({
      success: true,
      config: decisionEngine.getConfig(),
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Update decision engine config
 */
router.post('/autonomous/config', (req, res) => {
  try {
    decisionEngine.updateConfig(req.body);

    res.json({
      success: true,
      config: decisionEngine.getConfig(),
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Reset paper portfolio
 */
router.post('/autonomous/reset', (req, res) => {
  try {
    const { startingBalance } = req.body;
    autonomousTrader.reset(startingBalance);

    res.json({
      success: true,
      portfolio: paperExecutor.getPortfolio(),
      message: `Paper portfolio reset to ${startingBalance || 2.0} SOL`,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Get graduation readiness
 */
router.get('/autonomous/graduation', (req, res) => {
  try {
    const stats = paperExecutor.getStats();
    const readiness = graduationMonitor.checkReadiness(stats);

    res.json({
      success: true,
      readiness,
      stats,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Update graduation criteria
 */
router.post('/autonomous/graduation/criteria', (req, res) => {
  try {
    graduationMonitor.updateCriteria(req.body);

    res.json({
      success: true,
      criteria: graduationMonitor.getCriteria(),
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Get decision log
 */
router.get('/autonomous/decisions', (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const decisions = autonomousTrader.getDecisionLog(limit);

    res.json({
      success: true,
      count: decisions.length,
      decisions,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * Get execution history
 */
router.get('/autonomous/executions', (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const executions = executionRouter.getExecutionHistory(limit);

    res.json({
      success: true,
      count: executions.length,
      executions,
      timestamp: Date.now()
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

export default router;
