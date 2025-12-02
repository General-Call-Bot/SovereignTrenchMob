// aiPromptManager.js - AI prompt size management and validation

import { logWarning, logInfo, logError } from './logger.js';

/**
 * Token counting heuristic (approximately accurate for English)
 * @param {string} text - The text to estimate token count for
 * @returns {number} Estimated token count
 */
export function estimateTokenCount(text) {
  if (!text || typeof text !== 'string') {
    return 0;
  }
  
  // Rough estimation based on OpenAI's GPT tokenization patterns:
  // - ~4 chars per token for English prose
  // - ~2-3 chars per token for code/structured text
  // Average them for general purpose prompts with mixed content
  const avgCharsPerToken = 3;
  
  // Count newlines separately as they often get special tokenization
  const newlineCount = (text.match(/\n/g) || []).length;
  
  // Base count from character length
  const baseCount = Math.ceil(text.length / avgCharsPerToken);
  
  // Add a small adjustment for newlines
  return baseCount + Math.ceil(newlineCount * 0.2);
}

/**
 * Get context window size for common AI models
 * @param {string} modelName - Name of the AI model
 * @returns {number} Context window size in tokens
 */
export function getModelContextWindow(modelName) {
  // Common model context window sizes
  const contextWindows = {
    'llama3:8b': 8192,
    'llama3.1:8b': 8192,
    'llama3:70b': 8192,
    'llama3.1:70b': 8192,
    'phi3:mini': 4096,
    'phi3:small': 4096,
    'phi3:medium': 4096,
    'mistral': 8192,
    'mixtral': 32768,
    'mpt': 8192,
    'gpt3.5': 4096,
    'gpt4': 8192,
    'gpt4-turbo': 128000
  };
  
  return contextWindows[modelName] || 4096; // Default to conservative 4K
}

/**
 * Validate prompt size against model context window
 * @param {string} prompt - The full prompt text
 * @param {number} maxTokens - Maximum tokens allowed
 * @param {string} modelName - Name of the model (for logging)
 * @returns {Object} Validation result with status and recommendations
 */
export function validatePromptSize(prompt, maxTokens, modelName = 'unknown') {
  const tokenCount = estimateTokenCount(prompt);
  const percentOfMax = (tokenCount / maxTokens) * 100;
  
  const result = {
    tokenCount,
    maxTokens,
    percentOfMax: percentOfMax.toFixed(1),
    status: 'safe', // safe, warning, danger, exceeded
    message: '',
    shouldSend: true
  };
  
  if (tokenCount <= maxTokens * 0.7) {
    // 0-70%: Safe zone
    result.status = 'safe';
    result.message = `Prompt size: ${tokenCount} tokens (${result.percentOfMax}% of ${maxTokens}). Safe to send.`;
    logInfo(`📊 AI Prompt Stats: ${tokenCount} tokens (${result.percentOfMax}% of ${maxTokens} window)`);
  } else if (tokenCount <= maxTokens * 0.9) {
    // 70-90%: Warning zone
    result.status = 'warning';
    result.message = `Prompt size: ${tokenCount} tokens (${result.percentOfMax}% of ${maxTokens}). Approaching limit. Consider optimization.`;
    logWarning(`⚠️ Large prompt for ${modelName}: ${result.message}`);
  } else if (tokenCount <= maxTokens) {
    // 90-100%: Danger zone
    result.status = 'danger';
    result.message = `Prompt size: ${tokenCount} tokens (${result.percentOfMax}% of ${maxTokens}). Very close to limit. Response quality may degrade.`;
    logWarning(`🚨 Prompt size danger for ${modelName}: ${result.message}`);
  } else {
    // >100%: Exceeded
    result.status = 'exceeded';
    result.shouldSend = false;
    result.message = `Prompt size: ${tokenCount} tokens EXCEEDS ${maxTokens} token limit by ${tokenCount - maxTokens} tokens. CANNOT SEND.`;
    logError(`❌ Prompt too large for ${modelName}: ${result.message}`);
  }
  
  // Track usage
  trackAIUsage(tokenCount, modelName);
  
  return result;
}

