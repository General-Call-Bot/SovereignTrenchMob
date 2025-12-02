// test-intelligent-theme.js - Simple test script for the intelligentThemeAI module

import { detectThemeIntelligent } from './analysis/intelligentThemeAI.js';
import { logSuccess, logError, logInfo } from './utils/logger.js';

// Test tokens to classify
const testTokens = [
  { name: 'DogeCoin', description: 'The original meme coin based on the Shiba Inu dog meme', symbol: 'DOGE' },
  { name: 'PepeCoin', description: 'Based on the popular Pepe the Frog meme', symbol: 'PEPE' },
  { name: 'AISolana', description: 'AI-powered token on Solana blockchain', symbol: 'AISL' },
  { name: 'HalloweenToken', description: 'Spooky season token for Halloween fans', symbol: 'SCARE' },
  { name: 'CryptoRocket', description: 'To the moon and beyond!', symbol: 'ROCKET' },
  { name: 'RandomToken', description: 'Just a random token with no clear theme', symbol: 'RAND' },
  { name: 'kyles mom', description: 'From South Park', symbol: 'KYLE' },
];

/**
 * Run a single classification test
 */
async function testClassification(token) {
  try {
    logInfo(`Testing classification for: "${token.name}"`);
    
    const startTime = performance.now();
    const result = await detectThemeIntelligent(
      token.name,
      token.description,
      token.symbol,
      null, // No vision analysis
      0,    // No social score
      null  // No market signals
    );
    const endTime = performance.now();
    
    if (result.theme === 'UNCATEGORIZED' || result.confidence < 0.3) {
      logError(`❌ Classification failed for "${token.name}": ${result.theme} (${(result.confidence * 100).toFixed(1)}% confidence)`);
      logError(`   Reason: ${result.reasoning}`);
      if (result.errorDetails) {
        logError(`   Error details: ${result.errorDetails}`);
      }
      if (result.errorName) {
        logError(`   Error name: ${result.errorName}`);
      }
      return false;
    } else {
      logSuccess(`✅ Classified "${token.name}" as ${result.theme} (${(result.confidence * 100).toFixed(1)}% confidence)`);
      logInfo(`   Reasoning: ${result.reasoning}`);
      logInfo(`   Time taken: ${(endTime - startTime).toFixed(2)}ms`);
      return true;
    }
    
  } catch (error) {
    logError(`💥 Exception while classifying "${token.name}": ${error.message}`);
    return false;
  }
}

/**
 * Run all tests and summarize results
 */
async function runAllTests() {
  logInfo(`🧪 Starting intelligent theme classification tests for ${testTokens.length} tokens`);
  
  let successes = 0;
  let failures = 0;
  
  // Run tests sequentially to avoid API rate limits
  for (const token of testTokens) {
    const success = await testClassification(token);
    if (success) successes++;
    else failures++;
  }
  
  logInfo(`\n📊 Test Summary:`);
  logInfo(`   Total tests: ${testTokens.length}`);
  logSuccess(`   ✅ Successes: ${successes}`);
  logError(`   ❌ Failures: ${failures}`);
  
  const successRate = (successes / testTokens.length) * 100;
  logInfo(`   Success rate: ${successRate.toFixed(1)}%`);
  
  if (successRate >= 50) {
    logSuccess('🎉 ACCEPTANCE CRITERIA MET: At least 50% of tokens get successfully classified');
  } else {
    logError('❌ ACCEPTANCE CRITERIA NOT MET: Less than 50% of tokens successfully classified');
  }
}

// Run the tests
runAllTests().catch(error => {
  logError(`💥 Fatal error running tests: ${error.message}`);
  process.exit(1);
});
