/**
 * Paper Trade Discord Notifier - RICH DATA EDITION
 * 
 * Sends comprehensive alerts with full trading intelligence:
 * - BUY executions with market data, risk assessment, AI analysis
 * - SELL executions with P&L, trigger reason, hold time
 * - BLOCKED trades showing why safety system prevented buy
 * - RUNNER detections (2x, 5x, 10x milestones)
 * 
 * Designed to match professional trading bot alert quality.
 */

import axios from 'axios';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import config from '../config.js';

class PaperTradeNotifier {
  constructor() {
    this.webhookUrl = null;
    this.minIntervalMs = 5000;
    this.lastAlert = new Map();

    logInfo('📱 Paper Trade Discord Notifier initialized');
  }

  setWebhook(webhookUrl) {
    this.webhookUrl = webhookUrl;
    logSuccess('✅ Paper Trade Discord webhook configured');
  }

  /**
   * Get risk level emoji and color
   */
  getRiskDisplay(level) {
    const levels = {
      'LOW': { emoji: '🟢', color: 0x00ff00, text: 'LOW RISK' },
      'MEDIUM': { emoji: '🟡', color: 0xffcc00, text: 'MEDIUM RISK' },
      'HIGH': { emoji: '🟠', color: 0xff6600, text: 'HIGH RISK' },
      'CRITICAL': { emoji: '🔴', color: 0xff0000, text: 'CRITICAL RISK' },
      'VERY_LOW': { emoji: '🟢', color: 0x00ff00, text: 'VERY LOW RISK' }
    };
    return levels[level] || levels['MEDIUM'];
  }

  /**
   * Format price with appropriate decimals
   */
  formatPrice(price) {
    if (!price || price === 0) return '$0.00';
    if (price < 0.00000001) return `$${price.toExponential(2)}`;
    if (price < 0.0001) return `$${price.toFixed(10)}`;
    if (price < 1) return `$${price.toFixed(6)}`;
    return `$${price.toFixed(2)}`;
  }

  /**
   * Format market cap
   */
  formatMcap(mcapUSD) {
    if (!mcapUSD) return '$0';
    if (mcapUSD >= 1000000) return `$${(mcapUSD / 1000000).toFixed(2)}M`;
    if (mcapUSD >= 1000) return `$${(mcapUSD / 1000).toFixed(1)}K`;
    return `$${mcapUSD.toFixed(0)}`;
  }

  /**
   * Get token age string
   */
  getTokenAge(createdTimestamp) {
    if (!createdTimestamp) return 'Unknown';
    const ageMs = Date.now() - createdTimestamp;
    const mins = Math.floor(ageMs / 60000);
    const hours = Math.floor(mins / 60);
    if (hours > 0) return `${hours}h ${mins % 60}m`;
    return `${mins}m`;
  }

