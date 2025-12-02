import metaTrendTracker from '../analysis/metaTrendTracker.js';
import tokenTracker from '../analysis/tokenTracker.js';
import { tradeOutcomeTracker } from '../learning/tradeOutcomeTracker.js';
import { logInfo, logSuccess } from '../utils/logger.js';
import tradeRecommender from './tradeRecommender.js';
import tradeExecutionWorkflow from './tradeExecutionWorkflow.js';
import portfolioManager from './portfolioManager.js';

/**
 * Process natural language commands and queries about market state
 */

export class CommandProcessor {
  constructor() {
    this.commands = {
      'status': this.getSystemStatus.bind(this),
      'hot': this.getHotMetas.bind(this),
      'opportunities': this.getBestOpportunities.bind(this),
      'meta': this.getMetaDetails.bind(this),
      'performance': this.getPerformanceStats.bind(this),
      'position': this.getPositionStatus.bind(this),
      'learning': this.getLearningInsights.bind(this),
      'recommendations': this.getRecommendations.bind(this),
      'portfolio': this.getPortfolioSummary.bind(this),
      'trade': this.handleTradeCommand.bind(this),
      'workflow': this.handleWorkflowCommand.bind(this),
      'help': this.showHelp.bind(this)
    };
  }

  /**
   * Process a text command
   */
  async processCommand(commandText) {
    const words = commandText.toLowerCase().trim().split(' ');
    const command = words[0];
    const args = words.slice(1);

    if (!this.commands[command]) {
      return `❓ Unknown command: ${command}. Type 'help' for available commands.`;
    }

    return await this.commands[command](args);
  }

  /**
   * Get overall system status
   */
  async getSystemStatus(args) {
    const trackerStats = tokenTracker.getStats();
    const metaStats = metaTrendTracker.getTrendSummary();
    
    let response = '📊 SYSTEM STATUS\n\n';
    response += `Active Meta Trends: ${metaStats.totalActive}\n`;
    response += `  Critical: ${metaStats.critical}\n`;
    response += `  Hot: ${metaStats.hot}\n`;
    response += `  Emerging: ${metaStats.emerging}\n\n`;
    
    response += `Token Tracking:\n`;
    response += `  Awaiting Viability: ${trackerStats.viabilityQueue}\n`;
    response += `  Light Monitoring: ${trackerStats.lightMonitoring}\n`;
    response += `  Active Monitoring: ${trackerStats.activeMonitoring}\n`;
    response += `  Filtered Out: ${trackerStats.filtered}\n\n`;
    
    const activePositions = tradeOutcomeTracker.activePositions.size;
    response += `Active Positions: ${activePositions}\n`;
    
    return response;
  }

  /**
   * Get hot meta trends
   */
  async getHotMetas(args) {
    const activeMetas = metaTrendTracker.getActiveTrends();
    
    if (activeMetas.length === 0) {
      return '📊 No active meta trends detected right now. Market is quiet.';
    }

    let response = '🔥 ACTIVE META TRENDS\n\n';
    
    const criticalMetas = activeMetas.filter(m => m.status === 'critical');
    const hotMetas = activeMetas.filter(m => m.status === 'hot');
    const emergingMetas = activeMetas.filter(m => m.status === 'emerging');
    
    if (criticalMetas.length > 0) {
      response += '🚨 CRITICAL:\n';
      criticalMetas.forEach(meta => {
        const ageMinutes = Math.round((Date.now() - meta.startedAt) / 60000);
        const velocity = meta.tokensMatched.length / Math.max(1, ageMinutes);
        
        response += `  • ${meta.name}: ${meta.tokensMatched.length} tokens\n`;
        response += `    Age: ${ageMinutes}min | Velocity: ${velocity.toFixed(1)}/min\n`;
      });
      response += '\n';
    }
    
    if (hotMetas.length > 0) {
      response += '🔥 HOT:\n';
      hotMetas.forEach(meta => {
        response += `  • ${meta.name}: ${meta.tokensMatched.length} tokens\n`;
      });
      response += '\n';
    }
    
    if (emergingMetas.length > 0 && emergingMetas.length <= 3) {
      response += '📈 EMERGING:\n';
      emergingMetas.slice(0, 3).forEach(meta => {
        response += `  • ${meta.name}: ${meta.tokensMatched.length} tokens\n`;
      });
    }
    
    return response;
  }

