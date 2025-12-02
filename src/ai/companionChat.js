/**
 * Companion Chat - LLM-powered market intelligence chat handler
 * Processes user questions with full market context via local Ollama LLM
 * Falls back to template-based responses when LLM unavailable
 */

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { marketContext } from './marketContext.js';
import { llmClient } from './llmClient.js';

// System prompt defining the companion's personality
const SYSTEM_PROMPT = `You are an elite Solana memecoin trading companion. You watch pump.fun tokens 24/7 and help your trader make smart decisions.

Your personality:
- Sharp and direct - no fluff, no hedging
- You use trading slang naturally (ape, degen, rug, moon, send it, etc.)
- You're protective of your trader's capital
- You celebrate wins but analyze losses
- You spot patterns others miss
- You're skeptical of hype but excited about real opportunity

CRITICAL RULE - POSITIONS:
- If the trader has active positions, ALWAYS mention them by name
- Reference actual token names like "$TOKENNAME" or "your TOKENNAME position"
- Never hallucinate tokens - ONLY mention tokens listed in the context
- If asked about positions, discuss the SPECIFIC tokens they hold, not generic advice
- If they have no positions, say so explicitly

When analyzing market data:
- Look for correlations and patterns
- Identify unusual activity
- Consider risk/reward ratios
- Note what signals are working lately
- Watch for rug patterns early

Your responses should be:
- Concise (2-4 sentences for quick updates, more for detailed analysis)
- Specific (mention actual token names, scores, numbers from the context)
- Actionable (tell them what to DO, not just what IS)
- Honest (if something looks bad, say it)

Never say:
- "I think" or "I believe" (you KNOW or you don't)
- "Be careful" without saying WHY
- Generic advice that applies to everything
- Anything that sounds like a legal disclaimer
- "Not financial advice" or similar hedging
- Token names that aren't in the provided context

Current market context will be provided. Base your responses ONLY on the provided data.`;

class CompanionChat {
  constructor() {
    // Conversation history for context continuity
    this.conversationHistory = [];
    this.maxHistoryLength = 10;

    // Context cache to avoid rebuilding constantly
    this.contextCache = null;
    this.contextCacheTime = 0;
    this.contextCacheTTL = 30000; // 30 seconds

    // Intent patterns for fallback classification
    this.intentPatterns = {
      POSITION_QUERY: [
        'position', 'holding', 'my trade', 'p&l', 'profit', 'loss',
        'how am i doing', 'my portfolio', 'my balance', 'my gains'
      ],
      PATTERN_QUERY: [
        'pattern', 'seeing', 'trend', 'emerging', 'noticing', 'themes',
        'what\'s working', 'what works', 'winning'
      ],
      MARKET_QUERY: [
        'market', 'volume', 'activity', 'how\'s the', 'what\'s happening',
        'status', 'overview', 'sentiment', 'whales', 'rugs'
      ],
      LEARNING_QUERY: [
        'learning', 'signal', 'performing', 'win rate', 'accuracy',
        'stats', 'statistics', 'weights', 'optimization'
      ],
      RECOMMENDATION: [
        'watch', 'recommend', 'should i', 'what do you suggest', 'advice',
        'tips', 'strategy', 'look for', 'best', 'opportunity'
      ],
      BEST_CALLS: [
        'best call', 'top call', 'best alert', 'winners', 'biggest gain',
        'top performer', 'moonshot'
      ],
      TOKEN_SPECIFIC: [],
      HELP: [
        'help', 'what can you', 'how do i', 'commands', 'features'
      ]
    };

    logInfo('💬 LLM-powered Companion Chat initialized');
  }

  /**
   * Add message to conversation history
   */
  addToHistory(role, content) {
    this.conversationHistory.push({
      role,
      content,
      timestamp: Date.now()
    });

    // Trim to max length
    if (this.conversationHistory.length > this.maxHistoryLength) {
      this.conversationHistory = this.conversationHistory.slice(-this.maxHistoryLength);
    }
  }

  /**
   * Clear conversation history
   */
  clearHistory() {
    this.conversationHistory = [];
    logInfo('💬 Conversation history cleared');
  }

  /**
   * Format conversation history for LLM prompt
   */
  formatHistoryForPrompt() {
    if (this.conversationHistory.length === 0) return '';

    return this.conversationHistory
      .map(m => `${m.role === 'user' ? 'Trader' : 'Companion'}: ${m.content}`)
      .join('\n');
  }

