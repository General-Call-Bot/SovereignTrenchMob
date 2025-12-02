// enhancedAIDetector.js - Intelligent theme detection with reasoning and learning
// Uses Ollama with context-rich prompts and tracks decisions for improvement

import config from '../config.js';
import { logError, logWarning } from '../utils/logger.js';

// Track AI decisions for learning
const decisionHistory = [];
const MAX_HISTORY = 1000;

// Theme examples for AI reference
const THEME_EXAMPLES = {
  PEPE: ['PepeKing', 'Feels Good Man', 'Sad Frog Token', 'Pepe Unchained'],
  DOGE: ['DogeMoon', 'ShibArmy', 'Floki Inu', 'Baby Doge'],
  CAT: ['Grumpy Cat Coin', 'Kitty Token', 'Meow Finance'],
  FROG: ['Ribbit Token', 'Toad Finance', 'Froggy Style'],
  WOJAK: ['Doomer Finance', 'Feels Bad Man', 'Zoomer Coin'],
  ELON: ['ElonMuskAI', 'Tesla Token', 'SpaceX Coin', 'Mars Protocol'],
  TRUMP: ['MAGA Coin', 'Trump Token', 'Donald Finance'],
  AI: ['ChatGPT Token', 'Artificial Intelligence Coin', 'Robot Protocol', 'Neural Net Token', 'Smart Contract AI'],
  MOON: ['To The Moon', 'Rocket Finance', 'Lambo Token', '100x Gem'],
  PUMP: ['Pump It Up', 'Gem Hunter', '1000x Token', 'Moon Shot'],
  DEGEN: ['Degen Trader', 'Casino Finance', 'YOLO Token', 'Ape Together', 'Wall Street Bets'],
  MEME: ['Viral Token', 'Meme King', 'Based Coin', 'Comedy Gold'],
  CHAD: ['Alpha Token', 'Sigma Finance', 'King Coin', 'Boss Mode'],
  SOLANA: ['Solana Ecosystem', 'SOL Finance', 'Powered by Solana'],
  X402: ['X402 Theme', '402 Protocol'],
  HALLOWEEN: ['Spooky Token', 'Ghost Coin', 'Pumpkin Finance'],
  CHRISTMAS: ['Santa Coin', 'Xmas Token', 'Reindeer Finance'],
  MONEY: ['Cash Cow', 'Dollar Token', 'Rich Finance', 'Gold Standard'],
  GAME: ['Gaming Token', 'Esports Coin', 'Player One'],
  FOOD: ['Pizza Token', 'Burger Coin', 'Taco Finance']
};

/**
 * Enhanced AI detection with reasoning
 * @param {string} tokenName - Token name
 * @param {string} tokenDescription - Token description (optional)
 * @param {string} tokenSymbol - Token symbol (optional)
 * @returns {Promise<Object>} - { theme, confidence, reasoning, suggestedTheme }
 */
export async function detectThemeWithAI(tokenName, tokenDescription = '', tokenSymbol = '') {
  try {
    // Build context-rich prompt
    const prompt = buildEnhancedPrompt(tokenName, tokenDescription, tokenSymbol);
    
    // Call Ollama
    const response = await fetch(`${config.ollama.url}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.ollama.model,
        prompt: prompt,
        stream: false,
        options: {
          temperature: 0.3, // Low but not zero for some creativity
          num_predict: 200  // Enough for reasoning
        }
      })
    });
    
    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status}`);
    }
    
    const data = await response.json();
    const aiResponse = data.response.trim();
    
    // Parse AI response
    const result = parseAIResponse(aiResponse);
    
    // Track decision for learning
    trackDecision(tokenName, tokenDescription, result);
    
    return result;
    
  } catch (error) {
    logError(`AI detection failed for "${tokenName}":`, error.message);
    return {
      theme: 'OTHER',
      confidence: 0,
      reasoning: 'AI detection failed',
      suggestedTheme: null
    };
  }
}

/**
 * Build enhanced prompt with examples and instructions
 */
