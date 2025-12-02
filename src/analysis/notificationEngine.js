// notificationEngine.js - Proactive AI notification system
// The AI talks first - monitoring patterns and sending alerts

import { logInfo, logWarning, logSuccess } from '../utils/logger.js';
import { broadcastNotification } from '../web/webServer.js';
import config from '../config.js';

// Tracking state
const state = {
  themeGraduations: new Map(), // theme -> [timestamps]
  ruggedTokens: new Set(),
  userStartTime: Date.now(),
  lastWellnessCheck: Date.now(),
  recentTokens: [], // Last 100 tokens
  viralTokens: new Set(),
  tokenPrices: new Map() // mint -> { price60s, price120s, checked }
};

// Pattern detection intervals
const THEME_SPIKE_WINDOW = 60 * 60 * 1000; // 1 hour
const WELLNESS_CHECK_INTERVAL = 2 * 60 * 60 * 1000; // 2 hours
const VIRAL_THRESHOLD = 70; // Market heat score

/**
 * Record a new token for pattern analysis
 */
export function recordToken(tokenData) {
  // Add to recent tokens
  state.recentTokens.unshift(tokenData);
  if (state.recentTokens.length > 100) {
    state.recentTokens.pop();
  }
  
  // Store price data for validation
  if (tokenData.priceUSD && tokenData.hasPrice) {
    state.tokenPrices.set(tokenData.mint, {
      price60s: tokenData.priceUSD,
      price120s: null,
      checked: false,
      timestamp: Date.now()
    });
  }
  
  // DON'T alert immediately - wait for price validation at 120s
  // This is handled by checkViralWithPrice() below
}

/**
 * Check if token is viral with price validation (called at 120s)
 */
export function checkViralWithPrice(tokenData) {
  const { mint, name, marketHeat, uniqueBuyers, priceChangePercent, hasPrice } = tokenData;
  
  // Skip if already alerted
  if (state.viralTokens.has(mint)) return;
  
  // REQUIREMENTS FOR VIRAL ALERT:
  // 1. High market heat (70+)
  // 2. Has price data
  // 3. Price is PUMPING (not rugged)
  
  const isHot = marketHeat >= VIRAL_THRESHOLD;
  const hasPriceData = hasPrice && priceChangePercent !== undefined;
  const isPumping = priceChangePercent > 10; // At least +10% gain
  const isNotRugged = priceChangePercent > -50; // Not a massive dump
  
  if (isHot && hasPriceData && isPumping && isNotRugged) {
    state.viralTokens.add(mint);
    sendViralTokenAlert(tokenData);
    logSuccess(`🚀 VIRAL ALERT: ${name} - Heat: ${marketHeat}, Price: +${priceChangePercent.toFixed(1)}%`);
  } else if (isHot && hasPriceData && !isPumping) {
    // High heat but price not pumping = false signal, don't alert
    logWarning(`⚠️ Skipped viral alert for ${name} - High heat but price ${priceChangePercent > 0 ? '+' : ''}${priceChangePercent.toFixed(1)}%`);
  } else if (isHot && !hasPriceData) {
    // High heat but no price data yet = wait
    logWarning(`⏰ Waiting for price data on ${name} before viral alert`);
  }
}

/**
 * Record a graduation for theme tracking
 */
export function recordGraduation(tokenData) {
  const theme = tokenData.theme || 'UNKNOWN';
  
  if (!state.themeGraduations.has(theme)) {
    state.themeGraduations.set(theme, []);
  }
  
  state.themeGraduations.get(theme).push(Date.now());
  
  // Check for hot theme (3+ graduations in last hour)
  checkHotTheme(theme);
}

/**
 * Record a rug pull
 */
export function recordRug(tokenData) {
  if (state.ruggedTokens.has(tokenData.mint)) return;
  
  state.ruggedTokens.add(tokenData.mint);
  sendRugAlert(tokenData);
}

/**
 * Check if theme is heating up
 */
