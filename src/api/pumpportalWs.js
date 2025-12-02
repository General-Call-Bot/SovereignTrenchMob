// pumpportalWs.js - WebSocket connection for BOTH new tokens and graduations
// Listens to PumpPortal for real-time token launches and graduation events
//
// DATA FLOW DOCUMENTATION:
// For detailed token processing flow and WebSocket reconnection logic, see:
// - DATA_FLOW.md - Complete data flow documentation
// - ARCHITECTURE.md - System architecture overview

import WebSocket from 'ws';
import config from '../config.js';
import { saveToken, markAsGraduated, getTokenByMint } from '../database/queries.js';
import { logNewToken, logGraduation, logError, logStatus, logWarning, logInfo, logSuccess } from '../utils/logger.js';
import { fetchTokenMetadata, extractMetadataInfo } from '../utils/metadataFetcher.js';
import { broadcastToken, broadcastGraduation } from '../web/webServer.js';
import { recordToken, recordGraduation } from '../analysis/notificationEngine.js';

// Import pattern detection system
import patternBuffer from '../analysis/patternBuffer.js';
import metaTrendTracker from '../analysis/metaTrendTracker.js';
import tokenTracker from '../analysis/tokenTracker.js';

// VALVE SWITCH: War Mode check
import { warMode } from '../modes/warMode.js';

// WebSocket connection
let ws = null;

// Connection state management
const connectionState = {
  isConnected: false,
  isReconnecting: false,
  reconnectAttempts: 0,
  lastMessageTimestamp: Date.now(),
  intentionalClose: false // Set to true when user deliberately stops service
};

// Reconnection timers
let reconnectTimer = null;
let healthCheckTimer = null;

// Exponential backoff parameters
const BACKOFF_BASE = 1000; // 1 second
const BACKOFF_MAX = 60000; // 60 seconds (1 minute)
const HEALTH_CHECK_INTERVAL = 90000; // 90 seconds without data = zombie connection

/**
 * Calculate the backoff delay for reconnection attempts
 * Follows exponential backoff pattern: 1s, 2s, 4s, 8s, 16s, 32s, up to 60s
 * @private
 */
function calculateBackoffDelay() {
  return Math.min(
    BACKOFF_BASE * Math.pow(2, connectionState.reconnectAttempts),
    BACKOFF_MAX
  );
}

/**
 * Subscribe to data streams (tokens and graduations)
 * Called on initial connection and after successful reconnections
 * @private
 */
function subscribeToStreams() {
  try {
    // Subscribe to NEW TOKEN launches
    const subscribeNewTokens = {
      method: 'subscribeNewToken'
    };
    ws.send(JSON.stringify(subscribeNewTokens));
    
    // Subscribe to GRADUATIONS (migrations)
    const subscribeMigrations = {
      method: 'subscribeMigration'
    };
    ws.send(JSON.stringify(subscribeMigrations));
    
    logInfo('📡 Subscribed to token and graduation streams');
  } catch (error) {
    logError('Failed to send subscription messages:', error.message);
    // Don't crash if subscription fails, we'll try again on reconnect
  }
}

/**
 * Start the connection health monitor
 * Detects "zombie connections" where WebSocket appears connected
 * but hasn't received data in HEALTH_CHECK_INTERVAL ms
 * @private
 */
function startHealthMonitor() {
  // Clear any existing timer
  if (healthCheckTimer) {
    clearInterval(healthCheckTimer);
  }
  
  healthCheckTimer = setInterval(() => {
    if (connectionState.isConnected) {
      const timeSinceLastMessage = Date.now() - connectionState.lastMessageTimestamp;
      
      if (timeSinceLastMessage > HEALTH_CHECK_INTERVAL) {
        // Zombie connection detected - no data in 90 seconds despite being "connected"
        logWarning(`🧟‍♂️ WebSocket zombie connection detected (no data in ${HEALTH_CHECK_INTERVAL/1000}s). Forcing reconnection...`);
        
        // Force close and reconnect
        if (ws) {
          try {
            // This will trigger the onclose event
            ws.terminate();
          } catch (error) {
            // If terminate fails, try to start reconnection anyway
            attemptReconnection();
          }
        }
      }
    }
  }, HEALTH_CHECK_INTERVAL / 3); // Check 3x more frequently than our timeout threshold
}

/**
 * Attempt to reconnect to WebSocket with exponential backoff
 * @private
 */