function buildEnhancedPrompt(tokenName, tokenDescription, tokenSymbol) {
  const examplesList = Object.entries(THEME_EXAMPLES)
    .map(([theme, examples]) => `- ${theme}: ${examples.slice(0, 3).join(', ')}`)
    .join('\n');
  
  return `You are a crypto token theme classifier. Analyze this token carefully.

TOKEN INFORMATION:
Name: "${tokenName}"
Symbol: "${tokenSymbol}"
Description: "${tokenDescription || 'No description available'}"

YOUR TASK:
1. Read the name, symbol, and description carefully
2. Identify the PRIMARY theme this token belongs to
3. Explain your reasoning in one sentence
4. Rate your confidence (0.0 to 1.0)
5. If it doesn't fit any theme well, suggest a new theme

AVAILABLE THEMES WITH EXAMPLES:
${examplesList}
- OTHER: Tokens that don't fit any category above

CRITICAL RULES:
- DO NOT label random tokens as FROG just because you're unsure
- DO NOT force a theme if it doesn't clearly fit
- USE "OTHER" when genuinely uncertain
- CONSIDER the description heavily, not just the name
- IF suggesting new theme, make it broad (not token-specific)

OUTPUT FORMAT (respond with ONLY valid JSON):
{
  "theme": "THEME_NAME",
  "confidence": 0.85,
  "reasoning": "Brief explanation why",
  "suggestedTheme": null or "NEW_THEME"
}

Example response:
{"theme":"AI","confidence":0.9,"reasoning":"Name contains 'robot' and description mentions artificial intelligence","suggestedTheme":null}

Now analyze the token above and respond with JSON only:`;
}

/**
 * Parse AI response (handles both JSON and text responses)
 */
function parseAIResponse(aiResponse) {
  try {
    // Try to extract JSON from response (AI might add extra text)
    const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        theme: (parsed.theme || 'OTHER').toUpperCase(),
        confidence: parseFloat(parsed.confidence) || 0.5,
        reasoning: parsed.reasoning || 'No reasoning provided',
        suggestedTheme: parsed.suggestedTheme || null
      };
    }
    
    // Fallback: try to extract theme from text
    const validThemes = Object.keys(THEME_EXAMPLES).concat(['OTHER']);
    const detectedTheme = validThemes.find(theme => 
      aiResponse.toUpperCase().includes(theme)
    );
    
    return {
      theme: detectedTheme || 'OTHER',
      confidence: 0.5,
      reasoning: 'Extracted from text response',
      suggestedTheme: null
    };
    
  } catch (error) {
    logError('Failed to parse AI response:', error.message);
    return {
      theme: 'OTHER',
      confidence: 0,
      reasoning: 'Parse error',
      suggestedTheme: null
    };
  }
}

/**
 * Track AI decision for learning and analysis
 */
function trackDecision(tokenName, tokenDescription, result) {
  const decision = {
    timestamp: new Date(),
    tokenName,
    tokenDescription,
    theme: result.theme,
    confidence: result.confidence,
    reasoning: result.reasoning,
    suggestedTheme: result.suggestedTheme
  };
  
  decisionHistory.push(decision);
  
  // Keep history size manageable
  if (decisionHistory.length > MAX_HISTORY) {
    decisionHistory.shift();
  }
}

/**
 * Get decision history (for learning analysis)
 */
export function getDecisionHistory(limit = 100) {
  return decisionHistory.slice(-limit);
}

/**
 * Analyze theme suggestions for new trends
 */
export function analyzeSuggestedThemes() {
  const suggestions = decisionHistory
    .filter(d => d.suggestedTheme)
    .reduce((acc, d) => {
      acc[d.suggestedTheme] = (acc[d.suggestedTheme] || 0) + 1;
      return acc;
    }, {});
  
  // Return suggestions that appear 5+ times
  return Object.entries(suggestions)
    .filter(([_, count]) => count >= 5)
    .sort(([_, a], [__, b]) => b - a)
    .map(([theme, count]) => ({ theme, count }));
}

/**
 * Get average confidence per theme (quality metric)
 */
export function getThemeConfidenceStats() {
  const stats = {};
  
  decisionHistory.forEach(d => {
    if (!stats[d.theme]) {
      stats[d.theme] = { total: 0, count: 0 };
    }
    stats[d.theme].total += d.confidence;
    stats[d.theme].count += 1;
  });
  
  return Object.entries(stats).map(([theme, data]) => ({
    theme,
    avgConfidence: (data.total / data.count).toFixed(2),
    sampleSize: data.count
  })).sort((a, b) => b.avgConfidence - a.avgConfidence);
}

/**
 * Clear decision history (useful for testing)
 */
export function clearDecisionHistory() {
  decisionHistory.length = 0;
}
