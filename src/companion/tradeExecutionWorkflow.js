import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { tradeOutcomeTracker } from '../learning/tradeOutcomeTracker.js';
import { notificationManager } from '../notifications/notificationManager.js';
import { fetchTokenMetrics } from '../analysis/marketDataFetcher.js';
import { tradeRecommender } from './tradeRecommender.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';

/**
 * Manages trade execution workflows with step-by-step guidance
 */
export class TradeExecutionWorkflow {
  constructor() {
    this.activeWorkflows = new Map(); // mintAddress -> workflow
    this.nextWorkflowId = 1;
    this.positionSizing = {
      conservativeMultiplier: 0.5,  // Half the recommended size
      standardMultiplier: 1.0,      // Use recommended size
      aggressiveMultiplier: 1.5     // 50% more than recommended
    };
  }

  /**
   * Start a new execution workflow from a recommendation
   */
  async startWorkflow(recommendationId, riskProfile = 'standard') {
    const recommendation = tradeRecommender.getRecommendationById(recommendationId);
    
    if (!recommendation) {
      logWarning(`⚠️ Cannot start workflow - recommendation #${recommendationId} not found or expired`);
      return null;
    }
    
    // Calculate position size based on risk profile
    const basePositionSize = recommendation.suggestedPositionSize;
    const multiplier = this.positionSizing[riskProfile] || this.positionSizing.standardMultiplier;
    const adjustedPositionSize = basePositionSize * multiplier;
    
    // Check if there's already a workflow for this token
    if (this.getWorkflowForToken(recommendation.mintAddress)) {
      logWarning(`⚠️ Workflow already exists for ${recommendation.tokenName}`);
      return this.getWorkflowForToken(recommendation.mintAddress);
    }
    
    // Create new workflow
    const workflow = {
      id: this.nextWorkflowId++,
      mintAddress: recommendation.mintAddress,
      tokenName: recommendation.tokenName,
      recommendationId: recommendationId,
      metaTrend: recommendation.metaTrend,
      trendStatus: recommendation.trendStatus,
      startTime: Date.now(),
      
      // Current state
      stage: 'entry_planning', // entry_planning, entry_ready, entry_executed, monitoring, exit_planning, exit_executed, completed
      lastUpdate: Date.now(),
      
      // Position details
      positionSize: adjustedPositionSize,
      riskProfile,
      entryStrategy: 'limit',  // market, limit, staged
      entryProgress: 0,        // 0-100%
      
      // Price targets
      targetEntryPrice: recommendation.currentPrice,
      currentPrice: recommendation.currentPrice,
      stopLossPrice: recommendation.suggestedStopLoss,
      takeProfitPrice: recommendation.suggestedTakeProfit,
      
      // Status
      status: 'active',
      entryComplete: false,
      exitComplete: false,
      
      // Performance tracking
      entryTime: null,
      exitTime: null,
      entryPrice: null,
      exitPrice: null,
      currentPnL: 0,
      currentPnLPercent: 0,
      
      // Milestones reached
      milestones: [],
      
      // History of actions
      actionHistory: []
    };
    
    // Add initial action
    workflow.actionHistory.push({
      time: Date.now(),
      action: 'workflow_started',
      details: `Started from recommendation #${recommendationId} with ${riskProfile} risk profile`
    });
    
    // Store workflow
    this.activeWorkflows.set(workflow.id, workflow);
    
    // Schedule initial price check
    this.scheduleNextPriceCheck(workflow.id);
    
    logSuccess(`🚀 Started execution workflow #${workflow.id} for ${recommendation.tokenName}`);
    
    // Send notification
    await this.sendWorkflowNotification(workflow, 'started');
    
    return workflow;
  }

  /**
   * Schedule a price check for this workflow
   */
  scheduleNextPriceCheck(workflowId) {
    setTimeout(() => this.updateWorkflowPrices(workflowId), 30000); // Every 30 seconds
  }