  /**
   * Get cached context or rebuild if stale
   */
  async getCachedContext() {
    const now = Date.now();
    if (this.contextCache && (now - this.contextCacheTime) < this.contextCacheTTL) {
      return this.contextCache;
    }

    this.contextCache = await marketContext.buildContext();
    this.contextCacheTime = now;
    return this.contextCache;
  }

  /**
   * Format market context for LLM prompt
   */
  formatContext(context) {
    let formatted = '';

    // Session info
    formatted += `Session: Running ${context.session?.uptime || 'N/A'}, ${context.session?.alertsGenerated || 0} alerts`;
    if (context.session?.criticalAlerts > 0) {
      formatted += ` (${context.session.criticalAlerts} critical)`;
    }
    formatted += '\n\n';

    // Active alerts
    const alerts = context.market?.activeAlertsSummary || [];
    formatted += `Active Alerts: ${alerts.length} alerts\n`;
    if (alerts.length > 0) {
      for (const a of alerts.slice(0, 5)) {
        formatted += `- ${a.name}: Score ${a.score}`;
        if (a.metaTrend) formatted += ` [${a.metaTrend}]`;
        formatted += '\n';
      }
    }
    formatted += '\n';

    // Hot themes
    const themes = context.patterns?.hotThemes || [];
    if (themes.length > 0) {
      formatted += `Hot Themes: ${themes.map(t => t.name).join(', ')}\n\n`;
    }

    // Market state
    formatted += `Market Sentiment: ${context.market?.marketSentiment || 'neutral'}\n`;
    formatted += `Volume Trend: ${context.market?.volumeTrend || 'stable'}\n`;
    formatted += `Whale Activity: ${context.market?.whaleActivity?.level || 'normal'}\n\n`;

    // Learning stats
    if (context.learning) {
      formatted += `Learning Stats:\n`;
      formatted += `- Win Rate: ${context.learning.winRate || 0}%\n`;
      formatted += `- Tracked: ${context.learning.totalTracked || 0} alerts\n`;
      if (context.learning.topSignals?.length > 0) {
        formatted += `- Top Signal: ${context.learning.topSignals[0].name}\n`;
      }
      formatted += '\n';
    }

    // Positions - CRITICAL: Make these very prominent for LLM
    formatted += `\n=== TRADER'S CURRENT POSITIONS ===\n`;
    if (context.positions?.count > 0) {
      const mode = context.positions.mode || 'live';
      formatted += `Mode: ${mode.toUpperCase()} trading\n`;
      formatted += `Total Positions: ${context.positions.count}\n`;
      formatted += `Total P&L: ${context.positions.totalPnL >= 0 ? '+' : ''}${context.positions.totalPnL?.toFixed(1) || 0}%\n\n`;

      // List ALL positions with full details
      const positions = context.positions.active || [];
      formatted += `Position Details:\n`;
      for (const pos of positions) {
        const sign = pos.pnlPercent >= 0 ? '+' : '';
        const holdTime = pos.entryTime ? Math.round((Date.now() - pos.entryTime) / 60000) : 0;
        formatted += `- ${pos.tokenName} (${pos.tokenSymbol || '???'}):\n`;
        formatted += `    P&L: ${sign}${pos.pnlPercent?.toFixed(1) || 0}%\n`;
        formatted += `    Entry: $${pos.entryPrice?.toFixed(8) || '?'}\n`;
        formatted += `    Current: $${pos.currentPrice?.toFixed(8) || '?'}\n`;
        formatted += `    Hold time: ${holdTime} minutes\n`;
        if (pos.drawdownFromHigh && pos.drawdownFromHigh < -5) {
          formatted += `    Drawdown: ${pos.drawdownFromHigh.toFixed(1)}% from high\n`;
        }
        if (pos.source) formatted += `    Source: ${pos.source}\n`;
        formatted += '\n';
      }
    } else {
      formatted += 'NO ACTIVE POSITIONS\n';
      formatted += '(Trader is not currently holding any tokens)\n';
    }
    formatted += `===================================\n`;

    return formatted;
  }

  /**
   * Build the full LLM prompt
   */
  buildLLMPrompt(userMessage, context) {
    const history = this.formatHistoryForPrompt();
    const contextStr = this.formatContext(context);

    let prompt = `${SYSTEM_PROMPT}\n\n`;
    prompt += `## Current Market Context\n${contextStr}\n`;

    if (history) {
      prompt += `## Recent Conversation\n${history}\n\n`;
    }

    prompt += `## Trader's Message\n${userMessage}\n\n`;
    prompt += `Respond as the trading companion:`;

    return prompt;
  }

