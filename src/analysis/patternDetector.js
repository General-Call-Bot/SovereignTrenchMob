import axios from 'axios';
import config from '../config.js';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import patternBuffer from './patternBuffer.js';

/**
 * Detect semantic patterns in recent token launches
 * Uses AI to identify clusters and trends rather than classifying individual tokens
 */

/**
 * Build the AI prompt for pattern detection
 */
function buildPatternDetectionPrompt(tokenList, tokenCount) {
  return `You are analyzing recent cryptocurrency token launches to identify emerging trends and patterns.

TASK: Look at these ${tokenCount} tokens that launched in the last 30 minutes and identify any semantic patterns or clusters. A pattern means multiple tokens referencing the same concept, character, show, meme, event, or theme.

TOKENS TO ANALYZE:
${tokenList}

PATTERN DETECTION RULES:
- A pattern needs AT LEAST 3 tokens with clear semantic similarity
- Consider recency: tokens from the last 10 minutes are more significant than older ones
- Look for: TV shows, movies, characters, memes, political figures, events, holidays, trends
- Ignore generic categories like "animals" or "food" unless there's a specific focused pattern (e.g., multiple tokens about pandas specifically, not just random animals)
- Two tokens is NOT a pattern - it's coincidence. Need 3+ for confirmation.

RESPOND WITH JSON ONLY:
{
  "patterns": [
    {
      "name": "PATTERN_NAME",
      "description": "Brief description of what links these tokens",
      "tokenCount": 5,
      "exampleTokens": ["token name 1", "token name 2", "token name 3"],
      "confidence": 0.85,
      "recency": "how recent are these tokens - mostly last 10min, last 20min, or spread over 30min?"
    }
  ],
  "noiseLevel": "low/medium/high - how many tokens don't fit any pattern"
}

If no patterns with 3+ tokens are found, return: {"patterns": [], "noiseLevel": "high"}

Respond with ONLY valid JSON, no other text.`;
}

/**
 * Run pattern detection on current buffer contents
 */
export async function detectPatterns() {
  try {
    // Check if we have enough tokens and enough time has passed
    if (!patternBuffer.shouldRunPatternDetection(3)) {
      return null; // Not time to check yet
    }
    
    const bufferData = patternBuffer.getBufferForAnalysis();
    
    if (!bufferData || bufferData.count < 10) {
      logInfo(`📊 Pattern detection skipped - only ${bufferData?.count || 0} tokens in buffer`);
      patternBuffer.markPatternCheckComplete();
      return null;
    }
    
    logInfo(`🔍 Running pattern detection on ${bufferData.count} recent tokens...`);
    
    // Build prompt and call AI
    const prompt = buildPatternDetectionPrompt(bufferData.tokenList, bufferData.count);
    
    const response = await axios.post(`${config.ollama.url}/api/generate`, {
      model: config.ollama.model,
      prompt: prompt,
      stream: false,
      format: 'json',
      keep_alive: '30m'
    });
    
    const responseText = response.data.response;
    
    // Parse AI response
    let patterns;
    try {
      patterns = JSON.parse(responseText);
    } catch (parseError) {
      logError('Failed to parse pattern detection response:', parseError.message);
      logError('Response text:', responseText.substring(0, 200));
      patternBuffer.markPatternCheckComplete();
      return null;
    }
    
    // Mark that pattern detection completed
    patternBuffer.markPatternCheckComplete();
    
    // Log what was found
    if (patterns.patterns && patterns.patterns.length > 0) {
      logSuccess(`✨ Detected ${patterns.patterns.length} pattern(s):`);
      patterns.patterns.forEach(pattern => {
        logSuccess(`   • ${pattern.name}: ${pattern.tokenCount} tokens - ${pattern.description}`);
      });
    } else {
      logInfo('📊 No significant patterns detected in recent launches');
    }
    
    return patterns;
    
  } catch (error) {
    logError('Pattern detection failed:');
    logError(`   Error type: ${error.constructor.name}`);
    logError(`   Message: ${error.message || 'No message'}`);
    if (error.response) {
      logError(`   Response status: ${error.response.status}`);
      logError(`   Response data: ${JSON.stringify(error.response.data).substring(0, 200)}`);
    }
    if (error.code) {
      logError(`   Error code: ${error.code}`);
    }
    patternBuffer.markPatternCheckComplete();
    return null;
  }
}

/**
 * Check if a new token matches any known patterns
 * Used for real-time matching when tokens arrive
 */
export function checkTokenMatchesPattern(tokenName, tokenDescription, activePatterns) {
  if (!activePatterns || !activePatterns.length) {
    return null;
  }
  
  const searchText = `${tokenName} ${tokenDescription || ''}`.toLowerCase();
  
  for (const pattern of activePatterns) {
    // Simple keyword matching - check if token mentions pattern name or examples
    const patternKeywords = [
      pattern.name.toLowerCase(),
      ...pattern.exampleTokens.map(t => t.toLowerCase())
    ];
    
    for (const keyword of patternKeywords) {
      if (searchText.includes(keyword)) {
        return pattern.name;
      }
    }
  }
  
  return null;
}
