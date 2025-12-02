// test-perception-fusion.js - Test script for multi-modal signal integration
// Demonstrates how the PerceptionFusion module creates unified token understanding

import { fusePerception } from './perceptionFusion.js';
import { logInfo, logSeparator, logSuccess, logWarning } from '../utils/logger.js';

/**
 * Test the PerceptionFusion module with various scenarios
 */
async function testPerceptionFusion() {
  logInfo('🧪 Testing PerceptionFusion - Multi-modal Signal Integration');
  logSeparator();
  
  // Test different scenarios
  testStrongAgreement();
  logSeparator();
  
  testSignalConflict();
  logSeparator();
  
  testPartialData();
  logSeparator();
  
  testWeakSignals();
  logSeparator();
  
  logSuccess('✅ Perception Fusion test complete!');
}

/**
 * Test Case 1: Strong Agreement
 * Halloween token during Halloween with ghost imagery, high market heat, good social score
 * Should produce high confidence unified perception
 */
function testStrongAgreement() {
  logInfo('🧪 Test Case 1: Strong Agreement');
  
  // Token data
  const tokenData = {
    mintAddress: 'GHOSTTOKEN12345',
    name: 'SpookyGhost',
    symbol: 'GHOST',
    description: 'A spooky ghost token for Halloween celebrations'
  };
  
  // Theme classification results
  const themeResult = {
    theme: 'HALLOWEEN',
    confidence: 0.85,
    source: 'ai',
    reasoning: 'Token name, symbol and description clearly indicate Halloween theme'
  };
  
  // Market signal data
  const marketSignals = {
    marketHeat: 82,
    uniqueBuyers: 45,
    transactionsPerMinute: 3.2,
    interpretation: 'HOT - Strong buying activity'
  };
  
  // Social analysis
  const socialAnalysis = {
    score: 78,
    website: 'https://spookyghost.fun',
    telegram: 'https://t.me/spookyghost',
    twitter: 'https://twitter.com/spookyghost'
  };
  
  // Vision analysis
  const visionAnalysis = {
    hasImage: true,
    visualTheme: 'HALLOWEEN',
    confidence: 0.92,
    description: 'Image shows a cartoon ghost with a spooky background, clear Halloween imagery'
  };
  
  // Temporal context
  const temporalContext = {
    isSeasonal: true,
    relevantEvent: 'Halloween',
    isCurrentSeason: true,
    isUpcoming: false
  };
  
  // Fuse all signals into a unified perception
  const perception = fusePerception(
    tokenData,
    themeResult,
    marketSignals,
    socialAnalysis,
    visionAnalysis,
    temporalContext
  );
  
  // Display the results
  logResults(perception);
}

/**
 * Test Case 2: Signal Conflict
 * Token with "AI" in name but food description and cartoon imagery
 * Should flag conflicts and lower confidence
 */
function testSignalConflict() {
  logInfo('🧪 Test Case 2: Signal Conflict');
  
  // Token data
  const tokenData = {
    mintAddress: 'AIFOODTOKEN67890',
    name: 'AI Burger',
    symbol: 'AIBRGR',
    description: 'Delicious juicy burgers and fries, the tastiest food on Solana!'
  };
  
  // Theme classification results
  const themeResult = {
    theme: 'AI_BOTS',
    confidence: 0.65,
    source: 'keyword',
    reasoning: 'Token name contains AI, suggesting artificial intelligence theme'
  };
  
  // Market signal data
  const marketSignals = {
    marketHeat: 58,
    uniqueBuyers: 22,
    transactionsPerMinute: 1.7,
    interpretation: 'WARM - Moderate interest'
  };
  
  // Social analysis
  const socialAnalysis = {
    score: 45,
    website: 'https://aiburger.fun',
    telegram: 'https://t.me/aiburger',
    twitter: null
  };
  
  // Vision analysis with conflicting theme
  const visionAnalysis = {
    hasImage: true,
    visualTheme: 'FOOD',
    confidence: 0.88,
    description: 'Image shows cartoon hamburger and fries, clear food imagery with no AI elements'
  };
  
  // Fuse signals with conflicts into a unified perception
  const perception = fusePerception(
    tokenData,
    themeResult,
    marketSignals,
    socialAnalysis,
    visionAnalysis
  );
  
  // Display the results
  logResults(perception);
}

/**
 * Test Case 3: Partial Data
 * Token with only theme classification and market signals, no vision or social data
 * Should handle gracefully
 */
function testPartialData() {
  logInfo('🧪 Test Case 3: Partial Data');
  
  // Token data
  const tokenData = {
    mintAddress: 'PARTIALTOKEN24680',
    name: 'PartialInfo',
    symbol: 'PART',
    description: 'Token with limited available information'
  };
  
  // Theme classification results
  const themeResult = {
    theme: 'GAMING',
    confidence: 0.72,
    source: 'ai',
    reasoning: 'Token description suggests gaming-related utility'
  };
  
  // Market signal data
  const marketSignals = {
    marketHeat: 62,
    uniqueBuyers: 28,
    transactionsPerMinute: 2.1,
    interpretation: 'WARM - Moderate interest'
  };
  
  // Fuse partial data into a unified perception
  const perception = fusePerception(
    tokenData,
    themeResult,
    marketSignals
    // No social analysis
    // No vision analysis
    // No temporal context
  );
  
  // Display the results
  logResults(perception);
}

