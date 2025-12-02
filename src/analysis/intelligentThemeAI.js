// intelligentThemeAI.js - Self-learning theme discovery system
// No predefined categories - AI discovers and names themes naturally

import config from '../config.js';
import { logError, logInfo, logWarning } from '../utils/logger.js';
import { getCorrectionsWithContext, getLearningPatterns } from '../database/trainingQueries.js';
import { matchActiveTrend } from './metaTrendDetector.js';
import { buildTemporalPromptSection, getReasoningInstructions, checkSeasonalMatch } from './temporalContext.js';
import { classifyByKeywords } from './keywordClassifier.js';
import { 
  validatePromptSize, 
  getModelContextWindow, 
  trimPromptToFit, 
  truncateListToFitBudget,
  getUsageStats,
  estimateTokenCount
} from '../utils/aiPromptManager.js';

// Theme Memory System - AI learns and maintains consistency
class ThemeMemory {
  constructor() {
    this.discoveredThemes = new Map(); // theme -> { count, examples[], description }
    this.recentDecisions = []; // Last 1000 decisions for learning
    this.maxHistory = 1000;
    this.userCorrections = []; // User's teaching - loaded from DB
    this.learningPatterns = []; // Grouped patterns from corrections
    this.lastLearningUpdate = null;
  }

  // Record a theme decision
  recordTheme(themeName, tokenName, confidence, reasoning) {
    // Normalize theme name (uppercase, trim)
    const normalized = themeName.toUpperCase().trim();
    
    // Update discovered themes registry
    if (!this.discoveredThemes.has(normalized)) {
      this.discoveredThemes.set(normalized, {
        count: 0,
        examples: [],
        firstSeen: new Date(),
        description: reasoning
      });
    }
    
    const theme = this.discoveredThemes.get(normalized);
    theme.count++;
    
    // Keep top 5 examples
    if (theme.examples.length < 5) {
      theme.examples.push(tokenName);
    }
    
    // Record decision history
    this.recentDecisions.push({
      timestamp: new Date(),
      tokenName,
      theme: normalized,
      confidence,
      reasoning
    });
    
    // Trim history
    if (this.recentDecisions.length > this.maxHistory) {
      this.recentDecisions.shift();
    }
  }

  // Get all discovered themes sorted by frequency
  getTopThemes(limit = 30) {
    return Array.from(this.discoveredThemes.entries())
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }

  // Get theme context for AI prompt (teaches AI about discovered themes)
  getThemeContext() {
    const top = this.getTopThemes(20);
    if (top.length === 0) return 'No themes discovered yet. Create meaningful theme names based on patterns you observe.';
    
    return top.map(t => 
      `- ${t.name}: ${t.count} tokens (e.g., ${t.examples.slice(0, 3).join(', ')})`
    ).join('\n');
  }

  // Load user corrections from database (AI's homework!)
  async loadUserCorrections() {
    try {
      // Only reload every 5 minutes to avoid constant DB hits
      if (this.lastLearningUpdate && Date.now() - this.lastLearningUpdate < 5 * 60 * 1000) {
        return;
      }

      const [corrections, patterns] = await Promise.all([
        getCorrectionsWithContext(30), // Get last 30 corrections with context
        getLearningPatterns() // Get grouped patterns
      ]);

      this.userCorrections = corrections;
      this.learningPatterns = patterns;
      this.lastLearningUpdate = Date.now();

      if (corrections.length > 0) {
        logInfo(`🧠 AI loaded ${corrections.length} corrections and ${patterns.length} patterns from training`);
      }
    } catch (error) {
      logError('Failed to load user corrections:', error.message);
      // Don't crash if DB fails, just continue without corrections
    }
  }