  /**
   * Alert on BUY execution - RICH FORMAT
   */
  async alertBuy(alertCard, decision, momentumData) {
    if (!this.webhookUrl) return;

    const mintAddress = alertCard.mintAddress;
    const tokenName = alertCard.tokenName || 'Unknown';
    const tokenSymbol = alertCard.tokenSymbol || '???';
    const solPrice = config.solPriceUSD || 200;

    // Get trading intelligence
    const intel = alertCard.tradingIntelligence || {};
    const rugRisk = intel.rugRisk || {};
    const whaleRisk = intel.whaleRisk || {};
    const buyerQuality = intel.buyerQuality || 'Unknown';

    // Calculate risk display
    const riskLevel = rugRisk.level || 'MEDIUM';
    const riskDisplay = this.getRiskDisplay(riskLevel);

    // Market data
    const mcapSOL = alertCard.marketCapSOL || 0;
    const mcapUSD = mcapSOL * solPrice;
    const priceUSD = alertCard.priceUSD || 0;

    // Momentum data
    const momentum = momentumData?.momentum || {};

    // Build AI Analysis bullets
    const aiAnalysis = [];
    
    // Add momentum trend
    if (momentum.trend) {
      const trendEmoji = momentum.trend === 'rising' || momentum.trend === 'pumping' ? '📈' : 
                         momentum.trend === 'stable' ? '➡️' : '📉';
      aiAnalysis.push(`${trendEmoji} Momentum: ${momentum.trend.toUpperCase()}`);
    }

    // Add buyer quality
    const qualityEmoji = buyerQuality === 'Organic' || buyerQuality === 'Smart' ? '✅' : 
                         buyerQuality === 'Mixed' ? '⚠️' : '❌';
    aiAnalysis.push(`${qualityEmoji} Buyer Quality: ${buyerQuality}`);

    // Add signals summary
    if (alertCard.signals && alertCard.signals.length > 0) {
      const topSignals = alertCard.signals
        .filter(s => s.decayMultiplier > 0.5)
        .slice(0, 2)
        .map(s => s.type.replace(/_/g, ' ').toLowerCase());
      if (topSignals.length > 0) {
        aiAnalysis.push(`🎯 Signals: ${topSignals.join(', ')}`);
      }
    }

    // Add meta trend
    if (alertCard.metaTrend) {
      aiAnalysis.push(`🔥 Meta: ${alertCard.metaTrend}`);
    }

    // Build embed
    const embed = {
      title: `💎 BUY EXECUTED 💎`,
      description: `**${tokenName}** (${tokenSymbol})`,
      color: riskDisplay.color,
      fields: [
        // Row 1: Action Header
        {
          name: `${riskDisplay.emoji} ${riskDisplay.text}`,
          value: `Score: **${alertCard.compositeScore || 0}/100** | Confidence: **${decision.confidence || 0}%**`,
          inline: false
        },
        // Row 2: Market Data
        {
          name: '📊 Market Data',
          value: [
            `💰 Price: ${this.formatPrice(priceUSD)}`,
            `📈 MCap: ${this.formatMcap(mcapUSD)}`,
            `💧 Liq: ${this.formatMcap(mcapUSD * 0.1)}` // Estimate
          ].join('\n'),
          inline: true
        },
        // Row 3: Token Info
        {
          name: '🪙 Token Info',
          value: [
            `⏱️ Age: ${this.getTokenAge(alertCard.created)}`,
            `👥 Holders: ${alertCard.holderCount || '?'}`,
            `⚡ Velocity: ${alertCard.txVelocity?.toFixed(1) || '0'}/10s`
          ].join('\n'),
          inline: true
        },
        // Row 4: Trading Activity
        {
          name: '📈 Trading Activity',
          value: [
            `🐋 Whales: ${whaleRisk.whaleCount || 0}`,
            `📊 10s: ${momentum.change10s?.toFixed(1) || '0'}%`,
            `📊 1m: ${momentum.change1m?.toFixed(1) || '0'}%`
          ].join('\n'),
          inline: true
        },
        // Row 5: AI Analysis
        {
          name: '🤖 AI Analysis',
          value: aiAnalysis.length > 0 ? aiAnalysis.join('\n') : '• Analyzing...',
          inline: false
        },
        // Row 6: Position Info
        {
          name: '💼 Position',
          value: `Size: **${decision.params?.size?.toFixed(3) || '0.5'} SOL** (~${this.formatMcap((decision.params?.size || 0.5) * solPrice)})`,
          inline: false
        },
        // Row 7: Contract Address
        {
          name: '📋 Contract Address',
          value: `\`${mintAddress}\``,
          inline: false
        },
        // Row 8: Quick Links
        {
          name: '🔗 Quick Links',
          value: `[Axiom](https://axiom.trade/meme/${mintAddress}?chain=sol) | [Photon](https://photon-sol.tinyastro.io/en/lp/${mintAddress}) | [DexScreener](https://dexscreener.com/solana/${mintAddress}) | [Pump.fun](https://pump.fun/${mintAddress})`,
          inline: false
        }
      ],
      footer: {
        text: `TrencherBot v1.0 • ${new Date().toLocaleTimeString()}`
      },
      timestamp: new Date().toISOString()
    };

    await this.send(embed);
    logSuccess(`📱 [DISCORD] BUY alert sent: ${tokenName}`);
  }

