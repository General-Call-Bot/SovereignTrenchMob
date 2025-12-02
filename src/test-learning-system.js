import { tradeOutcomeTracker } from './learning/tradeOutcomeTracker.js';
import { learningReporter } from './learning/learningReporter.js';
import { logInfo, logSuccess, logWarning } from './utils/logger.js';

/**
 * Test script for the learning system
 * Simulates recording trades and generating reports
 * 
 * Usage: node src/test-learning-system.js
 */

// Simulate recording trade entries and exits
async function simulateTrades() {
  logInfo('🧪 Simulating trade entries and exits...');
  
  // Mock tokens with different characteristics
  const tokens = [
    // High-quality tokens in early positions
    {
      mint_address: 'sim_token_1',
      name: 'DOGE_SIMULATOR',
      metaTrend: 'MEME_COINS',
      trendStatus: 'hot',
      positionInTrend: 2,
      momentumScore: 85,
      marketCap: 150000,
      holderCount: 120,
      buyerComposition: { quality: 'excellent', botPercentage: '5.0' },
      rotationCount: 3
    },
    {
      mint_address: 'sim_token_2',
      name: 'PEPE_VARIANT',
      metaTrend: 'MEME_COINS',
      trendStatus: 'hot',
      positionInTrend: 3,
      momentumScore: 76,
      marketCap: 180000,
      holderCount: 95,
      buyerComposition: { quality: 'good', botPercentage: '15.0' },
      rotationCount: 1
    },
    
    // Medium-quality token, later in trend
    {
      mint_address: 'sim_token_3',
      name: 'LATE_COMER',
      metaTrend: 'MEME_COINS',
      trendStatus: 'cooling',
      positionInTrend: 8,
      momentumScore: 55,
      marketCap: 90000,
      holderCount: 45,
      buyerComposition: { quality: 'mixed', botPercentage: '35.0' },
      rotationCount: 0
    },
    
    // Different trend
    {
      mint_address: 'sim_token_4',
      name: 'AI_TOKEN',
      metaTrend: 'AI_TREND',
      trendStatus: 'emerging',
      positionInTrend: 1,
      momentumScore: 68,
      marketCap: 120000,
      holderCount: 75,
      buyerComposition: { quality: 'good', botPercentage: '12.0' },
      rotationCount: 0
    },
    
    // Poor quality
    {
      mint_address: 'sim_token_5',
      name: 'BOT_FARM',
      metaTrend: 'AI_TREND',
      trendStatus: 'hot',
      positionInTrend: 7,
      momentumScore: 80, // High momentum but bot-driven
      marketCap: 220000,
      holderCount: 35,
      buyerComposition: { quality: 'poor', botPercentage: '72.0' },
      rotationCount: 0
    },
  ];
  
  // Simulate opportunity scores
  const scores = [
    { score: 88, grade: 'A+', breakdown: { momentum: '30.5', metaTrend: 25, position: 15, buyerQuality: 25, rotationBonus: 6 } },
    { score: 81, grade: 'A',  breakdown: { momentum: '28.0', metaTrend: 22, position: 12, buyerQuality: 18, rotationBonus: 3 } },
    { score: 65, grade: 'B',  breakdown: { momentum: '22.0', metaTrend: 15, position: 8,  buyerQuality: 10, rotationBonus: 0 } },
    { score: 75, grade: 'A',  breakdown: { momentum: '25.0', metaTrend: 15, position: 15, buyerQuality: 18, rotationBonus: 0 } },
    { score: 70, grade: 'B',  breakdown: { momentum: '30.0', metaTrend: 25, position: 5,  buyerQuality: 5,  rotationBonus: 0 } }
  ];
  
  // Record entries
  for (let i = 0; i < tokens.length; i++) {
    await tradeOutcomeTracker.recordEntry(tokens[i], scores[i], 1.0 + (Math.random() * 0.2));
    await new Promise(r => setTimeout(r, 100)); // Small delay between operations
  }
  
  logSuccess('✅ Recorded 5 entries');
  
  // Record exits with different outcomes
  // Token 1: Big win
  await tradeOutcomeTracker.recordExit('sim_token_1', 1.25); // +25% profit
  
  // Token 2: Small win
  await tradeOutcomeTracker.recordExit('sim_token_2', 1.07); // +7% profit
  
  // Token 3: Loss
  await tradeOutcomeTracker.recordExit('sim_token_3', 0.92); // -8% loss
  
  // Token 4: Small win
  await tradeOutcomeTracker.recordExit('sim_token_4', 1.04); // +4% profit
  
  // Token 5: Big loss (bot-driven token crashes)
  await tradeOutcomeTracker.recordExit('sim_token_5', 0.78); // -22% loss
  
  logSuccess('✅ Recorded 5 exits with different outcomes');
  
  // Add 5 more trades to reach the minimum for analysis
  for (let i = 6; i <= 15; i++) {
    // Simulate more trades with randomized data to reach 10+ trades threshold
    const meta = Math.random() > 0.5 ? 'MEME_COINS' : 'AI_TREND';
    const position = Math.floor(Math.random() * 10) + 1;
    const quality = ['excellent', 'good', 'mixed', 'poor'][Math.floor(Math.random() * 4)];
    
    const token = {
      mint_address: `sim_token_${i}`,
      name: `TOKEN_${i}`,
      metaTrend: meta,
      trendStatus: position <= 3 ? 'hot' : 'cooling',
      positionInTrend: position,
      momentumScore: 50 + Math.floor(Math.random() * 30),
      marketCap: 50000 + Math.floor(Math.random() * 200000),
      holderCount: 30 + Math.floor(Math.random() * 100),
      buyerComposition: { 
        quality: quality, 
        botPercentage: quality === 'poor' ? '60.0' : '20.0'
      },
      rotationCount: Math.random() > 0.8 ? 2 : 0
    };
    
    const score = {
      score: 50 + Math.floor(Math.random() * 30),
      grade: 'B',
      breakdown: { 
        momentum: '25', 
        metaTrend: meta === 'MEME_COINS' ? 25 : 15, 
        position: position <= 3 ? 15 : 5,
        buyerQuality: quality === 'excellent' ? 25 : (quality === 'good' ? 18 : (quality === 'mixed' ? 10 : 5))
      }
    };
    
    const entryPrice = 1.0 + (Math.random() * 0.3);
    await tradeOutcomeTracker.recordEntry(token, score, entryPrice);
    
    // Determine outcome based on quality and position
    let multiplier = 1.0;
    if (quality === 'excellent' && position <= 3) {
      multiplier = 1.1 + (Math.random() * 0.2); // Excellent early position: +10-30%
    } else if (quality === 'good' && position <= 5) {
      multiplier = 1.05 + (Math.random() * 0.1); // Good early/mid position: +5-15%
    } else if (quality === 'poor' || position >= 8) {
      multiplier = 0.8 + (Math.random() * 0.15); // Poor quality or late: -5-20%
    } else {
      multiplier = 0.95 + (Math.random() * 0.15); // Others: -5% to +10%
    }
    
    const exitPrice = entryPrice * multiplier;
    await tradeOutcomeTracker.recordExit(`sim_token_${i}`, exitPrice);
  }
  
  logSuccess('✅ Added 10 more trades with various characteristics');
}

// Run the test
async function runTest() {
  logInfo('🧪 Starting learning system test');
  
  await simulateTrades();
  
  // Generate report after recording trades
  logInfo('\n📊 Generating learning report based on recorded trades:');
  learningReporter.generateReport();
  
  logSuccess('\n✅ Learning system test completed');
  logInfo('The system is now trained with simulated trade data and ready for analysis');
}

// Execute the test
runTest()
  .catch(error => {
    console.error('Test failed:', error);
    process.exit(1);
  });