/**
 * Test Case 4: Weak Signals
 * Low confidence theme, no vision, weak social, low market heat
 * Should produce appropriate uncertainty indicators
 */
function testWeakSignals() {
  logInfo('🧪 Test Case 4: Weak Signals');
  
  // Token data
  const tokenData = {
    mintAddress: 'WEAKTOKEN13579',
    name: 'UncertainToken',
    symbol: 'UNCRT',
    description: 'A token with unclear purpose and limited information'
  };
  
  // Theme classification results (low confidence)
  const themeResult = {
    theme: 'GENERIC',
    confidence: 0.35,
    source: 'ai',
    reasoning: 'Insufficient information to classify with confidence'
  };
  
  // Market signal data (low heat)
  const marketSignals = {
    marketHeat: 22,
    uniqueBuyers: 8,
    transactionsPerMinute: 0.6,
    interpretation: 'COOL - Light activity'
  };
  
  // Weak social analysis
  const socialAnalysis = {
    score: 15,
    website: null,
    telegram: 'https://t.me/uncertaintoken',
    twitter: null
  };
  
  // Fuse weak signals into a unified perception
  const perception = fusePerception(
    tokenData,
    themeResult,
    marketSignals,
    socialAnalysis
    // No vision analysis
    // No temporal context
  );
  
  // Display the results
  logResults(perception);
}

/**
 * Display the perception results in a readable format
 */
function logResults(perception) {
  // Display core unified understanding
  logInfo('📊 UNIFIED PERCEPTION:');
  logInfo(`  Theme: ${perception.primaryTheme}`);
  logInfo(`  Confidence: ${(perception.confidence * 100).toFixed(1)}%`);
  logInfo(`  Summary: ${perception.perceptionSummary}`);
  
  // Display signal agreement details
  logInfo('\n📈 SIGNAL AGREEMENT:');
  logInfo(`  Agreement Score: ${(perception.signalAgreement.score * 100).toFixed(1)}%`);
  
  if (perception.signalAgreement.agreements.length > 0) {
    logInfo('  Agreements:');
    perception.signalAgreement.agreements.forEach(agreement => {
      logInfo(`    - ${agreement}`);
    });
  }
  
  if (perception.signalAgreement.conflicts.length > 0) {
    logWarning('  Conflicts:');
    perception.signalAgreement.conflicts.forEach(conflict => {
      logWarning(`    - ${conflict}`);
    });
  }
  
  if (perception.signalAgreement.uncertainties.length > 0) {
    logInfo('  Uncertainties:');
    perception.signalAgreement.uncertainties.forEach(uncertainty => {
      logInfo(`    - ${uncertainty}`);
    });
  }
  
  // Display quality assessment
  logInfo('\n🔍 QUALITY ASSESSMENT:');
  logInfo(`  Data Completeness: ${(perception.qualityAssessment.dataCompleteness * 100).toFixed(1)}%`);
  logInfo(`  Confidence Calibration: ${perception.qualityAssessment.confidenceCalibration.toUpperCase()}`);
  logInfo(`  Recommended Action: ${perception.qualityAssessment.recommendedAction.replace(/_/g, ' ').toUpperCase()}`);
  
  // Display available signals
  logInfo('\n🧠 AVAILABLE SIGNALS:');
  
  const theme = perception.signals.themeClassification;
  logInfo(`  Theme: ${theme.theme} (${(theme.confidence * 100).toFixed(1)}% confidence)`);
  
  const visual = perception.signals.visualConfirmation;
  if (visual.hasImage) {
    logInfo(`  Visual: ${visual.visualTheme || 'Inconclusive'} (${(visual.confidence * 100).toFixed(1)}% confidence)`);
  } else {
    logInfo('  Visual: No image available');
  }
  
  const social = perception.signals.socialLegitimacy;
  logInfo(`  Social: ${social.score} points (${social.assessment})`);
  
  const market = perception.signals.marketReception;
  logInfo(`  Market: Heat ${market.heat}, ${market.uniqueBuyers} buyers, ${market.transactionsPerMinute.toFixed(1)} tx/min`);
  
  const temporal = perception.signals.temporalRelevance;
  if (temporal.isSeasonal) {
    logInfo(`  Temporal: ${temporal.relevantEvent} (boost: ${(temporal.seasonalBoost * 100).toFixed(1)}%)`);
  } else {
    logInfo('  Temporal: No seasonal relevance');
  }
}

// Run the test
testPerceptionFusion();