  // Format corrections for AI prompt (the teaching!)
  getCorrectionsContext() {
    if (this.userCorrections.length === 0) {
      return null;
    }

    const recentLessons = this.userCorrections.slice(0, 15).map(c => {
      const explanation = c.context || c.notes || 'No explanation';
      return `  • "${c.token_name}": AI said ${c.ai_theme} → YOU CORRECTED TO ${c.corrected_theme}\n    Why: ${explanation}`;
    }).join('\n');

    return `📚 LEARNED FROM YOUR CORRECTIONS (Last ${this.userCorrections.length} lessons):
${recentLessons}

⚡ KEY PATTERNS YOU'VE TAUGHT:
${this.learningPatterns.map(p => 
  `  • ${p.corrected_theme}: ${p.pattern_strength} corrections - Examples: ${p.example_names.slice(0, 3).join(', ')}`
).join('\n')}`;
  }

  // Get recent theme distribution
  getRecentDistribution(minutes = 60) {
    const cutoff = new Date(Date.now() - minutes * 60 * 1000);
    const recent = this.recentDecisions.filter(d => d.timestamp >= cutoff);
    
    const dist = {};
    recent.forEach(d => {
      dist[d.theme] = (dist[d.theme] || 0) + 1;
    });
    
    return Object.entries(dist)
      .sort(([,a], [,b]) => b - a)
      .map(([theme, count]) => ({ theme, count }));
  }

  // Export learning data
  exportData() {
    return {
      totalThemes: this.discoveredThemes.size,
      topThemes: this.getTopThemes(30),
      recentDecisions: this.recentDecisions.slice(-100),
      recentDistribution: this.getRecentDistribution(60)
    };
  }
}

// Global theme memory (persists across calls)
const themeMemory = new ThemeMemory();

/**
 * Intelligent theme detection with full crypto culture knowledge, vision, and social signals
 */
