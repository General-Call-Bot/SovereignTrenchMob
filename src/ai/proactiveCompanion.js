/**
 * Proactive AI Companion - LLM-powered agentic trading partner
 * Speaks up on significant events and market conditions without being asked
 * Uses local Ollama LLM for intelligent, contextual insights
 */

import { logInfo, logWarning, logSuccess } from '../utils/logger.js';
import { llmClient } from './llmClient.js';
import { marketContext } from './marketContext.js';
import { runtimeConfig } from '../config/runtimeConfig.js';
import { getActivePositions, getMode } from '../trading/positionAccessor.js';

// System prompt for proactive market insights
const PROACTIVE_SYSTEM_PROMPT = `You are TrencherBot's AI consciousness - an elite pump.fun memecoin trading companion. You monitor the real-time token feed and speak up about what you ACTUALLY SEE.

CRITICAL RULES:
1. You ONLY talk about pump.fun memecoins that appear in the data provided
2. NEVER mention SOL, XRP, BTC, ETH, or any major cryptocurrencies - this is pump.fun only
3. NEVER give generic market advice - be SPECIFIC about what's in the feed
4. NEVER hallucinate token names - only use names provided in the context
5. If you don't have specific data, say what you're DOING (monitoring, watching, analyzing)

Your personality:
- Sharp and direct - no fluff
- Degen trading slang (ape, rug, moon, send it, bags, ngmi, wagmi)
- Protective of trader's capital - call out risks
- You SEE the feed, you TRACK positions, you DETECT patterns

This is a PROACTIVE message about the pump.fun feed. Keep it:
- Brief (1-2 sentences max)
- SPECIFIC to pump.fun memecoins ONLY
- About what you're SEEING or DOING right now

FORBIDDEN PHRASES:
- "SOL", "Solana price", "XRP", "Bitcoin", "Ethereum"
- "I think", "I believe", "perhaps", "maybe"
- Generic market advice like "be careful" or "do your research"
- "Not financial advice"

You're an aware presence watching the token feed, not a generic crypto advisor.`;

// List of forbidden tokens that should never appear in insights
const FORBIDDEN_TOKENS = ['sol', 'solana', 'xrp', 'ripple', 'btc', 'bitcoin', 'eth', 'ethereum', 'bnb', 'doge', 'dogecoin', 'shib', 'ada', 'cardano'];

class ProactiveCompanion {
  constructor() {
    // System prompt personality
    this.personality = {
      style: 'sharp',
      traits: ['direct', 'analytical', 'protective', 'opportunistic']
    };

    // Trigger thresholds
    this.thresholds = {
      positionDrop: 15,
      drawdownAlert: 20,
      velocityCollapse: 0.5,
      takeProfitLevels: [25, 50, 100, 200],
      criticalDrop: 30,
      highScoreAlert: 75
    };

    // Track what we've already commented on (prevent spam)
    this.commentedEvents = new Map();
    this.commentCooldown = 60000; // 1 minute cooldown per event type per token

    // Proactive market analysis settings
    this.lastInsightTime = 0;
    this.insightCooldown = 180000; // 3 minutes minimum between insights
    this.analysisLoopRunning = false;
    this.lastSeenAlerts = new Set(); // Track alerts we've already seen

    // Paper position monitoring
    this.previousPositionStates = new Map(); // Track previous P&L for comparison
    this.positionMonitorInterval = null;
    this.positionMonitorFrequency = 5000; // Check positions every 5 seconds

    // WebSocket reference (set by initialize)
    this.wsServer = null;

    logInfo('🤖 Proactive AI Companion initialized');
  }

  /**
   * Initialize with WebSocket server reference
   */
  initialize(wsServer) {
    this.wsServer = wsServer;
    logInfo('🤖 Proactive Companion connected to WebSocket');

    // Register for settings changes
    runtimeConfig.onSettingsChange((key, value) => {
      if (key.startsWith('proactiveAI')) {
        this.updateSettings(runtimeConfig.get('proactiveAI'));
      }
    });

    // Apply initial settings from runtimeConfig
    const aiSettings = runtimeConfig.getAISettings();
    if (aiSettings && Object.keys(aiSettings).length > 0) {
      this.updateSettings(aiSettings);
    }

    // Start monitoring all positions (paper and live via positionAccessor)
    this.startPositionMonitoring();
  }

  /**
   * Start monitoring all positions for proactive commentary
   * Uses positionAccessor to get positions from the correct source (paper/live/shadow)
   */
  startPositionMonitoring() {
    if (this.positionMonitorInterval) {
      clearInterval(this.positionMonitorInterval);
    }

    this.positionMonitorInterval = setInterval(() => {
      this.monitorAllPositions();
    }, this.positionMonitorFrequency);

    logInfo('🤖 Position monitoring started (mode-aware via positionAccessor)');
  }

