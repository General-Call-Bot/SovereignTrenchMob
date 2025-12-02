/**
 * Test Script for Autonomous Trading System
 *
 * Tests:
 * 1. Paper executor (buy/sell simulation)
 * 2. Decision engine (entry/exit logic)
 * 3. Execution router (mode switching)
 * 4. Graduation monitor (performance tracking)
 *
 * Run with: node src/test-autonomous.js
 */

import { config } from 'dotenv';
config();

import { paperExecutor } from './trading/paperExecutor.js';
import { decisionEngine } from './trading/decisionEngine.js';
import { executionRouter } from './trading/executionRouter.js';
import { graduationMonitor } from './trading/graduationMonitor.js';
import { logInfo, logSuccess, logWarning, logError } from './utils/logger.js';

// Test utilities
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function logTest(name, passed, message) {
  if (passed) {
    console.log(`\x1b[32m✓ ${name}\x1b[0m${message ? ': ' + message : ''}`);
  } else {
    console.log(`\x1b[31m✗ ${name}\x1b[0m${message ? ': ' + message : ''}`);
  }
  return passed;
}

async function testPaperExecutor() {
  console.log('\n═══ TESTING PAPER EXECUTOR ═══\n');
  let passed = 0;
  let total = 0;

  // Reset paper executor
  paperExecutor.reset(2.0);

  // Test 1: Initial portfolio state
  total++;
  const portfolio = paperExecutor.getPortfolio();
  if (logTest('Initial balance', portfolio.balanceSOL === 2.0, `${portfolio.balanceSOL} SOL`)) passed++;

  // Test 2: Execute buy
  total++;
  const mockTokenData = {
    tokenName: 'TestCoin',
    tokenSymbol: 'TEST',
    marketCapSOL: 100,
    priceSOL: 0.00001,
    solPriceUSD: 200,
    compositeScore: 85
  };

  const buyResult = await paperExecutor.executeBuy(
    'TestMint123',
    0.5,
    0.002, // $0.002
    mockTokenData
  );

  if (logTest('Buy execution', buyResult.success, `Bought at $${buyResult.fillPrice?.toFixed(8)}`)) passed++;

  // Test 3: Check position created
  total++;
  const position = paperExecutor.getPosition('TestMint123');
  if (logTest('Position created', position !== null, `Holding ${position?.tokensHeld?.toFixed(0)} tokens`)) passed++;

  // Test 4: Balance deducted
  total++;
  const newBalance = paperExecutor.getPortfolio().balanceSOL;
  if (logTest('Balance deducted', newBalance < 2.0, `Balance: ${newBalance.toFixed(4)} SOL`)) passed++;

  // Test 5: Update position price (simulate +50%)
  total++;
  const updatedPosition = paperExecutor.updatePositionPrice('TestMint123', 0.003, 0.000015);
  if (logTest('Price update', updatedPosition?.pnlPercent > 0, `P&L: +${updatedPosition?.pnlPercent?.toFixed(1)}%`)) passed++;

  // Test 6: Execute sell
  total++;
  const sellResult = await paperExecutor.executeSell(
    'TestMint123',
    50, // Sell 50%
    0.003,
    'take_profit'
  );

  if (logTest('Sell execution', sellResult.success, `Sold 50% for +${sellResult.pnlPercent?.toFixed(1)}%`)) passed++;

  // Test 7: Check partial position remaining
  total++;
  const remainingPosition = paperExecutor.getPosition('TestMint123');
  if (logTest('Partial position', remainingPosition !== null && remainingPosition.tokensHeld > 0)) passed++;

  // Test 8: Full sell
  total++;
  const fullSellResult = await paperExecutor.executeSell('TestMint123', 100, 0.003, 'manual');
  if (logTest('Full sell', fullSellResult.success && fullSellResult.isFullExit)) passed++;

  // Test 9: Position closed
  total++;
  const closedPosition = paperExecutor.getPosition('TestMint123');
  if (logTest('Position closed', closedPosition === null)) passed++;

  // Test 10: Stats updated
  total++;
  const stats = paperExecutor.getStats();
  if (logTest('Stats updated', stats.totalTrades >= 1, `${stats.wins}W/${stats.losses}L`)) passed++;

  console.log(`\nPaper Executor: ${passed}/${total} tests passed`);
  return passed === total;
}

