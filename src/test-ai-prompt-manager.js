// test-ai-prompt-manager.js - Test script for the AI prompt size validation and budget management

import { 
  estimateTokenCount, 
  getModelContextWindow, 
  validatePromptSize,
  trimPromptToFit,
  truncateListToFitBudget,
  getUsageStats
} from './utils/aiPromptManager.js';

import { logInfo, logSuccess, logWarning, logError } from './utils/logger.js';
import config from './config.js';

/**
 * Run tests for AI prompt manager functionality
 */
async function runTests() {
  logInfo('🧪 Testing AI Prompt Manager');
  
  // Test 1: Token estimation
  testTokenEstimation();
  
  // Test 2: Prompt validation
  testPromptValidation();
  
  // Test 3: Prompt trimming
  testPromptTrimming();
  
  // Test 4: List truncation
  testListTruncation();
  
  // Test 5: Oversize prompt simulation
  testOversizedPrompt();
  
  // Test 6: Usage stats
  testUsageStats();
  
  // Print final summary
  logSuccess('✅ AI Prompt Manager Tests Complete');
}

/**
 * Test token estimation functions
 */
function testTokenEstimation() {
  logInfo('\n📏 Testing token estimation:');
  
  const testCases = [
    { text: 'This is a simple English sentence.', expectedApprox: 8 },
    { text: 'JSON: {"key": "value", "number": 42, "array": [1, 2, 3]}', expectedApprox: 20 },
    { text: 'Empty', expectedApprox: 2 },
    { text: null, expectedApprox: 0 },
    { text: '', expectedApprox: 0 },
    { 
      text: 'A longer text with multiple paragraphs.\n\nThis helps test newline handling.\n\nAnd token estimation for more realistic prompts.',
      expectedApprox: 30
    }
  ];
  
  for (const testCase of testCases) {
    const estimated = estimateTokenCount(testCase.text);
    logInfo(`   "${truncateText(testCase.text)}" → ${estimated} tokens (expected ~${testCase.expectedApprox})`);
  }
  
  // Test contextWindow lookup
  const contextWindow = getModelContextWindow(config.ollama.model);
  logInfo(`   Model ${config.ollama.model} has context window: ${contextWindow} tokens`);
}

/**
 * Test prompt validation functionality
 */
function testPromptValidation() {
  logInfo('\n🔍 Testing prompt validation:');
  
  const smallPrompt = 'This is a small prompt that should be well under any limits.';
  const mediumPrompt = createPromptOfSize(3000);
  const largePrompt = createPromptOfSize(7000);
  const hugePrompt = createPromptOfSize(9000);
  
  // Test with different prompt sizes
  const smallValidation = validatePromptSize(smallPrompt, 8000, 'test-model');
  const mediumValidation = validatePromptSize(mediumPrompt, 8000, 'test-model');
  const largeValidation = validatePromptSize(largePrompt, 8000, 'test-model');
  const hugeValidation = validatePromptSize(hugePrompt, 8000, 'test-model');
  
  logInfo(`   Small prompt (${smallValidation.tokenCount} tokens): ${smallValidation.status} - ${smallValidation.shouldSend ? '✅ Safe to send' : '❌ Should not send'}`);
  logInfo(`   Medium prompt (${mediumValidation.tokenCount} tokens): ${mediumValidation.status} - ${mediumValidation.shouldSend ? '✅ Safe to send' : '❌ Should not send'}`);
  logInfo(`   Large prompt (${largeValidation.tokenCount} tokens): ${largeValidation.status} - ${largeValidation.shouldSend ? '⚠️ Caution' : '❌ Should not send'}`);
  logInfo(`   Huge prompt (${hugeValidation.tokenCount} tokens): ${hugeValidation.status} - ${hugeValidation.shouldSend ? '⚠️ Really?' : '✅ Correctly rejected'}`);
}

/**
 * Test prompt trimming functionality
 */
function testPromptTrimming() {
  logInfo('\n✂️ Testing prompt trimming:');
  
  const sections = {
    systemInstructions: 'You are an AI assistant. Your job is to help the user with their questions.',
    criticalData: 'User query: How do I reset my password?',
    relevantContext: createPromptOfSize(3000), // A large section
    examples: createPromptOfSize(2000), // Another large section
    optionalGuidance: createPromptOfSize(1500) // Optional section
  };
  
  const priorities = ['systemInstructions', 'criticalData', 'relevantContext', 'examples', 'optionalGuidance'];
  
  // Test with reasonable limit
  const reasonableResult = trimPromptToFit(sections, 8000, priorities);
  
  // Test with very small limit (forces trimming)
  const restrictedResult = trimPromptToFit(sections, 4000, priorities);
  
  logInfo(`   Reasonable limit (8K): Included ${reasonableResult.includedSections.length}/${priorities.length} sections, ${reasonableResult.tokenCount} tokens`);
  logInfo(`   Restricted limit (4K): Included ${restrictedResult.includedSections.length}/${priorities.length} sections, ${restrictedResult.tokenCount} tokens`);
  logInfo(`   Skipped sections: ${restrictedResult.skippedSections.join(', ')}`);
}