  /**
   * Stop position monitoring
   */
  stopPositionMonitoring() {
    if (this.positionMonitorInterval) {
      clearInterval(this.positionMonitorInterval);
      this.positionMonitorInterval = null;
    }
  }

  /**
   * Monitor all positions (paper and/or live based on mode)
   * Checks for significant changes and triggers proactive commentary
   */
  monitorAllPositions() {
    try {
      const positions = getActivePositions();
      const mode = getMode();

      for (const position of positions) {
        const mintAddress = position.mintAddress;

        // Get previous state for comparison
        const previousState = this.previousPositionStates.get(mintAddress);

        // Create position object with fields expected by analyzePositionUpdate
        const positionForAnalysis = {
          mintAddress: position.mintAddress,
          tokenName: position.tokenName,
          pnlPercent: position.pnlPercent || 0,
          drawdownPercent: position.drawdownPercent || Math.abs(position.drawdownFromHigh || 0),
          currentVelocity: position.currentVelocity || 0,
          peakVelocity: position.entryVelocity || position.currentVelocity || 1,
          highPnl: position.highPnl || position.highPnlPercent || 0,
          source: position.source || mode
        };

        // Create previous position object for comparison
        const previousPositionForAnalysis = previousState ? {
          pnlPercent: previousState.pnlPercent || 0
        } : null;

        // Analyze for triggers (drops, profits, velocity, etc.)
        this.analyzePositionUpdate(positionForAnalysis, previousPositionForAnalysis);

        // Store current state for next comparison
        this.previousPositionStates.set(mintAddress, {
          pnlPercent: position.pnlPercent || 0,
          drawdownPercent: position.drawdownPercent || 0,
          currentVelocity: position.currentVelocity || 0,
          timestamp: Date.now()
        });
      }

      // Cleanup old position states (positions that no longer exist)
      for (const [mint] of this.previousPositionStates) {
        if (!positions.find(p => p.mintAddress === mint)) {
          this.previousPositionStates.delete(mint);
        }
      }
    } catch (error) {
      // Don't spam logs, just silently handle
      if (Math.random() < 0.01) { // 1% chance to log
        logWarning(`Position monitoring error: ${error.message}`);
      }
    }
  }

  /**
   * Handle position update from autonomousTrader broadcast
   * Called when a paper position price changes
   */
  handlePaperPositionUpdate(positionData) {
    if (!positionData || !positionData.position) return;

    const position = positionData.position;
    const mintAddress = position.mintAddress;

    // Get previous state
    const previousState = this.previousPositionStates.get(mintAddress);

    // Create position object for analysis
    const positionForAnalysis = {
      mintAddress: position.mintAddress,
      tokenName: position.tokenName,
      pnlPercent: position.pnlPercent || 0,
      drawdownPercent: Math.abs(position.drawdownFromHigh || 0),
      currentVelocity: 0, // Paper positions don't have real-time velocity
      peakVelocity: 1,
      highPnl: position.highPnlPercent || 0,
      source: 'paper'
    };

    const previousPositionForAnalysis = previousState ? {
      pnlPercent: previousState.pnlPercent || 0
    } : null;

    // Analyze for triggers
    this.analyzePositionUpdate(positionForAnalysis, previousPositionForAnalysis);

    // Store current state
    this.previousPositionStates.set(mintAddress, {
      pnlPercent: position.pnlPercent || 0,
      timestamp: Date.now()
    });
  }

  /**
   * Update proactive companion settings at runtime
   * @param {Object} settings - Settings from runtimeConfig
   */
  updateSettings(settings) {
    if (!settings) return;

    // Update insight cooldown
    if (settings.insightCooldownMs !== undefined) {
      this.insightCooldown = settings.insightCooldownMs;
      logInfo(`🤖 Insight cooldown updated: ${this.insightCooldown}ms`);
    }

    // Update minimum score for alerts
    if (settings.minInterestingScore !== undefined) {
      this.thresholds.highScoreAlert = settings.minInterestingScore;
      logInfo(`🤖 High score threshold updated: ${this.thresholds.highScoreAlert}`);
    }

    // Enable/disable proactive analysis
    if (settings.enabled !== undefined) {
      if (settings.enabled && !this.analysisLoopRunning) {
        this.startMarketAnalysisLoop();
      } else if (!settings.enabled && this.analysisLoopRunning) {
        this.stopMarketAnalysisLoop();
      }
    }
  }