  /**
   * Get best current opportunities
   */
  async getBestOpportunities(args) {
    const activeTokens = tokenTracker.getActivelyMonitoredTokens();
    
    if (activeTokens.length === 0) {
      return '💼 No tokens in active monitoring right now. Waiting for opportunities...';
    }

    // Sort by opportunity score
    const sorted = activeTokens
      .filter(t => t.opportunityScore && t.opportunityScore >= 65)
      .sort((a, b) => b.opportunityScore - a.opportunityScore)
      .slice(0, 5);

    if (sorted.length === 0) {
      return '💼 No high-scoring opportunities at the moment (minimum 65/100 score).';
    }

    let response = '🎯 BEST OPPORTUNITIES\n\n';
    
    sorted.forEach((token, index) => {
      response += `${index + 1}. ${token.token.name}\n`;
      response += `   Score: ${token.opportunityScore}/100 (${token.opportunityGrade})\n`;
      response += `   Meta: ${token.metaTrend || 'N/A'} (${token.trendStatus || 'N/A'})\n`;
      response += `   Position: #${token.positionInTrend || 'N/A'} in trend\n`;
      if (token.buyerComposition) {
        response += `   Buyer Quality: ${token.buyerComposition.quality}\n`;
      }
      response += '\n';
    });
    
    return response;
  }

  /**
   * Get details about a specific meta
   */
  async getMetaDetails(args) {
    const metaName = args.join(' ');
    
    if (!metaName) {
      return '❓ Please specify a meta trend name. Example: "meta south park"';
    }

    const meta = this.findTrendByName(metaName);
    
    if (!meta) {
      return `❓ Meta trend "${metaName}" not found. It may have ended or never existed.`;
    }

    const ageMinutes = Math.round((Date.now() - meta.startedAt) / 60000);
    const velocity = meta.tokensMatched.length / Math.max(1, ageMinutes);

    let response = `📊 META DETAILS: ${meta.name}\n\n`;
    response += `Status: ${meta.status.toUpperCase()}\n`;
    response += `Tokens Matched: ${meta.tokensMatched.length}\n`;
    response += `Age: ${ageMinutes} minutes\n`;
    response += `Velocity: ${velocity.toFixed(1)} tokens/min\n`;
    response += `Description: ${meta.description || 'N/A'}\n\n`;
    
    if (meta.tokensMatched.length > 0) {
      response += `Recent Tokens:\n`;
      meta.tokensMatched.slice(-5).forEach(token => {
        response += `  • ${token.name}\n`;
      });
    }
    
    return response;
  }

  /**
   * Find a trend by name (case-insensitive partial match)
   */
  findTrendByName(name) {
    const trends = metaTrendTracker.getActiveTrends();
    const lowercaseName = name.toLowerCase();
    
    return trends.find(trend => 
      trend.name.toLowerCase().includes(lowercaseName)
    );
  }

  /**
   * Get performance statistics
   */
  async getPerformanceStats(args) {
    const analysis = tradeOutcomeTracker.analyzeSignalPerformance();
    
    if (!analysis) {
      return '📊 Insufficient trade data for performance analysis (need 10+ completed trades).';
    }

    let response = '📈 PERFORMANCE STATISTICS\n\n';
    response += `Total Trades: ${analysis.totalTrades}\n`;
    response += `Win Rate: ${analysis.winRate.toFixed(1)}%\n\n`;
    
    response += `Signal Correlation:\n`;
    response += `  Winners avg score: ${analysis.avgScoreWinners.toFixed(1)}/100\n`;
    response += `  Losers avg score: ${analysis.avgScoreLosers.toFixed(1)}/100\n`;
    response += `  Winners avg position: #${analysis.avgPositionWinners.toFixed(1)}\n`;
    response += `  Losers avg position: #${analysis.avgPositionLosers.toFixed(1)}\n\n`;
    
    response += `Buyer Quality Win Rates:\n`;
    response += `  Excellent: ${analysis.excellentBuyerWinRate.toFixed(1)}%\n`;
    response += `  Good: ${analysis.goodBuyerWinRate.toFixed(1)}%\n`;
    response += `  Mixed: ${analysis.mixedBuyerWinRate.toFixed(1)}%\n`;
    response += `  Poor: ${analysis.poorBuyerWinRate.toFixed(1)}%\n`;
    
    return response;
  }

  /**
   * Get active position status
   */
  async getPositionStatus(args) {
    const positions = Array.from(tradeOutcomeTracker.activePositions.values());
    
    if (positions.length === 0) {
      return '💼 No active positions currently.';
    }

    let response = '💼 ACTIVE POSITIONS\n\n';
    
    positions.forEach((pos, index) => {
      const holdTime = Math.floor((Date.now() - pos.entryTime) / 60000);
      response += `${index + 1}. ${pos.tokenName}\n`;
      response += `   Entry: $${pos.entryPrice} | Hold Time: ${holdTime}min\n`;
      response += `   Score at Entry: ${pos.opportunityScore}/100\n`;
      response += `   Meta: ${pos.metaTrend || 'N/A'} (pos #${pos.positionInTrend || 'N/A'})\n\n`;
    });
    
    return response;
  }