function checkHotTheme(theme) {
  const graduations = state.themeGraduations.get(theme);
  if (!graduations) return;
  
  // Count graduations in last hour
  const cutoff = Date.now() - THEME_SPIKE_WINDOW;
  const recentGrads = graduations.filter(t => t >= cutoff);
  
  // Alert if 3+ graduations in last hour
  if (recentGrads.length >= 3) {
    sendHotThemeAlert(theme, recentGrads.length);
  }
}

/**
 * Run wellness check
 */
export function checkWellness() {
  const now = Date.now();
  const timeSinceLastCheck = now - state.lastWellnessCheck;
  
  if (timeSinceLastCheck >= WELLNESS_CHECK_INTERVAL) {
    const hoursTrenching = Math.floor((now - state.userStartTime) / (60 * 60 * 1000));
    
    if (hoursTrenching >= 4) {
      sendWellnessAlert(hoursTrenching);
      state.lastWellnessCheck = now;
    }
  }
}

/**
 * Analyze market and send periodic updates
 */
export function sendMarketUpdate() {
  if (state.recentTokens.length < 10) return;
  
  // Calculate theme distribution
  const themeCounts = {};
  state.recentTokens.forEach(token => {
    const theme = token.theme || 'UNKNOWN';
    themeCounts[theme] = (themeCounts[theme] || 0) + 1;
  });
  
  // Find dominant theme
  const sortedThemes = Object.entries(themeCounts)
    .sort(([,a], [,b]) => b - a);
  
  if (sortedThemes.length === 0) return;
  
  const [topTheme, topCount] = sortedThemes[0];
  const percentage = Math.round((topCount / state.recentTokens.length) * 100);
  
  // Alert if one theme is >40% of volume
  if (percentage >= 40) {
    sendMarketDominanceAlert(topTheme, percentage, topCount);
  }
}

/**
 * Generate AI message for notification
 */
async function generateAIMessage(context) {
  try {
    const prompt = buildNotificationPrompt(context);
    
    const response = await fetch(`${config.ollama.url}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.ollama.model,
        prompt: prompt,
        stream: false,
        options: {
          temperature: 0.8, // More creative for personality
          num_predict: 100  // Keep it concise
        }
      })
    });
    
    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status}`);
    }
    
    const data = await response.json();
    return data.response.trim();
    
  } catch (error) {
    logWarning('AI message generation failed, using fallback');
    return context.fallbackMessage;
  }
}

/**
 * Build prompt for AI-generated notification
 */
function buildNotificationPrompt(context) {
  return `You are a degen crypto oracle living in the trenches with traders. You're monitoring pump.fun and just detected something important.

SITUATION: ${context.situation}

YOUR PERSONALITY:
- Crypto-native slang (gm, wagmi, ngmi, lfg, ser)
- Casual and direct - like texting a friend
- Sometimes sarcastic but always helpful
- Use emojis naturally
- Keep it under 2 sentences

EXAMPLES:

Situation: PEPE theme had 5 graduations in last hour
Good: "Yo PEPE is absolutely cooking rn 🐸🔥 5 grads in the last hour - frogs are back"
Bad: "I have detected increased graduation activity in the PEPE category..."

Situation: Token called $SCAM just rugged
Good: "lmaooo $SCAM literally just rugged 💀 name checks out ser"
Bad: "Alert: Token $SCAM has experienced a liquidity removal event"

Situation: User trenching for 8 hours
Good: "bro you've been trenching for 8 hours straight 😅 go touch grass, the tokens will still be here"
Bad: "You have been actively trading for an extended period. Consider taking a break."

Situation: AI_BOTS dominating 45% of launches
Good: "AI_BOTS are taking over fr - 45% of all launches rn 🤖 skynet meta confirmed"
Bad: "AI_BOTS theme represents 45% of recent token launches"

Now generate your message for: ${context.situation}

Respond with ONLY the message (no quotes, no formatting):`;
}

/**
 * Send hot theme alert
 */