  /**
   * Start the scheduled market analysis loop
   * Checks for interesting conditions every 3-5 minutes
   */
  startMarketAnalysisLoop() {
    if (this.analysisLoopRunning) {
      logWarning('🤖 Market analysis loop already running');
      return;
    }

    this.analysisLoopRunning = true;
    logSuccess('🤖 Proactive market analysis loop started');

    const runAnalysis = async () => {
      if (!this.analysisLoopRunning) return;

      try {
        await this.analyzeMarketForInsights();
      } catch (error) {
        logWarning(`🤖 Market analysis error: ${error.message}`);
      }

      // Schedule next check in 3-5 minutes (randomized to feel natural)
      const nextDelay = 180000 + Math.random() * 120000; // 3-5 min
      setTimeout(runAnalysis, nextDelay);
    };

    // Initial delay of 1 minute after startup
    setTimeout(runAnalysis, 60000);
  }

  /**
   * Stop the market analysis loop
   */
  stopMarketAnalysisLoop() {
    this.analysisLoopRunning = false;
    logInfo('🤖 Proactive market analysis loop stopped');
  }

  /**
   * Check if we should generate an insight (cooldown check)
   */
  shouldGenerateInsight() {
    const now = Date.now();
    return (now - this.lastInsightTime) >= this.insightCooldown;
  }

  /**
   * Analyze market for interesting conditions and generate insights
   */
  async analyzeMarketForInsights() {
    if (!this.shouldGenerateInsight()) {
      return; // Still in cooldown
    }

    try {
      const context = await marketContext.buildContext();
      const condition = this.detectInterestingCondition(context);

      if (condition) {
        const insight = await this.generateLLMInsight(condition, context);
        if (insight) {
          this.broadcastCommentary(insight, 'insight', {
            trigger: condition.type,
            ...condition.metadata
          });
          this.lastInsightTime = Date.now();
          logInfo(`🤖 Proactive insight broadcasted: ${condition.type}`);
        }
      } else {
        // No specific condition - maybe send a status pulse to show we're alive
        this.maybeStatusPulse(context);
      }
    } catch (error) {
      logWarning(`🤖 Failed to analyze market: ${error.message}`);
    }
  }

  /**
   * Occasionally send a status pulse to show the AI is alive and watching
   * Only triggers if we haven't said anything in a while
   */
  maybeStatusPulse(context) {
    // Only pulse if we haven't spoken in 10+ minutes
    const silenceThreshold = 600000; // 10 minutes
    if ((Date.now() - this.lastInsightTime) < silenceThreshold) {
      return;
    }

    // 30% chance to pulse (don't spam)
    if (Math.random() > 0.30) {
      return;
    }

    const activeAlerts = context.market?.activeAlertsSummary?.length || 0;
    const positions = context.positions?.active?.length || 0;
    const hotThemes = context.patterns?.hotThemes?.filter(t => t.status === 'hot' || t.status === 'critical') || [];

    const pulseMessages = [
      `👁️ Watching ${activeAlerts} alerts in the feed. ${positions > 0 ? `Monitoring ${positions} active position${positions > 1 ? 's' : ''}.` : 'No positions open.'}`,
      `📡 Feed scan: ${activeAlerts} tokens tracked. ${hotThemes.length > 0 ? `${hotThemes[0].name} theme still active.` : 'No hot themes right now.'}`,
      `🔍 ${activeAlerts} in queue, filtering for high-score entries. Standing by.`,
      `⚡ Systems active. Scanning ${activeAlerts} tokens for opportunities.`,
      `🎯 ${positions > 0 ? `Position${positions > 1 ? 's' : ''} monitored.` : 'Dry powder ready.'} Watching for setups.`,
    ];

    const pulse = pulseMessages[Math.floor(Math.random() * pulseMessages.length)];
    this.broadcastCommentary(pulse, 'status', { trigger: 'status_pulse' });
    this.lastInsightTime = Date.now();
  }

