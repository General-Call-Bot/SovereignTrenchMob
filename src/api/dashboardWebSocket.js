import { WebSocketServer } from 'ws';
import { logInfo, logSuccess } from '../utils/logger.js';
import { proactiveCompanion } from '../ai/proactiveCompanion.js';

/**
 * WebSocket server for real-time dashboard updates
 * Phase 4: Added delta broadcasting and batching for efficiency
 */

/**
 * Delta Broadcaster - Optimizes WebSocket traffic
 * - Only sends changed fields (delta encoding)
 * - Batches high-frequency updates (10 fps max)
 * - Reduces bandwidth by ~70% during active trading
 */
class DeltaBroadcaster {
  constructor(broadcastFn) {
    this.broadcastFn = broadcastFn;
    this.lastState = new Map();  // mintAddress → last sent data
    this.tradeBatch = [];        // Queued trades
    this.updateBatch = new Map(); // mintAddress → pending delta
    this.batchInterval = null;
    this.isRunning = false;
  }

  /**
   * Start the batching system (50ms intervals = 20 fps)
   * Faster updates for responsive trading UI
   */
  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.batchInterval = setInterval(() => this.flushBatches(), 50);
    logSuccess('📡 Delta broadcaster started (20 fps batching)');
  }

  /**
   * Stop the batching system
   */
  stop() {
    if (this.batchInterval) {
      clearInterval(this.batchInterval);
      this.batchInterval = null;
    }
    this.isRunning = false;
  }

  /**
   * Queue a position update (will be delta-encoded and batched)
   */
  queuePositionUpdate(mintAddress, data) {
    const existing = this.updateBatch.get(mintAddress);
    if (existing) {
      // Merge updates (latest value wins)
      Object.assign(existing, data);
    } else {
      this.updateBatch.set(mintAddress, { ...data });
    }
  }

  /**
   * Queue a trade event (will be batched with other trades)
   */
  queueTrade(trade) {
    this.tradeBatch.push(trade);
  }

  /**
   * Flush all batched updates to clients
   */
  flushBatches() {
    // Flush position updates as deltas
    if (this.updateBatch.size > 0) {
      const updates = [];

      for (const [mintAddress, data] of this.updateBatch) {
        const delta = this.calculateDelta(mintAddress, data);
        if (Object.keys(delta).length > 0) {
          updates.push({ mintAddress, delta });
        }
      }

      if (updates.length > 0) {
        this.broadcastFn('position_batch', {
          updates,
          count: updates.length,
          timestamp: Date.now()
        });
      }

      this.updateBatch.clear();
    }

    // Flush trade batch
    if (this.tradeBatch.length > 0) {
      this.broadcastFn('trade_batch', {
        trades: this.tradeBatch,
        count: this.tradeBatch.length,
        timestamp: Date.now()
      });
      this.tradeBatch = [];
    }
  }

  /**
   * Calculate delta between last sent state and new data
   */
  calculateDelta(mintAddress, newData) {
    const lastData = this.lastState.get(mintAddress) || {};
    const delta = {};

    for (const [key, value] of Object.entries(newData)) {
      // Only include changed values
      if (lastData[key] !== value) {
        delta[key] = value;
      }
    }

    // Update last known state
    this.lastState.set(mintAddress, { ...lastData, ...newData });

    return delta;
  }

  /**
   * Clear state for a position (when closed)
   */
  clearState(mintAddress) {
    this.lastState.delete(mintAddress);
    this.updateBatch.delete(mintAddress);
  }

  /**
   * Get stats for debugging
   */
  getStats() {
    return {
      isRunning: this.isRunning,
      trackedPositions: this.lastState.size,
      pendingUpdates: this.updateBatch.size,
      pendingTrades: this.tradeBatch.length
    };
  }
}

class DashboardWebSocket {
  constructor() {
    this.wss = null;
    this.clients = new Set();
    this.deltaBroadcaster = null;
    this.alertAggregator = null;  // Phase 5: Reference to alert aggregator
  }

  /**
   * Phase 5: Register the alert aggregator for sending existing alerts to new clients
   */
  setAlertAggregator(aggregator) {
    this.alertAggregator = aggregator;
  }