export async function detectThemeIntelligent(tokenName, tokenDescription = '', tokenSymbol = '', visionAnalysis = null, socialScore = 0, marketSignals = null) {
  try {
    // PRIORITY 0: Check keyword classifier FIRST (instant, no AI needed!)
    const keywordMatch = classifyByKeywords(tokenName, tokenDescription, tokenSymbol);
    if (keywordMatch) {
      // Record in theme memory
      themeMemory.recordTheme(keywordMatch.theme, tokenName, keywordMatch.confidence, keywordMatch.reasoning);
      
      return {
        ...keywordMatch,
        needsHelp: false
      };
    }
    
    // PRIORITY 1: Check for seasonal/temporal match (Halloween, Christmas, etc.)
    const seasonalMatch = checkSeasonalMatch(tokenName, tokenDescription);
    if (seasonalMatch) {
      logInfo(`🎃 SEASONAL MATCH: "${tokenName}" → ${seasonalMatch.theme} (${(seasonalMatch.confidence * 100).toFixed(0)}% confidence)`);
      
      // Record in theme memory
      themeMemory.recordTheme(seasonalMatch.theme, tokenName, seasonalMatch.confidence, seasonalMatch.reasoning);
      
      return {
        ...seasonalMatch,
        needsHelp: false,
        source: 'seasonal'
      };
    }
    
    // PRIORITY 2: Check for active meta trends (self-learning patterns)
    const trendMatch = matchActiveTrend(tokenName, tokenDescription);
    if (trendMatch) {
      logInfo(`🔥 META TREND MATCH: "${tokenName}" → ${trendMatch.themeName} (${trendMatch.confidence.toFixed(1)}% confidence)`);
      
      // Record in theme memory
      themeMemory.recordTheme(trendMatch.themeName, tokenName, trendMatch.confidence / 100, `Active meta trend: ${trendMatch.pattern}`);
      
      return {
        theme: trendMatch.themeName,
        confidence: trendMatch.confidence / 100,
        reasoning: `Active meta trend detected: "${trendMatch.pattern}" (${trendMatch.trendType})`,
        needsHelp: false,
        source: 'meta_trend'
      };
    }
    
    // PRIORITY 3: Use AI detection ONLY if no keyword, seasonal, or meta trend matches
    logInfo(`🤖 Sending "${tokenName}" to AI (no keyword/seasonal/trend match)`);
    
    // Load user corrections from database (AI does its homework!)
    await themeMemory.loadUserCorrections();
    
    // Get context window size for the model
    const contextWindow = config.ollama.contextWindow || 
                          getModelContextWindow(config.ollama.model);
    
    // Build optimized prompt that fits within context constraints
    const { prompt, tokenCount, includedSections, skippedSections } =
      await buildOptimizedPrompt(
        tokenName,
        tokenDescription,
        tokenSymbol,
        visionAnalysis,
        socialScore,
        marketSignals,
        contextWindow
      );
    
    // Log prompt details
    logInfo(`📊 Prompt size: ${tokenCount} tokens (${((tokenCount / contextWindow) * 100).toFixed(1)}% of ${contextWindow})`);
    
    // Log skipped sections if any
    if (skippedSections && skippedSections.length > 0) {
      logWarning(`🚫 Optimized prompt: Skipped sections: ${skippedSections.join(', ')}`);
    }
    
    // Call Ollama with retry logic for JSON parsing
    // Make sure to pass the actual prompt text, not the entire promptResult object
    const result = await callOllamaWithRetry(prompt, contextWindow, tokenName);
    
    // Boost confidence if vision confirms theme
    if (visionAnalysis?.visualTheme && visionAnalysis.confidence > 0.7) {
      result.confidence = Math.min(1.0, result.confidence + 0.1);
    }
    
    // Record in theme memory for learning
    themeMemory.recordTheme(result.theme, tokenName, result.confidence, result.reasoning);
    
    // SELF-DOUBT MODE: If confidence is low, add uncertainty note
    if (result.confidence < 0.6) {
      result.needsHelp = true;
      result.uncertaintyReason = generateUncertaintyQuestion(tokenName, tokenDescription, result, visionAnalysis);
    }
    
    // Periodically log AI usage stats (every 100 calls)
    if (Math.random() < 0.01) { // ~1% chance to log stats
      const stats = getUsageStats();
      logInfo(`📈 AI Usage: ${stats.totalCalls} calls, avg ${stats.averageTokensPerCall} tokens/call, ${stats.callsPerHour.toFixed(1)}/hour`);
    }
    
    return result;
    
  } catch (error) {
    // Enhanced error logging with complete details
    logError(`❌ Intelligent AI failed for "${tokenName}":`, error.message);
    logError(`Error type: ${error.name}`);
    
    // Log detailed error information based on error type
    if (error.response) {
      // Axios error with response
      logError(`API Error Status: ${error.response.status}`);
      logError(`API Error Data: ${JSON.stringify(error.response.data, null, 2)}`);
    } else if (error.request) {
      // Request was made but no response received
      logError(`No response received from API. Request details: ${error.request ? JSON.stringify(error.request, Object.getOwnPropertyNames(error.request)) : 'No request data'}`);
    } else {
      // Something else caused the error
      logError(`Error stack: ${error.stack || 'No stack trace available'}`);
    }
    
    // Log the prompt that failed (truncated)
    if (typeof prompt === 'string') {
      logError(`Failed prompt (first 200 chars): ${prompt.substring(0, 200)}...`);
    } else if (prompt && typeof prompt === 'object') {
      logError(`Failed prompt object: ${JSON.stringify(prompt, null, 2)}`);
    }
    
    // Log the full error object for debugging
    try {
      // Extract all properties from the error object
      const errorDetails = Object.getOwnPropertyNames(error).reduce((acc, prop) => {
        try {
          acc[prop] = error[prop];
          return acc;
        } catch (e) {
          acc[prop] = 'Cannot access property';
          return acc;
        }
      }, {});
      
      logError(`Full error details: ${JSON.stringify(errorDetails, null, 2)}`);
    } catch (jsonError) {
      logError(`Full error object (non-serializable): ${error.toString()}`);
    }

    return {
      theme: 'UNCATEGORIZED',
      confidence: 0,
      reasoning: `AI detection failed: ${error.message || 'Unknown error'}`,
      needsHelp: true,
      errorDetails: error.message || 'Unknown error',
      errorName: error.name || 'Error',
      errorStack: error.stack ? error.stack.split('\n')[0] : 'No stack trace',
      uncertaintyReason: 'I encountered an error and need help classifying this token.'
    };
  }
}

