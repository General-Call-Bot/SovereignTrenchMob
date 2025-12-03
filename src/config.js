// config.js - Central configuration for the entire application
// This file loads settings from environment variables and provides them to other modules

import dotenv from 'dotenv';
import { execSync } from 'child_process';
import { logInfo, logWarning } from './utils/logger.js';

// Load environment variables from .env file
dotenv.config();

/**
 * Detect available Ollama models
 * Checks what models are actually available on the system and selects the best one
 * @returns {Object} Selected model info with name and context window size
 */
function detectOllamaModel() {
  try {
    // Get list of available models from Ollama
    const availableModels = execSync('ollama list', { encoding: 'utf-8' });
    
    // Check for preferred models in order of preference
    const preferredModels = [
      { name: 'dolphin-llama3:8b', contextWindow: 8192 },
      { name: 'llama3.1:8b', contextWindow: 8192 },
      { name: 'llama3:8b', contextWindow: 8192 },
      { name: 'llama3.1:7b', contextWindow: 8192 },
      { name: 'mistral', contextWindow: 8192 },
      { name: 'phi3:medium', contextWindow: 4096 },
      { name: 'phi3:mini', contextWindow: 4096 },
      { name: 'phi3:small', contextWindow: 4096 }
    ];
    
    for (const model of preferredModels) {
      if (availableModels.includes(model.name)) {
        logInfo(`✅ Detected Ollama model: ${model.name} (${model.contextWindow} token context)`);
        return model;
      }
    }
    
    // If no preferred model found, check if any model is available
    const modelMatch = availableModels.match(/(\S+)\s+(\S+)/);
    if (modelMatch && modelMatch[1]) {
      const defaultModel = modelMatch[1];
      logWarning(`⚠️ Using detected model: ${defaultModel} with default context window of 4096 tokens`);
      return { name: defaultModel, contextWindow: 4096 };
    }
    
    // Default fallback
    logWarning('⚠️ No Ollama models detected, falling back to phi3:mini');
    return { name: 'phi3:mini', contextWindow: 4096 };
    
  } catch (error) {
    // If ollama command fails, use environment variable
    const modelName = process.env.OLLAMA_MODEL || 'phi3:mini';
    const contextWindow = parseInt(process.env.OLLAMA_CONTEXT_WINDOW) || 4096;
    
    logWarning(`⚠️ Could not detect Ollama models: ${error.message}`);
    logWarning(`⚠️ Using fallback model from config: ${modelName} (${contextWindow} tokens)`);
    
    return {
      name: modelName,
      contextWindow: contextWindow
    };
  }
}