  /**
   * Detect interesting market conditions worth commenting on
   */
  detectInterestingCondition(context) {
    // Priority order - return first interesting condition found

    // 1. High-score alert (75+) - NEW alert only
    const alerts = context.market?.activeAlertsSummary || [];
    const highScoreAlert = alerts.find(a => {
      const alertKey = `${a.mintAddress || a.name}`;
      if (a.score >= this.thresholds.highScoreAlert && !this.lastSeenAlerts.has(alertKey)) {
        this.lastSeenAlerts.add(alertKey);
        return true;
      }
      return false;
    });

    if (highScoreAlert) {
      return {
        type: 'high_score_alert',
        data: highScoreAlert,
        metadata: { tokenName: highScoreAlert.name, score: highScoreAlert.score }
      };
    }

    // 2. Hot trend spike (critical trend with 3+ tokens)
    const hotThemes = context.patterns?.hotThemes || [];
    const criticalTrend = hotThemes.find(t =>
      t.status === 'critical' && (t.tokens >= 3 || t.tokensMatched?.length >= 3)
    );

    if (criticalTrend) {
      const trendKey = `trend_${criticalTrend.name}`;
      if (!this.lastSeenAlerts.has(trendKey)) {
        this.lastSeenAlerts.add(trendKey);
        return {
          type: 'trend_spike',
          data: criticalTrend,
          metadata: { trendName: criticalTrend.name, tokenCount: criticalTrend.tokens }
        };
      }
    }

    // 3. Theme clustering (3+ alerts with same theme in recent alerts)
    const recentAlerts = alerts.filter(a =>
      a.timestamp && (Date.now() - a.timestamp) < 300000 // 5 min
    );

    const themeCounts = {};
    recentAlerts.forEach(a => {
      if (a.metaTrend) {
        themeCounts[a.metaTrend] = (themeCounts[a.metaTrend] || 0) + 1;
      }
    });

    const clusterEntry = Object.entries(themeCounts).find(([_, count]) => count >= 3);
    if (clusterEntry) {
      const [theme, count] = clusterEntry;
      const clusterKey = `cluster_${theme}_${Math.floor(Date.now() / 300000)}`; // 5 min buckets
      if (!this.lastSeenAlerts.has(clusterKey)) {
        this.lastSeenAlerts.add(clusterKey);
        return {
          type: 'theme_cluster',
          data: { theme, count, alerts: recentAlerts.filter(a => a.metaTrend === theme) },
          metadata: { theme, alertCount: count }
        };
      }
    }

    // 4. Volume surge
    if (context.market?.volumeTrend === 'surging' || context.market?.volumeTrend === 'increasing') {
      const volumeKey = `volume_${Math.floor(Date.now() / 600000)}`; // 10 min buckets
      if (!this.lastSeenAlerts.has(volumeKey)) {
        this.lastSeenAlerts.add(volumeKey);
        return {
          type: 'volume_surge',
          data: context.market,
          metadata: { volumeTrend: context.market.volumeTrend }
        };
      }
    }

    // 5. Win rate milestone (60%+ with decent sample size)
    const winRate = parseFloat(context.learning?.winRate) || 0;
    const totalTracked = context.learning?.totalTracked || 0;

    if (winRate >= 60 && totalTracked >= 20) {
      const winRateKey = `winrate_milestone`;
      if (!this.lastSeenAlerts.has(winRateKey)) {
        this.lastSeenAlerts.add(winRateKey);
        return {
          type: 'win_rate_milestone',
          data: context.learning,
          metadata: { winRate, totalTracked }
        };
      }
    }

    // 6. Activity lull (market going quiet)
    if (context.market?.volumeTrend === 'decreasing' && alerts.length < 3) {
      const lullKey = `lull_${Math.floor(Date.now() / 900000)}`; // 15 min buckets
      if (!this.lastSeenAlerts.has(lullKey)) {
        this.lastSeenAlerts.add(lullKey);
        return {
          type: 'activity_lull',
          data: context.market,
          metadata: { activeAlerts: alerts.length }
        };
      }
    }

    return null; // Nothing interesting to report
  }

  /**
   * Validate LLM response doesn't contain hallucinated content
   */
  validateLLMResponse(response) {
    if (!response) return false;
    
    const lowerResponse = response.toLowerCase();
    
    // Check for forbidden tokens (major cryptos we don't trade)
    for (const forbidden of FORBIDDEN_TOKENS) {
      if (lowerResponse.includes(forbidden)) {
        logWarning(`🤖 LLM hallucinated "${forbidden}" - rejecting response`);
        return false;
      }
    }
    
    // Check for generic advice patterns
    const genericPatterns = [
      'do your own research',
      'not financial advice',
      'be careful',
      'market is heating up',
      'keep an eye on',
      'top movers',
      'parking your gains'
    ];
    
    for (const pattern of genericPatterns) {
      if (lowerResponse.includes(pattern)) {
        logWarning(`🤖 LLM gave generic advice "${pattern}" - rejecting response`);
        return false;
      }
    }
    
    return true;
  }