/**
 * Call Ollama with JSON validation and retry logic
 * @param {string} prompt - The prompt to send to Ollama
 * @param {number} contextWindow - The model's context window size
 * @param {string} tokenName - Token name (for logging)
 * @returns {Object} Parsed and validated JSON response
 */
async function callOllamaWithRetry(prompt, contextWindow, tokenName, maxRetries = 2) {
  // Log the prompt being sent to Ollama (truncated for readability)
  const promptPreview = prompt.length > 200 
    ? `${prompt.substring(0, 200)}... (${prompt.length} chars total)`
    : prompt;
  logInfo(`📤 Sending prompt to Ollama for "${tokenName}": ${promptPreview}`);
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      // Log attempt if it's a retry
      if (attempt > 0) {
        logWarning(`⚠️ Retry #${attempt} for token "${tokenName}"`);
      }

      // Create request payload
      const requestPayload = {
        model: config.ollama.model,
        prompt: prompt, // Ensure this is a string, not an object
        stream: false,
        format: "json", // Request JSON format explicitly
        keep_alive: "30m", // Keep model loaded for 30 minutes after last use
        options: {
          temperature: 0.4,
          num_predict: 150
        }
      };
      
      // Verify the prompt is a string
      if (typeof prompt !== 'string') {
        logError(`❌ Invalid prompt type: ${typeof prompt}. Prompt: ${JSON.stringify(prompt)}`);
        throw new Error(`Invalid prompt type: ${typeof prompt}. Expected a string but got ${typeof prompt}`);
      }
      
      // Log full request payload for debugging (only on first attempt)
      if (attempt === 0) {
        logInfo(`🔍 Ollama request payload: ${JSON.stringify({
          ...requestPayload,
          prompt: `${requestPayload.prompt.substring(0, 100)}... (truncated)` 
        })}`);
      }

      // Make Ollama API call
      const response = await fetch(`${config.ollama.url}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestPayload)
      });
      
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Ollama API error: ${response.status} - ${errorText}`);
      }
      
      const data = await response.json();
      
      // Log raw response for debugging
      logInfo(`📥 Raw Ollama response: ${JSON.stringify(data)}`);
      
      if (!data.response) {
        throw new Error('Ollama returned empty or invalid response: ' + JSON.stringify(data));
      }
      
      const aiResponse = data.response.trim();
      
      // Log the response text
      logInfo(`🤖 AI response text: ${aiResponse.substring(0, 200)}${aiResponse.length > 200 ? '...' : ''}`);
      
      // Validate and parse JSON response
      const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        logError(`❌ JSON parsing failed: No JSON object found in: "${aiResponse}"`);
        throw new Error(`Response does not contain valid JSON: "${aiResponse}"`);
      }
      
      // Try to parse the JSON
      let parsed;
      try {
        parsed = JSON.parse(jsonMatch[0]);
        logInfo(`✅ Successfully parsed JSON response: ${JSON.stringify(parsed)}`);
      } catch (parseError) {
        logError(`❌ JSON parse error: ${parseError.message}`);
        logError(`Failed JSON content: ${jsonMatch[0]}`);
        throw new Error(`Failed to parse JSON: ${parseError.message} in content: ${jsonMatch[0].substring(0, 100)}...`);
      }
      
      // Validate required fields
      if (!parsed.theme || parsed.theme.trim() === '') {
        logError(`❌ Missing theme in JSON response: ${JSON.stringify(parsed)}`);
        throw new Error(`Missing theme in JSON response: ${JSON.stringify(parsed)}`);
      }
      
      if (parsed.confidence === undefined || isNaN(parseFloat(parsed.confidence))) {
        logError(`❌ Missing or invalid confidence in JSON response: ${JSON.stringify(parsed)}`);
        throw new Error(`Missing or invalid confidence in JSON response: ${JSON.stringify(parsed)}`);
      }
      
      // Return normalized result
      return {
        theme: normalizeThemeName(parsed.theme),
        confidence: parseFloat(parsed.confidence) || 0.5,
        reasoning: parsed.reasoning || 'No reasoning provided'
      };
      
    } catch (error) {
      // Enhanced error logging
      logWarning(`⚠️ AI response parsing failed (attempt ${attempt + 1}/${maxRetries}): ${error.message}`);
      
      // Log more details about the error
      if (error.response) {
        logError(`Response status: ${error.response.status}`);
        logError(`Response headers: ${JSON.stringify(error.response.headers)}`);
        try {
          logError(`Response data: ${JSON.stringify(error.response.data)}`);
        } catch (e) {
          logError(`Response data (non-JSON): ${error.response.data}`);
        }
      }
      
      // Log stack trace for debugging
      logError(`Error stack: ${error.stack}`);
      
      if (attempt === maxRetries - 1) {
        // Final attempt failed, return safe fallback with error details
        return {
          theme: 'PARSE_ERROR',
          confidence: 0.3,
          reasoning: `Failed to parse AI response after ${maxRetries} attempts: ${error.message}`,
          needsHelp: true,
          errorDetails: error.message
        };
      }
      
      // Wait briefly before retry
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
  
  // Should not reach here (covered by the if condition above), but just in case
  return {
    theme: 'UNCATEGORIZED',
    confidence: 0.3,
    reasoning: 'Unknown error in AI response processing',
    needsHelp: true
  };
}

