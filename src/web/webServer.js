// webServer.js - Web dashboard server
// Serves the training interface and streams real-time token data

import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { saveFeedback, getFeedbackStats } from '../database/trainingQueries.js';
import { updateTokenMetaTrend } from '../database/queries.js';
import { getTrenchingStats } from '../analysis/notificationEngine.js';
import { logInfo, logSuccess, logError } from '../utils/logger.js';
import config from '../config.js';
import { getConnectionStatus } from '../api/pumpportalWs.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

// Store connected clients
const clients = new Set();

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.get('/api/stats', async (req, res) => {
  try {
    const feedbackStats = await getFeedbackStats();
    
    res.json({
      feedback: feedbackStats
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/trenching-stats', (req, res) => {
  try {
    const stats = getTrenchingStats();
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// WebSocket connection status API endpoint
app.get('/api/websocket-status', (req, res) => {
  try {
    const status = getConnectionStatus();
    
    // Add human-readable values
    status.lastMessageAgeSeconds = Math.floor(status.lastMessageAge / 1000);
    status.lastMessageAgeMinutes = Math.floor(status.lastMessageAge / (1000 * 60));
    status.healthy = status.isConnected && status.lastMessageAge < 90000; // Less than 90s without messages
    
    res.json(status);
  } catch (error) {
    res.status(500).json({ 
      error: error.message,
      status: 'ERROR',
      isConnected: false,
      healthy: false
    });
  }
});

app.post('/api/feedback', async (req, res) => {
  try {
    const { 
      tokenMint, 
      tokenName, 
      tokenDescription,  // NEW
      aiTheme, 
      isCorrect, 
      correctedTheme, 
      context,  // NEW
      notes 
    } = req.body;
    
    await saveFeedback({
      tokenMint,
      tokenName,
      tokenDescription,  // NEW
      aiTheme,
      isCorrect,
      correctedTheme,
      context,  // NEW
      notes
    });
    
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Chat API endpoint removed - individual theme classification no longer supported

// WebSocket connection handler
wss.on('connection', (ws) => {
  clients.add(ws);
  logInfo(`Web client connected (${clients.size} total)`);
  
  ws.on('close', () => {
    clients.delete(ws);
    logInfo(`Web client disconnected (${clients.size} remaining)`);
  });
});

// Broadcast token to all connected clients
export function broadcastToken(tokenData) {
  const message = JSON.stringify({
    type: 'new_token',
    data: tokenData
  });
  
  clients.forEach(client => {
    if (client.readyState === 1) { // OPEN
      client.send(message);
    }
  });
}

// Broadcast graduation to all connected clients
export function broadcastGraduation(tokenData) {
  const message = JSON.stringify({
    type: 'graduation',
    data: tokenData
  });
  
  clients.forEach(client => {
    if (client.readyState === 1) {
      client.send(message);
    }
  });
}

// Broadcast token update (for delayed market signal analysis)
export function broadcastTokenUpdate(tokenData) {
  const message = JSON.stringify({
    type: 'token_update',
    data: tokenData
  });
  
  clients.forEach(client => {
    if (client.readyState === 1) {
      client.send(message);
    }
  });
}

// Broadcast AI-generated notification
export function broadcastNotification(notificationData) {
  const message = JSON.stringify({
    type: 'ai_notification',
    data: notificationData
  });
  
  clients.forEach(client => {
    if (client.readyState === 1) {
      client.send(message);
    }
  });
}

// Start server
export function startWebServer(port = 3000) {
  server.listen(port, () => {
    logSuccess(`🌐 Web dashboard running at http://localhost:${port}`);
  });
}

export default { 
  startWebServer, 
  broadcastToken, 
  broadcastGraduation, 
  broadcastTokenUpdate, 
  broadcastNotification 
};