  /**
   * Initialize WebSocket server on specified port
   */
  initialize(server) {
    this.wss = new WebSocketServer({ server });

    // Initialize delta broadcaster with bound broadcast function
    this.deltaBroadcaster = new DeltaBroadcaster(this.broadcast.bind(this));
    this.deltaBroadcaster.start();

    // Initialize proactive AI companion with WebSocket reference
    proactiveCompanion.initialize(this);

    // Start the proactive market analysis loop (LLM-powered insights every 3-5 min)
    proactiveCompanion.startMarketAnalysisLoop();

    // Track previous position states for AI analysis
    this.previousPositions = new Map();

    this.wss.on('connection', (ws) => {
      this.clients.add(ws);
      logSuccess(`📡 Dashboard client connected (${this.clients.size} total)`);

      // Send initial connection confirmation with delta support flag
      ws.send(JSON.stringify({
        type: 'connected',
        features: {
          deltaBatching: true,
          batchIntervalMs: 50,  // 20 fps for responsive trading UI
          proactiveAI: true,
          eventDrivenExits: true  // War Mode instant exit signals
        },
        timestamp: Date.now()
      }));

      // Phase 5: Send existing alerts to new client
      this.sendExistingAlerts(ws);

      ws.on('close', () => {
        this.clients.delete(ws);
        logInfo(`📡 Dashboard client disconnected (${this.clients.size} remaining)`);
      });

      ws.on('error', (error) => {
        console.error('WebSocket error:', error);
        this.clients.delete(ws);
      });
    });

    logSuccess('📡 WebSocket server initialized for dashboard (with delta batching + proactive AI)');
  }

  /**
   * Broadcast event to all connected clients
   */
  broadcast(eventType, data) {
    // Debug: Log all broadcasts for alert_card_update
    if (eventType === 'alert_card_update') {
      console.log(`📡 [DEBUG] WebSocket broadcast: ${eventType}, clients=${this.clients.size}`);
    }

    if (this.clients.size === 0) {
      if (eventType === 'alert_card_update') {
        console.log(`⚠️ [DEBUG] No WebSocket clients connected - alert not sent!`);
      }
      return;
    }

    const message = JSON.stringify({
      type: eventType,
      data,
      timestamp: Date.now()
    });

    let sentCount = 0;
    this.clients.forEach(client => {
      if (client.readyState === 1) { // OPEN state
        try {
          client.send(message);
          sentCount++;
        } catch (error) {
          console.error('Failed to send to client:', error);
        }
      }
    });

    if (eventType === 'alert_card_update') {
      console.log(`📡 [DEBUG] Alert sent to ${sentCount}/${this.clients.size} clients`);
    }
  }

  /**
   * Event: New meta trend detected
   */
  broadcastMetaDetected(metaData) {
    this.broadcast('meta_detected', {
      name: metaData.name,
      status: metaData.status,
      tokenCount: metaData.tokensMatched?.length || 0,
      description: metaData.description
    });
  }

  /**
   * Event: Meta status changed (emerging -> hot -> critical)
   */
  broadcastMetaStatusChange(metaName, oldStatus, newStatus) {
    this.broadcast('meta_status_change', {
      name: metaName,
      oldStatus,
      newStatus
    });
  }

  /**
   * Event: Token passed filtering stage
   */
  broadcastTokenFiltered(tokenData, stage) {
    this.broadcast('token_filtered', {
      tokenName: tokenData.name,
      mintAddress: tokenData.mint_address,
      stage, // viability, momentum, active
      metaTrend: tokenData.metaTrend
    });
  }

  /**
   * Event: High-value opportunity detected
   */
  broadcastOpportunityDetected(opportunityData) {
    this.broadcast('opportunity_detected', {
      tokenName: opportunityData.tokenName,
      mintAddress: opportunityData.mintAddress,
      score: opportunityData.opportunityScore,
      grade: opportunityData.grade,
      metaTrend: opportunityData.metaTrend,
      confidence: opportunityData.confidence
    });
  }

  /**
   * Event: Trade recommendation generated
   */
  broadcastRecommendation(recommendation) {
    this.broadcast('recommendation', {
      id: recommendation.id,
      tokenName: recommendation.tokenName,
      action: recommendation.recommendedAction,
      confidence: recommendation.confidenceLevel,
      score: recommendation.opportunityScore,
      reasons: recommendation.reasons
    });
  }

  /**
   * Event: Position entered
   */
  broadcastPositionEntered(positionData) {
    this.broadcast('position_entered', {
      tokenName: positionData.tokenName,
      entryPrice: positionData.entryPrice,
      positionSize: positionData.positionSize,
      metaTrend: positionData.metaTrend
    });
  }

