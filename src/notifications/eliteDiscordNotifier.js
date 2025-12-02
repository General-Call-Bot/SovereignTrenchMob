/**
 * Elite Discord Notifier - ONLY SOLID CALLS
 * 
 * This module sends ONLY validated, high-quality alerts to Discord.
 * A call only goes out if it passes ALL filters:
 * 
 * 1. High composite score (80+)
 * 2. Passed momentum validation (not dumping)
 * 3. Healthy holder dynamics
 * 4. Low rug risk
 * 5. Good buyer quality
 * 
 * NO SPAM. ONLY SIGNAL.
 */

import axios from 'axios';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';

class EliteDiscordNotifier {
  constructor() {
    // Your webhook URL
    this.webhookUrl = null;
    
    // Minimum requirements for a Discord alert
    this.requirements = {
      minScore: 80,                    // Composite score must be 80+
      minHolders: 15,                  // At least 15 holders
      maxRugRisk: 'MEDIUM',            // No HIGH or CRITICAL rug risk
      minBuyerQuality: 'Mixed',        // Not 'Suspicious' or 'Bot-dominated'
      requireMomentumValidation: true, // Must pass momentum check
      minConfidence: 70,               // Decision engine confidence 70%+
    };

    // Rate limiting - one alert per token per 10 minutes
    this.alertCooldowns = new Map();
    this.cooldownMs = 600000; // 10 minutes

    // Track what we've alerted on for learning
    this.alertHistory = [];

    logInfo('🎯 Elite Discord Notifier initialized - ONLY SOLID CALLS');
  }

  /**
   * Configure the webhook URL
   */
  setWebhook(webhookUrl) {
    this.webhookUrl = webhookUrl;
    logSuccess(`✅ Discord webhook configured`);
  }

  /**
   * Attempt to send an elite alert
   * Returns true if alert was sent, false if filtered out
   */
  async tryAlert(alertCard, decision, momentumData) {
    if (!this.webhookUrl) {
      logWarning('Discord webhook not configured');
      return false;
    }

    const tokenName = alertCard.tokenName || 'Unknown';
    const mintAddress = alertCard.mintAddress;

    // Check cooldown
    if (this.isOnCooldown(mintAddress)) {
      logInfo(`[DISCORD] ${tokenName} on cooldown - skipping`);
      return false;
    }

    // Run all quality checks
    const qualityCheck = this.checkQuality(alertCard, decision, momentumData);
    
    if (!qualityCheck.passed) {
      logInfo(`[DISCORD] ${tokenName} filtered: ${qualityCheck.reason}`);
      return false;
    }

    // BUILD THE ALERT
    const embed = this.buildEmbed(alertCard, decision, momentumData, qualityCheck);

    try {
      await axios.post(this.webhookUrl, {
        embeds: [embed]
      });

      // Record cooldown
      this.alertCooldowns.set(mintAddress, Date.now());

      // Record for history
      this.alertHistory.push({
        mintAddress,
        tokenName,
        score: alertCard.compositeScore,
        timestamp: Date.now(),
        qualityScore: qualityCheck.score
      });

      // Keep history manageable
      if (this.alertHistory.length > 100) {
        this.alertHistory.shift();
      }

      logSuccess(`🎯 [DISCORD] ELITE ALERT SENT: ${tokenName} (Score: ${alertCard.compositeScore})`);
      return true;

    } catch (error) {
      logError(`Discord alert failed: ${error.message}`);
      return false;
    }
  }