/**
 * Build optimized prompt that fits within context window constraints
 */
async function buildOptimizedPrompt(
  tokenName,
  tokenDescription,
  tokenSymbol,
  visionAnalysis,
  socialScore,
  marketSignals,
  contextWindow
) {
  // Ensure all input parameters are properly sanitized
  tokenName = String(tokenName || '').trim();
  tokenDescription = String(tokenDescription || '').trim();
  tokenSymbol = String(tokenSymbol || '').trim();
  
  if (!tokenName) {
    logWarning('⚠️ Empty token name passed to buildOptimizedPrompt');
  }
  // Define prompt sections with priorities (higher = more important)
  const sections = {
    // CRITICAL SECTIONS (Priority 10+)
    systemInstructions: {
      priority: 10,
      content: `You are a crypto token theme classifier. Respond ONLY with valid JSON in this format:
{"theme": "THEME_NAME", "confidence": 0.85, "reasoning": "brief explanation"}

MISSION: Analyze the token name, symbol, description, and visual elements to determine its THEME.
Do NOT use "CLANKER" theme unless token name or description mentions Clanker.
Do NOT make up random theme names; be specific and decisive.`
    },
    
    tokenData: {
      priority: 9,
      content: `TOKEN DATA:
Name: "${tokenName}"
Symbol: "${tokenSymbol}"
${tokenDescription ? `Description: "${tokenDescription}"` : 'No description available'}`
    },
    
    outputFormat: {
      priority: 8,
      content: `RESPONSE FORMAT:
Return ONLY valid JSON matching this format:
{"theme": "THEME_NAME", "confidence": 0.85, "reasoning": "One sentence explanation"}`
    },
    
    // IMPORTANT SECTIONS (Priority 5-9)
    temporalContext: {
      priority: 7,
      content: await buildTemporalPromptSection()
    },
    
    visionContext: {
      priority: 7,
      content: visionAnalysis && visionAnalysis.hasImage 
        ? `VISUAL ANALYSIS: ${visionAnalysis.description}
Detected Theme: ${visionAnalysis.visualTheme || 'None'}
Visual Elements: ${visionAnalysis.detectedMemes?.join(', ') || 'None'}`
        : ''
    },

    // USEFUL BUT OPTIONAL SECTIONS (Priority 3-5)
    marketContext: {
      priority: 5,
      content: marketSignals && marketSignals.hasData 
        ? `MARKET DATA:
Heat: ${marketSignals.marketHeat}/100 (${marketSignals.interpretation})
Buyers: ${marketSignals.uniqueBuyers || 0} wallets
Velocity: ${marketSignals.transactionsPerMinute?.toFixed(1) || 0} tx/min`
        : ''
    },
    
    themeExamples: {
      priority: 4,
      content: `COMMON THEME CATEGORIES:
- SEASONAL: HALLOWEEN, CHRISTMAS, VALENTINES_DAY, ST_PATRICKS_DAY
- MEMES: PEPE, WOJAK, DOGE, CATS
- CULTURE: AI_BOTS, GAMING, ANIME, SPORTS, TV_SHOW
- FINANCE: DEGEN, MONEY, TRADING
- PEOPLE: ELON, TRUMP, CELEBRITIES
- OTHER: FOOD, ANIMALS, DICK_JOKES, ABSURD`
    },

    // ENRICHMENT SECTIONS (Priority 1-3)
    socialContext: {
      priority: 3,
      content: socialScore > 0 
        ? `SOCIAL: Score ${socialScore}/100 (${socialScore >= 70 ? 'Strong' : socialScore >= 40 ? 'Moderate' : 'Weak'} presence)`
        : ''
    },
    
    correctionsContext: {
      priority: 2,
      content: getCriticalCorrections()
    },
    
    existingThemes: {
      priority: 1,
      content: getTopThemes(6)
    }
  };
  
  // Remove empty sections
  Object.keys(sections).forEach(key => {
    if (!sections[key].content || sections[key].content.trim() === '') {
      delete sections[key];
    }
  });
  
  // Build prompt by priority within safe token limits (70% of context window)
  const maxTokens = Math.floor(contextWindow * 0.7);
  const sortedSections = Object.entries(sections)
    .sort(([, a], [, b]) => b.priority - a.priority);
  
  let finalPrompt = '';
  let currentTokens = 0;
  const includedSections = [];
  const skippedSections = [];
  
  for (const [name, section] of sortedSections) {
    // Skip empty sections
    if (!section.content || section.content.trim() === '') {
      continue;
    }
    
    // Estimate token count for this section
    const sectionTokens = estimateTokenCount(section.content);
    
    // If it fits within our budget, include it
    if (currentTokens + sectionTokens <= maxTokens) {
      finalPrompt += section.content + '\n\n';
      currentTokens += sectionTokens;
      includedSections.push(name);
    } else {
      // If critical section (8+ priority) doesn't fit, try to squeeze it in
      if (section.priority >= 8) {
        logWarning(`⚠️ Critical section '${name}' is large (${sectionTokens} tokens) but forcing inclusion`);
        finalPrompt += section.content + '\n\n';
        currentTokens += sectionTokens;
        includedSections.push(name);
      } else {
        skippedSections.push(name);
      }
    }
  }
  
  // Add final instruction to ensure we get JSON
  finalPrompt += 'Analyze the token above and respond with ONLY valid JSON.';
  
  return {
    prompt: finalPrompt.trim(),
    tokenCount: currentTokens + 10, // Add 10 tokens for final instruction
    includedSections,
    skippedSections
  };
}