  /**
   * Get learning insights
   */
  async getLearningInsights(args) {
    const recommendations = tradeOutcomeTracker.getThresholdRecommendations();
    
    if (!recommendations || recommendations.length === 0) {
      return '🧠 No learning insights available yet. System needs more trade data to generate recommendations.';
    }

    let response = '🧠 LEARNING INSIGHTS\n\n';
    
    recommendations.forEach(rec => {
      response += `• ${rec.reason}\n`;
      if (rec.recommended) {
        response += `  Suggested: ${rec.current} → ${rec.recommended}\n`;
      }
      response += '\n';
    });
    
    return response;
  }

  /**
   * Show available commands
   */
  /**
   * Get active trade recommendations
   */
  async getRecommendations(args) {
    const activeRecommendations = tradeRecommender.getActiveRecommendations();
    
    if (activeRecommendations.length === 0) {
      return '📝 No active trade recommendations at the moment.';
    }
    
    let response = '📝 ACTIVE TRADE RECOMMENDATIONS\n\n';
    
    activeRecommendations.forEach((rec, index) => {
      response += `#${rec.id}: ${rec.tokenName} (${rec.confidenceLevel} confidence)\n`;
      response += `   Score: ${rec.opportunityScore}/100 (${rec.scoreGrade})\n`;
      response += `   Entry: $${rec.currentPrice.toFixed(8)} | Position Size: ${rec.suggestedPositionSize}%\n`;
      response += `   Stop: $${rec.suggestedStopLoss.toFixed(8)} | Target: $${rec.suggestedTakeProfit.toFixed(8)}\n\n`;
      
      // Add workflow command hint
      response += `   To execute: workflow start ${rec.id}\n\n`;
    });
    
    return response;
  }

  /**
   * Get portfolio summary
   */
  async getPortfolioSummary(args) {
    const summary = portfolioManager.getPortfolioSummary();
    
    let response = '💼 PORTFOLIO SUMMARY\n\n';
    
    response += `Capital Allocation: ${summary.allocatedCapital.toFixed(1)}% allocated, ${summary.availableCapital.toFixed(1)}% available\n`;
    response += `Open Positions: ${summary.openPositions}\n`;
    
    if (summary.totalPnLPercent !== 0) {
      const pnlSymbol = summary.totalPnLPercent > 0 ? '+' : '';
      response += `Overall P&L: ${pnlSymbol}${summary.totalPnLPercent.toFixed(2)}%\n\n`;
    }
    
    // Show meta exposure
    if (summary.metaExposure.length > 0) {
      response += 'Meta Exposure:\n';
      summary.metaExposure.forEach(me => {
        response += `   ${me.meta}: ${me.exposure.toFixed(1)}%\n`;
      });
      response += '\n';
    }
    
    // Show active positions
    if (summary.positions.length > 0) {
      response += 'Active Positions:\n';
      summary.positions.forEach(pos => {
        const pnlSymbol = pos.currentPnLPercent > 0 ? '+' : '';
        response += `   ${pos.tokenName}: ${pnlSymbol}${pos.currentPnLPercent.toFixed(2)}% (${pos.allocation.toFixed(1)}% allocation)\n`;
      });
      response += '\n';
    }
    
    // Show recommendations if any
    if (summary.recommendations.length > 0) {
      response += '📊 Recommendations:\n';
      summary.recommendations.forEach(rec => {
        response += `   • ${rec.message}\n`;
      });
    }
    
    return response;
  }

  /**
   * Handle trade commands (trade entry/exit)
   */
  async handleTradeCommand(args) {
    if (args.length < 1) {
      return 'Usage: trade [entry/exit/list] [parameters]';
    }
    
    const subCommand = args[0];
    
    if (subCommand === 'list') {
      // Get active positions from portfolio
      const summary = portfolioManager.getPortfolioSummary();
      
      if (summary.positions.length === 0) {
        return '💼 No active trades at the moment.';
      }
      
      let response = '💼 ACTIVE TRADES\n\n';
      
      summary.positions.forEach(pos => {
        const pnlSymbol = pos.currentPnLPercent > 0 ? '+' : '';
        response += `ID #${pos.id}: ${pos.tokenName}\n`;
        response += `   P&L: ${pnlSymbol}${pos.currentPnLPercent.toFixed(2)}%\n`;
        response += `   Allocation: ${pos.allocation.toFixed(1)}% of portfolio\n`;
        response += `   Meta: ${pos.meta || 'N/A'}\n\n`;
      });
      
      return response;
    }
    
    return 'Usage: trade list (other trade commands coming soon)';
  }