async function testDecisionEngine() {
  console.log('\n═══ TESTING DECISION ENGINE ═══\n');
  let passed = 0;
  let total = 0;

  const mockPortfolio = {
    balanceSOL: 2.0,
    positions: [],
    positionCount: 0
  };

  const mockContext = {
    session: { alertsReceived: 10 },
    learning: { winRate: '55' }
  };

  // Test 1: High score alert should trigger BUY
  total++;
  const highScoreAlert = {
    mintAddress: 'HighScore123',
    tokenName: 'HighScoreCoin',
    compositeScore: 85,
    tradingIntelligence: {
      rugRisk: { level: 'LOW' },
      buyerQuality: { quality: 'Organic' },
      whaleRisk: { level: 'MEDIUM' },
      holderConcentration: { top10Percent: 30 }
    },
    metaTrend: { status: 'hot', tokensMatched: [1, 2, 3] }
  };

  const highScoreDecision = await decisionEngine.analyzeEntry(highScoreAlert, mockContext, mockPortfolio);
  if (logTest('High score BUY', highScoreDecision.action === 'BUY', `Action: ${highScoreDecision.action}`)) passed++;

  // Test 2: Low score alert should SKIP
  total++;
  const lowScoreAlert = {
    mintAddress: 'LowScore456',
    tokenName: 'LowScoreCoin',
    compositeScore: 50,
    tradingIntelligence: {}
  };

  const lowScoreDecision = await decisionEngine.analyzeEntry(lowScoreAlert, mockContext, mockPortfolio);
  if (logTest('Low score SKIP', lowScoreDecision.action === 'SKIP', lowScoreDecision.reasoning)) passed++;

  // Test 3: High rug risk should SKIP
  total++;
  const highRugAlert = {
    mintAddress: 'HighRug789',
    tokenName: 'RubbyCoin',
    compositeScore: 90,
    tradingIntelligence: {
      rugRisk: { level: 'CRITICAL' }
    }
  };

  const rugDecision = await decisionEngine.analyzeEntry(highRugAlert, mockContext, mockPortfolio);
  if (logTest('High rug risk SKIP', rugDecision.action === 'SKIP', 'Filtered by rug risk')) passed++;

  // Test 4: Max positions reached should SKIP
  total++;
  const fullPortfolio = {
    balanceSOL: 2.0,
    positions: [{}, {}, {}],
    positionCount: 3
  };

  const maxPosDecision = await decisionEngine.analyzeEntry(highScoreAlert, mockContext, fullPortfolio);
  if (logTest('Max positions SKIP', maxPosDecision.action === 'SKIP', 'Position limit reached')) passed++;

  // Test 5: Exit analysis - stop loss
  total++;
  const stopLossPosition = {
    mintAddress: 'StopLoss123',
    tokenName: 'LosingCoin',
    pnlPercent: -20,
    entryTime: Date.now() - 300000,
    drawdownFromHigh: -25
  };

  const stopLossDecision = await decisionEngine.analyzeExit(stopLossPosition, mockContext);
  if (logTest('Stop loss SELL', stopLossDecision.action === 'SELL', `Trigger: ${stopLossDecision.params.trigger}`)) passed++;

  // Test 6: Exit analysis - take profit
  total++;
  const takeProfitPosition = {
    mintAddress: 'TakeProfit123',
    tokenName: 'WinningCoin',
    pnlPercent: 30,
    entryTime: Date.now() - 300000,
    drawdownFromHigh: -5,
    takeProfitHits: []
  };

  const takeProfitDecision = await decisionEngine.analyzeExit(takeProfitPosition, mockContext);
  if (logTest('Take profit SELL', takeProfitDecision.action === 'PARTIAL_SELL' || takeProfitDecision.action === 'SELL', `Action: ${takeProfitDecision.action}`)) passed++;

  // Test 7: Exit analysis - hold
  total++;
  const holdPosition = {
    mintAddress: 'Hold123',
    tokenName: 'SteadyCoin',
    pnlPercent: 10,
    entryTime: Date.now() - 60000,
    drawdownFromHigh: -2,
    takeProfitHits: []
  };

  const holdDecision = await decisionEngine.analyzeExit(holdPosition, mockContext);
  if (logTest('Hold position', holdDecision.action === 'HOLD', holdDecision.reasoning)) passed++;

  console.log(`\nDecision Engine: ${passed}/${total} tests passed`);
  return passed === total;
}

