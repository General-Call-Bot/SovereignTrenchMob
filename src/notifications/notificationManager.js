import axios from 'axios';
import { logInfo, logSuccess, logError, logWarning } from '../utils/logger.js';
import config from '../config.js';
import notifier from 'node-notifier';
import { sendNotificationWithAutoOpen } from './simpleClickable.js';
import { sendToastWithButtons, sendWithAutoOpenFallback, buildTokenUrls } from './powertoastManager.js';
import alertAggregator from '../analysis/alertAggregator.js';

/**
 * Multi-channel notification system
 * Sends alerts to Telegram, Discord, and desktop notifications
 */
export class NotificationManager {
  constructor() {
    this.enabled = {
      telegram: config.notifications?.telegram?.enabled && !!config.notifications?.telegram?.botToken,
      discord: config.notifications?.discord?.enabled && !!config.notifications?.discord?.webhookUrl,
      desktop: true, // Always available on the system
      email: false // Implement later if needed
    };
    
    this.rateLimits = {
      highValue: 0, // No limit on high-value opportunities
      metaDetection: 300000, // Max one meta detection alert per 5 minutes
      generalAlert: 60000 // Max one general alert per minute
    };
    
    this.lastAlertTimes = new Map();
    
    // Alert history for avoiding duplicates
    this.recentAlerts = new Set();
    
    logInfo('🔔 Notification Manager initialized');
    if (this.enabled.telegram) logSuccess('  ✅ Telegram enabled');
    if (this.enabled.discord) logSuccess('  ✅ Discord enabled');
    if (this.enabled.desktop) logSuccess('  ✅ Desktop notifications enabled');
  }

  /**
   * Send high-value opportunity alert (score 75+)
   */
  async alertHighValueOpportunity(tokenData, opportunityScore) {
    const alertKey = `high_value_${tokenData.mint_address}`;

    // Avoid duplicate alerts for same token
    if (this.recentAlerts.has(alertKey)) return;
    this.recentAlerts.add(alertKey);

    const message = this.formatHighValueAlert(tokenData, opportunityScore);
    const mintAddress = tokenData.mint_address || tokenData.mint;

    // Send to alert aggregator
    const alertCard = alertAggregator.addSignal({
      mintAddress: mintAddress,
      signal: {
        type: 'high_value_opportunity',
        severity: opportunityScore.score >= 85 ? 'critical' : 'high',
        message: `High-value opportunity detected (Score: ${opportunityScore.score}/100)`,
        data: {
          opportunityScore: opportunityScore,
          breakdown: opportunityScore.breakdown
        }
      },
      tokenData: tokenData
    });

    // Always send to Telegram/Discord for high-value opportunities
    await Promise.all([
      this.sendTelegram(message, { priority: 'high' }),
      this.sendDiscord(message, { priority: 'high', color: 0x00ff00 })
    ]);

    // Desktop notification only for critical scores (85+)
    if (alertCard && alertCard.compositeScore >= 85) {
      await this.sendDesktop(
        `🚨 Critical Opportunity (${alertCard.compositeScore}/100)`,
        `${tokenData.name}: Check alerts dashboard for full analysis`,
        {
          mintAddress: mintAddress,
          useButtons: true
        }
      );
    }

    logSuccess(`🚨 HIGH-VALUE ALERT SENT: ${tokenData.name} (Score: ${opportunityScore.score}, Composite: ${alertCard?.compositeScore || 'N/A'})`);

    // Clean up old alerts after 10 minutes
    setTimeout(() => this.recentAlerts.delete(alertKey), 600000);
  }

  /**
   * Send critical meta detection alert
   */
  async alertCriticalMeta(metaName, tokenCount, status) {
    if (!this.checkRateLimit('metaDetection')) return;
    
    const message = `🔥 CRITICAL META DETECTED: ${metaName}\n` +
                   `📊 ${tokenCount} tokens identified\n` +
                   `🎯 Status: ${status.toUpperCase()}\n` +
                   `⚡ High momentum - watch for opportunities!`;
    
    await Promise.all([
      this.sendTelegram(message),
      this.sendDiscord(message, { color: 0xff0000 }),
      this.sendDesktop('Critical Meta Detected', metaName)
    ]);
    
    this.recordAlertTime('metaDetection');
  }