  /**
   * Update price data for a workflow
   */
  async updateWorkflowPrices(workflowId) {
    const workflow = this.activeWorkflows.get(workflowId);
    if (!workflow || workflow.status !== 'active') return;
    
    try {
      // Fetch current metrics
      const metrics = await fetchTokenMetrics(workflow.mintAddress);
      
      if (!metrics) {
        logWarning(`⚠️ Failed to fetch metrics for ${workflow.tokenName} workflow`);
        this.scheduleNextPriceCheck(workflowId); // Try again later
        return;
      }
      
      const previousPrice = workflow.currentPrice;
      const newPrice = metrics.price || 0;
      workflow.currentPrice = newPrice;
      
      // Update PnL if entry is complete
      if (workflow.entryComplete && workflow.entryPrice) {
        workflow.currentPnL = newPrice - workflow.entryPrice;
        workflow.currentPnLPercent = ((newPrice - workflow.entryPrice) / workflow.entryPrice) * 100;
        
        // Broadcast position update to dashboard
        dashboardWebSocket.broadcastPositionUpdate(
          workflow.mintAddress, 
          {
            currentPrice: workflow.currentPrice,
            currentPnLPercent: workflow.currentPnLPercent
          }
        );
      }
      
      // Check for price movement milestones
      this.checkPriceMilestones(workflow, previousPrice);
      
      // Check if price meets entry conditions (if planning entry)
      if (workflow.stage === 'entry_planning') {
        const priceNearTarget = Math.abs(newPrice - workflow.targetEntryPrice) / workflow.targetEntryPrice < 0.03; // Within 3%
        
        if (priceNearTarget) {
          workflow.stage = 'entry_ready';
          workflow.actionHistory.push({
            time: Date.now(),
            action: 'entry_ready',
            details: `Price near target: $${newPrice.toFixed(8)}`
          });
          
          // Send notification that entry is ready
          await this.sendWorkflowNotification(workflow, 'entry_ready');
        }
      }
      
      // Check for stop loss or take profit if monitoring
      if (workflow.stage === 'monitoring' && workflow.entryComplete) {
        // Check stop loss
        if (newPrice <= workflow.stopLossPrice) {
          workflow.stage = 'exit_planning';
          workflow.actionHistory.push({
            time: Date.now(),
            action: 'stop_loss_triggered',
            details: `Price ${newPrice.toFixed(8)} hit stop loss ${workflow.stopLossPrice.toFixed(8)}`
          });
          
          // Send notification that stop loss was hit
          await this.sendWorkflowNotification(workflow, 'stop_loss');
          
          // Broadcast position alert
          dashboardWebSocket.broadcastPositionAlert({
            tokenName: workflow.tokenName,
            type: 'stop_hit',
            plPercent: workflow.currentPnLPercent,
            message: `Stop loss hit at $${newPrice.toFixed(8)}`
          });
        }
        
        // Check take profit
        if (newPrice >= workflow.takeProfitPrice) {
          workflow.stage = 'exit_planning';
          workflow.actionHistory.push({
            time: Date.now(),
            action: 'take_profit_triggered',
            details: `Price ${newPrice.toFixed(8)} hit take profit ${workflow.takeProfitPrice.toFixed(8)}`
          });
          
          // Send notification that take profit was hit
          await this.sendWorkflowNotification(workflow, 'take_profit');
          
          // Broadcast position alert
          dashboardWebSocket.broadcastPositionAlert({
            tokenName: workflow.tokenName,
            type: 'target_hit',
            plPercent: workflow.currentPnLPercent,
            message: `Take profit target hit at $${newPrice.toFixed(8)}`
          });
        }
        
        // Check for significant profit (50% to TP)
        const halfwayToTP = workflow.entryPrice + ((workflow.takeProfitPrice - workflow.entryPrice) * 0.5);
        if (newPrice >= halfwayToTP && !workflow.milestones.includes('halfway_to_tp')) {
          workflow.milestones.push('halfway_to_tp');
          workflow.actionHistory.push({
            time: Date.now(),
            action: 'halfway_to_tp',
            details: `Price ${newPrice.toFixed(8)} reached 50% to take profit`
          });
          
          // Suggest trailing stop adjustment
          await this.sendWorkflowNotification(workflow, 'halfway_to_tp');
        }
      }
      
      // Schedule next check if still active
      if (workflow.status === 'active') {
        this.scheduleNextPriceCheck(workflowId);
      }
      
    } catch (error) {
      logWarning(`⚠️ Error updating workflow #${workflowId}: ${error.message}`);
      this.scheduleNextPriceCheck(workflowId); // Try again later
    }
  }