async function testExecutionRouter() {
  console.log('\n═══ TESTING EXECUTION ROUTER ═══\n');
  let passed = 0;
  let total = 0;

  // Test 1: Default mode should be paper
  total++;
  const defaultMode = executionRouter.getMode();
  if (logTest('Default mode is paper', defaultMode === 'paper', `Mode: ${defaultMode}`)) passed++;

  // Test 2: Switch to paper mode
  total++;
  executionRouter.setMode('paper');
  if (logTest('Paper mode set', executionRouter.getMode() === 'paper')) passed++;

  // Test 3: Get portfolio returns paper executor portfolio
  total++;
  const portfolio = executionRouter.getPortfolio();
  if (logTest('Get portfolio', portfolio.balanceSOL !== undefined, `Balance: ${portfolio.balanceSOL}`)) passed++;

  // Test 4: Invalid mode should throw
  total++;
  let threw = false;
  try {
    executionRouter.setMode('invalid_mode');
  } catch (e) {
    threw = true;
  }
  if (logTest('Invalid mode throws', threw)) passed++;

  console.log(`\nExecution Router: ${passed}/${total} tests passed`);
  return passed === total;
}

async function testGraduationMonitor() {
  console.log('\n═══ TESTING GRADUATION MONITOR ═══\n');
  let passed = 0;
  let total = 0;

  // Test 1: Not ready with few trades
  total++;
  const poorStats = {
    totalTrades: 5,
    winRateNum: 30,
    profitFactor: 0.5,
    maxDrawdown: 40,
    daysActive: 1
  };

  const poorResult = graduationMonitor.checkReadiness(poorStats);
  if (logTest('Not ready (few trades)', !poorResult.ready, `Score: ${poorResult.score}%`)) passed++;

  // Test 2: Ready with good stats
  total++;
  const goodStats = {
    totalTrades: 60,
    winRateNum: 50,
    profitFactor: 1.8,
    maxDrawdown: 15,
    daysActive: 5
  };

  const goodResult = graduationMonitor.checkReadiness(goodStats);
  if (logTest('Ready (good stats)', goodResult.ready, `Score: ${goodResult.score}%`)) passed++;

  // Test 3: Criteria results
  total++;
  if (logTest('Criteria results', goodResult.criteriaResults !== undefined, 'Has criteria breakdown')) passed++;

  // Test 4: Strengths and weaknesses
  total++;
  if (logTest('Strengths/weaknesses', Array.isArray(goodResult.strengths) && Array.isArray(goodResult.weaknesses))) passed++;

  // Test 5: Update criteria
  total++;
  graduationMonitor.updateCriteria({ minTrades: 100 });
  const criteria = graduationMonitor.getCriteria();
  if (logTest('Update criteria', criteria.minTrades === 100, `minTrades: ${criteria.minTrades}`)) passed++;

  // Reset to defaults
  graduationMonitor.updateCriteria({ minTrades: 50 });

  console.log(`\nGraduation Monitor: ${passed}/${total} tests passed`);
  return passed === total;
}

async function runAllTests() {
  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║          AUTONOMOUS TRADING SYSTEM TESTS                    ║');
  console.log('╚════════════════════════════════════════════════════════════╝\n');

  const results = {
    paperExecutor: await testPaperExecutor(),
    decisionEngine: await testDecisionEngine(),
    executionRouter: await testExecutionRouter(),
    graduationMonitor: await testGraduationMonitor()
  };

  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log('RESULTS SUMMARY');
  console.log('═══════════════════════════════════════════════════════════════\n');

  let allPassed = true;
  for (const [test, passed] of Object.entries(results)) {
    console.log(`  ${passed ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m'} ${test}`);
    if (!passed) allPassed = false;
  }

  console.log('\n═══════════════════════════════════════════════════════════════');

  if (allPassed) {
    console.log('\n\x1b[32m ALL TESTS PASSED! \x1b[0m\n');
    console.log('The autonomous trading system is ready for use.');
    console.log('Start with: node src/index.js');
    console.log('Then enable auto-trading in the web dashboard.\n');
  } else {
    console.log('\n\x1b[31m SOME TESTS FAILED \x1b[0m\n');
    console.log('Review the failures above and fix before deploying.\n');
    process.exit(1);
  }
}

// Run tests
runAllTests().catch(error => {
  console.error('Test error:', error);
  process.exit(1);
});