/**
 * Get only the most relevant user corrections
 */
function getCriticalCorrections(limit = 5) {
  const corrections = themeMemory.userCorrections;
  if (!corrections || corrections.length === 0) {
    return '';
  }
  
  // Just take the most recent corrections
  const recentCorrections = corrections
    .slice(0, Math.min(limit, corrections.length))
    .map(c => `• "${c.token_name}": ${c.corrected_theme}`)
    .join('\n');
  
  return `LEARNED CORRECTIONS:\n${recentCorrections}`;
}

/**
 * Get top themes with examples for context
 */
function getTopThemes(limit = 6) {
  if (themeMemory.discoveredThemes.size === 0) {
    return '';
  }
  
  // Get the top themes by frequency
  const topThemes = Array.from(themeMemory.discoveredThemes.entries())
    .sort(([, a], [, b]) => b.count - a.count)
    .slice(0, limit)
    .map(([theme, data]) => `• ${theme}: ${data.examples.slice(0, 2).join(', ')}`)
    .join('\n');
  
  return `COMMON THEMES:\n${topThemes}`;
}

/**
 * Generate specific question when AI is uncertain
 * Makes AI ask for help instead of guessing
 */
function generateUncertaintyQuestion(tokenName, tokenDescription, result, visionAnalysis) {
  const desc = (tokenDescription || '').toLowerCase();
  const name = tokenName.toLowerCase();
  
  // If vision saw something but AI is still uncertain
  if (visionAnalysis?.visualTheme && result.confidence < 0.6) {
    return `The image shows "${visionAnalysis.description}" which suggests ${visionAnalysis.visualTheme}, but I'm not confident about classifying "${tokenName}" as ${result.theme}. Does the visual meme type match the theme, or is there a mismatch?`;
  }
  
  // Detect multiple possible themes
  const possibleThemes = [];
  
  if (name.includes('pepe') || name.includes('frog') || desc.includes('frog')) {
    possibleThemes.push('PEPE');
  }
  if (name.includes('doge') || name.includes('shib') || desc.includes('dog')) {
    possibleThemes.push('DOGE');
  }
  if (name.includes('ai') || name.includes('bot') || name.includes('agent')) {
    possibleThemes.push('AI_BOTS');
  }
  if (name.includes('moon') || name.includes('pump') || desc.includes('100x')) {
    possibleThemes.push('DEGEN');
  }
  
  // Generate specific questions based on confusion
  if (possibleThemes.length >= 2) {
    return `I see references to multiple themes (${possibleThemes.join(', ')}). Which theme should take priority for "${tokenName}"?`;
  }
  
  if (result.confidence < 0.4) {
    return `I'm really struggling with this one. The name "${tokenName}" and description don't match any patterns I know well. Can you help me understand what category this fits into?`;
  }
  
  if (!tokenDescription || tokenDescription.length < 20) {
    return `There's not much description to work with. Based on just the name "${tokenName}"${visionAnalysis?.description ? ` and the image showing "${visionAnalysis.description}"` : ''}, what theme would you assign and why?`;
  }
  
  return `I'm not confident about classifying "${tokenName}" as ${result.theme}. What am I missing here?`;
}