  /**
   * Check for price milestone events
   */
  checkPriceMilestones(workflow, previousPrice) {
    // Skip if no previous price
    if (!previousPrice) return;
    
    // Calculate price change
    const priceChange = ((workflow.currentPrice - previousPrice) / previousPrice) * 100;
    
    // Check for price movement milestones
    if (Math.abs(priceChange) >= 5 && !workflow.milestones.includes('price_move_5pct')) {
      const direction = priceChange > 0 ? 'up' : 'down';
      workflow.milestones.push('price_move_5pct');
      workflow.actionHistory.push({
        time: Date.now(),
        action: 'price_move_detected',
        details: `Price moved ${direction} by ${Math.abs(priceChange).toFixed(1)}%`
      });
    }
  }

  /**
   * Record entry to position
   */
  async recordEntry(workflowId, entryPrice, entryTime = Date.now()) {
    const workflow = this.activeWorkflows.get(workflowId);
    if (!workflow) {
      logWarning(`⚠️ Cannot record entry - workflow #${workflowId} not found`);
      return false;
    }
    
    // Update workflow state
    workflow.entryComplete = true;
    workflow.entryTime = entryTime;
    workflow.entryPrice = entryPrice;
    workflow.stage = 'monitoring';
    
    // Log the action
    workflow.actionHistory.push({
      time: entryTime,
      action: 'entry_executed',
      details: `Entered position at $${entryPrice.toFixed(8)}`
    });
    
    // Record entry in trade outcome tracker for learning
    const recommendation = tradeRecommender.getRecommendationById(workflow.recommendationId);
    if (recommendation) {
      // Get token data and opportunity score from recommendation
      await tradeOutcomeTracker.recordEntry(
        {
          mint_address: workflow.mintAddress,
          name: workflow.tokenName,
          metaTrend: recommendation.metaTrend,
          trendStatus: recommendation.trendStatus,
          positionInTrend: recommendation.positionInTrend
        },
        {
          score: recommendation.opportunityScore,
          grade: recommendation.scoreGrade,
          breakdown: recommendation.scoreBreakdown
        },
        entryPrice
      );
      
      // Mark recommendation as executed
      tradeRecommender.executeRecommendation(workflow.recommendationId);
    }
    
    // Recalculate P&L
    workflow.currentPnL = workflow.currentPrice - entryPrice;
    workflow.currentPnLPercent = ((workflow.currentPrice - entryPrice) / entryPrice) * 100;
    
    // Send entry confirmation
    await this.sendWorkflowNotification(workflow, 'entry_confirmed');
    
    // Broadcast to dashboard
    dashboardWebSocket.broadcastPositionEntered({
      tokenName: workflow.tokenName,
      entryPrice: workflow.entryPrice,
      positionSize: workflow.positionSize,
      metaTrend: workflow.metaTrend
    });
    
    logSuccess(`✅ Recorded entry for ${workflow.tokenName} at $${entryPrice.toFixed(8)}`);
    return true;
  }