  /**
   * Alert on SELL execution - RICH FORMAT
   */
  async alertSell(position, trigger, pnlPercent, pnlSOL) {
    if (!this.webhookUrl) return;

    const tokenName = position.tokenName || 'Unknown';
    const tokenSymbol = position.tokenSymbol || '???';
    const mintAddress = position.mintAddress;
    const solPrice = config.solPriceUSD || 200;

    // Determine color and emoji based on P&L
    let color, headerEmoji, resultText;
    if (pnlPercent >= 100) {
      color = 0x00ff00; headerEmoji = '🚀🚀🚀'; resultText = 'MASSIVE WIN';
    } else if (pnlPercent >= 50) {
      color = 0x00ff00; headerEmoji = '🚀🚀'; resultText = 'BIG WIN';
    } else if (pnlPercent >= 20) {
      color = 0x90EE90; headerEmoji = '🚀'; resultText = 'PROFIT';
    } else if (pnlPercent >= 0) {
      color = 0xffff00; headerEmoji = '✅'; resultText = 'BREAKEVEN';
    } else if (pnlPercent >= -15) {
      color = 0xffa500; headerEmoji = '⚠️'; resultText = 'SMALL LOSS';
    } else if (pnlPercent >= -30) {
      color = 0xff6600; headerEmoji = '📉'; resultText = 'LOSS';
    } else {
      color = 0xff0000; headerEmoji = '🛑'; resultText = 'STOPPED OUT';
    }

    // Format P&L
    const pnlSign = pnlPercent >= 0 ? '+' : '';
    const pnlStr = `${pnlSign}${pnlPercent.toFixed(1)}%`;
    const solStr = `${pnlSign}${pnlSOL?.toFixed(4) || '0'} SOL`;
    const usdStr = `${pnlSign}$${((pnlSOL || 0) * solPrice).toFixed(2)}`;

    // Trigger descriptions
    const triggerMap = {
      'stop_loss': { emoji: '🛑', text: 'Stop Loss Hit' },
      'take_profit': { emoji: '💰', text: 'Take Profit Hit' },
      'trailing_stop': { emoji: '📉', text: 'Trailing Stop Hit' },
      'rug_pattern': { emoji: '🚨', text: 'Rug Pattern Detected' },
      'crash_detection': { emoji: '💥', text: 'Crash Detected' },
      'time_limit': { emoji: '⏰', text: 'Time Limit Reached' },
      'momentum_dying': { emoji: '📉', text: 'Momentum Died' },
      'manual': { emoji: '👤', text: 'Manual Exit' }
    };
    const triggerInfo = triggerMap[trigger] || { emoji: '📤', text: trigger || 'Exit' };

    // Calculate hold time
    const holdTimeMs = Date.now() - (position.entryTime || Date.now());
    const holdMins = Math.floor(holdTimeMs / 60000);
    const holdSecs = Math.floor((holdTimeMs % 60000) / 1000);
    const holdTimeStr = holdMins > 0 ? `${holdMins}m ${holdSecs}s` : `${holdSecs}s`;

    const embed = {
      title: `${headerEmoji} ${resultText}: ${tokenName} (${tokenSymbol})`,
      color: color,
      fields: [
        // P&L Summary
        {
          name: '💵 Profit/Loss',
          value: `**${pnlStr}**\n${solStr}\n${usdStr}`,
          inline: true
        },
        // Exit Trigger
        {
          name: `${triggerInfo.emoji} Exit Trigger`,
          value: triggerInfo.text,
          inline: true
        },
        // Hold Time
        {
          name: '⏱️ Hold Time',
          value: holdTimeStr,
          inline: true
        },
        // Price Movement
        {
          name: '📊 Price Movement',
          value: [
            `Entry: ${position.entryPriceSOL?.toExponential(2) || '?'} SOL`,
            `Exit: ${position.currentPriceSOL?.toExponential(2) || '?'} SOL`,
            `High: +${position.highPnlPercent?.toFixed(1) || '0'}%`
          ].join('\n'),
          inline: true
        },
        // Position Size
        {
          name: '💼 Position',
          value: `${position.amountSOL?.toFixed(3) || '?'} SOL`,
          inline: true
        },
        // Chart Link
        {
          name: '📈 Chart',
          value: `[View on DexScreener](https://dexscreener.com/solana/${mintAddress})`,
          inline: true
        }
      ],
      footer: {
        text: `TrencherBot • ${new Date().toLocaleTimeString()}`
      },
      timestamp: new Date().toISOString()
    };

    await this.send(embed);
    logSuccess(`📱 [DISCORD] SELL alert sent: ${tokenName} (${pnlStr})`);
  }