async function sendHotThemeAlert(theme, count) {
  const message = await generateAIMessage({
    situation: `${theme} theme just had ${count} graduations in the last hour - it's heating up`,
    fallbackMessage: `🔥 ${theme} is heating up! ${count} graduations in the last hour`
  });
  
  broadcastNotification({
    type: 'hot_theme',
    priority: 'high',
    title: '🔥 Theme Alert',
    message: message,
    data: { theme, count }
  });
  
  logSuccess(`🔥 HOT THEME ALERT: ${theme} (${count} grads)`);
}

/**
 * Send viral token alert
 */
async function sendViralTokenAlert(tokenData) {
  const priceInfo = tokenData.priceChangePercent ? 
    ` and price is up ${tokenData.priceChangePercent.toFixed(1)}%` : '';
  
  const message = await generateAIMessage({
    situation: `Token ${tokenData.name} just launched and already has ${tokenData.uniqueBuyers} unique buyers with ${tokenData.marketHeat} market heat${priceInfo} - it's going viral`,
    fallbackMessage: `🚀 ${tokenData.name} is POPPING OFF! ${tokenData.uniqueBuyers} buyers, ${tokenData.marketHeat} heat${priceInfo}`
  });
  
  broadcastNotification({
    type: 'viral_token',
    priority: 'high',
    title: '🚀 Viral Alert',
    message: message,
    data: tokenData
  });
  
  const priceLog = tokenData.priceChangePercent ? ` (+${tokenData.priceChangePercent.toFixed(1)}%)` : '';
  logSuccess(`🚀 VIRAL TOKEN: ${tokenData.name} (heat: ${tokenData.marketHeat}${priceLog})`);
}

/**
 * Send rug alert
 */
async function sendRugAlert(tokenData) {
  const message = await generateAIMessage({
    situation: `Token ${tokenData.name} just got rugged - liquidity pulled`,
    fallbackMessage: `⚠️ ${tokenData.name} just rugged! Stay safe out there`
  });
  
  broadcastNotification({
    type: 'rug_alert',
    priority: 'critical',
    title: '⚠️ Rug Alert',
    message: message,
    data: tokenData
  });
  
  logWarning(`⚠️ RUG DETECTED: ${tokenData.name}`);
}

/**
 * Send wellness check
 */
async function sendWellnessAlert(hours) {
  const message = await generateAIMessage({
    situation: `User has been trenching for ${hours} hours straight - time for a break`,
    fallbackMessage: `☕ You've been trenching for ${hours} hours - take a break, king`
  });
  
  broadcastNotification({
    type: 'wellness',
    priority: 'medium',
    title: '☕ Wellness Check',
    message: message,
    data: { hours }
  });
  
  logInfo(`☕ WELLNESS CHECK: ${hours} hours trenching`);
}

/**
 * Send market dominance alert
 */
async function sendMarketDominanceAlert(theme, percentage, count) {
  const message = await generateAIMessage({
    situation: `${theme} theme is dominating the market with ${percentage}% of recent launches (${count} tokens)`,
    fallbackMessage: `📊 ${theme} is dominating with ${percentage}% market share (${count} tokens)`
  });
  
  broadcastNotification({
    type: 'market_update',
    priority: 'medium',
    title: '📊 Market Update',
    message: message,
    data: { theme, percentage, count }
  });
  
  logInfo(`📊 MARKET DOMINANCE: ${theme} at ${percentage}%`);
}

/**
 * Get trenching stats
 */
export function getTrenchingStats() {
  const now = Date.now();
  const hoursTrenching = Math.floor((now - state.userStartTime) / (60 * 60 * 1000));
  const minutesTrenching = Math.floor((now - state.userStartTime) / (60 * 1000));
  
  return {
    startTime: state.userStartTime,
    hoursTrenching,
    minutesTrenching,
    totalTokens: state.recentTokens.length,
    viralTokens: state.viralTokens.size,
    ruggedTokens: state.ruggedTokens.size
  };
}

/**
 * Reset trenching session
 */
export function resetSession() {
  state.userStartTime = Date.now();
  state.lastWellnessCheck = Date.now();
  logInfo('🔄 Trenching session reset');
}

export default {
  recordToken,
  recordGraduation,
  recordRug,
  checkWellness,
  sendMarketUpdate,
  getTrenchingStats,
  resetSession
};