  /**
   * Send hot meta detection alert
   */
  async alertHotMeta(metaName, tokenCount) {
    if (!this.checkRateLimit('metaDetection')) return;
    
    const message = `🔥 HOT META: ${metaName}\n` +
                   `📊 ${tokenCount} tokens\n` +
                   `Watching for high-quality opportunities...`;
    
    await Promise.all([
      this.sendTelegram(message),
      this.sendDiscord(message, { color: 0xff9900 })
    ]);
    
    this.recordAlertTime('metaDetection');
  }

  /**
   * Send momentum breakthrough alert
   */
  async alertMomentumBreakthrough(tokenData, metrics) {
    const message = `📈 MOMENTUM BREAKTHROUGH\n` +
                   `Token: ${tokenData.name}\n` +
                   `Meta: ${tokenData.metaTrend || 'N/A'}\n` +
                   `Market Cap: +${metrics.marketCapGrowth.toFixed(1)}%\n` +
                   `Holders: +${metrics.holderGrowth}\n` +
                   `Velocity: ${metrics.velocity.toFixed(1)} tx/min`;
    
    await Promise.all([
      this.sendTelegram(message),
      this.sendDiscord(message, { color: 0x00ccff })
    ]);
  }

  /**
   * Send capital rotation alert
   */
  async alertCapitalRotation(tokenData, rotationCount) {
    const message = `💱 CAPITAL ROTATION DETECTED\n` +
                   `Token: ${tokenData.name}\n` +
                   `Meta: ${tokenData.metaTrend || 'N/A'}\n` +
                   `${rotationCount} wallet(s) rotated into this token\n` +
                   `Smart money may be positioning...`;
    
    await Promise.all([
      this.sendTelegram(message),
      this.sendDiscord(message, { color: 0x9900ff })
    ]);
  }

  /**
   * Format high-value opportunity message
   */
  formatHighValueAlert(tokenData, opportunityScore) {
    const { score, grade, breakdown } = opportunityScore;
    
    let message = `🚨 HIGH-VALUE OPPORTUNITY 🚨\n\n`;
    message += `Token: ${tokenData.name}\n`;
    message += `Meta: ${tokenData.metaTrend || 'N/A'} (${tokenData.trendStatus || 'N/A'})\n`;
    message += `Position: #${tokenData.positionInTrend || '?'} in trend\n\n`;
    
    message += `📊 Opportunity Score: ${score}/100\n`;
    message += `Grade: ${grade}\n\n`;
    
    message += `Breakdown:\n`;
    message += `  Momentum: ${breakdown.momentum}/35\n`;
    message += `  Meta Strength: ${breakdown.metaTrend}/25\n`;
    message += `  Position: ${breakdown.position}/15\n`;
    message += `  Buyer Quality: ${breakdown.buyerQuality}/25\n`;
    if (breakdown.rotationBonus) {
      message += `  Rotation Bonus: +${breakdown.rotationBonus}\n`;
    }
    
    if (tokenData.buyerComposition) {
      message += `\n👥 Buyers: ${tokenData.buyerComposition.quality.toUpperCase()}\n`;
      message += `  Bots: ${tokenData.buyerComposition.botPercentage}%\n`;
      message += `  Smart Money: ${tokenData.buyerComposition.smartMoneyCount}\n`;
    }
    
    if (tokenData.mint_address) {
      message += `\n🔗 pump.fun/${tokenData.mint_address}`;
    }
    
    return message;
  }