  /**
   * Alert on BLOCKED buy - shows why safety prevented it
   */
  async alertBlocked(alertCard, reason, momentum) {
    if (!this.webhookUrl) return;

    const tokenName = alertCard.tokenName || 'Unknown';
    const tokenSymbol = alertCard.tokenSymbol || '???';
    const mintAddress = alertCard.mintAddress;

    // Build momentum breakdown
    const momentumLines = [];
    if (momentum) {
      if (momentum.change10s !== null && momentum.change10s !== undefined) {
        const emoji = momentum.change10s < -5 ? '🔴' : momentum.change10s < 0 ? '🟡' : '🟢';
        momentumLines.push(`${emoji} 10s: ${momentum.change10s.toFixed(1)}%`);
      }
      if (momentum.change30s !== null && momentum.change30s !== undefined) {
        const emoji = momentum.change30s < -10 ? '🔴' : momentum.change30s < 0 ? '🟡' : '🟢';
        momentumLines.push(`${emoji} 30s: ${momentum.change30s.toFixed(1)}%`);
      }
      if (momentum.change1m !== null && momentum.change1m !== undefined) {
        const emoji = momentum.change1m < -15 ? '🔴' : momentum.change1m < 0 ? '🟡' : '🟢';
        momentumLines.push(`${emoji} 1m: ${momentum.change1m.toFixed(1)}%`);
      }
      if (momentum.changeFromHigh !== null && momentum.changeFromHigh !== undefined) {
        const emoji = momentum.changeFromHigh < -30 ? '🔴' : momentum.changeFromHigh < -15 ? '🟡' : '🟢';
        momentumLines.push(`${emoji} From ATH: ${momentum.changeFromHigh.toFixed(1)}%`);
      }
    }

    const embed = {
      title: `🚫 BUY BLOCKED: ${tokenName} (${tokenSymbol})`,
      description: `**Safety system prevented this buy**`,
      color: 0x808080, // Gray
      fields: [
        {
          name: '❌ Block Reason',
          value: reason || 'Momentum validation failed',
          inline: false
        },
        {
          name: '📊 Token Score',
          value: `${alertCard.compositeScore || '?'}/100`,
          inline: true
        },
        {
          name: '📈 Trend',
          value: momentum?.trend?.toUpperCase() || 'UNKNOWN',
          inline: true
        },
        {
          name: '👥 Holders',
          value: `${alertCard.holderCount || '?'}`,
          inline: true
        }
      ],
      footer: {
        text: '🛡️ Safety system protected you from potential loss'
      },
      timestamp: new Date().toISOString()
    };

    // Add momentum breakdown if available
    if (momentumLines.length > 0) {
      embed.fields.push({
        name: '📉 Price Changes',
        value: momentumLines.join('\n'),
        inline: false
      });
    }

    // Add link to chart
    embed.fields.push({
      name: '📈 Chart',
      value: `[View on DexScreener](https://dexscreener.com/solana/${mintAddress})`,
      inline: false
    });

    await this.send(embed);
    logInfo(`📱 [DISCORD] BLOCKED alert sent: ${tokenName}`);
  }