  /**
   * Handle workflow commands (execution workflows)
   */
  async handleWorkflowCommand(args) {
    if (args.length < 1) {
      return 'Usage: workflow [start/status/update/list] [parameters]';
    }
    
    const subCommand = args[0];
    
    if (subCommand === 'list') {
      // List all active workflows
      const workflows = tradeExecutionWorkflow.getAllWorkflows()
        .filter(wf => wf.status === 'active');
      
      if (workflows.length === 0) {
        return '🚫 No active trade execution workflows.';
      }
      
      let response = '🚀 ACTIVE TRADE WORKFLOWS\n\n';
      
      workflows.forEach(wf => {
        response += `ID #${wf.id}: ${wf.tokenName} (${wf.stage})\n`;
        if (wf.entryComplete) {
          const pnlSymbol = wf.currentPnLPercent > 0 ? '+' : '';
          response += `   Current: $${wf.currentPrice.toFixed(8)} (${pnlSymbol}${wf.currentPnLPercent.toFixed(2)}%)\n`;
          response += `   Entry: $${wf.entryPrice.toFixed(8)} | Stop: $${wf.stopLossPrice.toFixed(8)} | TP: $${wf.takeProfitPrice.toFixed(8)}\n`;
        } else {
          response += `   Target Entry: $${wf.targetEntryPrice.toFixed(8)} | Current: $${wf.currentPrice.toFixed(8)}\n`;
        }
        response += '\n';
      });
      
      return response;
    }
    
    if (subCommand === 'start') {
      // Start a new workflow from recommendation
      if (args.length < 2) {
        return 'Usage: workflow start [recommendation_id] [risk_profile=standard]';
      }
      
      const recId = parseInt(args[1]);
      if (isNaN(recId)) {
        return '❌ Invalid recommendation ID. Must be a number.';
      }
      
      // Optional risk profile
      let riskProfile = 'standard';
      if (args.length >= 3 && ['conservative', 'standard', 'aggressive'].includes(args[2])) {
        riskProfile = args[2];
      }
      
      // Start the workflow
      const workflow = await tradeExecutionWorkflow.startWorkflow(recId, riskProfile);
      
      if (!workflow) {
        return `❌ Failed to start workflow for recommendation #${recId}. The recommendation may be expired or invalid.`;
      }
      
      return `🚀 Started execution workflow #${workflow.id} for ${workflow.tokenName}!\n\nTarget Entry: $${workflow.targetEntryPrice.toFixed(8)}\nPosition Size: ${workflow.positionSize.toFixed(1)}% (${riskProfile} risk profile)\nSet stop loss at $${workflow.stopLossPrice.toFixed(8)}\nSet take profit at $${workflow.takeProfitPrice.toFixed(8)}\n\nThe system will notify you when price is near entry target.`;
    }
    
    if (subCommand === 'status') {
      // Show status of a specific workflow
      if (args.length < 2) {
        return 'Usage: workflow status [workflow_id]';
      }
      
      const workflowId = parseInt(args[1]);
      if (isNaN(workflowId)) {
        return '❌ Invalid workflow ID. Must be a number.';
      }
      
      const workflow = tradeExecutionWorkflow.getWorkflowById(workflowId);
      if (!workflow) {
        return `❌ Workflow #${workflowId} not found.`;
      }
      
      let response = `🚀 WORKFLOW #${workflow.id}: ${workflow.tokenName}\n\n`;
      response += `Stage: ${workflow.stage.toUpperCase()}\n`;
      response += `Status: ${workflow.status.toUpperCase()}\n`;
      response += `Risk Profile: ${workflow.riskProfile.toUpperCase()}\n`;
      response += `Position Size: ${workflow.positionSize.toFixed(1)}% of portfolio\n\n`;
      
      response += `Current Price: $${workflow.currentPrice.toFixed(8)}\n`;
      
      if (workflow.entryComplete) {
        response += `Entry Price: $${workflow.entryPrice.toFixed(8)}\n`;
        response += `Stop Loss: $${workflow.stopLossPrice.toFixed(8)}\n`;
        response += `Take Profit: $${workflow.takeProfitPrice.toFixed(8)}\n\n`;
        
        const pnlSymbol = workflow.currentPnLPercent > 0 ? '+' : '';
        response += `Current P&L: ${pnlSymbol}${workflow.currentPnLPercent.toFixed(2)}%\n`;
        
        // Add hold time if entry is complete
        if (workflow.entryTime) {
          const holdTimeMs = Date.now() - workflow.entryTime;
          response += `Hold Time: ${tradeExecutionWorkflow.formatHoldTime(holdTimeMs)}\n\n`;
        }
      } else {
        response += `Target Entry: $${workflow.targetEntryPrice.toFixed(8)}\n`;
        response += `Target Stop Loss: $${workflow.stopLossPrice.toFixed(8)}\n`;
        response += `Target Take Profit: $${workflow.takeProfitPrice.toFixed(8)}\n\n`;
      }
      
      // Add action history (last 5 actions)
      if (workflow.actionHistory && workflow.actionHistory.length > 0) {
        response += 'Recent Actions:\n';
        const recentActions = workflow.actionHistory.slice(-5).reverse();
        recentActions.forEach(action => {
          const date = new Date(action.time).toLocaleTimeString();
          response += `   ${date}: ${action.action} - ${action.details}\n`;
        });
      }
      
      return response;
    }
    
    if (subCommand === 'entry') {
      // Record entry for a workflow
      if (args.length < 3) {
        return 'Usage: workflow entry [workflow_id] [entry_price]';
      }
      
      const workflowId = parseInt(args[1]);
      if (isNaN(workflowId)) {
        return '❌ Invalid workflow ID. Must be a number.';
      }
      
      const entryPrice = parseFloat(args[2]);
      if (isNaN(entryPrice) || entryPrice <= 0) {
        return '❌ Invalid entry price. Must be a positive number.';
      }
      
      const success = await tradeExecutionWorkflow.recordEntry(workflowId, entryPrice);
      
      if (!success) {
        return `❌ Failed to record entry for workflow #${workflowId}. The workflow may not exist or entry might already be recorded.`;
      }
      
      return `✅ Successfully recorded entry for workflow #${workflowId} at $${entryPrice.toFixed(8)}! The system will now monitor the position and notify you of key events.`;
    }
    
    if (subCommand === 'exit') {
      // Record exit for a workflow
      if (args.length < 3) {
        return 'Usage: workflow exit [workflow_id] [exit_price] [reason=manual]';
      }
      
      const workflowId = parseInt(args[1]);
      if (isNaN(workflowId)) {
        return '❌ Invalid workflow ID. Must be a number.';
      }
      
      const exitPrice = parseFloat(args[2]);
      if (isNaN(exitPrice) || exitPrice <= 0) {
        return '❌ Invalid exit price. Must be a positive number.';
      }
      
      // Optional exit reason
      const exitReason = args.length >= 4 ? args[3] : 'manual';
      
      const success = await tradeExecutionWorkflow.recordExit(workflowId, exitPrice, Date.now(), exitReason);
      
      if (!success) {
        return `❌ Failed to record exit for workflow #${workflowId}. The workflow may not exist or entry might not be recorded yet.`;
      }
      
      const workflow = tradeExecutionWorkflow.getWorkflowById(workflowId);
      
      let pnlMsg = '';
      if (workflow) {
        const pnlSymbol = workflow.currentPnLPercent > 0 ? '+' : '';
        pnlMsg = `Final P&L: ${pnlSymbol}${workflow.currentPnLPercent.toFixed(2)}%`;
      }
      
      return `✅ Successfully recorded exit for workflow #${workflowId} at $${exitPrice.toFixed(8)}! ${pnlMsg}. The trade will now be added to your trade history for learning.`;
    }
    
    return 'Available workflow commands: list, start, status, entry, exit';
  }

  /**
   * Show available commands
   */
  async showHelp(args) {
    return `
🤖 COMPANION COMMANDS

MARKET INFORMATION:
status        - Show overall system status
hot           - Show active hot meta trends  
opportunities - Show best current opportunities
meta [name]   - Get details about a specific meta

PORTFOLIO & TRADING:
portfolio     - Show portfolio summary and allocations
recommendations - Show active trade recommendations
position      - Show active positions
trade list    - List all active trades
workflow list - List active trade execution workflows

EXECUTION WORKFLOW:
workflow start [rec_id] [risk] - Start execution workflow from recommendation
workflow status [id]  - Get detailed workflow status
workflow entry [id] [price] - Record entry for a workflow
workflow exit [id] [price] - Record exit for a workflow

LEARNING & ANALYTICS:
performance   - Show trading performance stats
learning      - Show learning insights from past trades

HELP:
help          - Show this help message
    `;
  }
}

export const commandProcessor = new CommandProcessor();
export default commandProcessor;