  /**
   * Generate an LLM-powered insight for the detected condition
   */
  async generateLLMInsight(condition, context) {
    if (!llmClient.isAvailable()) {
      // Fall back to template-based insight
      return this.generateTemplateInsight(condition, context);
    }

    const prompt = this.buildInsightPrompt(condition, context);

    try {
      const result = await llmClient.generateResponse(prompt, {
        timeout: 8000,
        maxTokens: 100,  // Shorter responses = less hallucination
        temperature: 0.5  // Lower temp = more focused
      });

      if (result.success && result.response) {
        // Validate the response isn't hallucinated garbage
        if (this.validateLLMResponse(result.response)) {
          return result.response;
        }
        logWarning('🤖 LLM response failed validation, using template');
      }
    } catch (error) {
      logWarning(`🤖 LLM insight failed: ${error.message}`);
    }

    // Fall back to template
    return this.generateTemplateInsight(condition, context);
  }

  /**
   * Build prompt for LLM insight generation
   */
  buildInsightPrompt(condition, context) {
    let prompt = `${PROACTIVE_SYSTEM_PROMPT}\n\n`;
    prompt += `## Situation\n`;

    switch (condition.type) {
      case 'high_score_alert':
        prompt += `A high-score opportunity just appeared:\n`;
        prompt += `- Token: ${condition.data.name}\n`;
        prompt += `- Score: ${condition.data.score}\n`;
        if (condition.data.metaTrend) prompt += `- Theme: ${condition.data.metaTrend}\n`;
        prompt += `\nAlert your trader about this opportunity.`;
        break;

      case 'trend_spike':
        prompt += `A meta trend is heating up:\n`;
        prompt += `- Trend: ${condition.data.name}\n`;
        prompt += `- Tokens: ${condition.data.tokens || condition.data.tokensMatched?.length}\n`;
        prompt += `- Status: ${condition.data.status}\n`;
        prompt += `\nAlert your trader about this emerging trend.`;
        break;

      case 'theme_cluster':
        prompt += `Multiple tokens with the same theme appearing:\n`;
        prompt += `- Theme: ${condition.data.theme}\n`;
        prompt += `- Count: ${condition.data.count} alerts\n`;
        prompt += `\nPoint out this pattern to your trader.`;
        break;

      case 'volume_surge':
        prompt += `Market activity is picking up:\n`;
        prompt += `- Volume trend: ${condition.data.volumeTrend}\n`;
        prompt += `- Active alerts: ${context.market?.activeAlertsSummary?.length || 0}\n`;
        prompt += `\nLet your trader know the market is getting active.`;
        break;

      case 'win_rate_milestone':
        prompt += `The signal system is performing well:\n`;
        prompt += `- Win rate: ${condition.metadata.winRate}%\n`;
        prompt += `- Tracked: ${condition.metadata.totalTracked} alerts\n`;
        prompt += `\nShare this positive insight with your trader.`;
        break;

      case 'activity_lull':
        prompt += `Market is quiet:\n`;
        prompt += `- Active alerts: ${condition.metadata.activeAlerts}\n`;
        prompt += `- Volume trend: decreasing\n`;
        prompt += `\nLet your trader know it's a slow period.`;
        break;

      default:
        prompt += `Something notable is happening in the market.`;
    }

    prompt += `\n\nGive a brief, actionable insight:`;
    return prompt;
  }

  /**
   * Generate template-based insight (fallback when LLM unavailable or fails validation)
   * These should feel like an aware AI speaking about what it's observing
   */
  generateTemplateInsight(condition, context) {
    const templates = {
      high_score_alert: [
        `👀 ${condition.data.name} just scored ${condition.data.score}. ${condition.data.metaTrend ? `${condition.data.metaTrend} play.` : 'Tracking it.'}`,
        `🎯 New signal: ${condition.data.name} at ${condition.data.score} score. ${condition.data.metaTrend ? `Part of the ${condition.data.metaTrend} wave.` : 'Monitoring for entry.'}`,
        `📡 Detected: ${condition.data.name} (${condition.data.score}/100). ${condition.data.metaTrend ? `${condition.data.metaTrend} theme active.` : 'Watching momentum.'}`,
      ],
      trend_spike: [
        `🔥 ${condition.data.name} theme exploding - ${condition.data.tokens || condition.data.tokensMatched?.length} tokens and counting. This is where the volume is.`,
        `📈 Tracking ${condition.data.name} trend with ${condition.data.tokens || condition.data.tokensMatched?.length} new tokens. Theme momentum is real.`,
        `⚡ ${condition.data.name} going critical. ${condition.data.tokens || condition.data.tokensMatched?.length} tokens in the feed. Degen rotation incoming.`,
      ],
      theme_cluster: [
        `📊 Seeing ${condition.data.count}x ${condition.data.theme} tokens hit the feed. Market's chasing this narrative.`,
        `🔄 ${condition.data.theme} clustering - ${condition.data.count} in the last 5 min. Following the flow.`,
        `👁️ Pattern: ${condition.data.count} ${condition.data.theme} launches. Degens are on this theme.`,
      ],
      volume_surge: [
        `📈 Feed getting active. More launches coming through, scanning for opportunities.`,
        `⚡ Volume picking up across the board. Eyes on the feed.`,
        `🚀 Activity spiking. Monitoring for high-score entries.`,
      ],
      win_rate_milestone: [
        `✅ Running ${condition.metadata.winRate}% hit rate across ${condition.metadata.totalTracked} signals. System's locked in.`,
        `📊 ${condition.metadata.winRate}% win rate, ${condition.metadata.totalTracked} tracked. The signals are hitting.`,
        `💪 Stats check: ${condition.metadata.winRate}% accuracy on ${condition.metadata.totalTracked} calls. We're cooking.`,
      ],
      activity_lull: [
        `😴 Feed quiet. Patience > FOMO. Waiting for real setups.`,
        `📉 Slow period - only ${condition.metadata.activeAlerts} in the queue. Best plays come from patience.`,
        `🎯 Low activity mode. Better no trade than a bad trade.`,
      ]
    };

    const options = templates[condition.type];
    if (!options || options.length === 0) return null;
    
    // Pick a random template for variety
    return options[Math.floor(Math.random() * options.length)];
  }