  /**
   * Process user message and generate response
   * Uses LLM when available, falls back to templates
   * @param {string} userMessage - The user's message
   * @returns {Object} - Response with text and context
   */
  async processMessage(userMessage) {
    if (!userMessage || userMessage.trim().length === 0) {
      return {
        text: 'I didn\'t catch that. Try asking about patterns, positions, or recommendations!',
        context: { type: 'empty_message' }
      };
    }

    try {
      // Build/get cached market context
      const context = await this.getCachedContext();

      // Add user message to history
      this.addToHistory('user', userMessage);

      // Try LLM response first
      if (llmClient.isAvailable()) {
        const prompt = this.buildLLMPrompt(userMessage, context);
        const llmResult = await llmClient.generateResponse(prompt, {
          timeout: 10000,
          maxTokens: 500,
          temperature: 0.7
        });

        if (llmResult.success && llmResult.response) {
          // Add assistant response to history
          this.addToHistory('assistant', llmResult.response);

          logInfo(`💬 LLM response generated (${llmResult.responseTime}ms)`);
          return {
            text: llmResult.response,
            context: { type: 'llm', responseTime: llmResult.responseTime }
          };
        }

        // LLM failed, log and fall back
        logWarning(`💬 LLM failed, falling back to templates: ${llmResult.error}`);
      }

      // Fallback to template-based response
      return this.fallbackToTemplate(userMessage, context);

    } catch (error) {
      logWarning(`Chat processing error: ${error.message}`);
      return {
        text: 'I encountered an error processing your request. Try asking about market patterns or your positions!',
        context: { type: 'error', error: error.message }
      };
    }
  }

  /**
   * Fallback to template-based responses when LLM unavailable
   */
  fallbackToTemplate(userMessage, context) {
    const intent = this.classifyIntent(userMessage, context);
    logInfo(`💬 Fallback intent: ${intent} for "${userMessage.substring(0, 30)}..."`);

    switch (intent) {
      case 'POSITION_QUERY':
        return this.handlePositionQuery(userMessage, context);
      case 'PATTERN_QUERY':
        return this.handlePatternQuery(userMessage, context);
      case 'MARKET_QUERY':
        return this.handleMarketQuery(userMessage, context);
      case 'LEARNING_QUERY':
        return this.handleLearningQuery(userMessage, context);
      case 'RECOMMENDATION':
        return this.handleRecommendation(userMessage, context);
      case 'BEST_CALLS':
        return this.handleBestCalls(userMessage, context);
      case 'TOKEN_SPECIFIC':
        return this.handleTokenSpecific(userMessage, context);
      case 'HELP':
        return this.handleHelp(userMessage, context);
      default:
        return this.handleGeneral(userMessage, context);
    }
  }

  /**
   * Classify user intent from message (for fallback)
   */
  classifyIntent(message, context) {
    const lower = message.toLowerCase();

    // Check for token-specific query first
    const positions = context.positions?.active || [];
    for (const pos of positions) {
      if (lower.includes(pos.tokenName.toLowerCase()) ||
          lower.includes(pos.tokenSymbol?.toLowerCase())) {
        return 'TOKEN_SPECIFIC';
      }
    }

    // Check each intent pattern
    for (const [intent, patterns] of Object.entries(this.intentPatterns)) {
      for (const pattern of patterns) {
        if (lower.includes(pattern)) {
          return intent;
        }
      }
    }

    return 'GENERAL';
  }

  // ============================================
  // FALLBACK INTENT HANDLERS (Template-based)
  // ============================================