  /**
   * Record exit from position
   */
  async recordExit(workflowId, exitPrice, exitTime = Date.now(), exitReason = 'manual') {
    const workflow = this.activeWorkflows.get(workflowId);
    if (!workflow) {
      logWarning(`⚠️ Cannot record exit - workflow #${workflowId} not found`);
      return false;
    }
    
    if (!workflow.entryComplete) {
      logWarning(`⚠️ Cannot exit - entry not completed for workflow #${workflowId}`);
      return false;
    }
    
    // Update workflow state
    workflow.exitComplete = true;
    workflow.exitTime = exitTime;
    workflow.exitPrice = exitPrice;
    workflow.stage = 'completed';
    workflow.status = 'completed';
    
    // Calculate final P&L
    const pnl = exitPrice - workflow.entryPrice;
    const pnlPercent = ((exitPrice - workflow.entryPrice) / workflow.entryPrice) * 100;
    workflow.currentPnL = pnl;
    workflow.currentPnLPercent = pnlPercent;
    
    // Log the action
    workflow.actionHistory.push({
      time: exitTime,
      action: 'exit_executed',
      details: `Exited position at $${exitPrice.toFixed(8)} (${pnlPercent > 0 ? '+' : ''}${pnlPercent.toFixed(2)}%) - ${exitReason}`
    });
    
    // Record exit in trade outcome tracker for learning
    await tradeOutcomeTracker.recordExit(workflow.mintAddress, exitPrice, exitTime);
    
    // Send exit confirmation with final P&L
    await this.sendWorkflowNotification(workflow, 'exit_confirmed');
    
    // Broadcast position closed
    dashboardWebSocket.broadcastPositionClosed({
      tokenName: workflow.tokenName,
      finalPLPercent: workflow.currentPnLPercent,
      holdDuration: this.formatHoldTime(workflow.exitTime - workflow.entryTime),
      exitReason
    });
    
    // Final log
    if (pnlPercent > 0) {
      logSuccess(`💰 Completed ${workflow.tokenName} trade with ${pnlPercent.toFixed(2)}% profit`);
    } else {
      logWarning(`📉 Completed ${workflow.tokenName} trade with ${Math.abs(pnlPercent).toFixed(2)}% loss`);
    }
    
    return true;
  }

  /**
   * Update stop loss for active position
   */
  updateStopLoss(workflowId, newStopLossPrice) {
    const workflow = this.activeWorkflows.get(workflowId);
    if (!workflow || !workflow.entryComplete) {
      return false;
    }
    
    const oldStop = workflow.stopLossPrice;
    workflow.stopLossPrice = newStopLossPrice;
    
    // Log the action
    workflow.actionHistory.push({
      time: Date.now(),
      action: 'stop_loss_updated',
      details: `Stop loss adjusted from $${oldStop.toFixed(8)} to $${newStopLossPrice.toFixed(8)}`
    });
    
    return true;
  }

  /**
   * Update take profit for active position
   */
  updateTakeProfit(workflowId, newTakeProfitPrice) {
    const workflow = this.activeWorkflows.get(workflowId);
    if (!workflow || !workflow.entryComplete) {
      return false;
    }
    
    const oldTP = workflow.takeProfitPrice;
    workflow.takeProfitPrice = newTakeProfitPrice;
    
    // Log the action
    workflow.actionHistory.push({
      time: Date.now(),
      action: 'take_profit_updated',
      details: `Take profit adjusted from $${oldTP.toFixed(8)} to $${newTakeProfitPrice.toFixed(8)}`
    });
    
    return true;
  }