/**
 * Usage tracking
 * @private
 */
const usageStats = {
  totalCalls: 0,
  totalTokens: 0,
  callsByModel: {},
  largestPrompt: {
    size: 0,
    timestamp: null,
    model: null
  },
  startTime: Date.now(),
  lastLoggedStats: Date.now(),
  callsPerMinute: [] // Rolling average array
};

/**
 * Track AI usage for a single call
 * @param {number} tokenCount - Number of tokens in the prompt
 * @param {string} modelName - Name of the model used
 * @private
 */
function trackAIUsage(tokenCount, modelName) {
  // Update global counters
  usageStats.totalCalls++;
  usageStats.totalTokens += tokenCount;
  
  // Track by model
  if (!usageStats.callsByModel[modelName]) {
    usageStats.callsByModel[modelName] = {
      calls: 0,
      tokens: 0
    };
  }
  
  usageStats.callsByModel[modelName].calls++;
  usageStats.callsByModel[modelName].tokens += tokenCount;
  
  // Track largest prompt
  if (tokenCount > usageStats.largestPrompt.size) {
    usageStats.largestPrompt = {
      size: tokenCount,
      timestamp: new Date(),
      model: modelName
    };
  }
  
  // Update calls per minute tracking (rolling 10-minute window)
  const now = Date.now();
  usageStats.callsPerMinute.push({
    timestamp: now,
    tokens: tokenCount
  });
  
  // Remove entries older than 10 minutes
  const tenMinutesAgo = now - (10 * 60 * 1000);
  usageStats.callsPerMinute = usageStats.callsPerMinute.filter(
    entry => entry.timestamp >= tenMinutesAgo
  );
  
  // Log periodic summary (every 100 calls or 10 minutes, whichever comes first)
  const callsSinceLastLog = usageStats.totalCalls % 100;
  const timeSinceLastLog = now - usageStats.lastLoggedStats;
  
  if (callsSinceLastLog === 0 || timeSinceLastLog > 10 * 60 * 1000) {
    logAIUsageSummary();
    usageStats.lastLoggedStats = now;
  }
}

/**
 * Log AI usage summary
 * @private
 */
function logAIUsageSummary() {
  const stats = getUsageStats();
  logInfo(`📈 AI Usage Summary: ${stats.totalCalls} calls, ${stats.totalTokens} tokens, ` +
          `avg ${stats.averageTokensPerCall} per call, ${stats.callsPerHour.toFixed(1)}/hour`);
}

/**
 * Get current AI usage statistics
 * @returns {Object} Usage statistics
 */
export function getUsageStats() {
  const now = Date.now();
  const uptimeHours = (now - usageStats.startTime) / (1000 * 60 * 60);
  
  // Calculate calls in last minute
  const oneMinuteAgo = now - (60 * 1000);
  const callsLastMinute = usageStats.callsPerMinute.filter(
    entry => entry.timestamp >= oneMinuteAgo
  ).length;
  
  // Calculate tokens in last minute
  const tokensLastMinute = usageStats.callsPerMinute
    .filter(entry => entry.timestamp >= oneMinuteAgo)
    .reduce((total, entry) => total + entry.tokens, 0);
  
  return {
    totalCalls: usageStats.totalCalls,
    totalTokens: usageStats.totalTokens,
    averageTokensPerCall: usageStats.totalCalls > 0 
      ? Math.round(usageStats.totalTokens / usageStats.totalCalls)
      : 0,
    callsPerHour: uptimeHours > 0 ? usageStats.totalCalls / uptimeHours : 0,
    tokensPerHour: uptimeHours > 0 ? usageStats.totalTokens / uptimeHours : 0,
    callsPerMinute: callsLastMinute,
    tokensPerMinute: tokensLastMinute,
    callsByModel: usageStats.callsByModel,
    largestPrompt: usageStats.largestPrompt,
    uptime: {
      hours: Math.floor(uptimeHours),
      minutes: Math.floor((uptimeHours % 1) * 60)
    }
  };
}