  /**
   * Check if token passes all quality requirements
   */
  checkQuality(alertCard, decision, momentumData) {
    const checks = [];
    let score = 0;
    const maxScore = 100;

    // 1. Composite Score Check (25 points)
    const compositeScore = alertCard.compositeScore || 0;
    if (compositeScore >= this.requirements.minScore) {
      score += 25;
      checks.push({ name: 'Score', passed: true, value: compositeScore });
    } else {
      return { passed: false, reason: `Score ${compositeScore} < ${this.requirements.minScore}`, score: 0 };
    }

    // 2. Momentum Validation (25 points) - CRITICAL
    if (this.requirements.requireMomentumValidation) {
      if (!momentumData || !momentumData.valid) {
        return { 
          passed: false, 
          reason: `Momentum validation failed: ${momentumData?.reason || 'No data'}`, 
          score: 0 
        };
      }
      score += 25;
      checks.push({ name: 'Momentum', passed: true, value: momentumData.momentum?.trend || 'validated' });
    }

    // 3. Holder Count (15 points)
    const holders = alertCard.holderCount || alertCard.holders || 0;
    if (holders >= this.requirements.minHolders) {
      score += 15;
      checks.push({ name: 'Holders', passed: true, value: holders });
    } else {
      return { passed: false, reason: `Only ${holders} holders (need ${this.requirements.minHolders})`, score };
    }

    // 4. Rug Risk (15 points)
    const tradingIntel = alertCard.tradingIntelligence || {};
    const rugRisk = tradingIntel.rugRisk?.level || 'LOW';
    const riskLevels = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
    const rugRiskIndex = riskLevels.indexOf(rugRisk);
    const maxRiskIndex = riskLevels.indexOf(this.requirements.maxRugRisk);
    
    if (rugRiskIndex <= maxRiskIndex) {
      score += 15;
      checks.push({ name: 'Rug Risk', passed: true, value: rugRisk });
    } else {
      return { passed: false, reason: `Rug risk ${rugRisk} too high`, score };
    }

    // 5. Buyer Quality (10 points)
    const buyerQuality = tradingIntel.buyerQuality?.quality || 'Unknown';
    const badQualities = ['Suspicious', 'Bot-dominated'];
    if (!badQualities.includes(buyerQuality)) {
      score += 10;
      checks.push({ name: 'Buyers', passed: true, value: buyerQuality });
    } else {
      return { passed: false, reason: `Poor buyer quality: ${buyerQuality}`, score };
    }

    // 6. Decision Confidence (10 points)
    const confidence = decision?.confidence || 0;
    if (confidence >= this.requirements.minConfidence) {
      score += 10;
      checks.push({ name: 'Confidence', passed: true, value: `${confidence}%` });
    } else {
      return { passed: false, reason: `Low confidence: ${confidence}%`, score };
    }

    return {
      passed: true,
      reason: 'All checks passed',
      score,
      checks
    };
  }

  /**
   * Build a Discord embed for the alert
   */
  buildEmbed(alertCard, decision, momentumData, qualityCheck) {
    const tradingIntel = alertCard.tradingIntelligence || {};
    const mintAddress = alertCard.mintAddress;
    
    // Color based on score
    let color = 0x00ff00; // Green for 80-89
    if (alertCard.compositeScore >= 95) color = 0xff0000; // Red for 95+ (fire)
    else if (alertCard.compositeScore >= 90) color = 0xff6600; // Orange for 90-94
    
    // Build the signal strength indicator
    const signalStrength = this.getSignalStrength(alertCard.compositeScore);
    
    // Momentum info
    const momentum = momentumData?.momentum || {};
    const momentumStr = momentum.trend ? 
      `${momentum.trend.toUpperCase()} (10s: ${momentum.change10s?.toFixed(1) || '?'}%)` : 
      'Validated ✅';

    const embed = {
      title: `${signalStrength} ${alertCard.tokenName} (${alertCard.tokenSymbol || '???'})`,
      description: this.buildDescription(alertCard, tradingIntel),
      color: color,
      fields: [
        {
          name: '📊 Score',
          value: `**${alertCard.compositeScore}/100**`,
          inline: true
        },
        {
          name: '👥 Holders',
          value: `${alertCard.holderCount || alertCard.holders || '?'}`,
          inline: true
        },
        {
          name: '📈 Momentum',
          value: momentumStr,
          inline: true
        },
        {
          name: '⚠️ Risk',
          value: tradingIntel.rugRisk?.level || 'LOW',
          inline: true
        },
        {
          name: '💰 Position Size',
          value: `${decision?.params?.size?.toFixed(3) || '0.5'} SOL`,
          inline: true
        },
        {
          name: '🎯 Confidence',
          value: `${decision?.confidence || 0}%`,
          inline: true
        }
      ],
      footer: {
        text: `Quality Score: ${qualityCheck.score}/100 | ${new Date().toLocaleTimeString()}`
      },
      timestamp: new Date().toISOString()
    };

    // Add links as a field
    embed.fields.push({
      name: '🔗 Trade Links',
      value: `[Axiom](https://axiom.trade/meme/${mintAddress}?chain=sol) | [Photon](https://photon-sol.tinyastro.io/en/lp/${mintAddress}) | [DexScreener](https://dexscreener.com/solana/${mintAddress})`,
      inline: false
    });

    // Add meta trend if present
    if (alertCard.metaTrend) {
      embed.fields.splice(3, 0, {
        name: '🔥 Meta Trend',
        value: `${alertCard.metaTrend} (${alertCard.trendStatus || 'active'})`,
        inline: true
      });
    }

    return embed;
  }