// Export configuration object that other files can import
export default {
  // Database connection string
  database: {
    url: process.env.DATABASE_URL || 'postgresql://localhost:5432/pump_trends'
  },
  
  // REST API settings
  api: {
    // PumpFun API
    pumpfunUrl: process.env.PUMPFUN_API_URL || 'https://api.pumpfunapi.org/pumpfun/new/tokens',
    pollInterval: parseInt(process.env.API_POLL_INTERVAL) || 15000, // 15 seconds
    
    // Helius RPC API (requires HELIUS_API_KEY in .env)
    // Rebate system: Add rebate-address to earn 50% of MEV your trades create
    helius: {
      rpcUrl: (() => {
        const baseUrl = process.env.HELIUS_RPC_URL || 
          (process.env.HELIUS_API_KEY ? `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}` : '');
        const rebateAddress = process.env.REBATE_WALLET_ADDRESS;
        if (baseUrl && rebateAddress) {
          return `${baseUrl}&rebate-address=${rebateAddress}`;
        }
        return baseUrl;
      })(),
      apiKey: process.env.HELIUS_API_KEY || ''
    },

    // Solscan API (requires SOLSCAN_API_KEY in .env)
    solscan: {
      apiUrl: process.env.SOLSCAN_API_URL || 'https://pro-api.solscan.io/v2.0',
      apiKey: process.env.SOLSCAN_API_KEY || ''
    }
  },
  
  // WebSocket settings for graduations
  websocket: {
    pumpportalUrl: process.env.PUMPPORTAL_WS_URL || 'wss://pumpportal.fun/api/data'
  },
  
  // Scheduled job intervals (in milliseconds)
  intervals: {
    snapshot: parseInt(process.env.SNAPSHOT_INTERVAL) || 300000,    // 5 minutes
    cleanup: parseInt(process.env.CLEANUP_INTERVAL) || 1800000,     // 30 minutes
    dashboard: parseInt(process.env.DASHBOARD_INTERVAL) || 300000   // 5 minutes
  },
  
  // Data retention settings (in minutes)
  retention: {
    nonGraduated: parseInt(process.env.NON_GRADUATED_RETENTION) || 30,      // 30 minutes
    graduated: parseInt(process.env.GRADUATED_RETENTION) || 2880            // 48 hours
  },
  
  // Ollama AI settings for theme detection
  ollama: (() => {
    // If AI is disabled via env var, return minimal config
    if (process.env.USE_AI_CATEGORIZATION === 'false') {
      return {
        enabled: false,
        url: process.env.OLLAMA_URL || 'http://localhost:11434',
        model: process.env.OLLAMA_MODEL || 'phi3:mini',
        contextWindow: 4096
      };
    }
    
    // Otherwise, detect and use the best available model
    const detectedModel = detectOllamaModel();
    
    return {
      enabled: true,
      url: process.env.OLLAMA_URL || 'http://localhost:11434',
      model: detectedModel.name,
      contextWindow: detectedModel.contextWindow
    };
  })(),
  
  // Display mode - if true, only show data in terminal without saving to database
  displayOnly: process.env.DISPLAY_ONLY_MODE === 'true',
  
  // Notification settings
  notifications: {
    telegram: {
      enabled: process.env.TELEGRAM_ENABLED === 'true',
      botToken: process.env.TELEGRAM_BOT_TOKEN || '',
      chatId: process.env.TELEGRAM_CHAT_ID || ''
    },
    discord: {
      enabled: process.env.DISCORD_ENABLED === 'true',
      webhookUrl: process.env.DISCORD_WEBHOOK_URL || ''
    },
    thresholds: {
      highValueScore: 75, // Alert on opportunities scoring 75+
      criticalMetaTokens: 8 // Alert when meta reaches 8+ tokens
    }
  },

  // Alert aggregator settings
  alerts: {
    // Notification thresholds
    thresholds: {
      critical: parseInt(process.env.ALERT_CRITICAL_THRESHOLD) || 85,
      high: parseInt(process.env.ALERT_HIGH_THRESHOLD) || 70
    },

    // Signal decay configuration (EXTENDED for better tracking)
    decay: {
      halfLifeMs: parseInt(process.env.SIGNAL_DECAY_HALFLIFE) || 240000, // 4 minutes (was 2.5)
      alertTTLMs: parseInt(process.env.ALERT_TTL) || 1200000 // 20 minutes (was 10)
    },

    // Alert fatigue protection
    fatigue: {
      windowMs: parseInt(process.env.FATIGUE_WINDOW) || 300000, // 5 minute window
      alertCountThreshold: parseInt(process.env.FATIGUE_ALERT_THRESHOLD) || 10,
      maxMultiplier: parseFloat(process.env.FATIGUE_MAX_MULTIPLIER) || 1.3
    },

    // Notification cooldowns (ms)
    cooldowns: {
      sameLevel: parseInt(process.env.NOTIFICATION_COOLDOWN) || 300000 // 5 minutes
    },

    // Signal weights (can be overridden by env vars)
    signalWeights: {
      price_spike: parseInt(process.env.WEIGHT_PRICE_SPIKE) || 30,
      whale_launch: parseInt(process.env.WEIGHT_WHALE_LAUNCH) || 25,
      volume_spike: parseInt(process.env.WEIGHT_VOLUME_SPIKE) || 20,
      holder_acceleration: parseInt(process.env.WEIGHT_HOLDER_ACCEL) || 15,
      graduation_proximity: parseInt(process.env.WEIGHT_GRADUATION) || 10,
      large_position: parseInt(process.env.WEIGHT_LARGE_POSITION) || 20,
      high_mcap_launch: parseInt(process.env.WEIGHT_HIGH_MCAP) || 15,
      momentum_breakthrough: parseInt(process.env.WEIGHT_MOMENTUM) || 25,
      capital_rotation: parseInt(process.env.WEIGHT_CAPITAL_ROTATION) || 20,
      high_value_opportunity: parseInt(process.env.WEIGHT_HIGH_VALUE) || 25,
      dex_volume_spike: parseInt(process.env.WEIGHT_DEX_VOLUME) || 15,
      liquidity_healthy: parseInt(process.env.WEIGHT_LIQUIDITY) || 10,
      price_divergence: parseInt(process.env.WEIGHT_PRICE_DIVERGENCE) || 20,
      market_independent: parseInt(process.env.WEIGHT_MARKET_INDEPENDENT) || 15,
      holder_concentration: parseInt(process.env.WEIGHT_HOLDER_CONCENTRATION) || -15,
      repeat_creator: parseInt(process.env.WEIGHT_REPEAT_CREATOR) || -10,
      trusted_creator: parseInt(process.env.WEIGHT_TRUSTED_CREATOR) || 20,
      serial_rugger: parseInt(process.env.WEIGHT_SERIAL_RUGGER) || -30 // Phase 2: Heavy penalty for known ruggers
    },

    // Weight optimizer settings
    weightOptimizer: {
      maxAdjustmentPercent: parseInt(process.env.WEIGHT_MAX_ADJUSTMENT) || 20,
      minWeight: parseInt(process.env.WEIGHT_MIN) || 5,
      maxWeight: parseInt(process.env.WEIGHT_MAX) || 50,
      minTradesForOptimization: parseInt(process.env.MIN_TRADES_FOR_OPTIMIZATION) || 15
    }
  },

  // Creator history tracking
  creatorTracking: {
    cacheTTLMs: parseInt(process.env.CREATOR_CACHE_TTL) || 3600000, // 1 hour
    rugThreshold: parseInt(process.env.CREATOR_RUG_THRESHOLD) || 3,
    repeatThreshold: parseInt(process.env.CREATOR_REPEAT_THRESHOLD) || 5,
    successThreshold: parseFloat(process.env.CREATOR_SUCCESS_THRESHOLD) || 0.4,
    recentWindowMs: parseInt(process.env.CREATOR_RECENT_WINDOW) || 604800000 // 7 days
  },

  // Free API cache settings
  apiCache: {
    ttlMs: parseInt(process.env.API_CACHE_TTL) || 30000 // 30 seconds
  },

  // Autonomous trading settings
  autonomous: {
    enabled: process.env.AUTONOMOUS_ENABLED === 'true',
    mode: process.env.AUTONOMOUS_MODE || 'paper', // 'paper' | 'live' | 'shadow'
    paperStartingBalance: parseFloat(process.env.PAPER_STARTING_BALANCE) || 2.0,

    // Entry decision thresholds
    minScoreToConsider: parseInt(process.env.AUTO_MIN_SCORE_CONSIDER) || 70,
    minScoreToBuy: parseInt(process.env.AUTO_MIN_SCORE) || 80,
    maxPositions: parseInt(process.env.AUTO_MAX_POSITIONS) || 1, // VALVE SWITCH: Max 1 position at a time
    positionSizeSol: parseFloat(process.env.AUTO_POSITION_SIZE) || 0.5,

    // Exit rules - LOOSENED for pump.fun volatility
    stopLossPercent: parseFloat(process.env.AUTO_STOP_LOSS) || -20,  // Loosened to -20%
    trailingStopActivation: parseFloat(process.env.AUTO_TRAIL_ACTIVATION) || 40,  // Arm at +40%
    trailingStopDistance: parseFloat(process.env.AUTO_TRAIL_DISTANCE) || 20,       // 20% below high

    // Graduation criteria (for paper-to-live transition)
    graduationMinTrades: parseInt(process.env.GRAD_MIN_TRADES) || 50,
    graduationMinWinRate: parseFloat(process.env.GRAD_MIN_WINRATE) || 40,
    graduationMinProfitFactor: parseFloat(process.env.GRAD_MIN_PF) || 1.3,
    graduationMaxDrawdown: parseFloat(process.env.GRAD_MAX_DRAWDOWN) || 25,
    graduationMinDays: parseInt(process.env.GRAD_MIN_DAYS) || 3
  }
};
