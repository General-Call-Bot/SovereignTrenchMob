import { commandInterface } from './companion/commandInterface.js';
import tokenTracker from './analysis/tokenTracker.js';
import metaTrendTracker from './analysis/metaTrendTracker.js';
import { tradeRecommender } from './companion/tradeRecommender.js';
import { tradeOutcomeTracker } from './learning/tradeOutcomeTracker.js';
import { logInfo, logSuccess, logWarning } from './utils/logger.js';

/**
 * Test script for the Companion System
 * Initializes a test environment to interact with the companion interface
 * 
 * Usage: node src/test-companion.js
 */

// Simulate some meta trends and tokens for testing
async function setupTestData() {
  logInfo('🔄 Setting up test data...');
  
  // Setup some meta trends
  const memeMetaTrend = {
    name: 'MEME_COINS',
    description: 'Tokens related to popular memes and internet culture',
    startedAt: Date.now() - 120 * 60 * 1000, // 2 hours old
    lastSeen: Date.now(),
    tokenCount: 12,
    status: 'critical',
    exampleTokens: ['DOGE_TEST', 'PEPE_TEST', 'CAT_MEME'],
    tokensMatched: [
      { name: 'DOGE_TEST', mintAddress: 'test_doge_123', timestamp: Date.now() - 30 * 60 * 1000 },
      { name: 'PEPE_TEST', mintAddress: 'test_pepe_123', timestamp: Date.now() - 25 * 60 * 1000 },
      { name: 'FROG_TOKEN', mintAddress: 'test_frog_123', timestamp: Date.now() - 20 * 60 * 1000 },
      { name: 'MEME_LORD', mintAddress: 'test_memelord_123', timestamp: Date.now() - 15 * 60 * 1000 }
    ]
  };
  
  const aiMetaTrend = {
    name: 'AI_TREND',
    description: 'Tokens related to artificial intelligence and machine learning',
    startedAt: Date.now() - 90 * 60 * 1000, // 1.5 hours old
    lastSeen: Date.now(),
    tokenCount: 7,
    status: 'hot',
    exampleTokens: ['AI_TEST', 'GPT_TOKEN', 'NEURAL_COIN'],
    tokensMatched: [
      { name: 'AI_TEST', mintAddress: 'test_ai_123', timestamp: Date.now() - 40 * 60 * 1000 },
      { name: 'GPT_TOKEN', mintAddress: 'test_gpt_123', timestamp: Date.now() - 30 * 60 * 1000 }
    ]
  };
  
  const southParkMetaTrend = {
    name: 'SOUTH_PARK',
    description: 'Tokens based on South Park characters and references',
    startedAt: Date.now() - 40 * 60 * 1000, // 40 minutes old
    lastSeen: Date.now(),
    tokenCount: 5,
    status: 'emerging',
    exampleTokens: ['CARTMAN', 'KENNY', 'TIMMY'],
    tokensMatched: [
      { name: 'CARTMAN', mintAddress: 'test_cartman_123', timestamp: Date.now() - 35 * 60 * 1000 },
      { name: 'KENNY', mintAddress: 'test_kenny_123', timestamp: Date.now() - 25 * 60 * 1000 },
      { name: 'TIMMY', mintAddress: 'test_timmy_123', timestamp: Date.now() - 10 * 60 * 1000 }
    ]
  };
  
  // Add meta trends to the tracker
  metaTrendTracker.activeTrends.set('MEME_COINS', memeMetaTrend);
  metaTrendTracker.activeTrends.set('AI_TREND', aiMetaTrend);
  metaTrendTracker.activeTrends.set('SOUTH_PARK', southParkMetaTrend);
  
  // Setup some active tokens
  const tokens = [
    {
      token: { 
        name: 'SUPER_SOUTH_PARK', 
        mint_address: 'supersp_123',
        metaTrend: 'SOUTH_PARK',
        trendStatus: 'emerging',
        positionInTrend: 1
      },
      opportunityScore: 88,
      opportunityGrade: 'A+',
      momentumScore: 75,
      buyerComposition: { 
        quality: 'excellent', 
        botPercentage: 5, 
        smartMoneyCount: 3 
      },
      rotationCount: 2,
      metricsHistory: [
        { timestamp: Date.now() - 30 * 60 * 1000, marketCap: 100000, holderCount: 50 },
        { timestamp: Date.now() - 20 * 60 * 1000, marketCap: 150000, holderCount: 75 },
        { timestamp: Date.now() - 10 * 60 * 1000, marketCap: 180000, holderCount: 90 },
        { timestamp: Date.now(), marketCap: 220000, holderCount: 110, price: 0.00022 }
      ]
    },
    {
      token: { 
        name: 'AI_FUTURE', 
        mint_address: 'aifuture_123',
        metaTrend: 'AI_TREND',
        trendStatus: 'hot',
        positionInTrend: 3
      },
      opportunityScore: 76,
      opportunityGrade: 'B+',
      momentumScore: 65,
      buyerComposition: { 
        quality: 'good', 
        botPercentage: 15, 
        smartMoneyCount: 1 
      },
      rotationCount: 0,
      metricsHistory: [
        { timestamp: Date.now() - 30 * 60 * 1000, marketCap: 80000, holderCount: 40 },
        { timestamp: Date.now() - 20 * 60 * 1000, marketCap: 95000, holderCount: 55 },
        { timestamp: Date.now() - 10 * 60 * 1000, marketCap: 110000, holderCount: 65 },
        { timestamp: Date.now(), marketCap: 125000, holderCount: 70, price: 0.000125 }
      ]
    },
    {
      token: { 
        name: 'DOGE_KING', 
        mint_address: 'dogeking_123',
        metaTrend: 'MEME_COINS',
        trendStatus: 'critical',
        positionInTrend: 6
      },
      opportunityScore: 67,
      opportunityGrade: 'B',
      momentumScore: 60,
      buyerComposition: { 
        quality: 'mixed', 
        botPercentage: 35, 
        smartMoneyCount: 1 
      },
      rotationCount: 0,
      metricsHistory: [
        { timestamp: Date.now() - 30 * 60 * 1000, marketCap: 200000, holderCount: 120 },
        { timestamp: Date.now() - 20 * 60 * 1000, marketCap: 190000, holderCount: 140 },
        { timestamp: Date.now() - 10 * 60 * 1000, marketCap: 210000, holderCount: 155 },
        { timestamp: Date.now(), marketCap: 240000, holderCount: 165, price: 0.00024 }
      ]
    },
    {
      token: { 
        name: 'MEME_LORD_PLUS', 
        mint_address: 'memelordplus_123',
        metaTrend: 'MEME_COINS',
        trendStatus: 'critical',
        positionInTrend: 2
      },
      opportunityScore: 92,
      opportunityGrade: 'A++',
      momentumScore: 90,
      buyerComposition: { 
        quality: 'excellent', 
        botPercentage: 3, 
        smartMoneyCount: 5 
      },
      rotationCount: 3,
      metricsHistory: [
        { timestamp: Date.now() - 30 * 60 * 1000, marketCap: 150000, holderCount: 75 },
        { timestamp: Date.now() - 20 * 60 * 1000, marketCap: 225000, holderCount: 110 },
        { timestamp: Date.now() - 10 * 60 * 1000, marketCap: 300000, holderCount: 160 },
        { timestamp: Date.now(), marketCap: 375000, holderCount: 195, price: 0.000375 }
      ]
    }
  ];
  
  // Add tokens to active monitoring
  tokens.forEach(token => {
    tokenTracker.activeMonitoring.set(token.token.mint_address, token);
  });
  
  // Generate a recommendation for the best token
  const bestToken = tokens[3]; // MEME_LORD_PLUS with 92 score
  await tradeRecommender.generateRecommendation(
    bestToken.token,
    { 
      score: bestToken.opportunityScore, 
      grade: bestToken.opportunityGrade,
      breakdown: {
        momentum: 30,
        metaTrend: 25,
        position: 15,
        buyerQuality: 22,
        rotationBonus: 6
      }
    },
    bestToken.metricsHistory[bestToken.metricsHistory.length - 1].price
  );
  
  // Setup some active positions
  await tradeOutcomeTracker.recordEntry(
    tokens[0].token,
    { 
      score: tokens[0].opportunityScore, 
      grade: tokens[0].opportunityGrade,
      breakdown: { momentum: 28, metaTrend: 15, position: 15, buyerQuality: 22, rotationBonus: 3 }
    },
    0.00018 // Entry at slightly lower price
  );
  
  // Record some historical trades
  const mockHistoricalTrades = [
    {
      tokenName: 'PAST_MEME_1',
      metaTrend: 'MEME_COINS',
      positionInTrend: 2,
      opportunityScore: 85,
      buyerQuality: 'excellent',
      entryPrice: 0.0001,
      exitPrice: 0.00013,
      outcome: 'big_win'
    },
    {
      tokenName: 'PAST_MEME_2',
      metaTrend: 'MEME_COINS',
      positionInTrend: 4,
      opportunityScore: 72,
      buyerQuality: 'good',
      entryPrice: 0.0002,
      exitPrice: 0.000215,
      outcome: 'win'
    },
    {
      tokenName: 'PAST_MEME_3',
      metaTrend: 'MEME_COINS',
      positionInTrend: 8,
      opportunityScore: 68,
      buyerQuality: 'mixed',
      entryPrice: 0.0003,
      exitPrice: 0.00026,
      outcome: 'loss'
    },
    {
      tokenName: 'PAST_AI_1',
      metaTrend: 'AI_TREND',
      positionInTrend: 1,
      opportunityScore: 88,
      buyerQuality: 'excellent',
      entryPrice: 0.0001,
      exitPrice: 0.00015,
      outcome: 'big_win'
    },
    {
      tokenName: 'PAST_AI_2',
      metaTrend: 'AI_TREND',
      positionInTrend: 5,
      opportunityScore: 72,
      buyerQuality: 'mixed',
      entryPrice: 0.0002,
      exitPrice: 0.00017,
      outcome: 'loss'
    },
    {
      tokenName: 'PAST_SP_1',
      metaTrend: 'SOUTH_PARK',
      positionInTrend: 2,
      opportunityScore: 82,
      buyerQuality: 'good',
      entryPrice: 0.0001,
      exitPrice: 0.00011,
      outcome: 'win'
    },
    {
      tokenName: 'PAST_MEME_4',
      metaTrend: 'MEME_COINS',
      positionInTrend: 3,
      opportunityScore: 78,
      buyerQuality: 'good',
      entryPrice: 0.0003,
      exitPrice: 0.00033,
      outcome: 'win'
    },
    {
      tokenName: 'PAST_MEME_5',
      metaTrend: 'MEME_COINS',
      positionInTrend: 9,
      opportunityScore: 65,
      buyerQuality: 'poor',
      entryPrice: 0.0003,
      exitPrice: 0.00022,
      outcome: 'big_loss'
    },
    {
      tokenName: 'PAST_AI_3',
      metaTrend: 'AI_TREND',
      positionInTrend: 7,
      opportunityScore: 60,
      buyerQuality: 'poor',
      entryPrice: 0.0002,
      exitPrice: 0.00015,
      outcome: 'big_loss'
    },
    {
      tokenName: 'PAST_SP_2',
      metaTrend: 'SOUTH_PARK',
      positionInTrend: 4,
      opportunityScore: 75,
      buyerQuality: 'mixed',
      entryPrice: 0.0002,
      exitPrice: 0.000205,
      outcome: 'breakeven'
    }
  ];
  
  // Add historical trades to the system
  for (const trade of mockHistoricalTrades) {
    tradeOutcomeTracker.historicalTrades.push({
      mintAddress: `past_${trade.tokenName.toLowerCase()}`,
      tokenName: trade.tokenName,
      metaTrend: trade.metaTrend,
      positionInTrend: trade.positionInTrend,
      opportunityScore: trade.opportunityScore,
      buyerQuality: trade.buyerQuality,
      entryPrice: trade.entryPrice,
      exitPrice: trade.exitPrice,
      entryTime: Date.now() - (Math.random() * 10 + 20) * 24 * 60 * 60 * 1000, // 20-30 days ago
      exitTime: Date.now() - (Math.random() * 5 + 15) * 24 * 60 * 60 * 1000, // 15-20 days ago
      outcome: trade.outcome
    });
  }

  // Manually update token counts for stats
  tokenTracker.stats = {
    viabilityQueue: 0,
    lightMonitoring: 0,
    activeMonitoring: tokenTracker.activeMonitoring.size,
    filtered: 0
  };
  
  logSuccess('✅ Test data setup complete');
  logInfo(`   Meta trends: ${metaTrendTracker.activeTrends.size}`);
  logInfo(`   Active tokens: ${tokenTracker.activeMonitoring.size}`);
  logInfo(`   Active positions: ${tradeOutcomeTracker.activePositions.size}`);
  logInfo(`   Historical trades: ${tradeOutcomeTracker.historicalTrades.length}`);
  logInfo(`   Active recommendations: ${tradeRecommender.activeRecommendations.size}`);
}

// Run the test
async function runTest() {
  logInfo('🧪 Starting companion system test');
  
  // Setup test data
  await setupTestData();
  
  // Start the command interface
  commandInterface.start();
}

// Execute the test
runTest()
  .catch(error => {
    console.error('Test failed:', error);
    process.exit(1);
  });