  /**
   * Event: Position updated (price/P&L change)
   * Uses delta batching for efficiency when available
   * Also triggers proactive AI analysis
   */
  broadcastPositionUpdate(mintAddress, updateData) {
    // Build position object for AI analysis
    const position = {
      mintAddress,
      tokenName: updateData.tokenName,
      currentPrice: updateData.currentPrice,
      pnlPercent: updateData.currentPnLPercent || updateData.pnlPercent,
      drawdownPercent: updateData.drawdownPercent,
      currentVelocity: updateData.currentVelocity,
      peakVelocity: updateData.peakVelocity,
      highPnl: updateData.highPnl
    };

    // Trigger proactive AI analysis
    const previousPosition = this.previousPositions?.get(mintAddress);
    proactiveCompanion.analyzePositionUpdate(position, previousPosition);

    // Store current state for next comparison
    if (this.previousPositions) {
      this.previousPositions.set(mintAddress, { ...position });
    }

    // Use delta batching for high-frequency updates
    if (this.deltaBroadcaster) {
      this.deltaBroadcaster.queuePositionUpdate(mintAddress, {
        currentPrice: updateData.currentPrice,
        currentPriceSOL: updateData.currentPriceSOL,
        pnlPercent: updateData.currentPnLPercent || updateData.pnlPercent,
        pnlUSD: updateData.pnlUSD,
        pnlSOL: updateData.pnlSOL,
        drawdownPercent: updateData.drawdownPercent,
        currentMcap: updateData.currentMcap,
        currentHolders: updateData.currentHolders,
        currentVelocity: updateData.currentVelocity
      });
    } else {
      // Fallback to immediate broadcast
      this.broadcast('position_update', {
        mintAddress,
        currentPrice: updateData.currentPrice,
        plPercent: updateData.currentPnLPercent
      });
    }
  }

  /**
   * Queue a trade event for batching
   * Used for high-frequency trade stream updates
   */
  queueTradeUpdate(tradeData) {
    if (this.deltaBroadcaster) {
      this.deltaBroadcaster.queueTrade({
        mintAddress: tradeData.mintAddress,
        type: tradeData.type, // 'buy' | 'sell'
        solAmount: tradeData.solAmount,
        tokenAmount: tradeData.tokenAmount,
        price: tradeData.price,
        timestamp: tradeData.timestamp || Date.now()
      });
    } else {
      // Fallback to immediate broadcast
      this.broadcast('trade', tradeData);
    }
  }

  /**
   * Clear delta state when position is closed
   */
  clearPositionState(mintAddress) {
    if (this.deltaBroadcaster) {
      this.deltaBroadcaster.clearState(mintAddress);
    }
  }

  /**
   * Get delta broadcaster stats for debugging
   */
  getDeltaStats() {
    return this.deltaBroadcaster?.getStats() || null;
  }

  /**
   * Event: Position alert (stop hit, target hit, momentum fade)
   */
  broadcastPositionAlert(alertData) {
    this.broadcast('position_alert', {
      tokenName: alertData.tokenName,
      alertType: alertData.type, // stop_hit, target_hit, momentum_fade, drawdown
      plPercent: alertData.plPercent,
      message: alertData.message
    });
  }

  /**
   * Event: Position closed
   */
  broadcastPositionClosed(closedData) {
    this.broadcast('position_closed', {
      tokenName: closedData.tokenName,
      finalPL: closedData.finalPLPercent,
      holdDuration: closedData.holdDuration,
      exitReason: closedData.exitReason
    });
  }

  /**
   * Event: System status updated
   */
  broadcastSystemStatus(statusData) {
    this.broadcast('system_status', statusData);
  }

  /**
   * Event: Portfolio updated
   */
  broadcastPortfolioUpdate(portfolioData) {
    this.broadcast('portfolio_update', portfolioData);
  }

  /**
   * Phase 5: Send all existing alerts to a newly connected client
   */
  sendExistingAlerts(ws) {
    if (!this.alertAggregator) {
      logInfo('📡 No alert aggregator registered - skipping existing alerts');
      return;
    }

    const activeAlerts = this.alertAggregator.activeAlerts;
    if (!activeAlerts || activeAlerts.size === 0) {
      logInfo('📡 No existing alerts to send');
      return;
    }

    logInfo(`📡 Sending ${activeAlerts.size} existing alerts to new client`);

    // Send each alert card to the new client
    for (const [mintAddress, card] of activeAlerts) {
      try {
        ws.send(JSON.stringify({
          type: 'alert_card_update',
          data: {
            card: card,
            timestamp: Date.now()
          }
        }));
      } catch (error) {
        console.error('Failed to send existing alert:', error);
      }
    }
  }
}

export const dashboardWebSocket = new DashboardWebSocket();
export default dashboardWebSocket;