  /**
   * Send to Telegram
   */
  async sendTelegram(message, options = {}) {
    if (!this.enabled.telegram) return;
    
    try {
      const botToken = config.notifications.telegram.botToken;
      const chatId = config.notifications.telegram.chatId;
      
      const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
      
      await axios.post(url, {
        chat_id: chatId,
        text: message,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      });
      
      logSuccess('✅ Telegram notification sent');
      
    } catch (error) {
      logError('Failed to send Telegram notification:', error.message);
    }
  }

  /**
   * Send to Discord
   */
  async sendDiscord(message, options = {}) {
    if (!this.enabled.discord) return;
    
    try {
      const webhookUrl = config.notifications.discord.webhookUrl;
      
      await axios.post(webhookUrl, {
        content: options.color ? undefined : message,
        embeds: options.color ? [{
          description: message,
          color: options.color
        }] : undefined
      });
      
      logSuccess('✅ Discord notification sent');
      
    } catch (error) {
      logError('Failed to send Discord notification:', error.message);
    }
  }

  /**
   * Send desktop notification with clickable links
   * @param {string} title - Notification title
   * @param {string} message - Notification body
   * @param {Object} options - Additional options (url, mintAddress, useButtons, etc)
   */
  async sendDesktop(title, message, options = {}) {
    if (!this.enabled.desktop) return;

    try {
      // OPTION 1: PowerToast with action buttons (preferred - prevents tab spam)
      if (options.mintAddress && options.useButtons !== false) {
        const urls = options.urls || buildTokenUrls(options.mintAddress);

        await sendToastWithButtons({
          title: title,
          message: message,
          mintAddress: options.mintAddress,
          urls: urls
        });
      }
      // OPTION 2: Auto-open URL in browser (fallback or legacy)
      else if (options.url) {
        await sendNotificationWithAutoOpen({
          title: title,
          message: message,
          url: options.url,
          autoOpen: options.autoOpen !== false // Default to true
        });
      }
      // OPTION 3: Simple notification without URL
      else {
        notifier.notify({
          title: title,
          message: message,
          sound: true,
          wait: false,
          timeout: 10,
          appID: 'Pump Trend Analyzer'
        });

        logSuccess('✅ Desktop notification sent');
      }

    } catch (error) {
      logError('Failed to send desktop notification:', error.message);
    }
  }

  /**
   * Send instant alert for immediate signals (whales, volume spikes, etc)
   */
  async sendInstantAlert(alertData) {
    const { title, body, mintAddress } = alertData;
    const alertKey = `instant_${mintAddress}`;

    // Avoid duplicate alerts for same token
    if (this.recentAlerts.has(alertKey)) return;
    this.recentAlerts.add(alertKey);

    await Promise.all([
      this.sendTelegram(`${title}\n${body}`),
      this.sendDiscord(`${title}\n${body}`, { color: 0xff0000 }),
      this.sendDesktop(title, body)
    ]);

    // Clean up after 5 minutes
    setTimeout(() => this.recentAlerts.delete(alertKey), 300000);
  }

  /**
   * Rate limiting
   */
  checkRateLimit(alertType) {
    const limit = this.rateLimits[alertType];
    if (!limit) return true; // No limit
    
    const lastAlert = this.lastAlertTimes.get(alertType);
    if (!lastAlert) return true;
    
    const timeSince = Date.now() - lastAlert;
    return timeSince >= limit;
  }

  recordAlertTime(alertType) {
    this.lastAlertTimes.set(alertType, Date.now());
  }

  /**
   * Test notifications
   */
  async testNotifications() {
    logInfo('🔔 Testing notification channels...');
    
    const testMessage = '🧪 Test notification from Pump Trend Analyzer\n' +
                       'All systems operational!';
    
    await Promise.all([
      this.sendTelegram(testMessage),
      this.sendDiscord(testMessage, { color: 0x00ff00 }),
      this.sendDesktop('Test Notification', 'System is working!')
    ]);
    
    logSuccess('✅ Notification test complete');
  }
}

// Export singleton
export const notificationManager = new NotificationManager();
export default notificationManager;