  /**
   * Alert on RUNNER detection (2x, 5x, 10x tokens)
   */
  async alertRunner(runnerData) {
    if (!this.webhookUrl) return;

    const { type, mintAddress, tokenName, tokenSymbol, mcap, multiplier, holders, holderGrowth, message } = runnerData;
    const solPrice = config.solPriceUSD || 200;

    // Choose color and title based on multiplier
    let color, headerEmoji, title;
    if (multiplier >= 10) {
      color = 0xff0000; headerEmoji = '🚀🚀🚀'; title = `${multiplier}X RUNNER DETECTED`;
    } else if (multiplier >= 5) {
      color = 0xff6600; headerEmoji = '🚀🚀'; title = `${multiplier}X RUNNER DETECTED`;
    } else if (multiplier >= 2) {
      color = 0xffcc00; headerEmoji = '🚀'; title = `${multiplier}X RUNNER DETECTED`;
    } else if (type === 'ATH_BREAKOUT') {
      color = 0x00ffff; headerEmoji = '📈'; title = 'ATH BREAKOUT';
    } else if (type === 'HOLDER_SURGE') {
      color = 0x9900ff; headerEmoji = '👥'; title = 'HOLDER SURGE';
    } else {
      color = 0x00ff00; headerEmoji = '🏃'; title = 'RUNNER DETECTED';
    }

    const embed = {
      title: `${headerEmoji} ${title}`,
      description: `**${tokenName}** (${tokenSymbol || '???'})`,
      color: color,
      fields: [
        {
          name: '📊 Market Data',
          value: [
            `💰 MCap: ${this.formatMcap(mcap)}`,
            `👥 Holders: ${holders || '?'}`,
            multiplier ? `📈 Multiple: **${multiplier}x**` : null
          ].filter(Boolean).join('\n'),
          inline: true
        }
      ],
      timestamp: new Date().toISOString()
    };

    // Add holder growth if present
    if (holderGrowth) {
      embed.fields.push({
        name: '📈 Growth',
        value: `+${holderGrowth} holders in 10min`,
        inline: true
      });
    }

    // Add description/message
    if (message) {
      embed.fields.push({
        name: '📝 Details',
        value: message,
        inline: false
      });
    }

    // Add contract address
    embed.fields.push({
      name: '📋 Contract',
      value: `\`${mintAddress}\``,
      inline: false
    });

    // Add quick links
    embed.fields.push({
      name: '🔗 Quick Links',
      value: `[Axiom](https://axiom.trade/meme/${mintAddress}?chain=sol) | [Photon](https://photon-sol.tinyastro.io/en/lp/${mintAddress}) | [DexScreener](https://dexscreener.com/solana/${mintAddress})`,
      inline: false
    });

    embed.footer = {
      text: `TrencherBot Runner Detection • ${new Date().toLocaleTimeString()}`
    };

    await this.send(embed);
    logSuccess(`📱 [DISCORD] RUNNER alert sent: ${tokenName} (${type})`);
  }

  /**
   * Alert session stats
   */
  async alertStats(stats) {
    if (!this.webhookUrl) return;

    const winRate = stats.totalTrades > 0 ? 
      ((stats.wins / stats.totalTrades) * 100).toFixed(1) : '0';

    const embed = {
      title: '📊 Paper Trading Session Stats',
      color: stats.totalPnLSOL >= 0 ? 0x00ff00 : 0xff0000,
      fields: [
        { name: '💰 Total P&L', value: `${stats.totalPnLSOL >= 0 ? '+' : ''}${stats.totalPnLSOL?.toFixed(4) || '0'} SOL`, inline: true },
        { name: '📈 Win Rate', value: `${winRate}%`, inline: true },
        { name: '🎯 Trades', value: `${stats.totalTrades || 0}`, inline: true },
        { name: '✅ Wins', value: `${stats.wins || 0}`, inline: true },
        { name: '❌ Losses', value: `${stats.losses || 0}`, inline: true },
        { name: '💵 Balance', value: `${stats.balance?.toFixed(4) || '?'} SOL`, inline: true }
      ],
      footer: { text: `Profit Factor: ${stats.profitFactor?.toFixed(2) || 'N/A'}` },
      timestamp: new Date().toISOString()
    };

    await this.send(embed);
    logInfo('📱 [DISCORD] Stats alert sent');
  }