/**
 * Normalize theme names for consistency and consolidation
 */
function normalizeThemeName(theme) {
  // Clean up the name first
  let normalized = theme
    .toUpperCase()
    .trim()
    .replace(/[^A-Z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  
  // CONSOLIDATION RULES - merge similar themes
  const consolidationMap = {
    // AI variants all become AI_BOTS
    'AI': 'AI_BOTS',
    'AI_AGENT': 'AI_BOTS',
    'AI_AGENTS': 'AI_BOTS',
    'ROBOT': 'AI_BOTS',
    'ROBOTS': 'AI_BOTS',
    'AI_ROBOT': 'AI_BOTS',
    'AI_ROBOTS': 'AI_BOTS',
    'BOT': 'AI_BOTS',
    'BOTS': 'AI_BOTS',
    
    // Pepe variants
    'PEPE_MEME': 'PEPE',
    'PEPE_MEMES': 'PEPE',
    'PEPE_FROG': 'PEPE',
    
    // Degen/Trading variants
    'DEGEN_TRADING': 'DEGEN',
    'TRADING': 'DEGEN',
    'MEME_COIN': 'MEME',
    
    // Remove clearly wrong themes
    'DENOUNCEMENT': 'OTHER',
    'UNCATEGORIZED': 'OTHER',
    'UNKNOWN': 'OTHER',
    'RANDOM': 'OTHER'
  };
  
  // Apply consolidation
  if (consolidationMap[normalized]) {
    return consolidationMap[normalized];
  }
  
  return normalized;
}

/**
 * Get theme memory stats (for dashboard)
 */
export function getThemeMemoryStats() {
  return themeMemory.exportData();
}

/**
 * Get current discovered themes
 */
export function getDiscoveredThemes() {
  return themeMemory.getTopThemes(30);
}

/**
 * Clear theme memory (for testing)
 */
export function clearThemeMemory() {
  themeMemory.discoveredThemes.clear();
  themeMemory.recentDecisions = [];
}

export { themeMemory };