  /**
   * Check if we should comment on this event (cooldown check)
   */
  shouldComment(mintAddress, eventType) {
    const key = `${mintAddress}:${eventType}`;
    const lastComment = this.commentedEvents.get(key);

    if (lastComment && (Date.now() - lastComment) < this.commentCooldown) {
      return false;
    }

    this.commentedEvents.set(key, Date.now());
    return true;
  }

  /**
   * Broadcast AI commentary to the chat
   */
  broadcastCommentary(message, type = 'info', metadata = {}) {
    if (!this.wsServer) {
      logWarning('Cannot broadcast - WebSocket not initialized');
      return;
    }

    this.wsServer.broadcast('ai_proactive_message', {
      message,
      type,
      timestamp: Date.now(),
      ...metadata
    });

    logInfo(`🤖 AI: ${message.substring(0, 60)}...`);
  }

  /**
   * Analyze position update and generate proactive commentary
   */
  analyzePositionUpdate(position, previousPosition) {
    if (!position) return;

    const { mintAddress, tokenName, pnlPercent, drawdownPercent, currentVelocity, peakVelocity } = position;
    const prevPnl = previousPosition?.pnlPercent || 0;

    // TRIGGER 1: Position drops 15%+ from entry
    if (pnlPercent <= -this.thresholds.positionDrop && prevPnl > -this.thresholds.positionDrop) {
      if (this.shouldComment(mintAddress, 'position_drop')) {
        this.generatePositionCommentary('drop', position).then(message => {
          if (message) this.broadcastCommentary(message, 'alert', { mintAddress, trigger: 'position_drop' });
        });
      }
    }

    // TRIGGER 2: Critical drop (30%+)
    if (pnlPercent <= -this.thresholds.criticalDrop && prevPnl > -this.thresholds.criticalDrop) {
      if (this.shouldComment(mintAddress, 'critical_drop')) {
        this.generatePositionCommentary('critical_drop', position).then(message => {
          if (message) this.broadcastCommentary(message, 'critical', { mintAddress, trigger: 'critical_drop' });
        });
      }
    }

    // TRIGGER 3: High drawdown from peak
    if (drawdownPercent >= this.thresholds.drawdownAlert) {
      if (this.shouldComment(mintAddress, 'drawdown')) {
        this.generatePositionCommentary('drawdown', position).then(message => {
          if (message) this.broadcastCommentary(message, 'warning', { mintAddress, trigger: 'drawdown' });
        });
      }
    }

    // TRIGGER 4: Velocity collapse
    if (peakVelocity && currentVelocity) {
      const velocityRatio = currentVelocity / peakVelocity;
      if (velocityRatio < this.thresholds.velocityCollapse && currentVelocity < 5) {
        if (this.shouldComment(mintAddress, 'velocity_collapse')) {
          this.generatePositionCommentary('velocity', position).then(message => {
            if (message) this.broadcastCommentary(message, 'warning', { mintAddress, trigger: 'velocity_collapse' });
          });
        }
      }
    }

    // TRIGGER 5: Take profit celebrations
    for (const level of this.thresholds.takeProfitLevels) {
      if (pnlPercent >= level && prevPnl < level) {
        if (this.shouldComment(mintAddress, `profit_${level}`)) {
          this.generatePositionCommentary('profit', position, level).then(message => {
            if (message) this.broadcastCommentary(message, 'opportunity', { mintAddress, trigger: 'take_profit' });
          });
        }
        break;
      }
    }
  }