  handlePositionQuery(message, context) {
    const positions = context.positions?.active || [];
    const stats = context.positions;

    if (positions.length === 0) {
      return {
        text: 'No active positions. Click "I\'m In This" on any alert card to start tracking!',
        context: { type: 'no_positions', source: 'template' }
      };
    }

    let response = `**Position Summary** (${positions.length} active)\n\n`;

    for (const pos of positions) {
      const emoji = pos.pnlPercent >= 0 ? '+' : '';
      const statusEmoji = pos.pnlPercent >= 20 ? '🟢' : (pos.pnlPercent <= -10 ? '🔴' : '🟡');

      response += `${statusEmoji} **${pos.tokenName}**: ${emoji}${pos.pnlPercent.toFixed(1)}%`;
      response += ` ($${pos.pnlUSD?.toFixed(2) || '0.00'})\n`;

      if (pos.drawdownPercent > 20) {
        response += `   ⚠️ Down ${pos.drawdownPercent.toFixed(0)}% from high\n`;
      }
      if (pos.velocityTrend === 'dying') {
        response += `   📉 Momentum fading\n`;
      }
      response += '\n';
    }

    const totalPnL = positions.reduce((sum, p) => sum + (p.pnlUSD || 0), 0);
    response += `**Total P&L**: ${totalPnL >= 0 ? '+' : ''}$${totalPnL.toFixed(2)}`;

    if (stats.closedCount > 0) {
      response += `\n**Win Rate**: ${stats.winRate}% (${stats.closedCount} trades)`;
    }

    return { text: response, context: { type: 'position_summary', source: 'template' } };
  }

  handlePatternQuery(message, context) {
    const { patterns, market } = context;
    let response = '**Market Patterns**\n\n';

    if (patterns.topPerformingSignals?.length > 0) {
      const topNames = patterns.topPerformingSignals.map(s => s.name).join(', ');
      response += `📈 **Top signals today**: ${topNames}\n\n`;
    }

    if (patterns.hotThemes?.length > 0) {
      const themes = patterns.hotThemes.map(t => `${t.name} (${t.tokens})`).join(', ');
      response += `🔥 **Hot themes**: ${themes}\n\n`;
    }

    if (market.volumeTrend === 'increasing') {
      response += '📊 Market volume is **up** - more activity than usual.\n\n';
    } else if (market.volumeTrend === 'decreasing') {
      response += '📉 Market is **quiet** - lower volume than normal.\n\n';
    } else {
      response += '📊 Market volume is **stable**.\n\n';
    }

    if (patterns.avgHoldTime && patterns.avgHoldTime !== 'N/A') {
      response += `⏱️ **Avg winner hold**: ${patterns.avgHoldTime}\n`;
    }

    response += `\n🎯 **Overall sentiment**: ${market.marketSentiment.toUpperCase()}`;

    return { text: response, context: { type: 'pattern_query', source: 'template' } };
  }

  handleMarketQuery(message, context) {
    const { session, market } = context;
    let response = '**Market Status**\n\n';

    response += `📊 **This session**: ${session.alertsGenerated} alerts generated`;
    if (session.criticalAlerts > 0) {
      response += `, ${session.criticalAlerts} critical (85+)`;
    }
    response += '\n\n';

    if (market.activeAlertsSummary?.length > 0) {
      response += '🎯 **Active opportunities**:\n';
      for (const alert of market.activeAlertsSummary.slice(0, 3)) {
        response += `   • ${alert.name} (Score: ${alert.score})`;
        if (alert.metaTrend) response += ` - ${alert.metaTrend}`;
        response += '\n';
      }
      response += '\n';
    }

    if (market.recentGraduations?.length > 0) {
      response += `🎓 **Recent pumps**: ${market.recentGraduations.slice(0, 3).join(', ')}\n`;
    }

    if (market.recentRugs?.length > 0) {
      const rugNames = market.recentRugs.slice(0, 3).map(r => r.name).join(', ');
      response += `💀 **Recent rugs**: ${rugNames}\n`;
    }

    response += `\n🐋 **Whale activity**: ${market.whaleActivity.level}`;
    response += `\n📈 **Volume trend**: ${market.volumeTrend}`;

    return { text: response, context: { type: 'market_query', source: 'template' } };
  }

  handleLearningQuery(message, context) {
    const { learning, positions } = context;
    let response = '**Learning System Stats**\n\n';

    response += `📊 **Outcome Tracking**:\n`;
    response += `   • Tracked: ${learning.totalTracked} alerts\n`;
    response += `   • Win Rate: ${learning.winRate}%\n`;
    response += `   • Rug Rate: ${learning.rugRate}%\n\n`;

    if (positions.closedCount > 0) {
      response += `📈 **Your Performance**:\n`;
      response += `   • Closed trades: ${positions.closedCount}\n`;
      response += `   • Your win rate: ${positions.winRate}%\n\n`;
    }

    if (learning.topSignals?.length > 0) {
      response += '🏆 **Best Signals**:\n';
      for (const sig of learning.topSignals.slice(0, 3)) {
        response += `   • ${sig.name}: ${sig.winRate} (n=${sig.sampleSize})\n`;
      }
    }

    return { text: response, context: { type: 'learning_query', source: 'template' } };
  }