function attemptReconnection() {
  // Don't reconnect if intentional close or already reconnecting
  if (connectionState.intentionalClose || connectionState.isReconnecting) {
    return;
  }
  
  connectionState.isReconnecting = true;
  
  // Calculate delay based on attempts (exponential backoff)
  const delay = calculateBackoffDelay();
  
  logWarning(`🔄 WebSocket reconnecting in ${delay/1000}s... (attempt ${connectionState.reconnectAttempts + 1})`);
  
  // Clear any existing timer
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
  }
  
  // Set up reconnection timer
  reconnectTimer = setTimeout(() => {
    // Increment attempts counter before reconnecting
    connectionState.reconnectAttempts++;
    connectWebSocket();
  }, delay);
}

/**
 * Connect to PumpPortal WebSocket and subscribe to both streams
 */
export function connectWebSocket() {
  try {
    // Clean up any existing connection
    if (ws) {
      try {
        ws.removeAllListeners();
        ws.terminate();
      } catch (err) {
        // Ignore errors during cleanup
      }
    }
    
    logInfo('🔌 Connecting to WebSocket...');
    
    ws = new WebSocket(config.websocket.pumpportalUrl);
    
    ws.on('open', () => {
      // Connection succeeded
      connectionState.isConnected = true;
      connectionState.isReconnecting = false;
      connectionState.reconnectAttempts = 0; // Reset attempts counter on success
      connectionState.lastMessageTimestamp = Date.now();
      
      logSuccess('✅ WebSocket connected successfully');
      
      // Subscribe to data streams
      subscribeToStreams();
      
      // Start health monitoring
      startHealthMonitor();
    });
    
    ws.on('message', async (data) => {
      // Update last message timestamp for health monitoring
      connectionState.lastMessageTimestamp = Date.now();
      
      // Process the message
      await handleWebSocketEvent(data);
    });

    ws.on('error', (error) => {
      logError(`❌ WebSocket error: ${error.message}`);
      
      // Error doesn't automatically close the connection in all cases,
      // but we should prepare for reconnection anyway
      if (!connectionState.isReconnecting) {
        attemptReconnection();
      }
    });
    
    ws.on('close', (code, reason) => {
      connectionState.isConnected = false;
      
      // Log disconnection with reason if available
      const reasonText = reason ? ` Reason: ${reason}` : '';
      const codeText = code ? ` (code: ${code})` : '';
      logWarning(`⚠️ WebSocket disconnected.${codeText}${reasonText}`);
      
      // Attempt reconnection (unless this was an intentional close)
      if (!connectionState.intentionalClose) {
        attemptReconnection();
      }
    });
    
  } catch (error) {
    logError(`❌ Failed to connect WebSocket: ${error.message}`);
    
    // If connection attempt throws, schedule a retry
    attemptReconnection();
  }
}

/**
 * Route incoming WebSocket events to the correct handler
 */
async function handleWebSocketEvent(data) {
  try {
    const event = JSON.parse(data.toString());
    
    // Determine if this is a new token or graduation event
    // PumpPortal typically includes different fields for each type
    
    // NEW TOKEN: Usually has "name", "symbol", "mint", "bondingCurve", "associatedBondingCurve", or similar
    // GRADUATION: Usually has "signature", "mint" and might have different structure
    
    if (event.txType === 'create' || event.name || event.symbol) {
      // This looks like a NEW TOKEN event
      await handleNewTokenEvent(event);
    } else if (event.signature || event.txType === 'complete') {
      // This looks like a GRADUATION event
      await handleGraduationEvent(event);
    } else {
      // Unknown event type - log for debugging
      logWarning(`Unknown event type: ${JSON.stringify(event).substring(0, 200)}`);
    }
    
  } catch (error) {
    logError('Error handling WebSocket event', error);
  }
}

/**
 * Handle a new token launch event
 */