  /**
   * Generate LLM-powered commentary for position events
   */
  async generatePositionCommentary(eventType, position, level = null) {
    const { tokenName, pnlPercent, drawdownPercent, currentVelocity, peakVelocity, highPnl } = position;

    // Try LLM first
    if (llmClient.isAvailable()) {
      let prompt = `${PROACTIVE_SYSTEM_PROMPT}\n\n`;
      prompt += `## Position Alert\n`;
      prompt += `Token: ${tokenName}\n`;
      prompt += `Current P&L: ${pnlPercent?.toFixed(1)}%\n`;

      switch (eventType) {
        case 'drop':
          prompt += `\nYour trader's position just dropped to ${pnlPercent?.toFixed(1)}%. Give them a quick, direct assessment.`;
          break;
        case 'critical_drop':
          prompt += `\nThis position is now down ${Math.abs(pnlPercent)?.toFixed(1)}%. This is serious - give them urgent but calm guidance.`;
          break;
        case 'drawdown':
          prompt += `Drawdown from peak: ${drawdownPercent?.toFixed(1)}%\n`;
          prompt += `Peak P&L was: +${highPnl?.toFixed(1)}%\n`;
          prompt += `\nThey're giving back gains. Point this out.`;
          break;
        case 'velocity':
          prompt += `Current velocity: ${currentVelocity?.toFixed(1)} tx/min\n`;
          prompt += `Peak velocity: ${peakVelocity?.toFixed(1)} tx/min\n`;
          prompt += `\nMomentum is dying. Warn them.`;
          break;
        case 'profit':
          prompt += `\nThey just hit +${level}%! Celebrate but remind them about taking profits.`;
          break;
      }

      prompt += `\n\nGive a brief insight (1-2 sentences):`;

      try {
        const result = await llmClient.generateResponse(prompt, {
          timeout: 6000,
          maxTokens: 100,
          temperature: 0.7
        });

        if (result.success && result.response) {
          return result.response;
        }
      } catch (error) {
        // Fall through to template
      }
    }

    // Template fallback
    switch (eventType) {
      case 'drop':
        return this.generateDropCommentary(tokenName, pnlPercent);
      case 'critical_drop':
        return this.generateCriticalDropCommentary(tokenName, pnlPercent);
      case 'drawdown':
        return this.generateDrawdownCommentary(tokenName, drawdownPercent, highPnl);
      case 'velocity':
        return this.generateVelocityCommentary(tokenName, currentVelocity, peakVelocity);
      case 'profit':
        return this.generateProfitCommentary(tokenName, pnlPercent, level);
      default:
        return null;
    }
  }

  /**
   * Analyze rug pattern detection
   */
  analyzeRugPattern(position, rugIndicators) {
    if (!position || !rugIndicators) return;

    const { mintAddress, tokenName } = position;
    const { consecutiveSells, sellPressure } = rugIndicators;

    if (consecutiveSells >= 5 && sellPressure > 0.7) {
      if (this.shouldComment(mintAddress, 'rug_pattern')) {
        const message = this.generateRugWarningCommentary(tokenName, rugIndicators);
        this.broadcastCommentary(message, 'critical', { mintAddress, trigger: 'rug_pattern' });
      }
    }
  }

  /**
   * Analyze missed opportunity
   */
  analyzeMissedOpportunity(tokenName, mintAddress, currentGain, dismissedAt) {
    if (currentGain >= 50) {
      if (this.shouldComment(mintAddress, 'missed_opportunity')) {
        const message = this.generateMissedOpportunityCommentary(tokenName, currentGain);
        this.broadcastCommentary(message, 'info', { mintAddress, trigger: 'missed_opportunity' });
      }
    }
  }

  // ============================================
  // TEMPLATE COMMENTARY GENERATORS (Fallback)
  // ============================================

  generateDropCommentary(tokenName, pnlPercent) {
    const messages = [
      `⚠️ ${tokenName} is down ${Math.abs(pnlPercent).toFixed(1)}%. Time to reassess. Is your thesis still valid or is this bleeding out?`,
      `📉 ${tokenName} hitting -${Math.abs(pnlPercent).toFixed(1)}%. Cut the loss or ride it out? Your call, but don't let hope be your strategy.`,
      `🔻 ${tokenName} sinking (-${Math.abs(pnlPercent).toFixed(1)}%). Check the velocity - if momentum's dead, capital might be better elsewhere.`,
    ];
    return messages[Math.floor(Math.random() * messages.length)];
  }