/**
 * Intelligent prompt trimming to fit within token limit
 * @param {Object} sections - Object with named prompt sections
 * @param {number} maxTokens - Maximum tokens allowed
 * @param {Array} priorities - Array of section names in priority order
 * @returns {Object} Trimmed prompt and metadata
 */
export function trimPromptToFit(sections, maxTokens, priorities) {
  // sections is an object like:
  // {
  //   systemInstructions: "...",
  //   tokenData: "...",
  //   themeContext: "...",
  //   corrections: "...",
  //   examples: "..."
  // }
  
  let combinedPrompt = '';
  let currentTokens = 0;
  const includedSections = [];
  const sectionSizes = {};
  
  // First pass: calculate sizes of all sections
  for (const sectionName of Object.keys(sections)) {
    const sectionContent = sections[sectionName];
    if (!sectionContent) continue;
    
    const sectionTokens = estimateTokenCount(sectionContent);
    sectionSizes[sectionName] = sectionTokens;
  }
  
  // Second pass: add sections by priority until we approach the limit
  for (const sectionName of priorities) {
    const sectionContent = sections[sectionName];
    if (!sectionContent) continue;
    
    const sectionTokens = sectionSizes[sectionName];
    
    if (currentTokens + sectionTokens <= maxTokens * 0.85) {
      // Safe to add this section in full
      combinedPrompt += sectionContent + '\n\n';
      currentTokens += sectionTokens;
      includedSections.push(sectionName);
    } else if (sectionName === 'systemInstructions' || sectionName === 'tokenData') {
      // Critical sections that must be included - force include even if close to limit
      combinedPrompt += sectionContent + '\n\n';
      currentTokens += sectionTokens;
      includedSections.push(sectionName);
      logWarning(`⚠️ Forcing inclusion of critical section '${sectionName}' (${sectionTokens} tokens)`);
    } else {
      // Would exceed safe limit, skip this section
      logWarning(`⚠️ Skipping prompt section '${sectionName}' (${sectionTokens} tokens) to fit within limit`);
    }
  }
  
  return {
    prompt: combinedPrompt.trim(),
    tokenCount: currentTokens,
    includedSections,
    sectionSizes,
    skippedSections: priorities.filter(s => !includedSections.includes(s))
  };
}

/**
 * Truncate a list of examples or corrections to fit within a token budget
 * @param {Array} items - Array of examples/corrections 
 * @param {number} maxTokens - Maximum tokens to use
 * @param {function} priorityFn - Function to determine priority (higher = more important)
 * @returns {Object} Truncated list and metadata
 */
export function truncateListToFitBudget(items, maxTokens, priorityFn = null) {
  if (!items || items.length === 0) {
    return { items: [], tokenCount: 0 };
  }
  
  // Calculate token counts for each item
  const itemsWithTokens = items.map((item, index) => {
    const text = typeof item === 'string' ? item : JSON.stringify(item);
    return {
      original: item,
      index,
      tokenCount: estimateTokenCount(text),
      priority: priorityFn ? priorityFn(item, index) : (items.length - index) // Default to recent = important
    };
  });
  
  // Sort by priority (highest first)
  itemsWithTokens.sort((a, b) => b.priority - a.priority);
  
  // Select items until we approach the limit
  const selected = [];
  let totalTokens = 0;
  
  for (const item of itemsWithTokens) {
    if (totalTokens + item.tokenCount <= maxTokens) {
      selected.push(item.original);
      totalTokens += item.tokenCount;
    } else {
      // Stop once we'd exceed the limit
      break;
    }
  }
  
  return {
    items: selected,
    tokenCount: totalTokens,
    originalCount: items.length,
    includedCount: selected.length
  };
}

export default {
  estimateTokenCount,
  getModelContextWindow,
  validatePromptSize,
  getUsageStats,
  trimPromptToFit,
  truncateListToFitBudget
};