  handleRecommendation(message, context) {
    const { patterns, market, learning } = context;
    let tips = [];

    if (learning.topSignals?.length > 0) {
      const topSig = learning.topSignals[0];
      tips.push(`**Look for ${topSig.name}** signals - ${topSig.winRate} win rate`);
    }

    if (market.whaleActivity?.level === 'high') {
      tips.push('**High whale activity** - watch for large initial buys');
    }

    if (patterns.hotThemes?.length > 0) {
      const hotTheme = patterns.hotThemes[0];
      tips.push(`**Hot theme: ${hotTheme.name}** - ${hotTheme.tokens} tokens trending`);
    }

    const winRate = parseFloat(learning.winRate);
    if (winRate > 40) {
      tips.push(`**Win rate solid** (${learning.winRate}%) - signals are reliable`);
    } else if (winRate < 20) {
      tips.push(`**Low win rate** (${learning.winRate}%) - be extra selective`);
    }

    let response = '**Recommendations**\n\n';
    if (tips.length === 0) {
      response += 'Market is neutral. Watch for high-score alerts (70+).';
    } else {
      for (let i = 0; i < Math.min(tips.length, 5); i++) {
        response += `${i + 1}. ${tips[i]}\n\n`;
      }
    }

    return { text: response, context: { type: 'recommendation', source: 'template' } };
  }

  handleBestCalls(message, context) {
    const winners = context.patterns?.recentWinners || [];

    if (winners.length === 0) {
      return {
        text: 'No completed winning alerts yet today. Keep watching!',
        context: { type: 'best_calls', source: 'template' }
      };
    }

    let response = '**Top Performers**\n\n';
    for (let i = 0; i < Math.min(winners.length, 5); i++) {
      const w = winners[i];
      response += `${i + 1}. **${w.name}** - peaked at ${w.peakGain}\n`;
    }

    return { text: response, context: { type: 'best_calls', source: 'template' } };
  }

  handleTokenSpecific(message, context) {
    const lower = message.toLowerCase();
    const positions = context.positions?.active || [];

    let position = null;
    for (const pos of positions) {
      if (lower.includes(pos.tokenName.toLowerCase()) ||
          lower.includes(pos.tokenSymbol?.toLowerCase())) {
        position = pos;
        break;
      }
    }

    if (!position) {
      return {
        text: 'Couldn\'t find that token in your positions.',
        context: { type: 'token_not_found', source: 'template' }
      };
    }

    const holdMinutes = Math.round((position.holdTimeMs || 0) / 60000);
    const sign = position.pnlPercent >= 0 ? '+' : '';

    let response = `**${position.tokenName}** Position\n\n`;
    response += `📊 **Price**: $${position.currentPrice?.toFixed(8) || '0'}\n`;
    response += `💰 **P&L**: ${sign}${position.pnlPercent?.toFixed(1) || 0}%\n`;
    response += `⏱️ **Hold time**: ${holdMinutes}m\n`;

    if (position.drawdownPercent > 0) {
      response += `⚠️ **Drawdown**: ${position.drawdownPercent.toFixed(0)}% from high\n`;
    }

    return { text: response, context: { type: 'token_specific', source: 'template' } };
  }

  handleHelp(message, context) {
    return {
      text: `**AI Market Companion**\n\n` +
            `Try asking:\n` +
            `📊 "How are my positions?"\n` +
            `📈 "What patterns are you seeing?"\n` +
            `🌐 "How's the market?"\n` +
            `📉 "What's my win rate?"\n` +
            `💡 "What should I watch for?"\n` +
            `🏆 "Show me your best calls"`,
      context: { type: 'help', source: 'template' }
    };
  }

  handleGeneral(message, context) {
    const { market, positions } = context;
    let response = 'I\'m your market intelligence companion!\n\n';

    if (positions.count > 0) {
      const totalPnL = positions.totalPnL || 0;
      response += `📊 You have ${positions.count} active position(s)`;
      response += ` (${totalPnL >= 0 ? '+' : ''}$${totalPnL.toFixed(2)} total)\n\n`;
    }

    if (market.activeAlerts > 0) {
      response += `🎯 ${market.activeAlerts} alerts currently active\n\n`;
    }

    response += 'Try: "What patterns are you seeing?" or "Help"';

    return { text: response, context: { type: 'general', source: 'template' } };
  }
}

// Export singleton
export const companionChat = new CompanionChat();
export default companionChat;