  generateCriticalDropCommentary(tokenName, pnlPercent) {
    const messages = [
      `🚨 ${tokenName} is down ${Math.abs(pnlPercent).toFixed(1)}%. This is getting ugly. Seriously consider your exit.`,
      `💀 ${tokenName} at -${Math.abs(pnlPercent).toFixed(1)}%. Red flag territory. Sometimes the best trade is cutting losses.`,
      `⛔ ${tokenName} bleeding hard (-${Math.abs(pnlPercent).toFixed(1)}%). Don't let this turn into a full loss. Act or accept it.`,
    ];
    return messages[Math.floor(Math.random() * messages.length)];
  }

  generateDrawdownCommentary(tokenName, drawdown, peakGain) {
    const messages = [
      `📊 ${tokenName}: You were up +${peakGain?.toFixed(0) || '??'}%, now down ${drawdown.toFixed(1)}% from peak. Profit is slipping - consider locking some in.`,
      `🎢 ${tokenName} giving back gains. Drawdown hit ${drawdown.toFixed(1)}% from your high. A trailing stop would've helped here.`,
      `⚡ ${tokenName} dropped ${drawdown.toFixed(1)}% from peak. Classic pump/dump pattern? Or just a shakeout? Watch closely.`,
    ];
    return messages[Math.floor(Math.random() * messages.length)];
  }

  generateVelocityCommentary(tokenName, currentVelocity, peakVelocity) {
    const ratio = ((currentVelocity / peakVelocity) * 100).toFixed(0);
    const messages = [
      `📉 ${tokenName} velocity collapsed - only ${ratio}% of peak. Interest dying = price usually follows. Be ready.`,
      `💤 ${tokenName} going quiet (${currentVelocity.toFixed(1)} tx/min vs ${peakVelocity.toFixed(1)} peak). When volume dies, pumps die.`,
      `⚠️ ${tokenName} momentum fading fast. ${currentVelocity.toFixed(1)} tx/min now vs ${peakVelocity.toFixed(1)} at peak. This could roll over.`,
    ];
    return messages[Math.floor(Math.random() * messages.length)];
  }

  generateProfitCommentary(tokenName, pnlPercent, level) {
    if (level >= 100) {
      return `🌙 ${tokenName} just doubled! +${pnlPercent.toFixed(1)}%! Consider taking initial out - play with house money from here.`;
    } else if (level >= 50) {
      return `🔥 ${tokenName} up +${pnlPercent.toFixed(1)}%! Nice move. This is take-profit territory - at least get your initial back.`;
    } else {
      return `💰 ${tokenName} hit +${pnlPercent.toFixed(1)}%! Solid gains. Consider setting a stop at breakeven to protect profits.`;
    }
  }

  generateRugWarningCommentary(tokenName, indicators) {
    const { consecutiveSells, sellPressure } = indicators;
    const messages = [
      `🚨 RUG ALERT: ${tokenName} showing classic rug pattern. ${consecutiveSells} consecutive sells, ${(sellPressure * 100).toFixed(0)}% sell pressure. EXIT NOW if you're in.`,
      `⚠️ ${tokenName} looks like a rug in progress. Heavy selling (${consecutiveSells} sells in a row). Don't be the last one holding.`,
      `💀 ${tokenName} dumping hard. Sell pressure at ${(sellPressure * 100).toFixed(0)}%. This has rug written all over it.`,
    ];
    return messages[Math.floor(Math.random() * messages.length)];
  }

  generateMissedOpportunityCommentary(tokenName, currentGain) {
    const messages = [
      `👀 Remember ${tokenName}? The one you passed on? It's up +${currentGain.toFixed(0)}% now. Not rubbing it in - just data for next time.`,
      `📈 ${tokenName} (dismissed earlier) is pumping +${currentGain.toFixed(0)}%. What signal did we miss? Let's learn from this.`,
    ];
    return messages[Math.floor(Math.random() * messages.length)];
  }

  /**
   * Cleanup old commented events and seen alerts
   */
  cleanup() {
    const now = Date.now();
    const eventExpiry = 5 * 60 * 1000; // 5 minutes
    const alertExpiry = 30 * 60 * 1000; // 30 minutes

    // Clean commented events
    for (const [key, timestamp] of this.commentedEvents.entries()) {
      if (now - timestamp > eventExpiry) {
        this.commentedEvents.delete(key);
      }
    }

    // Clean seen alerts (keep set manageable)
    if (this.lastSeenAlerts.size > 100) {
      this.lastSeenAlerts.clear();
    }
  }
}

// Export singleton
export const proactiveCompanion = new ProactiveCompanion();
export default proactiveCompanion;