  /**
   * Send notification about workflow state changes
   */
  async sendWorkflowNotification(workflow, eventType) {
    let title, message;
    
    switch (eventType) {
      case 'started':
        title = `🚀 Execution Started: ${workflow.tokenName}`;
        message = `Trade execution workflow started for ${workflow.tokenName}. Target entry: $${workflow.targetEntryPrice.toFixed(8)}. Position size: ${workflow.positionSize}%.`;
        break;
        
      case 'entry_ready':
        title = `⏰ Entry Window Open: ${workflow.tokenName}`;
        message = `Price near target entry for ${workflow.tokenName} ($${workflow.currentPrice.toFixed(8)}). Ready for execution.`;
        break;
        
      case 'entry_confirmed':
        title = `✅ Position Opened: ${workflow.tokenName}`;
        message = `Successfully entered ${workflow.tokenName} at $${workflow.entryPrice.toFixed(8)}. Stop loss: $${workflow.stopLossPrice.toFixed(8)}. Take profit: $${workflow.takeProfitPrice.toFixed(8)}.`;
        break;
        
      case 'stop_loss':
        title = `⚠️ Stop Loss Hit: ${workflow.tokenName}`;
        message = `${workflow.tokenName} hit stop loss at $${workflow.currentPrice.toFixed(8)}. Consider exiting position.`;
        break;
        
      case 'take_profit':
        title = `🎯 Take Profit Hit: ${workflow.tokenName}`;
        message = `${workflow.tokenName} reached take profit target at $${workflow.currentPrice.toFixed(8)}. Consider taking profits.`;
        break;
        
      case 'halfway_to_tp':
        title = `📈 50% Profit Target: ${workflow.tokenName}`;
        message = `${workflow.tokenName} reached 50% to take profit (Current P&L: ${workflow.currentPnLPercent.toFixed(2)}%). Consider trailing stop adjustment.`;
        break;
        
      case 'exit_confirmed':
        const result = workflow.currentPnLPercent > 0 ? `PROFIT: +${workflow.currentPnLPercent.toFixed(2)}%` : `LOSS: ${workflow.currentPnLPercent.toFixed(2)}%`;
        title = `🏁 Position Closed: ${workflow.tokenName}`;
        message = `Exited ${workflow.tokenName} at $${workflow.exitPrice.toFixed(8)}. ${result}. Hold time: ${this.formatHoldTime(workflow.exitTime - workflow.entryTime)}.`;
        break;
    }
    
    if (title && message) {
      // Send desktop notification
      await notificationManager.sendDesktop(title, message);
      
      // For more important events, send to other channels too
      if (['started', 'entry_confirmed', 'stop_loss', 'take_profit', 'exit_confirmed'].includes(eventType)) {
        await notificationManager.sendTelegram(`${title}\n\n${message}`);
        await notificationManager.sendDiscord(
          `${title}\n\n${message}`, 
          { color: eventType === 'exit_confirmed' && workflow.currentPnLPercent > 0 ? 0x00ff00 : 0x0088ff }
        );
      }
    }
  }

  /**
   * Format hold time from milliseconds to readable duration
   */
  formatHoldTime(ms) {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    
    if (days > 0) return `${days}d ${hours % 24}h`;
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m`;
    return `${seconds}s`;
  }

  /**
   * Get workflow by ID
   */
  getWorkflowById(id) {
    return this.activeWorkflows.get(id);
  }
  
  /**
   * Get all active workflows
   */
  getAllWorkflows() {
    return Array.from(this.activeWorkflows.values());
  }
  
  /**
   * Find workflow for a specific token
   */
  getWorkflowForToken(mintAddress) {
    for (const workflow of this.activeWorkflows.values()) {
      if (workflow.mintAddress === mintAddress && workflow.status === 'active') {
        return workflow;
      }
    }
    return null;
  }
  
  /**
   * Get workflow summary information
   */
  getWorkflowSummary(id) {
    const workflow = this.activeWorkflows.get(id);
    if (!workflow) return null;
    
    return {
      id: workflow.id,
      tokenName: workflow.tokenName,
      stage: workflow.stage,
      status: workflow.status,
      currentPrice: workflow.currentPrice,
      entryPrice: workflow.entryPrice,
      stopLossPrice: workflow.stopLossPrice,
      takeProfitPrice: workflow.takeProfitPrice,
      currentPnL: workflow.currentPnL,
      currentPnLPercent: workflow.currentPnLPercent,
      positionSize: workflow.positionSize,
      entryTime: workflow.entryTime,
      holdTime: workflow.entryTime ? Date.now() - workflow.entryTime : null
    };
  }
}

export const tradeExecutionWorkflow = new TradeExecutionWorkflow();
export default tradeExecutionWorkflow;
