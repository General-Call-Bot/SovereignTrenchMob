/**
 * Test script for LLM-powered AI Companion
 * Run with: node src/test-llm-companion.js
 */

import { llmClient } from './ai/llmClient.js';
import { companionChat } from './ai/companionChat.js';
import { logInfo, logSuccess, logError, logWarning } from './utils/logger.js';

async function testLLMClient() {
  console.log('\n' + '='.repeat(60));
  console.log('TEST 1: LLM Client Connection');
  console.log('='.repeat(60) + '\n');

  // Test connection
  const connectionTest = await llmClient.testConnection();

  if (connectionTest.connected) {
    logSuccess(`✓ LLM connected: ${connectionTest.model} (${connectionTest.responseTime}ms)`);
  } else {
    logError(`✗ LLM connection failed: ${connectionTest.error}`);
    return false;
  }

  // Test simple generation
  console.log('\n--- Testing Simple Generation ---');
  const result = await llmClient.generateResponse(
    'You are a trading assistant. Say "Ready to trade!" in a confident way.',
    { maxTokens: 50 }
  );

  if (result.success) {
    logSuccess(`✓ LLM Response (${result.responseTime}ms):`);
    console.log(`  "${result.response}"\n`);
  } else {
    logError(`✗ Generation failed: ${result.error}`);
    return false;
  }

  return true;
}

async function testCompanionChat() {
  console.log('\n' + '='.repeat(60));
  console.log('TEST 2: Companion Chat');
  console.log('='.repeat(60) + '\n');

  const testMessages = [
    "What's the market looking like?",
    "Any patterns you're seeing?",
    "What should I watch for?"
  ];

  for (const message of testMessages) {
    console.log(`\n--- Testing: "${message}" ---`);

    const response = await companionChat.processMessage(message);

    if (response.context?.type === 'llm') {
      logSuccess(`✓ LLM Response (${response.context.responseTime}ms):`);
    } else {
      logWarning(`⚠ Fallback Response (template: ${response.context?.source || 'unknown'}):`);
    }

    console.log(`\n${response.text}\n`);
    console.log('-'.repeat(40));
  }

  // Test conversation history
  console.log('\n--- Testing Conversation History ---');
  console.log('Sending follow-up question...');

  const followUp = await companionChat.processMessage("Tell me more about that");

  if (followUp.context?.type === 'llm') {
    logSuccess('✓ Follow-up handled with context:');
  } else {
    logWarning('⚠ Follow-up used fallback:');
  }
  console.log(`\n${followUp.text}\n`);

  return true;
}

async function testStats() {
  console.log('\n' + '='.repeat(60));
  console.log('LLM Usage Statistics');
  console.log('='.repeat(60) + '\n');

  const stats = llmClient.getStats();
  console.log(`Total Calls: ${stats.totalCalls}`);
  console.log(`Successful: ${stats.successfulCalls}`);
  console.log(`Failed: ${stats.failedCalls}`);
  console.log(`Avg Response Time: ${stats.avgResponseTime}ms`);
  console.log(`Success Rate: ${stats.successRate}`);

  if (stats.lastError) {
    console.log(`Last Error: ${stats.lastError}`);
  }
}

async function main() {
  console.log('\n');
  console.log('╔════════════════════════════════════════════════════════════╗');
  console.log('║           LLM-Powered AI Companion Test Suite              ║');
  console.log('╚════════════════════════════════════════════════════════════╝');

  try {
    // Check if LLM is available
    if (!llmClient.isAvailable()) {
      logError('LLM is not available. Check Ollama configuration.');
      console.log('\nMake sure:');
      console.log('  1. Ollama is running (ollama serve)');
      console.log('  2. A model is available (ollama list)');
      console.log('  3. USE_AI_CATEGORIZATION is not set to "false"');
      process.exit(1);
    }

    // Run tests
    const llmOk = await testLLMClient();
    if (!llmOk) {
      logError('LLM client test failed. Aborting.');
      process.exit(1);
    }

    await testCompanionChat();
    await testStats();

    console.log('\n' + '='.repeat(60));
    logSuccess('All tests completed!');
    console.log('='.repeat(60) + '\n');

    console.log('The AI Companion is now LLM-powered and will:');
    console.log('  • Respond intelligently to any user question');
    console.log('  • Automatically speak up every 3-5 minutes with market insights');
    console.log('  • Alert when high-value opportunities appear');
    console.log('  • Feel like a smart, opinionated trading partner');
    console.log('');

  } catch (error) {
    logError(`Test error: ${error.message}`);
    console.error(error);
    process.exit(1);
  }

  process.exit(0);
}

main();