async function handleNewTokenEvent(event) {
  // === VALVE SWITCH: SKIP NEW TOKENS WHEN IN WAR MODE ===
  // We're focused on our active position - ignore all new opportunities
  if (warMode.isActive()) {
    return; // Silently ignore - 100% focus on active position
  }

  try {
    // Extract token data from event
    // PumpPortal format may include: mint, name, symbol, uri, bondingCurve, etc.

    const tokenData = {
      mint: event.mint,
      name: event.name || 'Unknown',
      symbol: event.symbol || 'UNKNOWN',
      creator_address: event.traderPublicKey || event.user || event.initialBuy?.user || 'Unknown',
      timestamp: event.timestamp ? new Date(event.timestamp) : new Date(),
      block_number: event.slot || 0
    };
    
    // Fetch metadata if URI is available
    let metadata = null;
    if (event.uri || event.metadataUri) {
      const rawMetadata = await fetchTokenMetadata(event.uri || event.metadataUri);
      if (rawMetadata) {
        metadata = extractMetadataInfo(rawMetadata);
        metadata.symbol = tokenData.symbol; // Add symbol to metadata
      }
    }
    
    // Store description from metadata if available
    if (metadata?.description) {
      tokenData.description = metadata.description;
    }
    
    // Add token to pattern buffer for semantic trend detection
    patternBuffer.addToken(tokenData);
    
    // Check if token matches any active trend
    const matchingTrend = metaTrendTracker.findMatchingTrend(
      tokenData.name,
      metadata?.description || ''
    );
    
    if (matchingTrend) {
      // Token matches an active meta - record it and give it special attention
      metaTrendTracker.recordTokenMatch(matchingTrend.name, tokenData);
      
      logSuccess(`🎯 "${tokenData.name}" matches ${matchingTrend.status.toUpperCase()} meta: ${matchingTrend.name}`);
      logInfo(`   Position: Token #${matchingTrend.tokensMatched.length + 1} in this trend`);
      
      // Add meta trend data to token
      tokenData.metaTrend = matchingTrend.name;
      tokenData.trendStatus = matchingTrend.status;
      tokenData.positionInTrend = matchingTrend.tokensMatched.length + 1;
      
      // Queue for progressive filtering if meta is hot or critical
      const queued = tokenTracker.queueForViabilityCheck(tokenData, matchingTrend);
      
      if (queued) {
        logSuccess(`   ⭐ Token queued for market analysis (${matchingTrend.status} meta)`);
      }
    } else {
      // Token doesn't match any active meta - just log basic info
      logInfo(`📊 "${tokenData.name}" - no active meta match`);
    }
    
    // Add social links to token data for display
    if (metadata) {
      tokenData.twitter = metadata.twitter;
      tokenData.telegram = metadata.telegram;
      tokenData.website = metadata.website;
      tokenData.image = metadata.image; // Add image URL for display
    }
    
    // Display in terminal
    logNewToken(tokenData);
    
    // Broadcast to web dashboard
    broadcastToken(tokenData);
    
    // Record for notification engine
    recordToken(tokenData);
    
    // Save to database (unless in display-only mode)
    if (!config.displayOnly) {
      await saveToken(tokenData);
    }
    
  } catch (error) {
    logError(`Error processing new token event`, error);
  }
}

/**
 * Handle a graduation (migration/completion) event
 */
async function handleGraduationEvent(event) {
  try {
    // Extract mint address from event
    const mintAddress = event.mint || event.signature || event.token;

    if (!mintAddress) {
      logWarning('Graduation event missing mint address');
      return;
    }
    
    // Get token from database
    const token = await getTokenByMint(mintAddress);
    
    if (!token) {
      logWarning(`Graduation event for unknown token: ${mintAddress}`);
      return;
    }
    
    // Mark as graduated in database (unless in display-only mode)
    const graduatedAt = new Date();
    let timeToGrad = 0;
    
    if (!config.displayOnly) {
      const result = await markAsGraduated(mintAddress, graduatedAt);
      timeToGrad = result.timeToGradMinutes;
    } else {
      // Calculate time even in display-only mode for terminal output
      timeToGrad = Math.round((graduatedAt - new Date(token.launched_at)) / (1000 * 60));
    }
    
    // Display in terminal
    logGraduation(token, timeToGrad);
    
    // Broadcast to web dashboard
    broadcastGraduation({
      mint: mintAddress,
      name: token.name,
      theme: token.theme,
      timeToGrad: timeToGrad
    });
    
    // Record for notification engine (hot theme detection)
    recordGraduation({
      mint: mintAddress,
      name: token.name,
      theme: token.theme,
      timeToGrad: timeToGrad
    });
    
  } catch (error) {
    logError('Error handling graduation event', error);
  }
}

/**
 * Close WebSocket connection
 * Used for graceful shutdown
 */
export function closeWebSocket() {
  // Mark as intentional close to prevent reconnection attempts
  connectionState.intentionalClose = true;
  logInfo('🛑 Shutting down WebSocket connection (intentional)');
  
  // Clear all timers
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  
  if (healthCheckTimer) {
    clearInterval(healthCheckTimer);
    healthCheckTimer = null;
  }
  
  // Close the connection if it exists
  if (ws) {
    try {
      ws.close(1000, 'Intentional shutdown'); // Normal closure
    } catch (error) {
      // Ignore errors during shutdown
    }
  }
}

/**
 * Get WebSocket connection status
 * Used for health monitoring dashboard
 */
export function getConnectionStatus() {
  return {
    isConnected: connectionState.isConnected,
    isReconnecting: connectionState.isReconnecting,
    reconnectAttempts: connectionState.reconnectAttempts,
    lastMessageAge: Date.now() - connectionState.lastMessageTimestamp,
    status: connectionState.intentionalClose ? 'SHUTDOWN' :
            connectionState.isConnected ? 'CONNECTED' :
            connectionState.isReconnecting ? 'RECONNECTING' : 'DISCONNECTED'
  };
}

export default { connectWebSocket, closeWebSocket };