  /**
   * Build description text
   */
  buildDescription(alertCard, tradingIntel) {
    const lines = [];

    // Main reasoning
    if (alertCard.signals && alertCard.signals.length > 0) {
      const topSignals = alertCard.signals
        .filter(s => s.decayMultiplier > 0.5)
        .slice(0, 3)
        .map(s => s.type.replace(/_/g, ' '))
        .join(', ');
      
      if (topSignals) {
        lines.push(`**Signals:** ${topSignals}`);
      }
    }

    // Volume pattern
    if (tradingIntel.volumePattern?.type) {
      lines.push(`**Volume:** ${tradingIntel.volumePattern.type}`);
    }

    // Whale activity
    if (tradingIntel.whaleRisk?.level && tradingIntel.whaleRisk.level !== 'LOW') {
      lines.push(`**Whales:** ${tradingIntel.whaleRisk.level} activity`);
    }

    return lines.join('\n') || 'High-quality opportunity detected';
  }

  /**
   * Get signal strength emoji indicator
   */
  getSignalStrength(score) {
    if (score >= 95) return '🔥🔥🔥';
    if (score >= 90) return '🔥🔥';
    if (score >= 85) return '🔥';
    if (score >= 80) return '✅';
    return '📊';
  }

  /**
   * Check if token is on cooldown
   */
  isOnCooldown(mintAddress) {
    const lastAlert = this.alertCooldowns.get(mintAddress);
    if (!lastAlert) return false;
    return Date.now() - lastAlert < this.cooldownMs;
  }

  /**
   * Update requirements
   */
  updateRequirements(newReqs) {
    this.requirements = { ...this.requirements, ...newReqs };
    logInfo('📋 Elite notifier requirements updated');
  }

  /**
   * Get alert history
   */
  getHistory() {
    return [...this.alertHistory];
  }

  /**
   * Get status
   */
  getStatus() {
    return {
      configured: !!this.webhookUrl,
      requirements: this.requirements,
      alertsSent: this.alertHistory.length,
      activeCooldowns: this.alertCooldowns.size
    };
  }

  /**
   * Test the webhook
   */
  async testWebhook() {
    if (!this.webhookUrl) {
      logWarning('No webhook configured');
      return false;
    }

    try {
      await axios.post(this.webhookUrl, {
        embeds: [{
          title: '🧪 Test Alert - Elite Discord Notifier',
          description: 'If you see this, your webhook is configured correctly!\n\nOnly **validated, high-quality** calls will be sent here.',
          color: 0x00ff00,
          fields: [
            { name: 'Min Score', value: `${this.requirements.minScore}+`, inline: true },
            { name: 'Min Holders', value: `${this.requirements.minHolders}+`, inline: true },
            { name: 'Max Rug Risk', value: this.requirements.maxRugRisk, inline: true }
          ],
          footer: { text: 'TrencherBot Elite Alerts' },
          timestamp: new Date().toISOString()
        }]
      });

      logSuccess('✅ Discord webhook test successful');
      return true;
    } catch (error) {
      logError(`Discord webhook test failed: ${error.message}`);
      return false;
    }
  }
}

// Singleton export
export const eliteDiscordNotifier = new EliteDiscordNotifier();
export default eliteDiscordNotifier;