/**
 * Test list truncation functionality
 */
function testListTruncation() {
  logInfo('\n📋 Testing list truncation:');
  
  // Create an array of user corrections or examples (20 items)
  const items = Array.from({ length: 20 }, (_, i) => ({
    token: `Token${i+1}`,
    explanation: `This is example number ${i+1} with some details that take up space and tokens.`,
    timestamp: new Date(Date.now() - (i * 86400000)) // Newer items first
  }));
  
  // Priority function - newer items are more important
  const priorityFn = (item, index) => {
    // Recency: newer = higher priority
    const recencyScore = 20 - index; 
    
    // Length: shorter items get slight preference
    const lengthScore = 10 - Math.min(9, Math.floor(JSON.stringify(item).length / 100));
    
    return recencyScore * 2 + lengthScore;
  };
  
  // Test with different token budgets
  const largeResult = truncateListToFitBudget(items, 3000, priorityFn);
  const mediumResult = truncateListToFitBudget(items, 1500, priorityFn);
  const smallResult = truncateListToFitBudget(items, 500, priorityFn);
  
  logInfo(`   Large budget: Kept ${largeResult.includedCount}/${largeResult.originalCount} items, ${largeResult.tokenCount} tokens`);
  logInfo(`   Medium budget: Kept ${mediumResult.includedCount}/${mediumResult.originalCount} items, ${mediumResult.tokenCount} tokens`);
  logInfo(`   Small budget: Kept ${smallResult.includedCount}/${smallResult.originalCount} items, ${smallResult.tokenCount} tokens`);
  
  // Check which items were kept in the small budget case
  logInfo(`   Small budget kept items: ${smallResult.items.map(i => i.token).join(', ')}`);
}

/**
 * Test oversized prompt handling
 */
function testOversizedPrompt() {
  logInfo('\n🚨 Testing oversized prompt handling:');
  
  // Create a prompt that's way too large
  const hugePrompt = createPromptOfSize(10000);
  
  // Validate against a smaller context window
  const validation = validatePromptSize(hugePrompt, 8000, 'test-model');
  
  logInfo(`   Huge prompt (${validation.tokenCount} tokens) for 8K context window:`);
  logInfo(`   Status: ${validation.status}`);
  logInfo(`   Should send: ${validation.shouldSend ? 'Yes' : 'No'}`);
  logInfo(`   Message: ${validation.message}`);
}

/**
 * Test usage statistics tracking
 */
function testUsageStats() {
  logInfo('\n📊 Testing usage statistics:');
  
  // Generate multiple validation calls to populate stats
  for (let i = 0; i < 5; i++) {
    const size = Math.random() * 5000 + 1000; // 1K to 6K tokens
    validatePromptSize(createPromptOfSize(size), 8000, 'test-model');
  }
  
  // Get usage stats
  const stats = getUsageStats();
  
  logInfo(`   Total AI calls: ${stats.totalCalls}`);
  logInfo(`   Total tokens: ${stats.totalTokens}`);
  logInfo(`   Average tokens per call: ${stats.averageTokensPerCall}`);
  logInfo(`   Calls per hour: ${stats.callsPerHour.toFixed(1)}`);
  logInfo(`   Largest prompt: ${stats.largestPrompt.size} tokens`);
}

/**
 * Helper function to create a prompt of approximately the requested token size
 * @param {number} targetTokens - Approximate number of tokens desired
 * @returns {string} A prompt with approximately the requested token count
 */
function createPromptOfSize(targetTokens) {
  // Assuming ~4 chars per token (rough approximation)
  const targetChars = targetTokens * 4;
  
  // Create repeating text to reach target size
  const baseText = 'This is a test sentence to create a prompt with predictable token count. ';
  let result = '';
  
  while (result.length < targetChars) {
    result += baseText;
    
    // Add some paragraph breaks for realism
    if (result.length % 1000 < 50) {
      result += '\n\n';
    }
  }
  
  return result;
}

/**
 * Helper to truncate text for display
 * @param {string} text - Text to truncate
 * @returns {string} Truncated text
 */
function truncateText(text) {
  if (!text) return String(text);
  if (text.length <= 30) return text;
  return text.substring(0, 27) + '...';
}

// Run the tests when this file is executed directly
runTests();