  /**
   * Alert when trailing stop is auto-armed or tightened
   */
  async alertProtection(data) {
    if (!this.webhookUrl) return;

    const { mintAddress, tokenName, pnlPercent, trailPercent, type, oldTrailPercent } = data;
    const solPrice = config.solPriceUSD || 200;

    let title, description, color;

    if (type === 'TIGHTENED') {
      title = `🔒 TRAIL TIGHTENED: ${tokenName}`;
      description = `Trailing stop tightened to protect larger gains`;
      color = 0x9900ff; // Purple
    } else {
      title = `🛡️ PROTECTION ARMED: ${tokenName}`;
      description = `Smart profit protection auto-activated`;
      color = 0x00ccff; // Cyan
    }

    const embed = {
      title,
      description,
      color,
      fields: [
        {
          name: '📈 Current P&L',
          value: `**+${pnlPercent?.toFixed(1) || '?'}%**`,
          inline: true
        },
        {
          name: '🛡️ Trail Distance',
          value: type === 'TIGHTENED' 
            ? `${oldTrailPercent}% → **${trailPercent}%**`
            : `**${trailPercent}%** from high`,
          inline: true
        },
        {
          name: '📋 What This Means',
          value: type === 'TIGHTENED'
            ? `If price drops ${trailPercent}% from the high, position will auto-exit`
            : `At +${pnlPercent?.toFixed(0)}%, trailing stop armed. If price drops ${trailPercent}% from high, auto-exit triggers`,
          inline: false
        },
        {
          name: '📍 Contract',
          value: `\`${mintAddress}\``,
          inline: false
        }
      ],
      footer: { text: `TrencherBot Smart Protection • ${new Date().toLocaleTimeString()}` },
      timestamp: new Date().toISOString()
    };

    try {
      await this.send(embed);
      logSuccess(`📱 [DISCORD] Protection alert sent: ${tokenName} (${type || 'ARMED'})`);
    } catch (error) {
      logError(`Discord protection alert failed: ${error.message}`);
    }
  }

  /**
   * Send embed to Discord
   */
  async send(embed) {
    if (!this.webhookUrl) return;

    try {
      await axios.post(this.webhookUrl, { embeds: [embed] });
    } catch (error) {
      logError(`Discord send failed: ${error.message}`);
    }
  }

  /**
   * Test webhook with updated message
   */
  async test() {
    if (!this.webhookUrl) {
      logWarning('No webhook configured');
      return false;
    }

    const embed = {
      title: '💎 TrencherBot Connected 💎',
      description: 'Your paper trading alerts are now active!',
      color: 0x00ff00,
      fields: [
        {
          name: '📬 Alert Types',
          value: [
            '🟢 **BUY** - Full market data, risk assessment, AI analysis',
            '💰 **SELL** - P&L, exit trigger, hold time',
            '🚫 **BLOCKED** - Safety prevented bad trades',
            '🚀 **RUNNERS** - 2x, 5x, 10x detections',
            '🛡️ **PROTECTION** - Auto-armed trailing stops'
          ].join('\n'),
          inline: false
        },
        {
          name: '🛡️ Safety Systems',
          value: 'Momentum Validator: **ACTIVE**\nDump Detection: **ACTIVE**',
          inline: true
        },
        {
          name: '📊 Mode',
          value: 'Paper Trading\nReal-time Alerts',
          inline: true
        }
      ],
      footer: { text: 'TrencherBot v1.0 • Ready to trade' },
      timestamp: new Date().toISOString()
    };

    try {
      await axios.post(this.webhookUrl, { embeds: [embed] });
      logSuccess('✅ Paper trade Discord test successful');
      return true;
    } catch (error) {
      logError(`Discord test failed: ${error.message}`);
      return false;
    }
  }

  getStatus() {
    return { configured: !!this.webhookUrl };
  }
}

export const paperTradeNotifier = new PaperTradeNotifier();
export default paperTradeNotifier;
