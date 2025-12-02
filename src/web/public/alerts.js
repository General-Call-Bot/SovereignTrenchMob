/**
 * Smart Alerts Feed - Frontend JavaScript
 * Handles WebSocket connections, real-time updates, and dynamic rendering
 */

// State
let ws = null;
let alerts = new Map(); // mintAddress -> card data
let activePositions = new Map(); // mintAddress -> position data
let tokenCharts = new Map(); // mintAddress -> TokenChart instance
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 5;
let soundEnabled = localStorage.getItem('alertSoundEnabled') !== 'false'; // Default true
const STORAGE_KEY = 'pump_alerts_cache';
const POSITIONS_STORAGE_KEY = 'pump_positions_cache';

// ============================================
// REAL-TIME PRICE TRACKING
// ============================================
const priceCache = new Map(); // mintAddress -> { price, pnlPercent, timestamp }

/**
 * Apply flash animation to an element based on price direction
 * @param {HTMLElement} element - Element to flash
 * @param {number} newValue - New value
 * @param {number} oldValue - Previous value
 * @param {string} cacheKey - Key for price cache
 */
function applyPriceFlash(element, newValue, oldValue, cacheKey) {
  if (!element || oldValue === null || oldValue === undefined) return;

  // Remove any existing animation classes
  element.classList.remove('price-flash-up', 'price-flash-down');

  // Force reflow to restart animation
  void element.offsetWidth;

  if (newValue > oldValue) {
    element.classList.add('price-flash-up');
  } else if (newValue < oldValue) {
    element.classList.add('price-flash-down');
  }

  // Remove class after animation completes
  setTimeout(() => {
    element.classList.remove('price-flash-up', 'price-flash-down');
  }, 600);
}

/**
 * Get signal relevance based on age
 * @param {number} signalTimestamp - Signal timestamp
 * @returns {string} - 'hot', 'warm', 'cooling', or 'cold'
 */
function getSignalRelevance(signalTimestamp) {
  const ageMinutes = (Date.now() - signalTimestamp) / 60000;
  if (ageMinutes < 2) return 'hot';      // Very fresh
  if (ageMinutes < 5) return 'warm';     // Recent
  if (ageMinutes < 10) return 'cooling'; // Getting stale
  return 'cold';                          // Old news
}

/**
 * Get relevance label for display
 * @param {string} relevance - Relevance level
 * @returns {string} - Human-readable label
 */
function getRelevanceLabel(relevance) {
  const labels = {
    'hot': 'NOW',
    'warm': 'RECENT',
    'cooling': 'STALE',
    'cold': 'OLD'
  };
  return labels[relevance] || '';
}

/**
 * Calculate local health status for a token card
 * Used as fallback when server doesn't provide status
 */
function getLocalHealthStatus(card) {
  if (!card.priceUSD || !card.highPrice) return 'healthy';

  // Calculate price change from high
  const priceChangeFromHigh = ((card.priceUSD - card.highPrice) / card.highPrice) * 100;

  // Use priceChangeFromHigh from card if available
  const changeFromHigh = card.priceChangeFromHigh || priceChangeFromHigh;

  if (changeFromHigh <= -70) return 'dead';
  if (changeFromHigh <= -50) return 'danger';
  if (changeFromHigh <= -30) return 'warning';

  return 'healthy';
}

// Expose alerts Map globally for debugging and fallback access
window.alertCards = alerts;
window.alerts = alerts;

// ============================================
// SCORE INTERPRETATION (Tiered Scoring)
// ============================================

/**
 * Get score interpretation locally (fallback when server doesn't provide it)
 * @param {number} score - Composite score (0-100)
 * @returns {Object} { label, emoji, color, description }
 */
function getLocalScoreInterpretation(score) {
  if (score >= 90) {
    return {
      label: 'ELITE',
      emoji: '🔥',
      color: '#22c55e',
      description: 'Exceptional opportunity - all signals aligned'
    };
  } else if (score >= 75) {
    return {
      label: 'EXCELLENT',
      emoji: '⭐',
      color: '#84cc16',
      description: 'Strong opportunity with multiple positive signals'
    };
  } else if (score >= 60) {
    return {
      label: 'GOOD',
      emoji: '✅',
      color: '#eab308',
      description: 'Solid opportunity worth monitoring'
    };
  } else if (score >= 40) {
    return {
      label: 'AVERAGE',
      emoji: '➖',
      color: '#f97316',
      description: 'Mixed signals - proceed with caution'
    };
  } else if (score >= 20) {
    return {
      label: 'POOR',
      emoji: '⚠️',
      color: '#ef4444',
      description: 'Weak signals - high risk'
    };
  } else {
    return {
      label: 'AVOID',
      emoji: '💀',
      color: '#7f1d1d',
      description: 'Multiple red flags - avoid'
    };
  }
}

/**
 * Render score breakdown bars (tiered scoring visualization)
 * @param {HTMLElement} cardEl - Card element
 * @param {Object} breakdown - Score breakdown { volume, holders, momentum, rugRisk, whale, creator }
 */
function renderScoreBreakdown(cardEl, breakdown) {
  const breakdownEl = cardEl.querySelector('.score-breakdown');
  if (!breakdownEl) return;

  if (!breakdown) {
    breakdownEl.style.display = 'none';
    return;
  }

  // Show breakdown on hover
  breakdownEl.style.display = 'block';

  // Tier max values for percentage calculation
  const tierMaxes = {
    volume: 20,
    holders: 20,
    momentum: 20,
    rugRisk: 15,
    whale: 15,
    creator: 10
  };

  // Update each tier bar
  for (const [tier, maxValue] of Object.entries(tierMaxes)) {
    const value = breakdown[tier] || 0;
    const percent = Math.min(100, (value / maxValue) * 100);

    const fill = breakdownEl.querySelector(`.breakdown-fill[data-tier="${tier}"]`);
    const valueEl = breakdownEl.querySelector(`.breakdown-value[data-tier="${tier}"]`);

    if (fill) {
      fill.style.width = `${percent}%`;

      // Color based on fill level
      if (percent >= 80) {
        fill.style.backgroundColor = '#22c55e'; // Green
      } else if (percent >= 50) {
        fill.style.backgroundColor = '#84cc16'; // Lime
      } else if (percent >= 30) {
        fill.style.backgroundColor = '#eab308'; // Yellow
      } else {
        fill.style.backgroundColor = '#ef4444'; // Red
      }
    }

    if (valueEl) {
      valueEl.textContent = `${value}/${maxValue}`;
    }
  }
}

// ============================================
// THROTTLE UTILITY - Prevents UI flooding
// ============================================
function throttle(func, limit) {
  let inThrottle = false;
  let lastArgs = null;

  return function(...args) {
    lastArgs = args;
    if (!inThrottle) {
      inThrottle = true;
      func.apply(this, args);
      setTimeout(() => {
        inThrottle = false;
        // Execute with last args if called during throttle
        if (lastArgs !== args) {
          func.apply(this, lastArgs);
        }
      }, limit);
    }
  };
}

// Throttled versions of expensive functions (created after functions are defined)
let throttledRenderAlerts = null;
let throttledFetchPositions = null;
let throttledSaveToStorage = null;

// ============================================
// PERCENTAGE SANITIZER - Prevents display of invalid values
// ============================================
function sanitizePercent(value, maxAbsValue = 999999) {
  if (value === null || value === undefined || !isFinite(value)) {
    return 0;
  }
  if (Math.abs(value) > maxAbsValue) {
    console.warn(`⚠️ Capping extreme percentage: ${value}%`);
    return 0;
  }
  return value;
}

function formatPercent(value, decimals = 1) {
  const sanitized = sanitizePercent(value);
  const sign = sanitized >= 0 ? '+' : '';
  return `${sign}${sanitized.toFixed(decimals)}%`;
}

// Modal state
let currentModalCard = null;
let amountType = 'SOL'; // 'SOL' or 'USD'

// DOM elements
let alertFeed, emptyState, template;
let statTotal, statCritical, statAvg;
let connectionStatus, statusIndicator, statusText;
let scoreFilter, scoreFilterValue, sortSelect, soundToggle;

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  initializeElements();

  // Initialize throttled functions (500ms throttle for renders, 2s for storage/fetches)
  throttledRenderAlerts = throttle(renderAlerts, 500);
  throttledSaveToStorage = throttle(saveAlertsToStorage, 2000);
  throttledFetchPositions = throttle(fetchActivePositions, 2000);

  loadAlertsFromStorage();
  connectWebSocket();
  setupEventListeners();
  renderAlerts(); // Render any cached alerts
});

function initializeElements() {
  alertFeed = document.getElementById('alert-feed');
  emptyState = document.getElementById('empty-state');
  template = document.getElementById('token-card-template');

  statTotal = document.getElementById('stat-total');
  statCritical = document.getElementById('stat-critical');
  statAvg = document.getElementById('stat-avg');

  connectionStatus = document.getElementById('connection-status');
  statusIndicator = connectionStatus.querySelector('.status-indicator');
  statusText = connectionStatus.querySelector('.status-text');

  scoreFilter = document.getElementById('score-filter');
  scoreFilterValue = document.getElementById('score-filter-value');
  sortSelect = document.getElementById('sort-select');
  soundToggle = document.getElementById('sound-toggle');

  // Update sound toggle button state
  if (soundToggle) {
    updateSoundToggleUI();
  }
}

// Load alerts from localStorage
function loadAlertsFromStorage() {
  try {
    const cached = localStorage.getItem(STORAGE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      // Only load alerts less than 10 minutes old
      const maxAge = 10 * 60 * 1000;
      const now = Date.now();
      parsed.forEach(card => {
        if (now - card.lastUpdate < maxAge) {
          alerts.set(card.mintAddress, card);
        }
      });
      console.log(`Loaded ${alerts.size} cached alerts from storage`);
    }
  } catch (error) {
    console.error('Failed to load alerts from storage:', error);
  }
}

// Save alerts to localStorage
function saveAlertsToStorage() {
  try {
    const alertArray = Array.from(alerts.values());
    localStorage.setItem(STORAGE_KEY, JSON.stringify(alertArray));
  } catch (error) {
    console.error('Failed to save alerts to storage:', error);
  }
}

// Update sound toggle button UI
function updateSoundToggleUI() {
  if (soundToggle) {
    soundToggle.textContent = soundEnabled ? '🔊 Sound On' : '🔇 Sound Off';
    soundToggle.classList.toggle('muted', !soundEnabled);
  }
}

function setupEventListeners() {
  // Score filter
  scoreFilter.addEventListener('input', (e) => {
    scoreFilterValue.textContent = e.target.value;
    renderAlerts();
  });

  // Sort select
  sortSelect.addEventListener('change', () => {
    renderAlerts();
  });

  // Sound toggle
  if (soundToggle) {
    soundToggle.addEventListener('click', () => {
      soundEnabled = !soundEnabled;
      localStorage.setItem('alertSoundEnabled', soundEnabled);
      updateSoundToggleUI();
    });
  }

  // Clear all button
  document.getElementById('clear-all').addEventListener('click', () => {
    if (confirm('Clear all alerts?')) {
      alerts.clear();
      localStorage.removeItem(STORAGE_KEY);
      renderAlerts();
    }
  });
}

// WebSocket Connection
function connectWebSocket() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}`;

  console.log('Connecting to WebSocket:', wsUrl);
  updateConnectionStatus('connecting');

  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    console.log('✅ WebSocket connected');
    reconnectAttempts = 0;
    updateConnectionStatus('connected');
  };

  ws.onmessage = (event) => {
    handleWebSocketMessage(event.data);
  };

  ws.onclose = () => {
    console.log('❌ WebSocket disconnected');
    updateConnectionStatus('disconnected');

    // Attempt reconnect
    if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
      reconnectAttempts++;
      const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30000);
      console.log(`Reconnecting in ${delay/1000}s (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
      setTimeout(connectWebSocket, delay);
    }
  };

  ws.onerror = (error) => {
    console.error('WebSocket error:', error);
  };
}

function updateConnectionStatus(status) {
  switch(status) {
    case 'connected':
      statusIndicator.classList.remove('disconnected');
      statusIndicator.classList.add('connected');
      statusText.textContent = 'Connected';
      break;
    case 'disconnected':
      statusIndicator.classList.remove('connected');
      statusIndicator.classList.add('disconnected');
      statusText.textContent = 'Disconnected';
      break;
    case 'connecting':
      statusIndicator.classList.remove('connected', 'disconnected');
      statusText.textContent = 'Connecting...';
      break;
  }
}

// WebSocket Message Handler
function handleWebSocketMessage(data) {
  try {
    const message = JSON.parse(data);

    // Debug: Log all message types
    if (message.type === 'alert_card_update') {
      console.log(`📬 [WS MSG] ${message.type} received`);
    }

    switch(message.type) {
      case 'alert_card_update':
        handleAlertCardUpdate(message.data.card);
        break;

      case 'alert_card_removed':
        handleAlertCardRemoved(message.data.mintAddress);
        break;

      // === DEATH DETECTION ===
      case 'token_dead':
        handleTokenDead(message.data);
        break;

      case 'position_update':
        handlePositionUpdate(message.data);
        break;

      case 'position_alert':
        handlePositionAlert(message.data);
        break;

      // REAL-TIME trade streaming
      case 'trade_update':
        handleTradeUpdate(message.data);
        break;

      // Sound alerts from backend
      case 'play_sound':
        handleSoundAlert(message.data);
        break;

      // P/L and coaching updates
      case 'pnl_update':
        handlePnLUpdate(message.data);
        break;

      case 'session_stats':
        handleSessionStats(message.data);
        break;

      case 'trade_coaching':
      case 'coaching_message':
        handleCoachingMessage(message.data);
        break;

      case 'trade_update':
        handleTradeManagerUpdate(message.data);
        break;

      // === WAR MODE EVENTS ===
      case 'war_mode_activated':
        handleWarModeActivated(message.data);
        break;

      case 'war_mode_update':
        handleWarModeUpdate(message.data);
        break;

      case 'war_mode_alert':
        handleWarModeAlert(message.data);
        break;

      case 'war_mode_deactivated':
        handleWarModeDeactivated(message.data);
        break;

      // === AI PROACTIVE COMMENTARY ===
      case 'ai_proactive_message':
        handleAIProactiveMessage(message.data);
        break;

      // === AUTONOMOUS TRADING ===
      case 'autonomous_trade':
        handleAutonomousTrade(message.data);
        break;

      case 'autonomous_status':
        handleAutonomousStatus(message.data);
        break;

      case 'autonomous_mode_change':
        handleAutonomousModeChange(message.data);
        break;

      case 'paper_portfolio_update':
        handlePaperPortfolioUpdate(message.data);
        break;

      // === RUNNER DETECTION ===
      case 'runner_alert':
        handleRunnerAlert(message.data);
        break;

      default:
        // Silently ignore unknown types to reduce console spam
        break;
    }
  } catch (error) {
    console.error('❌ Error handling WebSocket message:', error);
    console.error('Message data:', data?.substring?.(0, 200) || data);
  }
}

function handleAlertCardUpdate(card) {
  console.log(`📡 [RECEIVED] alert_card_update: ${card.tokenName || card.mintAddress?.slice(0,8)}, score=${card.compositeScore}`);

  // Check if this is an update to an existing card (for real-time price flash)
  const existingCard = alerts.get(card.mintAddress);
  const isUpdate = !!existingCard;

  // Add or update alert
  alerts.set(card.mintAddress, card);

  // If it's an update, do real-time price flash without full re-render
  if (isUpdate && card.priceUSD) {
    updateAlertCardRealtime(card, existingCard);
  }

  // Update price chart in real-time (if chart exists)
  if (card.priceUSD) {
    updateTokenChartPrice(card.mintAddress, card.priceUSD);
  }

  // Save to localStorage for persistence (throttled)
  if (throttledSaveToStorage) {
    throttledSaveToStorage();
  } else {
    saveAlertsToStorage();
  }

  // Re-render alerts (throttled to prevent flooding)
  if (throttledRenderAlerts) {
    throttledRenderAlerts();
  } else {
    renderAlerts();
  }

  // Play sound for high-priority alerts
  if (card.compositeScore >= 85) {
    playAlertSound('critical');
  } else if (card.compositeScore >= 70) {
    playAlertSound('high');
  }
}

/**
 * Handle runner alert - token pumping after initial scan
 */
function handleRunnerAlert(data) {
  console.log('🏃 RUNNER ALERT:', data);

  // Show prominent toast
  showRunnerToast(data);

  // Play distinctive sound
  if (soundEnabled) {
    playAlertSound('critical');
  }
}

/**
 * Show runner toast notification
 */
function showRunnerToast(data) {
  const toast = document.createElement('div');
  toast.className = 'runner-toast';
  toast.innerHTML = `
    <span class="runner-toast-icon">🏃</span>
    <span class="runner-toast-text">
      <strong>RUNNER:</strong> ${data.tokenName || 'Unknown'}
      ${data.multiplier ? `(${data.multiplier}x)` : ''}
      - ${data.mcap ? (data.mcap / 1000).toFixed(1) + 'K' : '??'} mcap
    </span>
  `;

  document.body.appendChild(toast);
  setTimeout(() => toast.classList.add('show'), 10);
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 8000); // Longer duration for runners
}

/**
 * Update alert card values in real-time with flash animations (no full re-render)
 */
function updateAlertCardRealtime(card, oldCard) {
  const cardEl = document.querySelector(`.token-card[data-mint="${card.mintAddress}"]`);
  if (!cardEl) return;

  const oldPrice = oldCard.priceUSD || 0;
  const newPrice = card.priceUSD || 0;
  const oldChange = oldCard.priceChange || oldCard.priceChangePercent || 0;
  const newChange = card.priceChange || card.priceChangePercent || 0;

  // Update price with flash
  const priceEl = cardEl.querySelector('.price-value');
  if (priceEl && newPrice !== oldPrice) {
    priceEl.textContent = `$${newPrice.toFixed(6)}`;
    applyPriceFlash(priceEl, newPrice, oldPrice);
  }

  // Update market cap
  const mcapEl = cardEl.querySelector('.mcap-value');
  if (mcapEl) {
    const mcap = card.marketCapSOL || card.marketCapSol || card.market_cap_sol || 0;
    const oldMcap = oldCard.marketCapSOL || oldCard.marketCapSol || oldCard.market_cap_sol || 0;
    mcapEl.textContent = `${mcap.toFixed(2)} SOL`;
    if (mcap !== oldMcap) {
      applyPriceFlash(mcapEl, mcap, oldMcap);
    }
  }

  // Update price change
  const changeEl = cardEl.querySelector('.change-value');
  if (changeEl) {
    changeEl.textContent = `${newChange > 0 ? '+' : ''}${newChange.toFixed(1)}%`;
    changeEl.className = `data-value change-value ${newChange > 0 ? 'positive' : 'negative'}`;
    if (newChange !== oldChange) {
      applyPriceFlash(changeEl, newChange, oldChange);
    }
  }

  // Update velocity
  const velocityEl = cardEl.querySelector('.velocity-value');
  if (velocityEl) {
    const velocity = card.txVelocity || 0;
    velocityEl.textContent = `${velocity.toFixed(1)} tx/min`;
  }

  // Update holders
  const holdersEl = cardEl.querySelector('.holders-value');
  if (holdersEl) {
    const holders = card.holderCount || card.holders || 0;
    holdersEl.textContent = holders;
  }

  // Update timestamp
  const updateTimeEl = cardEl.querySelector('.update-time');
  if (updateTimeEl) {
    updateTimeEl.textContent = getTimeAgo(card.lastUpdate);
  }

  // Update signal ages/relevance
  updateSignalRelevance(cardEl);
}

function handleAlertCardRemoved(mintAddress) {
  // Cleanup chart before removing
  cleanupTokenChart(mintAddress);

  alerts.delete(mintAddress);

  if (throttledSaveToStorage) {
    throttledSaveToStorage();
  } else {
    saveAlertsToStorage();
  }

  if (throttledRenderAlerts) {
    throttledRenderAlerts();
  } else {
    renderAlerts();
  }
}

/**
 * Handle token death event - show fadeout animation and toast
 */
function handleTokenDead(data) {
  const { mintAddress, symbol, reason } = data;

  console.log(`💀 Token dead: ${symbol} - ${reason}`);

  const cardEl = document.querySelector(`.token-card[data-mint="${mintAddress}"]`);
  if (cardEl) {
    // Mark as dying to prevent re-creation during animation
    cardEl.dataset.dead = 'true';

    // Get current height for smooth collapse
    const height = cardEl.offsetHeight;
    cardEl.style.height = height + 'px';
    cardEl.style.overflow = 'hidden';
    cardEl.style.transition = 'all 0.5s ease';

    // Force reflow
    cardEl.offsetHeight;

    // Add dead class and collapse
    cardEl.classList.add('dead');
    cardEl.style.height = '0';
    cardEl.style.margin = '0';
    cardEl.style.padding = '0';
    cardEl.style.borderWidth = '0';
    cardEl.style.opacity = '0';

    // Remove from DOM after animation
    setTimeout(() => {
      if (cardEl && cardEl.parentNode) {
        cardEl.remove();
      }
    }, 500);
  }

  // Remove from alerts map IMMEDIATELY (prevents re-creation)
  alerts.delete(mintAddress);

  // Show toast notification
  showDeathToast(symbol, reason);

  // Check if user has a position in this token
  if (activePositions.has(mintAddress)) {
    markPositionAsRugged(mintAddress, reason);
  }

  // Update rug rate display
  updateRugRateDisplay();
}

/**
 * Show toast notification for token death
 */
function showDeathToast(symbol, reason) {
  // Create toast element
  const toast = document.createElement('div');
  toast.className = 'death-toast';
  toast.innerHTML = `
    <span class="death-toast-icon">💀</span>
    <span class="death-toast-text"><strong>${symbol}</strong> removed - ${reason}</span>
  `;

  // Add to document
  document.body.appendChild(toast);

  // Animate in
  setTimeout(() => toast.classList.add('show'), 10);

  // Remove after 3 seconds
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

/**
 * Mark a tracked/real position as rugged
 */
function markPositionAsRugged(mintAddress, reason) {
  const position = activePositions.get(mintAddress);
  if (!position) return;

  // Update position status
  position.status = 'RUGGED';
  position.rugReason = reason;
  position.rugTimestamp = Date.now();

  // Update the position card UI
  const posCard = document.querySelector(`.position-card[data-mint="${mintAddress}"]`);
  if (posCard) {
    posCard.classList.add('rugged');
  }

  // Trigger AI proactive commentary
  addChatMessage('ai', `💀 **${position.tokenName || 'Position'}** appears to have rugged: ${reason}. Current P&L: ${position.pnlPercent?.toFixed(1) || '??'}%. Consider exiting to salvage remaining value.`);

  // Play alert sound
  playAlertSound('urgent');

  console.log(`💀 Position marked as rugged: ${position.tokenName} - ${reason}`);
}

/**
 * Update rug rate display in stats
 */
function updateRugRateDisplay() {
  const rugRateEl = document.getElementById('rug-rate');
  if (!rugRateEl) return;

  // This will be updated by the backend, but we can increment locally
  const currentRate = parseFloat(rugRateEl.textContent) || 0;
  const newRate = Math.min(100, currentRate + 0.5); // Rough increment

  rugRateEl.textContent = `${newRate.toFixed(1)}%`;

  // Apply color class based on rate
  rugRateEl.classList.remove('high', 'medium', 'low');
  if (newRate > 30) {
    rugRateEl.classList.add('high');
  } else if (newRate > 15) {
    rugRateEl.classList.add('medium');
  } else {
    rugRateEl.classList.add('low');
  }
}

// Rendering
function renderAlerts() {
  // Remove any lingering dead cards first
  const deadCards = alertFeed.querySelectorAll('.token-card.dead, .token-card[data-dead="true"]');
  deadCards.forEach(card => card.remove());

  // Get filtered & sorted alerts
  const filteredAlerts = getFilteredAndSortedAlerts();

  // Cleanup charts before clearing DOM
  const existingCards = alertFeed.querySelectorAll('.token-card');
  existingCards.forEach(cardEl => {
    const mint = cardEl.dataset.mint;
    if (mint) cleanupTokenChart(mint);
  });

  // Clear feed (except empty state)
  const cards = alertFeed.querySelectorAll('.token-card');
  cards.forEach(card => card.remove());

  // Show/hide empty state
  if (filteredAlerts.length === 0) {
    emptyState.style.display = 'block';
  } else {
    emptyState.style.display = 'none';

    // Render each card
    filteredAlerts.forEach(card => {
      renderTokenCard(card);
    });
  }

  // Update stats
  updateStats();
}

function getFilteredAndSortedAlerts() {
  const minScore = parseInt(scoreFilter.value);
  const sortBy = sortSelect.value;

  // Filter by score
  let filtered = Array.from(alerts.values()).filter(card =>
    card.compositeScore >= minScore
  );

  // Sort with runners always at top
  // First separate runners, positions, and regular alerts
  const sortWithRunnerBoost = (a, b) => {
    // Runners always first
    const aIsRunner = a.isRunner ? 1 : 0;
    const bIsRunner = b.isRunner ? 1 : 0;
    if (aIsRunner !== bIsRunner) return bIsRunner - aIsRunner;

    // Then positions
    const aHasPosition = activePositions.has(a.mintAddress) ? 1 : 0;
    const bHasPosition = activePositions.has(b.mintAddress) ? 1 : 0;
    if (aHasPosition !== bHasPosition) return bHasPosition - aHasPosition;

    return 0; // Equal priority, will use secondary sort
  };

  switch(sortBy) {
    case 'score':
      filtered.sort((a, b) => {
        const boost = sortWithRunnerBoost(a, b);
        if (boost !== 0) return boost;
        return b.compositeScore - a.compositeScore;
      });
      break;
    case 'recent':
      filtered.sort((a, b) => {
        const boost = sortWithRunnerBoost(a, b);
        if (boost !== 0) return boost;
        return b.lastUpdate - a.lastUpdate;
      });
      break;
    case 'signals':
      filtered.sort((a, b) => {
        const boost = sortWithRunnerBoost(a, b);
        if (boost !== 0) return boost;
        return b.signalCount - a.signalCount;
      });
      break;
    case 'positions':
      // Positions first, then by P&L for positions, by score for non-positions
      filtered.sort((a, b) => {
        // Runners always first
        const aIsRunner = a.isRunner ? 1 : 0;
        const bIsRunner = b.isRunner ? 1 : 0;
        if (aIsRunner !== bIsRunner) return bIsRunner - aIsRunner;

        const aHasPosition = activePositions.has(a.mintAddress) ? 1 : 0;
        const bHasPosition = activePositions.has(b.mintAddress) ? 1 : 0;
        if (aHasPosition !== bHasPosition) return bHasPosition - aHasPosition;
        // For positions, sort by P&L; for non-positions, by score
        if (aHasPosition && bHasPosition) {
          const aPnl = activePositions.get(a.mintAddress)?.pnlPercent || 0;
          const bPnl = activePositions.get(b.mintAddress)?.pnlPercent || 0;
          return bPnl - aPnl;
        }
        return b.compositeScore - a.compositeScore;
      });
      break;
  }

  return filtered;
}

function renderTokenCard(card) {
  const cardEl = template.content.cloneNode(true).querySelector('.token-card');

  // Set data attributes
  cardEl.dataset.mint = card.mintAddress;
  cardEl.dataset.scoreLevel = getScoreLevel(card.compositeScore);

  // Apply health status class (warning, danger, dead)
  const healthStatus = card.healthStatus || getLocalHealthStatus(card);
  if (healthStatus && healthStatus !== 'healthy') {
    cardEl.classList.add(healthStatus);
  }

  // Add freshness indicator
  const freshness = card.signalFreshness || 1;
  const freshnessIndicator = createFreshnessIndicator(freshness);
  cardEl.appendChild(freshnessIndicator);

  // Token info
  cardEl.querySelector('.token-name').textContent = card.tokenName;
  cardEl.querySelector('.token-symbol').textContent = card.tokenSymbol;

  // Show trending badge if this is from external scanner
  const tokenHeader = cardEl.querySelector('.token-header') || cardEl.querySelector('.card-header');
  if (tokenHeader) {
    let trendingBadge = tokenHeader.querySelector('.badge-trending');
    if (card.source === 'TRENDING') {
      if (!trendingBadge) {
        trendingBadge = document.createElement('span');
        trendingBadge.className = 'badge-trending';
        trendingBadge.textContent = 'TRENDING';
        trendingBadge.title = 'Found via external trending scanner (Dexscreener)';
        tokenHeader.appendChild(trendingBadge);
      }
    } else if (trendingBadge) {
      trendingBadge.remove();
    }

    // Show position badge if we have an active position in this token
    if (activePositions.has(card.mintAddress)) {
      cardEl.classList.add('has-position');
      if (!tokenHeader.querySelector('.position-badge')) {
        const badge = document.createElement('span');
        badge.className = 'position-badge';
        badge.textContent = 'POSITION';
        badge.title = 'You have an active position in this token';
        tokenHeader.appendChild(badge);
      }
    }

    // Show runner badge if detected as a runner
    if (card.isRunner) {
      cardEl.classList.add('is-runner');
      if (!tokenHeader.querySelector('.runner-badge')) {
        const badge = document.createElement('span');
        badge.className = 'runner-badge';
        badge.innerHTML = `🏃 ${card.runnerMultiplier ? card.runnerMultiplier + 'x ' : ''}RUNNER`;
        badge.title = `Runner detected: ${card.runnerType || 'momentum breakout'}`;
        tokenHeader.appendChild(badge);
      }
    }
  }

  // Composite score
  cardEl.querySelector('.score-value').textContent = card.compositeScore;

  // Score interpretation label
  const scoreInterpEl = cardEl.querySelector('.score-interpretation');
  if (scoreInterpEl && card.scoreInterpretation) {
    scoreInterpEl.textContent = card.scoreInterpretation.label;
    scoreInterpEl.title = card.scoreInterpretation.description || '';
    scoreInterpEl.style.color = card.scoreInterpretation.color || '#888';
    scoreInterpEl.dataset.level = card.scoreInterpretation.label?.toLowerCase() || '';
  } else if (scoreInterpEl) {
    // Fallback: calculate interpretation locally
    const interp = getLocalScoreInterpretation(card.compositeScore);
    scoreInterpEl.textContent = interp.label;
    scoreInterpEl.title = interp.description;
    scoreInterpEl.style.color = interp.color;
    scoreInterpEl.dataset.level = interp.label.toLowerCase();
  }

  // Score breakdown (tiered scoring)
  renderScoreBreakdown(cardEl, card.scoreBreakdown);

  // Trading Intelligence
  renderTradingIntelligence(cardEl, card.tradingIntelligence);

  // Early Buyer Analysis
  renderEarlyBuyerAnalysis(cardEl, card.earlyBuyerAnalysis);

  // Signals (with null safety and clustering)
  const signals = card.signals || [];
  cardEl.querySelector('.signal-count').textContent = signals.length;
  const signalsList = cardEl.querySelector('.signals-list');

  // Check for signal clustering
  const cluster = getSignalCluster(signals);
  if (cluster) {
    const clusterEl = document.createElement('div');
    clusterEl.className = `signal-cluster ${cluster.type}`;
    clusterEl.innerHTML = `
      <span class="signal-cluster-icon">${cluster.type === 'bullish' ? '🔥' : '⚠️'}</span>
      <span class="signal-cluster-text">
        <span class="signal-cluster-count">${cluster.count}</span> ${cluster.type} signals in last 5 min
      </span>
    `;
    signalsList.appendChild(clusterEl);
  }

  // Sort signals by timestamp (newest first) and add to list
  const sortedSignals = [...signals].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  sortedSignals.forEach(signal => {
    const signalEl = createSignalElement(signal);
    signalsList.appendChild(signalEl);
  });

  // Market data (with null safety)
  const priceUSD = card.priceUSD || 0;
  cardEl.querySelector('.price-value').textContent = `$${priceUSD.toFixed(6)}`;

  const marketCapSOL = card.marketCapSOL || card.marketCapSol || card.market_cap_sol || 0;
  cardEl.querySelector('.mcap-value').textContent = `${marketCapSOL.toFixed(2)} SOL`;

  const changeValue = cardEl.querySelector('.change-value');
  const priceChange = card.priceChange || card.priceChangePercent || 0;
  changeValue.textContent = `${priceChange > 0 ? '+' : ''}${priceChange.toFixed(1)}%`;
  changeValue.classList.add(priceChange > 0 ? 'positive' : 'negative');

  cardEl.querySelector('.holders-value').textContent = card.holderCount || card.holders || 0;
  cardEl.querySelector('.whales-value').textContent = card.whaleCount || 0;

  const txVelocity = card.txVelocity || 0;
  cardEl.querySelector('.velocity-value').textContent = `${txVelocity.toFixed(1)} tx/min`;

  // Meta trend
  cardEl.querySelector('.meta-value').textContent = card.metaTrend || 'N/A';

  const metaStatus = cardEl.querySelector('.meta-status');
  metaStatus.textContent = card.trendStatus || 'N/A';
  if (card.trendStatus) {
    metaStatus.classList.add(card.trendStatus);
  }

  // Actions - Set external chart links
  const pumpLink = cardEl.querySelector('.btn-pump');
  if (pumpLink) {
    pumpLink.href = card.pumpUrl || `https://pump.fun/${card.mintAddress}`;
  }

  const dexScreenerLink = cardEl.querySelector('.btn-dexscreener');
  if (dexScreenerLink) {
    dexScreenerLink.href = `https://dexscreener.com/solana/${card.mintAddress}`;
  }

  const photonLink = cardEl.querySelector('.btn-photon');
  if (photonLink) {
    photonLink.href = `https://photon-sol.tinyastro.io/en/lp/${card.mintAddress}`;
  }

  // Buy button - opens buy modal
  const buyBtn = cardEl.querySelector('.btn-buy');
  if (buyBtn) {
    buyBtn.addEventListener('click', () => {
      openBuyModal(card);
    });
  }

  // "Track Only" button
  const enterBtn = cardEl.querySelector('.btn-enter-position');
  enterBtn.addEventListener('click', () => {
    openEntryModal(card);
  });

  // Check if already in position - show different button
  if (activePositions.has(card.mintAddress)) {
    enterBtn.textContent = '✓ Tracking';
    enterBtn.classList.add('in-position');
    enterBtn.disabled = true;
  }

  const dismissBtn = cardEl.querySelector('.btn-dismiss');
  dismissBtn.addEventListener('click', () => dismissAlert(card.mintAddress, card.tokenName));

  // Rug button handler
  const rugBtn = cardEl.querySelector('.btn-rug');
  if (rugBtn) {
    rugBtn.addEventListener('click', () => markAsRug(card.mintAddress, card.tokenName));
  }

  // Last update
  cardEl.querySelector('.update-time').textContent = getTimeAgo(card.lastUpdate);

  // Chart toggle button - DISABLED: Using external links instead
  // const chartBtn = cardEl.querySelector('.btn-chart');
  // if (chartBtn) {
  //   chartBtn.addEventListener('click', () => {
  //     toggleTokenChart(cardEl, card.mintAddress);
  //   });
  // }

  // Append to feed
  alertFeed.appendChild(cardEl);
}

function createSignalElement(signal) {
  const signalEl = document.createElement('div');
  const timestamp = signal.timestamp || Date.now();
  const relevance = getSignalRelevance(timestamp);

  signalEl.className = `signal-item ${signal.severity || ''}`;
  signalEl.dataset.relevance = relevance;
  signalEl.dataset.timestamp = timestamp;

  const iconMap = {
    price_spike: '🚀',
    volume_spike: '📊',
    whale_launch: '🐋',
    holder_acceleration: '👥',
    graduation_proximity: '🎓',
    large_position: '💰',
    high_mcap_launch: '💎',
    momentum_breakthrough: '📈',
    capital_rotation: '💱',
    high_value_opportunity: '🎯',
    // Free API signals
    dex_volume_spike: '📊',
    liquidity_healthy: '💧',
    price_divergence: '⚡',
    // Creator history signals
    trusted_creator: '✅',
    repeat_creator: '⚠️',
    // Risk signals
    holder_concentration: '⚠️'
  };

  const timeSpan = document.createElement('span');
  timeSpan.className = 'signal-time';
  timeSpan.dataset.timestamp = timestamp;
  timeSpan.textContent = getTimeAgo(timestamp);

  // Create relevance badge for fresh signals
  const relevanceLabel = getRelevanceLabel(relevance);
  const relevanceBadge = relevance === 'hot' || relevance === 'warm'
    ? `<span class="signal-age-badge ${relevance}">${relevanceLabel}</span>`
    : '';

  signalEl.innerHTML = `
    <span class="signal-icon">${iconMap[signal.type] || '⚡'}</span>
    <span class="signal-message">${signal.message}</span>
    ${relevanceBadge}
  `;
  signalEl.appendChild(timeSpan);

  return signalEl;
}

/**
 * Update signal relevance indicators on a card
 */
function updateSignalRelevance(cardEl) {
  const signals = cardEl.querySelectorAll('.signal-item');
  signals.forEach(signalEl => {
    const timestamp = parseInt(signalEl.dataset.timestamp) || Date.now();
    const relevance = getSignalRelevance(timestamp);
    signalEl.dataset.relevance = relevance;

    // Update time display
    const timeSpan = signalEl.querySelector('.signal-time');
    if (timeSpan) {
      timeSpan.textContent = getTimeAgo(timestamp);
    }

    // Update relevance badge
    const existingBadge = signalEl.querySelector('.signal-age-badge');
    if (relevance === 'hot' || relevance === 'warm') {
      if (existingBadge) {
        existingBadge.className = `signal-age-badge ${relevance}`;
        existingBadge.textContent = getRelevanceLabel(relevance);
      }
    } else if (existingBadge) {
      existingBadge.remove();
    }
  });
}

/**
 * Calculate and display signal clusters
 */
function getSignalCluster(signals, windowMinutes = 5) {
  const now = Date.now();
  const windowMs = windowMinutes * 60000;

  const recentSignals = signals.filter(s => (now - (s.timestamp || 0)) < windowMs);
  const bullishSignals = recentSignals.filter(s =>
    ['price_spike', 'volume_spike', 'momentum_breakthrough', 'holder_acceleration', 'high_value_opportunity'].includes(s.type)
  );
  const bearishSignals = recentSignals.filter(s =>
    ['holder_concentration', 'repeat_creator'].includes(s.type)
  );

  if (bullishSignals.length >= 3) {
    return { type: 'bullish', count: bullishSignals.length, message: `${bullishSignals.length} bullish signals in ${windowMinutes} min` };
  }
  if (bearishSignals.length >= 2) {
    return { type: 'bearish', count: bearishSignals.length, message: `${bearishSignals.length} warning signals in ${windowMinutes} min` };
  }
  return null;
}

function getScoreLevel(score) {
  if (score >= 85) return 'critical';
  if (score >= 70) return 'high';
  if (score >= 50) return 'medium';
  return 'low';
}

/**
 * Render trading intelligence section
 */
function renderTradingIntelligence(cardEl, intel) {
  // Rug Risk
  const rugRiskValue = cardEl.querySelector('.rug-risk-value');
  const rugRiskDetail = cardEl.querySelector('.rug-risk-detail');
  if (intel?.rugRisk) {
    rugRiskValue.textContent = intel.rugRisk.level;
    rugRiskValue.className = `intel-value rug-risk-value risk-${intel.rugRisk.level.toLowerCase()}`;
    rugRiskDetail.textContent = intel.rugRisk.reason || '';
  } else {
    rugRiskValue.textContent = '--';
    rugRiskDetail.textContent = 'Loading...';
  }

  // Whale Risk
  const whaleRiskValue = cardEl.querySelector('.whale-risk-value');
  const whaleRiskDetail = cardEl.querySelector('.whale-risk-detail');
  if (intel?.whaleRisk) {
    whaleRiskValue.textContent = intel.whaleRisk.level;
    whaleRiskValue.className = `intel-value whale-risk-value risk-${intel.whaleRisk.level.toLowerCase()}`;
    const topFive = intel.whaleRisk.topFivePercent;
    whaleRiskDetail.textContent = topFive > 0 ? `Top 5 = ${topFive}%` : intel.whaleRisk.reason || '';
  } else {
    whaleRiskValue.textContent = '--';
    whaleRiskDetail.textContent = 'Loading...';
  }

  // Volume Pattern
  const volumeValue = cardEl.querySelector('.volume-pattern-value');
  const volumeDetail = cardEl.querySelector('.volume-detail');
  if (intel?.volumePattern) {
    volumeValue.textContent = intel.volumePattern.type;
    volumeValue.className = `intel-value volume-pattern-value volume-${intel.volumePattern.type.toLowerCase()}`;
    const ratio = intel.volumePattern.buyRatio;
    volumeDetail.textContent = ratio > 0 ? `Buy:Sell ${ratio}:1` : intel.volumePattern.reason || '';
  } else {
    volumeValue.textContent = '--';
    volumeDetail.textContent = 'Loading...';
  }

  // Creator History
  const creatorDetail = cardEl.querySelector('.creator-detail');
  if (intel?.creatorHistory) {
    const ch = intel.creatorHistory;
    if (ch.totalTokens > 0) {
      creatorDetail.textContent = `${ch.totalTokens} tokens, ${ch.graduated} graduated${ch.rugged > 0 ? `, ${ch.rugged} rugged` : ''}`;
    } else {
      creatorDetail.textContent = 'New creator';
    }
  } else {
    creatorDetail.textContent = 'Loading...';
  }

  // Trading Signal
  const signalBox = cardEl.querySelector('.signal-box');
  const signalAction = cardEl.querySelector('.signal-action');
  const signalReason = cardEl.querySelector('.signal-reason');
  if (intel?.signal) {
    signalAction.textContent = intel.signal.action;
    signalReason.textContent = intel.signal.reason || '';
    signalBox.className = `signal-box signal-${intel.signal.action.toLowerCase()}`;
  } else {
    signalAction.textContent = '--';
    signalReason.textContent = 'Analyzing...';
    signalBox.className = 'signal-box';
  }
}

/**
 * Render early buyer analysis section
 * Shows dev associations, bot detection, and behavior patterns
 */
function renderEarlyBuyerAnalysis(cardEl, analysis) {
  const section = cardEl.querySelector('.early-buyers-section');
  if (!section) return;

  // No analysis yet - keep hidden
  if (!analysis || !analysis.summary) {
    section.style.display = 'none';
    return;
  }

  // Show section
  section.style.display = 'block';

  const summary = analysis.summary;

  // Update counts
  section.querySelector('.early-buyers-count').textContent = summary.totalBuyers;
  section.querySelector('.dev-count').textContent = summary.devCount;
  section.querySelector('.bot-count').textContent = summary.botCount;
  section.querySelector('.organic-count').textContent = summary.organicCount;
  section.querySelector('.holding-count').textContent = summary.holdingCount;
  section.querySelector('.dumped-count').textContent = summary.dumpedCount;

  // Quality score with color
  const qualityScoreEl = section.querySelector('.quality-score');
  const qualityScore = analysis.qualityScore || 50;
  qualityScoreEl.textContent = `${qualityScore}/100`;
  if (qualityScore >= 70) {
    qualityScoreEl.className = 'quality-score quality-good';
  } else if (qualityScore >= 40) {
    qualityScoreEl.className = 'quality-score quality-medium';
  } else {
    qualityScoreEl.className = 'quality-score quality-bad';
  }

  // Highlight warning badges if counts are concerning
  if (summary.devCount > 0) {
    section.querySelector('.badge-dev').classList.add('warning');
  }
  if (summary.botPercent > 50) {
    section.querySelector('.badge-bot').classList.add('warning');
  }
  if (summary.dumpingPercent > 30) {
    section.querySelector('.badge-dumped').classList.add('danger');
  }

  // Render individual buyers list (collapsed by default)
  const buyersList = section.querySelector('.early-buyers-list');
  buyersList.innerHTML = '';

  if (analysis.buyers && analysis.buyers.length > 0) {
    analysis.buyers.forEach(buyer => {
      const buyerEl = document.createElement('div');
      buyerEl.className = `buyer-row risk-${buyer.riskLevel || 'low'}`;

      // Classification badge
      let typeBadge = '';
      if (buyer.devAssociation?.isAssociated) {
        typeBadge = '<span class="buyer-badge badge-dev">DEV</span>';
      } else if (buyer.classification?.type === 'bot') {
        typeBadge = '<span class="buyer-badge badge-bot">BOT</span>';
      } else if (buyer.classification?.type === 'organic') {
        typeBadge = '<span class="buyer-badge badge-organic">ORGANIC</span>';
      }

      // Behavior badge
      let behaviorBadge = '';
      const status = buyer.behavior?.status || 'unknown';
      if (status === 'dumped') {
        behaviorBadge = '<span class="buyer-badge badge-dumped">DUMPED</span>';
      } else if (status === 'selling') {
        const pct = buyer.behavior?.soldPercent || 0;
        behaviorBadge = `<span class="buyer-badge badge-selling">SELLING ${pct}%</span>`;
      } else if (status === 'holding') {
        behaviorBadge = '<span class="buyer-badge badge-holding">HOLDING</span>';
      } else if (status === 'accumulating') {
        behaviorBadge = '<span class="buyer-badge badge-accumulating">ACCUMULATING</span>';
      }

      buyerEl.innerHTML = `
        <span class="buyer-address" title="${buyer.address}">${buyer.shortAddress || buyer.address?.slice(0, 8)}</span>
        <span class="buyer-position">#${buyer.buyPosition || '?'}</span>
        ${typeBadge}
        ${behaviorBadge}
        <span class="buyer-amount">${(buyer.totalBoughtSOL || 0).toFixed(2)} SOL</span>
      `;

      buyersList.appendChild(buyerEl);
    });
  }

  // Toggle button handler
  const toggleBtn = section.querySelector('.btn-toggle-buyers');
  if (toggleBtn && !toggleBtn.dataset.listenerAdded) {
    toggleBtn.addEventListener('click', () => {
      const isHidden = buyersList.style.display === 'none';
      buyersList.style.display = isHidden ? 'block' : 'none';
      toggleBtn.textContent = isHidden ? '▲' : '▼';
    });
    toggleBtn.dataset.listenerAdded = 'true';
  }
}

/**
 * Create freshness indicator element showing signal decay
 * @param {number} freshness - 0 to 1 scale (1 = fresh, 0 = fully decayed)
 */
function createFreshnessIndicator(freshness) {
  const container = document.createElement('div');
  container.className = 'freshness-indicator';

  // Determine freshness level
  let freshnessLevel = 'low';
  let label = 'Stale';
  if (freshness >= 0.7) {
    freshnessLevel = 'high';
    label = 'Fresh';
  } else if (freshness >= 0.4) {
    freshnessLevel = 'medium';
    label = 'Aging';
  }

  container.innerHTML = `
    <span class="freshness-label">${label}</span>
    <div class="freshness-bar">
      <div class="freshness-fill" data-fresh="${freshnessLevel}" style="width: ${freshness * 100}%"></div>
    </div>
  `;

  return container;
}

function getTimeAgo(timestamp) {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);

  if (seconds < 10) return 'Just now';
  if (seconds < 60) return `${seconds}s ago`;

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function updateStats() {
  const allAlerts = Array.from(alerts.values());

  statTotal.textContent = allAlerts.length;
  statCritical.textContent = allAlerts.filter(a => a.compositeScore >= 85).length;

  const avgScore = allAlerts.length > 0
    ? Math.round(allAlerts.reduce((sum, a) => sum + a.compositeScore, 0) / allAlerts.length)
    : 0;
  statAvg.textContent = avgScore;
}

// Sound alerts
function playAlertSound(priority) {
  // Check if sound is enabled
  if (!soundEnabled) return;

  try {
    // Create audio context
    const audioContext = new (window.AudioContext || window.webkitAudioContext)();

    // Frequency mapping
    const frequencies = {
      critical: 880,  // A5 (urgent)
      high: 660,      // E5 (alert)
      medium: 440     // A4 (notice)
    };

    const frequency = frequencies[priority] || frequencies.medium;

    // Create oscillator
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);

    oscillator.frequency.value = frequency;
    oscillator.type = 'sine';

    // Envelope
    const now = audioContext.currentTime;
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(0.3, now + 0.01);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.3);

    oscillator.start(now);
    oscillator.stop(now + 0.3);
  } catch (error) {
    console.warn('Could not play alert sound:', error.message);
  }
}

// Auto-update timestamps every 10 seconds
setInterval(() => {
  document.querySelectorAll('.update-time').forEach((el, index) => {
    const card = Array.from(alerts.values())[index];
    if (card) {
      el.textContent = getTimeAgo(card.lastUpdate);
    }
  });

  document.querySelectorAll('.signal-time').forEach(el => {
    const timestamp = parseInt(el.dataset.timestamp);
    if (timestamp) {
      el.textContent = getTimeAgo(timestamp);
    }
  });
}, 10000);

// ============================================
// PRICE CHART - Token candlestick charts (On-Demand)
// ============================================

/**
 * Toggle chart visibility for a token card
 * Chart is initialized on first expand, then persists for quick re-expand
 * @param {HTMLElement} cardEl - The card element
 * @param {string} mintAddress - Token mint address
 */
function toggleTokenChart(cardEl, mintAddress) {
  const chartContainer = cardEl.querySelector('.chart-container');
  const chartBtn = cardEl.querySelector('.btn-chart');

  if (!chartContainer) return;

  const isVisible = chartContainer.style.display !== 'none';

  if (isVisible) {
    // Collapse - just hide, keep chart instance for quick re-expand
    chartContainer.style.display = 'none';
    if (chartBtn) chartBtn.classList.remove('active');
    console.log(`[Chart] Collapsed for ${mintAddress.slice(0, 8)}...`);
  } else {
    // Expand - show container first
    chartContainer.style.display = 'block';
    if (chartBtn) chartBtn.classList.add('active');

    // Initialize chart on first expand only - with delay for browser reflow
    if (!tokenCharts.has(mintAddress)) {
      // Use setTimeout to allow browser to compute container dimensions
      setTimeout(() => {
        const chartCanvas = cardEl.querySelector('.chart-canvas');
        if (!chartCanvas) {
          console.warn('[Chart] Chart canvas not found');
          return;
        }

        console.log('[Chart] Container dimensions:', chartCanvas.clientWidth, 'x', chartCanvas.clientHeight);

        if (!window.LightweightCharts) {
          console.error('[Chart] LightweightCharts library not loaded!');
          return;
        }

        if (!window.TokenChart) {
          console.error('[Chart] TokenChart class not loaded!');
          return;
        }

        // Default to 1s (first button is active)
        const chart = new TokenChart(chartCanvas, { timeframe: 1, unit: 's' });
        if (chart.init()) {
          tokenCharts.set(mintAddress, chart);
          chart.mintAddress = mintAddress; // Set mintAddress so timeframe switching works
          // Don't load historical for seconds - will build from real-time trades
          console.log(`[Chart] Initialized with 1s timeframe - building from real-time trades`);

          // Setup timeframe buttons
          const tfButtons = cardEl.querySelectorAll('.tf-btn');
          tfButtons.forEach(btn => {
            btn.addEventListener('click', () => {
              tfButtons.forEach(b => b.classList.remove('active'));
              btn.classList.add('active');
              const tf = parseInt(btn.dataset.tf, 10);
              const unit = btn.dataset.unit || 'm'; // 's' for seconds, 'm' for minutes
              chart.setTimeframe(tf, unit);
            });
          });

          console.log(`[Chart] Initialized for ${mintAddress.slice(0, 8)}...`);
        } else {
          console.error('[Chart] Failed to initialize chart');
        }
      }, 100); // 100ms delay for browser reflow
    } else {
      // Chart exists, resize in case container changed
      const chart = tokenCharts.get(mintAddress);
      if (chart) chart.resize();
      console.log(`[Chart] Expanded for ${mintAddress.slice(0, 8)}...`);
    }
  }
}

/**
 * Cleanup chart instance when card is removed
 * @param {string} mintAddress - Token mint address
 */
function cleanupTokenChart(mintAddress) {
  const chart = tokenCharts.get(mintAddress);
  if (chart) {
    chart.destroy();
    tokenCharts.delete(mintAddress);
    console.log(`[Chart] Cleaned up for ${mintAddress.slice(0, 8)}...`);
  }
}

/**
 * Update chart with new price from alert card update
 * @param {string} mintAddress - Token mint address
 * @param {number} priceUSD - Current price
 */
function updateTokenChartPrice(mintAddress, priceUSD) {
  const chart = tokenCharts.get(mintAddress);
  if (chart && priceUSD > 0) {
    chart.updatePrice(priceUSD, Date.now());
  }
}

// ============================================
// LEARNING STATS
// ============================================

// DOM elements for learning stats
let learningWinrate, learningTracked, learningBest, learningRugrate;

function initializeLearningElements() {
  learningWinrate = document.getElementById('learning-winrate');
  learningTracked = document.getElementById('learning-tracked');
  learningBest = document.getElementById('learning-best');
  learningRugrate = document.getElementById('learning-rugrate');
}

// Fetch and display learning stats
async function fetchLearningStats() {
  try {
    const response = await fetch('/api/dashboard/learning/stats');
    if (!response.ok) throw new Error('Failed to fetch');

    const data = await response.json();

    // Update UI
    if (learningWinrate) {
      learningWinrate.textContent = `${data.performance.winRate}%`;
      learningWinrate.className = 'learning-value ' +
        (parseFloat(data.performance.winRate) >= 30 ? 'good' : 'warning');
    }

    if (learningTracked) {
      learningTracked.textContent = `${data.performance.totalTracked} alerts`;
    }

    if (learningBest && data.signals.topSignals && data.signals.topSignals.length > 0) {
      const best = data.signals.topSignals[0];
      learningBest.textContent = `${formatSignalName(best.signal)} (${best.winRate}%)`;
    }

    if (learningRugrate) {
      learningRugrate.textContent = `${data.performance.rugRate}%`;
      learningRugrate.className = 'learning-value ' +
        (parseFloat(data.performance.rugRate) <= 20 ? 'good' : 'warning');
    }

    console.log('Learning stats updated:', data.performance);
  } catch (error) {
    console.warn('Could not fetch learning stats:', error.message);
  }
}

// Format signal name for display
function formatSignalName(signal) {
  return signal
    .replace(/_/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
    .substring(0, 15); // Truncate long names
}

// Initialize learning elements and start fetching
document.addEventListener('DOMContentLoaded', () => {
  initializeLearningElements();
  fetchLearningStats();
  initializePositionTracking();
  initializeChat();

  // Refresh learning stats every 60 seconds
  setInterval(fetchLearningStats, 60000);
});

// ============================================
// POSITION TRACKING
// ============================================

let positionsList, emptyPositions, pnlTotal, positionCount;
let entryModal, entryAmount, modalTokenName, modalTokenPrice;
let positionTemplate;

function initializePositionTracking() {
  positionsList = document.getElementById('positions-list');
  emptyPositions = document.getElementById('empty-positions');
  pnlTotal = document.getElementById('pnl-total');
  positionCount = document.getElementById('position-count');
  positionTemplate = document.getElementById('position-card-template');

  // Modal elements
  entryModal = document.getElementById('entry-modal');
  entryAmount = document.getElementById('entry-amount');
  modalTokenName = document.getElementById('modal-token-name');
  modalTokenPrice = document.getElementById('modal-token-price');

  // Modal event listeners
  document.getElementById('modal-close').addEventListener('click', closeEntryModal);
  document.getElementById('modal-cancel').addEventListener('click', closeEntryModal);
  document.getElementById('modal-confirm').addEventListener('click', confirmEntry);

  // Amount type toggle
  document.querySelectorAll('.type-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.type-btn').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      amountType = e.target.dataset.type;
    });
  });

  // Quick amount buttons
  document.querySelectorAll('.quick-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      entryAmount.value = e.target.dataset.amount;
      amountType = 'SOL';
      document.querySelectorAll('.type-btn').forEach(b => b.classList.remove('active'));
      document.querySelector('.type-btn[data-type="SOL"]').classList.add('active');
    });
  });

  // Close modal on outside click
  entryModal.addEventListener('click', (e) => {
    if (e.target === entryModal) closeEntryModal();
  });

  // Initialize buy modal auto-quote
  initializeBuyModal();

  // Load existing positions from server
  fetchActivePositions();

  // Refresh positions every 30 seconds (WebSocket handles real-time updates)
  setInterval(() => {
    if (throttledFetchPositions) throttledFetchPositions();
    else fetchActivePositions();
  }, 30000);
}

function openEntryModal(card) {
  console.log('[DEBUG] openEntryModal called with card:', card);

  if (!card) {
    console.error('openEntryModal: card is null');
    alert('Error: Token data not available');
    return;
  }

  // Ensure card has a mintAddress - try to find it
  let mintAddress = card.mintAddress || card.mint || card.mint_address || card.tokenMint;

  if (!mintAddress) {
    console.error('openEntryModal: card has no mintAddress:', card);
    alert('Error: Token address not found');
    return;
  }

  // If card is minimal, try to get full data from alerts Map
  if (!card.tokenName && !card.name) {
    const fullCard = alerts.get(mintAddress);
    if (fullCard) {
      console.log('[DEBUG] Found full card in alerts Map:', fullCard);
      card = fullCard;
    }
  }

  currentModalCard = card;
  console.log('[DEBUG] currentModalCard set to:', JSON.stringify(currentModalCard, null, 2));

  modalTokenName.textContent = card.tokenName || card.name || 'Unknown Token';
  modalTokenPrice.textContent = `$${(card.priceUSD || card.price || 0).toFixed(6)}`;
  entryAmount.value = '';
  entryModal.style.display = 'flex';
  entryAmount.focus();
}

function closeEntryModal() {
  entryModal.style.display = 'none';
  currentModalCard = null;
}

async function confirmEntry() {
  if (!currentModalCard || !entryAmount.value) {
    alert('Please enter an amount');
    return;
  }

  const amount = parseFloat(entryAmount.value);
  if (isNaN(amount) || amount <= 0) {
    alert('Please enter a valid amount');
    return;
  }

  // Debug: Log the full card object to understand its structure
  console.log('[DEBUG] confirmEntry - currentModalCard:', JSON.stringify(currentModalCard, null, 2));

  // Extract mintAddress - try multiple possible property names
  const mintAddress = currentModalCard.mintAddress ||
                      currentModalCard.mint ||
                      currentModalCard.mint_address ||
                      currentModalCard.tokenMint;

  if (!mintAddress) {
    console.error('[ERROR] No mintAddress found in card:', currentModalCard);
    alert('Error: Token address not found. Please try again.');
    return;
  }

  // Extract price - try multiple possible property names
  const entryPrice = currentModalCard.priceUSD ||
                     currentModalCard.price ||
                     currentModalCard.currentPrice ||
                     currentModalCard.priceSOL ||
                     0.000001; // Fallback to tiny price if none found

  console.log('[DEBUG] Extracted mintAddress:', mintAddress);
  console.log('[DEBUG] Extracted entryPrice:', entryPrice);

  try {
    // Build complete tokenData with all available fields
    const tokenData = {
      // Required fields
      tokenName: currentModalCard.tokenName || currentModalCard.name || 'Unknown',
      tokenSymbol: currentModalCard.tokenSymbol || currentModalCard.symbol || '???',
      mintAddress: mintAddress,

      // Price data
      priceUSD: entryPrice,
      priceSOL: currentModalCard.priceSOL || null,

      // Market data
      marketCap: currentModalCard.marketCapSOL || currentModalCard.mcap || currentModalCard.marketCap || 0,
      holders: currentModalCard.holderCount || currentModalCard.holders || 0,

      // Meta trend info
      metaTrend: currentModalCard.metaTrend || null,
      trendStatus: currentModalCard.trendStatus || null,
      compositeScore: currentModalCard.compositeScore || 0
    };

    const requestBody = {
      mintAddress: mintAddress,
      entryPrice: entryPrice,
      amount: amount,
      amountType: amountType,
      tokenData: tokenData
    };
    console.log('[DEBUG] Sending position entry request:', JSON.stringify(requestBody, null, 2));

    const response = await fetch('/api/dashboard/positions/enter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody)
    });

    const result = await response.json();

    if (result.success) {
      closeEntryModal();
      playAlertSound('high');
      // Use throttled versions to prevent flooding
      if (throttledFetchPositions) throttledFetchPositions();
      else fetchActivePositions();
      if (throttledRenderAlerts) throttledRenderAlerts();
      else renderAlerts();
      addChatMessage('bot', `Position entered: ${currentModalCard.tokenName || 'Unknown'} at $${(currentModalCard.priceUSD || 0).toFixed(6)} (${amount} ${amountType})`);
    } else {
      alert('Failed to enter position: ' + result.error);
    }
  } catch (error) {
    console.error('Error entering position:', error);
    alert('Error entering position: ' + error.message);
  }
}

async function fetchActivePositions() {
  try {
    const response = await fetch('/api/dashboard/positions/active');
    const data = await response.json();

    // Update local state
    activePositions.clear();
    for (const pos of data.positions) {
      activePositions.set(pos.mintAddress, pos);
    }

    // Render positions
    renderPositions(data.positions, data.stats);
  } catch (error) {
    console.warn('Could not fetch positions:', error.message);
  }
}

function renderPositions(positions, stats) {
  // Clear existing position cards
  const existingCards = positionsList.querySelectorAll('.position-card');
  existingCards.forEach(card => card.remove());

  if (positions.length === 0) {
    emptyPositions.style.display = 'block';
    pnlTotal.textContent = '$0.00';
    positionCount.textContent = '0 positions';
    return;
  }

  emptyPositions.style.display = 'none';

  // Calculate total P&L
  const totalPnL = positions.reduce((sum, p) => sum + (p.pnlUSD || 0), 0);
  pnlTotal.textContent = `${totalPnL >= 0 ? '+' : ''}$${totalPnL.toFixed(2)}`;
  pnlTotal.className = 'pnl-total ' + (totalPnL >= 0 ? 'positive' : 'negative');
  positionCount.textContent = `${positions.length} position${positions.length !== 1 ? 's' : ''}`;

  // Render each position (enhanced)
  for (const pos of positions) {
    const cardEl = positionTemplate.content.cloneNode(true).querySelector('.position-card');
    cardEl.dataset.mint = pos.mintAddress;

    // Phase 5: Set position type for real vs tracked vs paper display
    // Paper positions from autonomous trader get their own styling
    // If wallet is unlocked and not a paper position, treat as real (allow selling)
    let positionType;
    if (pos.source === 'paper' || pos.type === 'paper') {
      positionType = 'paper';
    } else if (currentWalletState?.unlocked) {
      positionType = 'real';
    } else {
      positionType = pos.type || 'tracked';
    }
    cardEl.dataset.positionType = positionType;
    console.log(`[Position] ${pos.tokenName}: type=${pos.type}, source=${pos.source}, walletUnlocked=${currentWalletState?.unlocked}, displayType=${positionType}`);

    // Sanitize P&L values before display
    const pnlPercent = sanitizePercent(pos.pnlPercent);

    // Card border color based on P&L
    if (pnlPercent >= 0) {
      cardEl.classList.add('positive');
    } else {
      cardEl.classList.add('negative');
    }
    // Critical state for big losses
    if (pnlPercent <= -30) {
      cardEl.classList.add('critical');
    }

    // Header
    cardEl.querySelector('.position-name').textContent = pos.tokenName;
    const pnlEl = cardEl.querySelector('.position-pnl');
    pnlEl.textContent = formatPercent(pnlPercent, 1);
    pnlEl.className = 'position-pnl ' + (pnlPercent >= 0 ? 'positive' : 'negative');

    // P/L Details Row (new)
    const realizedEl = cardEl.querySelector('.realized-pnl');
    if (realizedEl) {
      const realizedSign = (pos.realizedPnLSOL || 0) >= 0 ? '+' : '';
      realizedEl.textContent = `${realizedSign}${(pos.realizedPnLSOL || 0).toFixed(4)}`;
      realizedEl.className = `pnl-value realized-pnl ${(pos.realizedPnLSOL || 0) >= 0 ? 'positive' : 'negative'}`;
    }

    const unrealizedEl = cardEl.querySelector('.unrealized-pnl');
    if (unrealizedEl) {
      const unrealizedSign = (pos.unrealizedPnLSOL || pos.pnlSOL || 0) >= 0 ? '+' : '';
      unrealizedEl.textContent = `${unrealizedSign}${(pos.unrealizedPnLSOL || pos.pnlSOL || 0).toFixed(4)}`;
      unrealizedEl.className = `pnl-value unrealized-pnl ${(pos.unrealizedPnLSOL || pos.pnlSOL || 0) >= 0 ? 'positive' : 'negative'}`;
    }

    // Initial Out Badge
    const initialOutBadge = cardEl.querySelector('.initial-out-badge');
    if (initialOutBadge && pos.initialOut) {
      initialOutBadge.style.display = 'block';
    }

    // Stats grid - with guards for invalid prices
    const entryPrice = pos.entryPrice && pos.entryPrice > 0 ? pos.entryPrice : 0;
    const currentPrice = pos.currentPrice && pos.currentPrice > 0 ? pos.currentPrice : 0;

    cardEl.querySelector('.entry-price').textContent = entryPrice > 0 ? `$${entryPrice.toFixed(6)}` : 'N/A';

    const currentPriceEl = cardEl.querySelector('.current-price');
    currentPriceEl.textContent = currentPrice > 0 ? `$${currentPrice.toFixed(6)}` : 'N/A';
    currentPriceEl.className = 'stat-value ' + (pnlPercent >= 0 ? 'positive' : 'negative');

    // High price with P&L - sanitized
    const highPriceEl = cardEl.querySelector('.high-price');
    let highPnl = 0;
    if (pos.highPnl && isFinite(pos.highPnl)) {
      highPnl = sanitizePercent(pos.highPnl);
    } else if (pos.highPrice > 0 && entryPrice > 0) {
      highPnl = sanitizePercent(((pos.highPrice - entryPrice) / entryPrice) * 100);
    }
    highPriceEl.textContent = `+${highPnl.toFixed(0)}%`;
    highPriceEl.className = 'stat-value positive';

    // Drawdown
    const drawdownEl = cardEl.querySelector('.drawdown-value');
    const drawdown = pos.drawdownPercent || 0;
    if (drawdown > 0) {
      drawdownEl.textContent = `-${drawdown.toFixed(0)}%`;
      drawdownEl.className = 'stat-value ' + (drawdown > 20 ? 'negative' : '');
    } else {
      drawdownEl.textContent = '0%';
      drawdownEl.className = 'stat-value';
    }

    // Health indicators
    const velocityEl = cardEl.querySelector('.velocity-value');
    const velocity = pos.currentVelocity || 0;
    const velocityTrend = pos.velocityTrend || 'stable';
    velocityEl.textContent = `${velocity.toFixed(1)} tx/min`;
    if (velocityTrend === 'increasing') {
      velocityEl.className = 'health-value trending-up';
    } else if (velocityTrend === 'dying') {
      velocityEl.className = 'health-value trending-down';
    } else {
      velocityEl.className = 'health-value stable';
    }

    const holdersEl = cardEl.querySelector('.holders-value');
    const holders = pos.currentHolders || 0;
    const holdersPeak = pos.holdersPeak || holders;
    if (holdersPeak > 0 && holders < holdersPeak) {
      holdersEl.textContent = `${holders}/${holdersPeak}`;
      holdersEl.className = 'health-value ' + (holders < holdersPeak * 0.8 ? 'trending-down' : 'stable');
    } else {
      holdersEl.textContent = `${holders}`;
      holdersEl.className = 'health-value stable';
    }

    cardEl.querySelector('.hold-time').textContent = formatHoldTime(pos.holdTimeMs);

    // Position alerts (last 3)
    const alertsEl = cardEl.querySelector('.position-alerts');
    if (pos.alerts && pos.alerts.length > 0) {
      for (const alert of pos.alerts.slice(-3)) {
        const alertDiv = document.createElement('div');
        // Determine alert class based on type
        let alertClass = 'info';
        if (alert.type.includes('profit') || alert.type === 'new_high') alertClass = 'profit';
        else if (alert.type.includes('loss') || alert.type === 'drawdown') alertClass = 'danger';
        else if (alert.type.includes('warning') || alert.type.includes('dying') || alert.type.includes('holders')) alertClass = 'warning';

        alertDiv.className = `position-alert ${alertClass}`;
        alertDiv.textContent = alert.message;
        alertsEl.appendChild(alertDiv);
      }
    }

    // Exit button
    cardEl.querySelector('.btn-exit-position').addEventListener('click', () => {
      exitPosition(pos.mintAddress);
    });

    // Partial sell buttons
    const partialSellBtns = cardEl.querySelectorAll('.btn-partial-sell');
    partialSellBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const percent = parseInt(btn.dataset.percent);
        if (confirm(`Sell ${percent}% of ${pos.tokenName}?`)) {
          partialSell(pos.mintAddress, percent);
        }
      });
    });

    // Show coaching if available
    if (pos.coaching) {
      const coachingSection = cardEl.querySelector('.coaching-suggestion');
      if (coachingSection) {
        coachingSection.style.display = 'flex';
        coachingSection.className = `coaching-suggestion ${pos.coaching.severity || 'info'}`;
        const iconEl = coachingSection.querySelector('.coaching-icon');
        const messageEl = coachingSection.querySelector('.coaching-message');
        if (iconEl) iconEl.textContent = getCoachingIcon(pos.coaching.severity, pos.coaching.type);
        if (messageEl) messageEl.textContent = pos.coaching.message;
      }
    }

    positionsList.appendChild(cardEl);
  }
}

async function exitPosition(mintAddress) {
  if (!confirm('Exit this position?')) return;

  try {
    const response = await fetch('/api/dashboard/positions/exit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mintAddress })
    });

    const result = await response.json();

    if (result.success) {
      playAlertSound('medium');
      // Use throttled versions
      if (throttledFetchPositions) throttledFetchPositions();
      else fetchActivePositions();
      if (throttledRenderAlerts) throttledRenderAlerts();
      else renderAlerts();
      addChatMessage('bot', result.message);
    } else {
      alert('Failed to exit position: ' + result.error);
    }
  } catch (error) {
    alert('Error exiting position: ' + error.message);
  }
}

function formatHoldTime(ms) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainingMins = minutes % 60;
  if (hours < 24) return `${hours}h ${remainingMins}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

// ============================================
// AI CHAT
// ============================================

let chatMessages, chatInput, chatSend;

function initializeChat() {
  chatMessages = document.getElementById('chat-messages');
  chatInput = document.getElementById('chat-input');
  chatSend = document.getElementById('chat-send');

  chatSend.addEventListener('click', sendChatMessage);
  chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') sendChatMessage();
  });

  // Minimize button
  document.getElementById('chat-minimize').addEventListener('click', () => {
    document.getElementById('chat-panel').classList.toggle('minimized');
  });
}

async function sendChatMessage() {
  const message = chatInput.value.trim();
  if (!message) return;

  // Add user message
  addChatMessage('user', message);
  chatInput.value = '';

  try {
    const response = await fetch('/api/dashboard/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message })
    });

    const result = await response.json();

    if (result.success) {
      addChatMessage('bot', result.response);
    } else {
      addChatMessage('bot', 'Sorry, I had trouble understanding that. Try asking about your positions or opportunities!');
    }
  } catch (error) {
    console.error('Chat error:', error);
    addChatMessage('bot', 'Connection error. Please try again.');
  }
}

function addChatMessage(type, text) {
  const messageEl = document.createElement('div');
  messageEl.className = `chat-message ${type}`;

  // Convert markdown-like formatting
  const formattedText = text
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');

  messageEl.innerHTML = `<span class="message-text">${formattedText}</span>`;
  chatMessages.appendChild(messageEl);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

/**
 * Handle proactive AI commentary (AI speaks without being asked)
 */
function handleAIProactiveMessage(data) {
  const { message, type, trigger, mintAddress } = data;

  // Determine CSS class based on message type
  const typeClass = {
    'critical': 'alert-type',
    'warning': 'alert-type',
    'opportunity': 'opportunity-type',
    'info': ''
  }[type] || '';

  // Create proactive message element with special styling
  const messageEl = document.createElement('div');
  messageEl.className = `chat-message ai ai-proactive-message ${typeClass}`;

  // Add header with trigger info
  const triggerLabel = {
    'position_drop': 'Position Alert',
    'critical_drop': 'Critical Alert',
    'drawdown': 'Drawdown Warning',
    'velocity_collapse': 'Momentum Alert',
    'take_profit': 'Profit Milestone',
    'rug_pattern': 'Rug Warning',
    'missed_opportunity': 'Hindsight'
  }[trigger] || 'AI Insight';

  // Format the message with markdown
  const formattedText = message
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');

  messageEl.innerHTML = `
    <div class="ai-message-header">
      <span class="ai-message-trigger">${triggerLabel}</span>
      <span class="ai-message-time">${new Date().toLocaleTimeString()}</span>
    </div>
    <span class="message-text">${formattedText}</span>
  `;

  chatMessages.appendChild(messageEl);
  chatMessages.scrollTop = chatMessages.scrollHeight;

  // Play appropriate sound based on type
  if (type === 'critical') {
    playAlertSound('urgent');
  } else if (type === 'warning') {
    playAlertSound('high');
  } else if (type === 'opportunity') {
    playAlertSound('high');
  }

  // If there's a mintAddress, highlight the relevant position card briefly
  if (mintAddress) {
    const positionCard = document.querySelector(`.position-card[data-mint="${mintAddress}"]`);
    if (positionCard) {
      positionCard.classList.add('ai-highlighted');
      setTimeout(() => positionCard.classList.remove('ai-highlighted'), 3000);
    }
  }

  console.log(`🤖 AI Proactive: [${trigger}] ${message.substring(0, 50)}...`);
}

// ============================================
// POSITION UPDATE HANDLERS
// ============================================

function handlePositionUpdate(data) {
  // Update local state IMMEDIATELY for real-time display
  if (data.action === 'updated') {
    activePositions.set(data.position.mintAddress, data.position);

    // Update position card instantly without full re-fetch
    updatePositionCardRealtime(data.position);
  } else if (data.action === 'exited') {
    activePositions.delete(data.position.mintAddress);
    renderPositions(); // Re-render on exit
  } else if (data.action === 'entered') {
    activePositions.set(data.position.mintAddress, data.position);
    renderPositions();
    playAlertSound('high');
  }

  // Only re-render alerts on exit (button state changes)
  if (data.action === 'exited') {
    if (throttledRenderAlerts) {
      throttledRenderAlerts();
    } else {
      renderAlerts();
    }
  }
}

// REAL-TIME position card update (no re-render, just update values)
function updatePositionCardRealtime(position) {
  const card = document.querySelector(`.position-card[data-mint="${position.mintAddress}"]`);
  if (!card) return;

  // Get cached values for comparison
  const cached = priceCache.get(position.mintAddress) || {};
  const oldPrice = cached.price || 0;
  const oldPnl = cached.pnlPercent || 0;

  // Sanitize P&L values
  const pnlPercent = sanitizePercent(position.pnlPercent);
  const currentPrice = position.currentPrice && position.currentPrice > 0 ? position.currentPrice : 0;

  // Update P&L display with flash animation
  const pnlEl = card.querySelector('.position-pnl');
  if (pnlEl) {
    pnlEl.textContent = formatPercent(pnlPercent, 1);
    pnlEl.className = `position-pnl ${pnlPercent >= 0 ? 'positive' : 'negative'}`;
    applyPriceFlash(pnlEl, pnlPercent, oldPnl);
  }

  // Update current price with flash animation
  const currentPriceEl = card.querySelector('.current-price');
  if (currentPriceEl) {
    currentPriceEl.textContent = currentPrice > 0 ? `$${currentPrice.toFixed(8)}` : 'N/A';
    applyPriceFlash(currentPriceEl, currentPrice, oldPrice);
  }

  // Update cache for next comparison
  priceCache.set(position.mintAddress, {
    price: currentPrice,
    pnlPercent: pnlPercent,
    timestamp: Date.now()
  });

  // Update USD P&L
  const pnlUsd = card.querySelector('.pnl-usd');
  if (pnlUsd) {
    const pnlUsdValue = sanitizePercent(position.pnlUSD);
    const sign = pnlUsdValue >= 0 ? '+' : '';
    pnlUsd.textContent = `${sign}$${pnlUsdValue.toFixed(2)}`;
  }

  // Update high price with sanitized highPnl
  const highPrice = card.querySelector('.high-price');
  if (highPrice && position.highPnl) {
    const highPnl = sanitizePercent(position.highPnl);
    highPrice.textContent = `$${position.highPrice?.toFixed(8) || '0'} (+${highPnl.toFixed(0)}%)`;
  }

  // Update drawdown
  const drawdown = card.querySelector('.drawdown-value');
  if (drawdown && position.drawdownPercent > 0) {
    const drawdownPct = sanitizePercent(position.drawdownPercent);
    drawdown.textContent = `-${drawdownPct.toFixed(1)}%`;
  }

  // Update velocity
  const velocity = card.querySelector('.velocity-value');
  if (velocity) {
    velocity.textContent = `${position.currentVelocity?.toFixed(1) || '0'} tx/min`;
  }

  // Update consecutive sells (rug indicator)
  const sellsIndicator = card.querySelector('.consecutive-sells');
  if (sellsIndicator) {
    if (position.consecutiveSells >= 3) {
      sellsIndicator.textContent = `⚠️ ${position.consecutiveSells} sells`;
      sellsIndicator.classList.add('warning');
    } else {
      sellsIndicator.textContent = '';
      sellsIndicator.classList.remove('warning');
    }
  }

  // Update card state based on P&L
  card.classList.remove('positive', 'negative', 'critical');
  if (position.pnlPercent >= 20) {
    card.classList.add('positive');
  } else if (position.pnlPercent <= -30) {
    card.classList.add('critical');
  } else if (position.pnlPercent < 0) {
    card.classList.add('negative');
  }

  // Flash if there are consecutive sells
  if (position.consecutiveSells >= 5) {
    card.classList.add('rug-warning');
    setTimeout(() => card.classList.remove('rug-warning'), 500);
  }
}

// ============================================
// WAR MODE EVENT HANDLERS
// ============================================

function handleWarModeActivated(data) {
  console.log('⚔️ War Mode Activated:', data);

  // Add position to activePositions
  if (data.position) {
    activePositions.set(data.position.mintAddress, data.position);
    renderPositions();
    playAlertSound('high');

    // Show coaching message
    addChatMessage('ai', `⚔️ WAR MODE ACTIVATED for ${data.position.tokenName}. Watching every trade. Let's get this bread!`);
  }
}

function handleWarModeUpdate(data) {
  // Update position in real-time (every 2 seconds from Helius)
  if (data.position) {
    const pos = data.position;
    activePositions.set(pos.mintAddress, pos);

    // Use existing real-time update function
    updatePositionCardRealtime(pos);
  }
}

function handleWarModeAlert(data) {
  console.log('⚔️ War Mode Alert:', data);

  // Show the alert in the chat
  if (data.alert) {
    const severityEmoji = {
      critical: '🚨',
      warning: '⚠️',
      positive: '💚',
      suggestion: '💡'
    }[data.alert.severity] || '📢';

    addChatMessage('ai', `${severityEmoji} ${data.alert.message}`);

    // Play sound for critical/warning alerts
    if (data.alert.severity === 'critical') {
      playAlertSound('urgent');
    } else if (data.alert.severity === 'warning') {
      playAlertSound('high');
    }
  }

  // Also update position data
  if (data.position) {
    activePositions.set(data.position.mintAddress, data.position);
    updatePositionCardRealtime(data.position);
  }
}

function handleWarModeDeactivated(data) {
  console.log('⚔️ War Mode Deactivated:', data);

  // Show exit message with P&L
  if (data.exitData) {
    const pnl = data.exitData.pnlPercent || 0;
    const emoji = pnl >= 0 ? '💰' : '📉';
    const sign = pnl >= 0 ? '+' : '';
    addChatMessage('ai', `${emoji} Position closed: ${sign}${pnl.toFixed(1)}% P&L. Back to scanning mode.`);

    // Remove from activePositions
    if (data.exitData.mintAddress) {
      activePositions.delete(data.exitData.mintAddress);
    }
  }

  // Re-render positions
  renderPositions();
}

// Handle real-time trade updates (flash indicator)
function handleTradeUpdate(data) {
  const card = document.querySelector(`.position-card[data-mint="${data.mintAddress}"]`);
  if (!card) return;

  // Flash the card based on trade type
  const flashColor = data.trade.type === 'buy' ? 'trade-flash-buy' : 'trade-flash-sell';
  card.classList.add(flashColor);

  // Remove flash after 200ms
  setTimeout(() => {
    card.classList.remove(flashColor);
  }, 200);

  // Update trade indicator
  const tradeIndicator = card.querySelector('.last-trade');
  if (tradeIndicator) {
    const emoji = data.trade.type === 'buy' ? '🟢' : '🔴';
    tradeIndicator.textContent = `${emoji} ${data.trade.solAmount?.toFixed(2) || '?'} SOL`;
  }
}

// Handle sound alerts from backend
function handleSoundAlert(data) {
  if (data.type === 'critical') {
    playAlertSound('critical');
    flashScreen();
  } else if (data.type === 'positive') {
    playAlertSound('high');
  } else if (data.type === 'warning') {
    playAlertSound('warning');
  }
}

// Flash screen for critical alerts
function flashScreen() {
  const flash = document.createElement('div');
  flash.className = 'screen-flash';
  document.body.appendChild(flash);
  setTimeout(() => flash.remove(), 300);
}

function handlePositionAlert(data) {
  // Show alert in chat
  addChatMessage('bot', data.alert.message);

  // Visual indicator based on severity
  const card = document.querySelector(`.position-card[data-mint="${data.mintAddress}"]`);
  if (card) {
    // Add alert class based on severity
    if (data.alert.severity === 'critical') {
      card.classList.add('alert-critical');
      setTimeout(() => card.classList.remove('alert-critical'), 2000);
    } else if (data.alert.severity === 'warning') {
      card.classList.add('alert-warning');
      setTimeout(() => card.classList.remove('alert-warning'), 1500);
    } else if (data.alert.severity === 'positive') {
      card.classList.add('alert-positive');
      setTimeout(() => card.classList.remove('alert-positive'), 1500);
    }

    // Update alerts list in card
    const alertsContainer = card.querySelector('.position-alerts');
    if (alertsContainer) {
      const alertEl = document.createElement('div');
      alertEl.className = `position-alert-item ${data.alert.severity || 'info'}`;
      alertEl.textContent = data.alert.message;
      alertsContainer.insertBefore(alertEl, alertsContainer.firstChild);

      // Keep only last 5 alerts visible
      while (alertsContainer.children.length > 5) {
        alertsContainer.removeChild(alertsContainer.lastChild);
      }
    }
  }
}

// ============================================
// P/L SUMMARY PANEL HANDLERS
// ============================================

function handlePnLUpdate(data) {
  // Real-time P/L update for a specific position
  const card = document.querySelector(`.position-card[data-mint="${data.mintAddress}"]`);
  if (!card) return;

  // Update unrealized P/L display
  const unrealizedEl = card.querySelector('.unrealized-pnl');
  if (unrealizedEl) {
    const sign = data.unrealizedPnLSOL >= 0 ? '+' : '';
    unrealizedEl.textContent = `${sign}${data.unrealizedPnLSOL?.toFixed(4) || '0.0000'}`;
    unrealizedEl.className = `pnl-value unrealized-pnl ${data.unrealizedPnLSOL >= 0 ? 'positive' : 'negative'}`;
  }

  // Update realized P/L display
  const realizedEl = card.querySelector('.realized-pnl');
  if (realizedEl) {
    const sign = data.realizedPnLSOL >= 0 ? '+' : '';
    realizedEl.textContent = `${sign}${data.realizedPnLSOL?.toFixed(4) || '0.0000'}`;
    realizedEl.className = `pnl-value realized-pnl ${data.realizedPnLSOL >= 0 ? 'positive' : 'negative'}`;
  }

  // Update position P/L percentage
  const pnlEl = card.querySelector('.position-pnl');
  if (pnlEl) {
    const sign = data.unrealizedPnLPercent >= 0 ? '+' : '';
    pnlEl.textContent = `${sign}${data.unrealizedPnLPercent?.toFixed(1) || '0'}%`;
    pnlEl.className = `position-pnl ${data.unrealizedPnLPercent >= 0 ? 'positive' : 'negative'}`;
  }

  // Update current price
  const currentPriceEl = card.querySelector('.current-price');
  if (currentPriceEl && data.currentPrice) {
    currentPriceEl.textContent = `$${data.currentPrice.toFixed(8)}`;
  }

  // Update max gain/drawdown indicators
  if (data.maxGainPercent > 0) {
    const highEl = card.querySelector('.high-price');
    if (highEl) {
      highEl.textContent = `+${data.maxGainPercent.toFixed(0)}%`;
    }
  }

  if (data.maxDrawdownPercent > 0) {
    const drawdownEl = card.querySelector('.drawdown-value');
    if (drawdownEl) {
      drawdownEl.textContent = `-${data.maxDrawdownPercent.toFixed(0)}%`;
    }
  }

  // Flash card on significant change
  const pnlChange = Math.abs(data.unrealizedPnLPercent || 0);
  if (pnlChange >= 10) {
    card.classList.add(data.unrealizedPnLPercent >= 0 ? 'pnl-flash-positive' : 'pnl-flash-negative');
    setTimeout(() => {
      card.classList.remove('pnl-flash-positive', 'pnl-flash-negative');
    }, 300);
  }
}

function handleSessionStats(data) {
  // Update session P/L summary panel
  const totalEl = document.getElementById('session-pnl-total');
  const realizedEl = document.getElementById('session-realized');
  const unrealizedEl = document.getElementById('session-unrealized');
  const winrateEl = document.getElementById('session-winrate');
  const tradesEl = document.getElementById('session-trades');

  if (data.pnl) {
    // Total P/L
    if (totalEl) {
      const sign = data.pnl.totalSOL >= 0 ? '+' : '';
      totalEl.textContent = `${sign}${data.pnl.totalSOL?.toFixed(4) || '0.0000'} SOL`;
      totalEl.className = `pnl-total-value ${data.pnl.totalSOL >= 0 ? 'positive' : 'negative'}`;
    }

    // Realized
    if (realizedEl) {
      const sign = data.pnl.realizedSOL >= 0 ? '+' : '';
      realizedEl.textContent = `${sign}${data.pnl.realizedSOL?.toFixed(4) || '0.0000'}`;
      realizedEl.className = `pnl-detail-value ${data.pnl.realizedSOL >= 0 ? 'positive' : 'negative'}`;
    }

    // Unrealized
    if (unrealizedEl) {
      const sign = data.pnl.unrealizedSOL >= 0 ? '+' : '';
      unrealizedEl.textContent = `${sign}${data.pnl.unrealizedSOL?.toFixed(4) || '0.0000'}`;
      unrealizedEl.className = `pnl-detail-value ${data.pnl.unrealizedSOL >= 0 ? 'positive' : 'negative'}`;
    }
  }

  if (data.performance) {
    // Win rate
    if (winrateEl) {
      winrateEl.textContent = `${data.performance.winRate || '0'}%`;
      const rate = parseFloat(data.performance.winRate);
      winrateEl.className = `pnl-detail-value ${rate >= 50 ? 'positive' : rate < 40 ? 'negative' : ''}`;
    }

    // Trades (W/L)
    if (tradesEl) {
      tradesEl.textContent = `${data.performance.wins || 0}W/${data.performance.losses || 0}L`;
    }
  }

  // Update panel visibility based on activity
  const panel = document.getElementById('pnl-summary-panel');
  if (panel && (data.session?.activeTradesCount > 0 || data.session?.tradesClosed > 0)) {
    panel.classList.add('active');
  }
}

// ============================================
// COACHING MESSAGE HANDLERS
// ============================================

function handleCoachingMessage(data) {
  // Show coaching toast notification
  showCoachingToast(data);

  // Update coaching section in position card
  updatePositionCoaching(data);

  // Add to chat if significant
  if (data.severity === 'critical' || data.severity === 'positive') {
    addChatMessage('bot', `[${data.tokenName}] ${data.message}`);
  }

  // Play sound based on severity
  if (data.severity === 'critical') {
    playAlertSound('critical');
  } else if (data.severity === 'positive') {
    playAlertSound('high');
  } else if (data.severity === 'warning') {
    playAlertSound('warning');
  }
}

function showCoachingToast(data) {
  const container = document.getElementById('coaching-toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `coaching-toast ${data.severity || 'info'}`;

  toast.innerHTML = `
    <div class="toast-header">
      <span class="toast-token">${data.tokenName || 'Position'}</span>
      <span class="toast-pnl ${(data.currentPnL || 0) >= 0 ? 'positive' : 'negative'}">
        ${(data.currentPnL || 0) >= 0 ? '+' : ''}${(data.currentPnL || 0).toFixed(1)}%
      </span>
    </div>
    <div class="toast-message">${data.message}</div>
    ${data.suggestion ? `<div class="toast-suggestion">${getSuggestionText(data.suggestion)}</div>` : ''}
  `;

  container.appendChild(toast);

  // Animate in
  setTimeout(() => toast.classList.add('show'), 10);

  // Remove after 5 seconds
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 5000);
}

function getSuggestionText(suggestion) {
  const suggestions = {
    'TAKE_INITIAL': 'Consider selling 25-30% (initial out)',
    'SECURE_PROFITS': 'Take 50%+ profits now',
    'TAKE_MAJORITY': 'Sell 70%+ - house money time!',
    'CELEBRATE': 'Incredible trade! Lock in gains!',
    'MONITOR': 'Watch closely for recovery',
    'CUT_LOSSES': 'Consider exiting to limit losses',
    'EXIT_NOW': 'Exit immediately!',
    'HOLD': 'Hold position',
    'TRAIL_STOP': 'Trail your stop-loss up'
  };
  return suggestions[suggestion] || suggestion;
}

function updatePositionCoaching(data) {
  const card = document.querySelector(`.position-card[data-mint="${data.mintAddress}"]`);
  if (!card) return;

  const coachingSection = card.querySelector('.coaching-suggestion');
  if (!coachingSection) return;

  // Show coaching section
  coachingSection.style.display = 'flex';
  coachingSection.className = `coaching-suggestion ${data.severity || 'info'}`;

  const iconEl = coachingSection.querySelector('.coaching-icon');
  const messageEl = coachingSection.querySelector('.coaching-message');

  if (iconEl) {
    iconEl.textContent = getCoachingIcon(data.severity, data.type);
  }

  if (messageEl) {
    messageEl.textContent = data.message;
  }
}

function getCoachingIcon(severity, type) {
  if (severity === 'critical') return '';
  if (severity === 'positive') return '';
  if (severity === 'warning') return '';
  if (type === 'profit_target') return '';
  if (type === 'stop_loss') return '';
  return '';
}

// ============================================
// TRADE MANAGER UPDATE HANDLER
// ============================================

function handleTradeManagerUpdate(data) {
  if (data.action === 'opened') {
    // New trade opened - refresh positions
    if (throttledFetchPositions) throttledFetchPositions();
    else fetchActivePositions();
    playAlertSound('high');
  } else if (data.action === 'closed') {
    // Trade closed - refresh positions and show result
    if (throttledFetchPositions) throttledFetchPositions();
    else fetchActivePositions();

    // Show result in chat
    const sign = (data.trade.finalPnLPercent || 0) >= 0 ? '+' : '';
    const emoji = (data.trade.finalPnLPercent || 0) >= 0 ? '' : '';
    addChatMessage('bot', `${emoji} Trade closed: ${data.trade.tokenName} ${sign}${(data.trade.finalPnLPercent || 0).toFixed(1)}% (${sign}${(data.trade.finalPnLSOL || 0).toFixed(4)} SOL)`);

    playAlertSound((data.trade.finalPnLPercent || 0) >= 0 ? 'high' : 'warning');
  } else if (data.action === 'partial_sell') {
    // Partial sell - update card
    const card = document.querySelector(`.position-card[data-mint="${data.trade.mintAddress}"]`);
    if (card) {
      // Update realized P/L
      const realizedEl = card.querySelector('.realized-pnl');
      if (realizedEl) {
        const sign = data.trade.realizedPnLSOL >= 0 ? '+' : '';
        realizedEl.textContent = `${sign}${data.trade.realizedPnLSOL?.toFixed(4) || '0.0000'}`;
      }

      // Show initial out badge if applicable
      if (data.trade.initialOut) {
        const badge = card.querySelector('.initial-out-badge');
        if (badge) badge.style.display = 'block';
      }

      // Flash card
      card.classList.add('partial-sell-flash');
      setTimeout(() => card.classList.remove('partial-sell-flash'), 500);
    }
  }
}

// ============================================
// SELL EXECUTION HANDLER (Unified)
// ============================================

async function executePositionSell(mintAddress, percent, trigger = 'MANUAL') {
  const position = activePositions.get(mintAddress);
  const tokenName = position?.tokenName || 'Token';

  try {
    // Disable all sell buttons for this position during execution
    const positionCard = document.querySelector(`.position-card[data-mint="${mintAddress}"]`);
    if (positionCard) {
      const sellBtns = positionCard.querySelectorAll('.btn-real-sell, .btn-partial-sell');
      sellBtns.forEach(btn => {
        btn.disabled = true;
        btn.dataset.originalText = btn.textContent;
        btn.textContent = '⏳';
      });
    }

    const response = await fetch('/api/dashboard/position/sell', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mintAddress,
        percent,
        trigger,
        slippageBps: 500 // 5% slippage
      })
    });

    const result = await response.json();

    if (result.success) {
      playAlertSound('medium');
      const pnlDisplay = result.trade.pnlPercent >= 0 ?
        `+${result.trade.pnlPercent.toFixed(1)}%` :
        `${result.trade.pnlPercent.toFixed(1)}%`;
      addChatMessage('bot', `✅ Sold ${percent}% of ${tokenName}! ${pnlDisplay} | TX: ${result.trade.signature?.slice(0,8) || 'success'}...`);

      // Refresh positions after sale
      setTimeout(() => {
        if (throttledFetchPositions) throttledFetchPositions();
        else fetchActivePositions();
      }, 2000);
    } else {
      alert(`Failed to sell: ${result.error}`);
    }

    return result;
  } catch (error) {
    alert(`Error executing sell: ${error.message}`);
    return { success: false, error: error.message };
  } finally {
    // Re-enable buttons
    const positionCard = document.querySelector(`.position-card[data-mint="${mintAddress}"]`);
    if (positionCard) {
      const sellBtns = positionCard.querySelectorAll('.btn-real-sell, .btn-partial-sell');
      sellBtns.forEach(btn => {
        btn.disabled = false;
        btn.textContent = btn.dataset.originalText || btn.textContent.replace('⏳', '');
      });
    }
  }
}

// Legacy function for backwards compatibility
async function partialSell(mintAddress, percent) {
  return executePositionSell(mintAddress, percent, 'MANUAL');
}

// ============================================
// AI EXIT ANALYSIS OVERLAY
// ============================================

async function fetchAIAnalysis(mintAddress) {
  try {
    const response = await fetch(`/api/dashboard/position/analysis/${mintAddress}`);
    const result = await response.json();
    return result.success ? result.analysis : null;
  } catch (error) {
    console.warn('Failed to fetch AI analysis:', error);
    return null;
  }
}

function updateAIAnalysisOverlay(card, analysis) {
  const overlay = card.querySelector('.ai-exit-analysis');
  if (!overlay || !analysis) return;

  // Show overlay
  overlay.style.display = 'block';

  // Update momentum
  const momentumEl = overlay.querySelector('.momentum-status');
  if (momentumEl) {
    momentumEl.textContent = analysis.momentum || 'NEUTRAL';
    momentumEl.className = 'analysis-value momentum-status ' +
      (analysis.momentum === 'BULLISH' ? 'status-bullish' :
       analysis.momentum === 'BEARISH' ? 'status-bearish' : 'status-neutral');
  }

  // Update recovery probability
  const recoveryEl = overlay.querySelector('.recovery-prob');
  if (recoveryEl) {
    const recoveryProb = analysis.recoveryProbability || 50;
    recoveryEl.textContent = `${recoveryProb}%`;
    recoveryEl.className = 'analysis-value recovery-prob ' +
      (recoveryProb >= 60 ? 'prob-high' : recoveryProb >= 40 ? 'prob-medium' : 'prob-low');
  }

  // Update recommendation
  const recEl = overlay.querySelector('.ai-recommendation');
  if (recEl) {
    recEl.textContent = analysis.recommendation || 'HOLD';
    recEl.className = 'analysis-value ai-recommendation rec-' + (analysis.recommendation || 'hold').toLowerCase();
  }

  // Update confidence
  const confEl = overlay.querySelector('.confidence-badge');
  if (confEl) {
    const conf = analysis.confidence || 50;
    confEl.textContent = `${conf}%`;
    confEl.className = 'confidence-badge conf-' + (conf >= 70 ? 'high' : conf >= 50 ? 'medium' : 'low');
  }

  // Update reasoning
  const reasonEl = overlay.querySelector('.reasoning-text');
  if (reasonEl) {
    reasonEl.textContent = analysis.reason || 'Analyzing position...';
  }
}

async function refreshAIAnalysis(mintAddress) {
  const card = document.querySelector(`.position-card[data-mint="${mintAddress}"]`);
  if (!card) return;

  const refreshBtn = card.querySelector('.analysis-refresh');
  if (refreshBtn) {
    refreshBtn.disabled = true;
    refreshBtn.textContent = '⏳';
  }

  const analysis = await fetchAIAnalysis(mintAddress);
  if (analysis) {
    updateAIAnalysisOverlay(card, analysis);
  }

  if (refreshBtn) {
    refreshBtn.disabled = false;
    refreshBtn.textContent = '↻';
  }
}

// Add event listeners for partial sell buttons
document.addEventListener('click', (e) => {
  if (e.target.classList.contains('btn-partial-sell')) {
    const percent = parseInt(e.target.dataset.percent);
    const card = e.target.closest('.position-card');
    if (card && percent) {
      const mintAddress = card.dataset.mint;
      if (confirm(`Sell ${percent}% of this position?`)) {
        partialSell(mintAddress, percent);
      }
    }
  }
});

// ============================================
// WALLET MANAGEMENT (Phase 4)
// ============================================

let walletModal, walletStatus;
let currentWalletState = { exists: false, unlocked: false, publicKey: null };

function initializeWallet() {
  walletModal = document.getElementById('wallet-modal');
  walletStatus = document.getElementById('wallet-status');

  // Check wallet status on load
  checkWalletStatus();

  // Refresh wallet status every 60 seconds (for session timeout)
  setInterval(checkWalletStatus, 60000);
}

async function checkWalletStatus() {
  try {
    const response = await fetch('/api/dashboard/wallet/status');
    const data = await response.json();

    const wasUnlocked = currentWalletState.unlocked;
    currentWalletState = data;
    updateWalletButton();
    updateWalletViews();

    // Re-render positions if wallet unlock state changed (to show/hide sell buttons)
    if (wasUnlocked !== data.unlocked && activePositions.size > 0) {
      console.log('[Wallet] Unlock state changed, re-rendering positions with sell buttons');
      renderPositions(Array.from(activePositions.values()), null);
    }
  } catch (error) {
    console.warn('Could not check wallet status:', error.message);
  }
}

function updateWalletButton() {
  const btn = document.getElementById('wallet-btn');
  if (!btn) return;

  if (currentWalletState.unlocked) {
    btn.classList.add('unlocked');
    btn.textContent = '💰 Unlocked';
  } else {
    btn.classList.remove('unlocked');
    btn.textContent = '💰 Wallet';
  }
}

function updateWalletViews() {
  const createView = document.getElementById('wallet-create-view');
  const unlockView = document.getElementById('wallet-unlock-view');
  const unlockedView = document.getElementById('wallet-unlocked-view');
  const exportView = document.getElementById('wallet-export-view');
  const statusDiv = document.getElementById('wallet-status');

  // Hide all views
  [createView, unlockView, unlockedView, exportView].forEach(v => {
    if (v) v.style.display = 'none';
  });

  // Update status
  if (statusDiv) {
    if (currentWalletState.unlocked) {
      statusDiv.innerHTML = '<span style="color: var(--accent-success);">✓ Wallet Unlocked</span>';
    } else if (currentWalletState.exists) {
      statusDiv.innerHTML = '<span style="color: var(--text-muted);">🔒 Wallet Locked</span>';
    } else {
      statusDiv.innerHTML = '<span style="color: var(--text-muted);">No wallet found</span>';
    }
  }

  // Show appropriate view
  if (!currentWalletState.exists) {
    if (createView) createView.style.display = 'block';
  } else if (!currentWalletState.unlocked) {
    if (unlockView) unlockView.style.display = 'block';
  } else {
    if (unlockedView) unlockedView.style.display = 'block';
    // Update address and balance
    const addressEl = document.getElementById('wallet-address');
    if (addressEl && currentWalletState.publicKey) {
      addressEl.textContent = currentWalletState.publicKey;
    }
    refreshWalletBalance();
  }
}

function openWalletModal() {
  if (walletModal) {
    walletModal.style.display = 'flex';
    checkWalletStatus();
  }
}

function closeWalletModal() {
  if (walletModal) {
    walletModal.style.display = 'none';
    // Clear sensitive fields
    const fields = ['wallet-password-create', 'wallet-password-confirm',
                    'wallet-password-unlock', 'wallet-password-export', 'private-key-value'];
    fields.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    // Hide export view
    const exportView = document.getElementById('wallet-export-view');
    const privateKeyDisplay = document.getElementById('private-key-display');
    if (exportView) exportView.style.display = 'none';
    if (privateKeyDisplay) privateKeyDisplay.style.display = 'none';
  }
}

async function createWallet() {
  const password = document.getElementById('wallet-password-create')?.value;
  const confirm = document.getElementById('wallet-password-confirm')?.value;

  if (!password || password.length < 8) {
    alert('Password must be at least 8 characters');
    return;
  }

  if (password !== confirm) {
    alert('Passwords do not match');
    return;
  }

  try {
    const response = await fetch('/api/dashboard/wallet/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });

    const result = await response.json();

    if (result.success) {
      alert('Wallet created successfully! Your public key: ' + result.publicKey);
      checkWalletStatus();
    } else {
      alert('Failed to create wallet: ' + result.error);
    }
  } catch (error) {
    alert('Error creating wallet: ' + error.message);
  }
}

async function unlockWallet() {
  const password = document.getElementById('wallet-password-unlock')?.value;

  if (!password) {
    alert('Please enter your password');
    return;
  }

  try {
    const response = await fetch('/api/dashboard/wallet/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });

    const result = await response.json();

    if (result.success) {
      addChatMessage('bot', '🔓 Wallet unlocked! Auto-trading enabled.');
      checkWalletStatus();
    } else {
      alert('Failed to unlock wallet: ' + result.error);
    }
  } catch (error) {
    alert('Error unlocking wallet: ' + error.message);
  }
}

async function lockWallet() {
  try {
    const response = await fetch('/api/dashboard/wallet/lock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });

    const result = await response.json();

    if (result.success) {
      addChatMessage('bot', '🔒 Wallet locked.');
      checkWalletStatus();
    }
  } catch (error) {
    alert('Error locking wallet: ' + error.message);
  }
}

async function refreshWalletBalance() {
  try {
    const response = await fetch('/api/dashboard/wallet/balance');
    const data = await response.json();

    if (data.success) {
      const balanceEl = document.getElementById('wallet-balance');
      if (balanceEl) {
        balanceEl.textContent = `${data.balanceSOL?.toFixed(4) || '0.0000'} SOL`;
      }
    }
  } catch (error) {
    console.warn('Could not refresh balance:', error.message);
  }
}

function copyWalletAddress() {
  const addressEl = document.getElementById('wallet-address');
  if (addressEl && addressEl.textContent) {
    navigator.clipboard.writeText(addressEl.textContent);
    alert('Address copied to clipboard!');
  }
}

function showExportKeyView() {
  const unlockedView = document.getElementById('wallet-unlocked-view');
  const exportView = document.getElementById('wallet-export-view');

  if (unlockedView) unlockedView.style.display = 'none';
  if (exportView) exportView.style.display = 'block';

  // Clear and hide any previous key
  const privateKeyDisplay = document.getElementById('private-key-display');
  if (privateKeyDisplay) privateKeyDisplay.style.display = 'none';
}

function hideExportKeyView() {
  const unlockedView = document.getElementById('wallet-unlocked-view');
  const exportView = document.getElementById('wallet-export-view');
  const privateKeyDisplay = document.getElementById('private-key-display');

  if (unlockedView) unlockedView.style.display = 'block';
  if (exportView) exportView.style.display = 'none';
  if (privateKeyDisplay) privateKeyDisplay.style.display = 'none';

  // Clear password
  const passwordEl = document.getElementById('wallet-password-export');
  if (passwordEl) passwordEl.value = '';
}

async function exportPrivateKey() {
  const password = document.getElementById('wallet-password-export')?.value;

  if (!password) {
    alert('Please enter your password to export');
    return;
  }

  try {
    const response = await fetch('/api/dashboard/wallet/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });

    const result = await response.json();

    if (result.success) {
      const display = document.getElementById('private-key-display');
      const keyValue = document.getElementById('private-key-value');

      if (display && keyValue) {
        keyValue.value = result.privateKey;
        display.style.display = 'block';
      }
    } else {
      alert('Failed to export: ' + result.error);
    }
  } catch (error) {
    alert('Error exporting private key: ' + error.message);
  }
}

function copyPrivateKey() {
  const keyValue = document.getElementById('private-key-value');
  if (keyValue && keyValue.value) {
    navigator.clipboard.writeText(keyValue.value);
    alert('Private key copied! Import it into Phantom wallet.');
  }
}

// Initialize wallet on load
document.addEventListener('DOMContentLoaded', () => {
  initializeWallet();
});

// ============================================
// TRAILING STOP CONTROLS (Phase 4)
// ============================================

// Add trailing stop toggle listeners when rendering position cards
function initializeTrailingStopControls(cardEl, position) {
  const trailToggle = cardEl.querySelector('.trail-enabled');
  const trailConfig = cardEl.querySelector('.trailing-stop-config');
  const trailActivation = cardEl.querySelector('.trail-activation');
  const trailPercent = cardEl.querySelector('.trail-percent');
  const trailMode = cardEl.querySelector('.trail-mode');
  const trailStatusValue = cardEl.querySelector('.trail-status-value');

  if (!trailToggle || !trailConfig) return;

  // Toggle show/hide config
  trailToggle.addEventListener('change', async () => {
    trailConfig.style.display = trailToggle.checked ? 'flex' : 'none';

    if (trailToggle.checked) {
      // Enable trailing stop
      await updateTrailingStop(position.mintAddress, {
        enabled: true,
        activationPercent: parseInt(trailActivation.value),
        trailPercent: parseInt(trailPercent.value),
        mode: trailMode.value
      });
    } else {
      // Disable trailing stop
      await updateTrailingStop(position.mintAddress, { enabled: false });
    }
  });

  // Update settings when changed
  [trailActivation, trailPercent, trailMode].forEach(select => {
    if (select) {
      select.addEventListener('change', async () => {
        if (trailToggle.checked) {
          await updateTrailingStop(position.mintAddress, {
            enabled: true,
            activationPercent: parseInt(trailActivation.value),
            trailPercent: parseInt(trailPercent.value),
            mode: trailMode.value
          });
        }
      });
    }
  });

  // Check if position already has trailing stop
  if (position.trailingStop?.enabled) {
    trailToggle.checked = true;
    trailConfig.style.display = 'flex';
    if (trailActivation && position.trailingStop.activationPercent) {
      trailActivation.value = position.trailingStop.activationPercent;
    }
    if (trailPercent && position.trailingStop.trailPercent) {
      trailPercent.value = position.trailingStop.trailPercent;
    }
    if (trailMode && position.trailingStop.mode) {
      trailMode.value = position.trailingStop.mode;
    }

    // Update status
    if (trailStatusValue) {
      if (position.trailingStop.isActivated) {
        trailStatusValue.textContent = `Active (${position.trailingStop.trailPrice?.toFixed(8) || '0'})`;
        trailStatusValue.classList.add('activated');
      } else {
        trailStatusValue.textContent = 'Waiting for +' + position.trailingStop.activationPercent + '%';
      }
    }
  }
}

async function updateTrailingStop(mintAddress, settings) {
  try {
    const response = await fetch(`/api/dashboard/positions/${mintAddress}/trailing-stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });

    const result = await response.json();

    if (result.success) {
      addChatMessage('bot', settings.enabled
        ? `📊 Trailing stop enabled: +${settings.activationPercent}% activation, ${settings.trailPercent}% trail (${settings.mode} mode)`
        : '📊 Trailing stop disabled');
    } else {
      addChatMessage('bot', `Failed to update trailing stop: ${result.error}`);
    }
  } catch (error) {
    console.error('Failed to update trailing stop:', error);
    addChatMessage('bot', 'Error updating trailing stop');
  }
}

// Handle trailing stop alerts from WebSocket
function handleTrailingStopAlert(data) {
  if (data.type === 'trail_activated') {
    addChatMessage('bot', `📊 Trailing stop ACTIVATED for ${data.tokenName} at +${data.gainPercent?.toFixed(1)}%`);
    playAlertSound('high');
  } else if (data.type === 'trail_hit') {
    addChatMessage('bot', `⚠️ TRAIL HIT for ${data.tokenName} at +${data.gainPercent?.toFixed(1)}%! ${data.mode === 'AUTO' ? 'Executing sell...' : 'Consider selling.'}`);
    playAlertSound('critical');
  }

  // Update position card
  const card = document.querySelector(`.position-card[data-mint="${data.mintAddress}"]`);
  if (card) {
    const statusEl = card.querySelector('.trail-status-value');
    if (statusEl) {
      if (data.type === 'trail_hit') {
        statusEl.textContent = 'TRIGGERED';
        statusEl.classList.add('triggered');
      } else if (data.type === 'trail_activated') {
        statusEl.textContent = 'Active';
        statusEl.classList.add('activated');
      }
    }
  }
}

// ============================================
// LIVE TRADING FUNCTIONS (Phase 5)
// ============================================

let currentBuyCard = null;
let currentSellPosition = null;
let currentQuote = null;


// Initialize buy modal event listeners
function initializeBuyModal() {
  const buyAmountInput = document.getElementById('buy-amount');
  const buySlippageSelect = document.getElementById('buy-slippage');
  const buyModal = document.getElementById('buy-modal');

  if (!buyAmountInput) {
    console.warn('Buy modal elements not found');
    return;
  }

  // Enable Buy button when amount is entered (no quote needed)
  buyAmountInput.addEventListener('input', () => {
    const amount = parseFloat(buyAmountInput.value);
    const buyBtn = document.querySelector('.btn-buy-execute');
    if (buyBtn) {
      if (amount > 0) {
        buyBtn.disabled = false;
        buyBtn.textContent = `Buy for ${amount} SOL`;
      } else {
        buyBtn.disabled = true;
        buyBtn.textContent = 'Enter amount';
      }
    }
  });

  // Quick amount buttons in buy modal
  document.querySelectorAll('#buy-modal .quick-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const amount = e.target.dataset.amount;
      buyAmountInput.value = amount;
      const buyBtn = document.querySelector('.btn-buy-execute');
      if (buyBtn) {
        buyBtn.disabled = false;
        buyBtn.textContent = `Buy for ${amount} SOL`;
      }
    });
  });

  // Close modal on outside click
  buyModal?.addEventListener('click', (e) => {
    if (e.target === buyModal) closeBuyModal();
  });

  console.log('Buy modal initialized (direct buy mode)');
}

// Open buy modal for an alert card
function openBuyModal(card) {
  // Check wallet status first
  if (!currentWalletState.unlocked) {
    alert('Please unlock your wallet first (click the Wallet button)');
    openWalletModal();
    return;
  }

  currentBuyCard = card;
  currentQuote = null;
  document.getElementById('buy-token-name').textContent = card.tokenName || card.name || 'Token';
  document.getElementById('buy-token-price').textContent = `$${(card.priceUSD || card.currentPrice || 0).toFixed(8)}`;
  document.getElementById('buy-amount').value = '';
  document.getElementById('buy-warning').style.display = 'none';

  // Disable Buy button until amount entered
  const buyBtn = document.querySelector('.btn-buy-execute');
  if (buyBtn) {
    buyBtn.disabled = true;
    buyBtn.textContent = 'Enter amount';
  }

  // Update wallet check
  updateBuyWalletCheck();

  document.getElementById('buy-modal').style.display = 'flex';
}

async function updateBuyWalletCheck() {
  const checkEl = document.getElementById('buy-wallet-check');
  try {
    const response = await fetch('/api/dashboard/wallet/balance');
    const data = await response.json();
    if (data.success) {
      checkEl.innerHTML = `<span style="color: var(--accent-success);">✓ Wallet: ${data.balanceSOL.toFixed(4)} SOL</span>`;
    } else {
      checkEl.innerHTML = '<span style="color: var(--accent-danger);">⚠ Wallet error</span>';
    }
  } catch (e) {
    checkEl.innerHTML = '<span style="color: var(--accent-danger);">⚠ Wallet not connected</span>';
  }
}

// Quote fetching disabled due to network issues - buying directly

async function executeBuy() {
  const amount = parseFloat(document.getElementById('buy-amount').value);
  const slippage = parseInt(document.getElementById('buy-slippage').value);
  const mintAddress = currentBuyCard.mintAddress || currentBuyCard.mint;
  const tokenName = currentBuyCard.tokenName || currentBuyCard.name || 'Token';
  const buyBtn = document.querySelector('.btn-buy-execute');

  if (!confirm(`Buy ${tokenName} for ${amount} SOL?`)) return;

  try {
    if (buyBtn) {
      buyBtn.textContent = 'Executing...';
      buyBtn.disabled = true;
    }

    const response = await fetch('/api/dashboard/trade/buy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tokenMint: mintAddress,
        solAmount: amount,
        slippageBps: slippage
      })
    });

    const result = await response.json();

    if (result.success) {
      closeBuyModal();
      addChatMessage('bot', `✅ Bought ${tokenName}! TX: ${result.signature?.slice(0,8) || 'success'}...`);
      playAlertSound('high');

      // Position will be auto-created by backend
      setTimeout(() => {
        if (throttledFetchPositions) throttledFetchPositions();
        else fetchActivePositions();
      }, 2000);
    } else {
      alert('Buy failed: ' + (result.error || 'Unknown error'));
    }
  } catch (error) {
    alert('Error executing buy: ' + error.message);
  } finally {
    if (buyBtn) {
      buyBtn.textContent = 'Buy';
      buyBtn.disabled = false;
    }
  }
}

// Open sell modal for a position
function openSellModal(position, percent) {
  currentSellPosition = { ...position, sellPercent: percent };

  document.getElementById('sell-token-name').textContent = position.tokenName || 'Token';
  const pnl = position.pnlPercent || 0;
  const pnlEl = document.getElementById('sell-current-pnl');
  pnlEl.textContent = `${pnl >= 0 ? '+' : ''}${pnl.toFixed(1)}%`;
  pnlEl.className = `current-pnl ${pnl >= 0 ? 'positive' : 'negative'}`;

  document.getElementById('sell-percent-display').textContent = `${percent}%`;
  const tokenAmount = position.tokenAmount || 0;
  document.getElementById('sell-token-amount').textContent = `${(tokenAmount * percent / 100).toLocaleString()} tokens`;

  // Get sell quote
  getSellQuote(position, percent);

  document.getElementById('sell-modal').style.display = 'flex';
}

async function getSellQuote(position, percent) {
  try {
    const tokenAmount = (position.tokenAmount || 0) * percent / 100;
    const mintAddress = position.mintAddress || position.mint;

    const response = await fetch(`/api/dashboard/trade/quote?inputMint=${mintAddress}&outputMint=So11111111111111111111111111111111111111112&amount=${Math.floor(tokenAmount * 1e6)}&slippageBps=200`);
    const data = await response.json();

    if (data.success) {
      const outputAmount = data.outputAmount || data.quote?.outAmount || 0;
      document.getElementById('sell-quote-sol').textContent = `${(outputAmount / 1e9).toFixed(4)} SOL`;
      document.getElementById('sell-quote-impact').textContent = `${(data.priceImpactPct || 0).toFixed(2)}%`;
    } else {
      document.getElementById('sell-quote-sol').textContent = '--';
      document.getElementById('sell-quote-impact').textContent = '--';
    }
  } catch (error) {
    console.warn('Could not get sell quote:', error);
    document.getElementById('sell-quote-sol').textContent = 'Error';
    document.getElementById('sell-quote-impact').textContent = '--';
  }
}

async function executeSell() {
  const percent = currentSellPosition.sellPercent;
  const slippage = parseInt(document.getElementById('sell-slippage').value);
  const mintAddress = currentSellPosition.mintAddress || currentSellPosition.mint;
  const tokenName = currentSellPosition.tokenName || 'Token';

  if (!confirm(`Sell ${percent}% of ${tokenName}?`)) return;

  try {
    document.querySelector('.btn-confirm-sell').textContent = 'Executing...';
    document.querySelector('.btn-confirm-sell').disabled = true;

    // Use new unified sell endpoint
    const response = await fetch('/api/dashboard/position/sell', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mintAddress: mintAddress,
        percent: percent,
        slippageBps: slippage,
        trigger: 'MODAL'
      })
    });

    const result = await response.json();

    if (result.success) {
      closeSellModal();
      const pnlDisplay = result.trade?.pnlPercent >= 0 ?
        `+${(result.trade.pnlPercent || 0).toFixed(1)}%` :
        `${(result.trade?.pnlPercent || 0).toFixed(1)}%`;
      addChatMessage('bot', `✅ Sold ${percent}% of ${tokenName}! ${pnlDisplay} | TX: ${result.trade?.signature?.slice(0,8) || 'success'}...`);
      playAlertSound('medium');

      setTimeout(() => {
        if (throttledFetchPositions) throttledFetchPositions();
        else fetchActivePositions();
      }, 2000);
    } else {
      alert('Sell failed: ' + (result.error || 'Unknown error'));
    }
  } catch (error) {
    alert('Error executing sell: ' + error.message);
  } finally {
    document.querySelector('.btn-confirm-sell').textContent = 'Confirm Sell';
    document.querySelector('.btn-confirm-sell').disabled = false;
  }
}

function closeBuyModal() {
  document.getElementById('buy-modal').style.display = 'none';
  currentBuyCard = null;
  currentQuote = null;
}

function closeSellModal() {
  document.getElementById('sell-modal').style.display = 'none';
  currentSellPosition = null;
}

// Event listeners for Buy button on alert cards
document.addEventListener('click', (e) => {
  // Buy button on alert cards
  if (e.target.classList.contains('btn-buy')) {
    const card = e.target.closest('.token-card');
    if (card) {
      const mintAddress = card.dataset.mint;
      const cardData = alerts.get(mintAddress);
      if (cardData) {
        openBuyModal(cardData);
      } else {
        // Fallback - extract data from DOM
        openBuyModal({
          mintAddress: mintAddress,
          tokenName: card.querySelector('.token-name')?.textContent || 'Token',
          priceUSD: parseFloat(card.querySelector('.price-value')?.textContent?.replace('$', '') || 0)
        });
      }
    }
  }

  // Real sell buttons on position cards
  if (e.target.classList.contains('btn-real-sell')) {
    const percent = parseInt(e.target.dataset.percent);
    const card = e.target.closest('.position-card');
    if (card && percent) {
      const mintAddress = card.dataset.mint;
      const position = activePositions.get(mintAddress);
      if (position) {
        openSellModal(position, percent);
      } else {
        // Fallback
        openSellModal({
          mintAddress: mintAddress,
          tokenName: card.querySelector('.position-name')?.textContent || 'Token',
          tokenAmount: 0,
          pnlPercent: parseFloat(card.querySelector('.position-pnl')?.textContent?.replace(/[+%]/g, '') || 0)
        }, percent);
      }
    }
  }
});

// Quick amount buttons in buy modal
document.addEventListener('click', (e) => {
  if (e.target.closest('#buy-modal') && e.target.classList.contains('quick-btn')) {
    const amount = e.target.dataset.amount;
    if (amount) {
      document.getElementById('buy-amount').value = amount;
    }
  }
});

// AI Analysis refresh button
document.addEventListener('click', (e) => {
  if (e.target.classList.contains('analysis-refresh')) {
    const card = e.target.closest('.position-card');
    if (card) {
      const mintAddress = card.dataset.mint;
      refreshAIAnalysis(mintAddress);
    }
  }

  // Toggle AI analysis overlay visibility
  if (e.target.classList.contains('btn-show-analysis')) {
    const card = e.target.closest('.position-card');
    if (card) {
      const overlay = card.querySelector('.ai-exit-analysis');
      if (overlay) {
        const isVisible = overlay.style.display !== 'none';
        overlay.style.display = isVisible ? 'none' : 'block';

        // Fetch analysis if showing
        if (!isVisible) {
          const mintAddress = card.dataset.mint;
          refreshAIAnalysis(mintAddress);
        }
      }
    }
  }
});

// Auto-fetch AI analysis for positions with significant loss
async function checkPositionsForAnalysis() {
  for (const [mintAddress, position] of activePositions) {
    // Only auto-show analysis for positions down more than 10%
    if (position.pnlPercent && position.pnlPercent < -10) {
      const card = document.querySelector(`.position-card[data-mint="${mintAddress}"]`);
      if (card) {
        const overlay = card.querySelector('.ai-exit-analysis');
        if (overlay && overlay.style.display === 'none') {
          const analysis = await fetchAIAnalysis(mintAddress);
          if (analysis) {
            updateAIAnalysisOverlay(card, analysis);
          }
        }
      }
    }
  }
}

// Check for analysis every 30 seconds
setInterval(checkPositionsForAnalysis, 30000);

console.log('Smart Alerts Feed initialized (Phase 5 - Live Trading + AI Exit Analysis)');

// ============================================
// SETTINGS & TOKEN MANAGEMENT (Phase 6)
// ============================================

// Current settings state
let currentSettings = null;

/**
 * Open settings modal
 */
async function openSettingsModal() {
  const modal = document.getElementById('settings-modal');
  if (!modal) return;

  modal.style.display = 'flex';

  // Load current settings
  await loadSettings();

  // Load dismissed tokens
  await loadDismissedTokens();

  // Initialize tab switching
  initializeSettingsTabs();
}

/**
 * Close settings modal
 */
function closeSettingsModal() {
  const modal = document.getElementById('settings-modal');
  if (modal) modal.style.display = 'none';
}

/**
 * Initialize settings tabs
 */
function initializeSettingsTabs() {
  const tabs = document.querySelectorAll('.settings-tab');
  const panels = document.querySelectorAll('.settings-panel');

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      // Remove active from all
      tabs.forEach(t => t.classList.remove('active'));
      panels.forEach(p => {
        p.classList.remove('active');
        p.style.display = 'none';
      });

      // Activate clicked tab
      tab.classList.add('active');
      const panelId = `settings-${tab.dataset.tab}`;
      const panel = document.getElementById(panelId);
      if (panel) {
        panel.classList.add('active');
        panel.style.display = 'block';
      }
    });
  });
}

/**
 * Load settings from server
 */
async function loadSettings() {
  try {
    const response = await fetch('/api/dashboard/settings');
    const data = await response.json();

    if (data.success && data.settings) {
      currentSettings = data.settings;
      populateSettingsForm(data.settings);
    }
  } catch (error) {
    console.error('Failed to load settings:', error);
  }
}

/**
 * Populate form fields with settings values
 */
function populateSettingsForm(settings) {
  // Alerts tab
  setInputValue('setting-critical-threshold', settings.alerts?.criticalThreshold);
  setInputValue('setting-high-threshold', settings.alerts?.highThreshold);
  setInputValue('setting-min-display', settings.alerts?.minScoreForDisplay);
  setSelectValue('setting-decay-halflife', settings.alerts?.decayHalfLifeMs);
  setSelectValue('setting-alert-ttl', settings.alerts?.alertTTLMs);

  // AI tab
  setCheckboxValue('setting-ai-enabled', settings.proactiveAI?.enabled);
  setSelectValue('setting-ai-cooldown', settings.proactiveAI?.insightCooldownMs);
  setInputValue('setting-ai-min-score', settings.proactiveAI?.minInterestingScore);

  // Notifications tab
  setCheckboxValue('setting-sound-enabled', settings.notifications?.soundEnabled);
  setCheckboxValue('setting-desktop-enabled', settings.notifications?.desktopEnabled);
  setSelectValue('setting-notification-cooldown', settings.notifications?.cooldownMs);

  // Signal weights
  populateSignalWeights(settings.signals?.weights);
}

function setInputValue(id, value) {
  const el = document.getElementById(id);
  if (el && value !== undefined) el.value = value;
}

function setSelectValue(id, value) {
  const el = document.getElementById(id);
  if (el && value !== undefined) el.value = value;
}

function setCheckboxValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.checked = value !== false;
}

/**
 * Populate signal weights dynamically
 */
function populateSignalWeights(weights) {
  const container = document.getElementById('signal-weights-list');
  if (!container || !weights) return;

  container.innerHTML = '';

  const signalLabels = {
    price_spike: 'Price Spike',
    volume_spike: 'Volume Spike',
    whale_launch: 'Whale Launch',
    holder_acceleration: 'Holder Growth',
    momentum_breakthrough: 'Momentum',
    large_position: 'Large Position',
    capital_rotation: 'Capital Rotation',
    trusted_creator: 'Trusted Creator',
    dex_volume_spike: 'DEX Volume',
    liquidity_healthy: 'Healthy Liquidity'
  };

  for (const [signal, weight] of Object.entries(weights)) {
    const row = document.createElement('div');
    row.className = 'setting-row';
    row.innerHTML = `
      <label>${signalLabels[signal] || signal}</label>
      <div class="setting-input">
        <input type="range" class="signal-weight-slider" data-signal="${signal}"
               min="0" max="30" step="1" value="${weight}">
        <span class="weight-value">${weight}</span>
      </div>
    `;

    // Update value display on change
    const slider = row.querySelector('.signal-weight-slider');
    const valueDisplay = row.querySelector('.weight-value');
    slider.addEventListener('input', () => {
      valueDisplay.textContent = slider.value;
    });

    container.appendChild(row);
  }
}

/**
 * Save settings to server
 */
async function saveSettings() {
  const settings = {
    alerts: {
      criticalThreshold: parseInt(document.getElementById('setting-critical-threshold')?.value) || 85,
      highThreshold: parseInt(document.getElementById('setting-high-threshold')?.value) || 70,
      minScoreForDisplay: parseInt(document.getElementById('setting-min-display')?.value) || 0,
      decayHalfLifeMs: parseInt(document.getElementById('setting-decay-halflife')?.value) || 150000,
      alertTTLMs: parseInt(document.getElementById('setting-alert-ttl')?.value) || 600000
    },
    proactiveAI: {
      enabled: document.getElementById('setting-ai-enabled')?.checked !== false,
      insightCooldownMs: parseInt(document.getElementById('setting-ai-cooldown')?.value) || 180000,
      minInterestingScore: parseInt(document.getElementById('setting-ai-min-score')?.value) || 75
    },
    notifications: {
      soundEnabled: document.getElementById('setting-sound-enabled')?.checked !== false,
      desktopEnabled: document.getElementById('setting-desktop-enabled')?.checked !== false,
      cooldownMs: parseInt(document.getElementById('setting-notification-cooldown')?.value) || 300000
    },
    signals: {
      weights: collectSignalWeights()
    }
  };

  try {
    const response = await fetch('/api/dashboard/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });

    const result = await response.json();

    if (result.success) {
      currentSettings = result.settings;
      addChatMessage('bot', '⚙️ Settings saved successfully!');

      // Apply sound setting immediately
      soundEnabled = settings.notifications.soundEnabled;
      localStorage.setItem('alertSoundEnabled', soundEnabled);

      closeSettingsModal();
    } else {
      alert('Failed to save settings: ' + (result.error || 'Unknown error'));
    }
  } catch (error) {
    alert('Error saving settings: ' + error.message);
  }
}

/**
 * Collect signal weights from sliders
 */
function collectSignalWeights() {
  const weights = {};
  document.querySelectorAll('.signal-weight-slider').forEach(slider => {
    const signal = slider.dataset.signal;
    if (signal) {
      weights[signal] = parseInt(slider.value);
    }
  });
  return weights;
}

/**
 * Reset settings to defaults
 */
async function resetSettings() {
  if (!confirm('Reset all settings to defaults? This cannot be undone.')) return;

  try {
    const response = await fetch('/api/dashboard/settings/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });

    const result = await response.json();

    if (result.success) {
      currentSettings = result.settings;
      populateSettingsForm(result.settings);
      addChatMessage('bot', '⚙️ Settings reset to defaults');
    } else {
      alert('Failed to reset settings: ' + (result.error || 'Unknown error'));
    }
  } catch (error) {
    alert('Error resetting settings: ' + error.message);
  }
}

/**
 * Dismiss an alert (removes from view, persists to database)
 */
async function dismissAlert(mintAddress, tokenName) {
  try {
    const response = await fetch('/api/dashboard/alerts/dismiss', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mintAddress, reason: 'dismissed' })
    });

    const result = await response.json();

    if (result.success) {
      // Remove from local state
      cleanupTokenChart(mintAddress);
      alerts.delete(mintAddress);
      saveAlertsToStorage();
      renderAlerts();
    } else {
      console.error('Failed to dismiss:', result.error);
      // Still remove from UI
      alerts.delete(mintAddress);
      renderAlerts();
    }
  } catch (error) {
    console.error('Error dismissing alert:', error);
    // Still remove from UI
    alerts.delete(mintAddress);
    renderAlerts();
  }
}

/**
 * Mark token as rug (affects learning system)
 */
async function markAsRug(mintAddress, tokenName) {
  if (!confirm(`Mark "${tokenName || mintAddress}" as a rug? This will update the learning system.`)) return;

  try {
    const response = await fetch('/api/dashboard/alerts/mark-rug', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mintAddress })
    });

    const result = await response.json();

    if (result.success) {
      // Remove from local state
      cleanupTokenChart(mintAddress);
      alerts.delete(mintAddress);
      saveAlertsToStorage();
      renderAlerts();

      addChatMessage('bot', `🚫 Marked ${tokenName || 'token'} as rug - learning system updated`);
    } else {
      alert('Failed to mark as rug: ' + (result.error || 'Unknown error'));
    }
  } catch (error) {
    alert('Error marking as rug: ' + error.message);
  }
}

/**
 * Load dismissed tokens for settings modal
 */
async function loadDismissedTokens() {
  try {
    const response = await fetch('/api/dashboard/alerts/dismissed?limit=50');
    const data = await response.json();

    if (data.success) {
      renderDismissedTokens(data.dismissed);
      document.getElementById('dismissed-count').textContent = `(${data.count})`;
    }
  } catch (error) {
    console.error('Failed to load dismissed tokens:', error);
  }
}

/**
 * Render dismissed tokens list
 */
function renderDismissedTokens(dismissed) {
  const container = document.getElementById('dismissed-tokens-list');
  if (!container) return;

  if (!dismissed || dismissed.length === 0) {
    container.innerHTML = '<p class="empty-dismissed">No dismissed tokens</p>';
    return;
  }

  container.innerHTML = dismissed.map(token => `
    <div class="dismissed-token-item" data-mint="${token.mint_address}">
      <div class="dismissed-token-info">
        <span class="dismissed-name">${token.token_name || token.mint_address?.slice(0, 8)}...</span>
        <span class="dismissed-reason ${token.reason}">${token.reason === 'manual_rug' ? '🚫 Rug' : '✕ Dismissed'}</span>
        <span class="dismissed-time">${getTimeAgo(new Date(token.dismissed_at).getTime())}</span>
      </div>
      <button class="btn-restore" onclick="restoreDismissed('${token.mint_address}')">Restore</button>
    </div>
  `).join('');
}

/**
 * Restore a dismissed token
 */
async function restoreDismissed(mintAddress) {
  try {
    const response = await fetch('/api/dashboard/alerts/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mintAddress })
    });

    const result = await response.json();

    if (result.success) {
      await loadDismissedTokens();
      addChatMessage('bot', '✓ Token restored - will appear in alerts again');
    } else {
      alert('Failed to restore: ' + (result.error || 'Unknown error'));
    }
  } catch (error) {
    alert('Error restoring token: ' + error.message);
  }
}

// Make functions globally accessible
window.openSettingsModal = openSettingsModal;
window.closeSettingsModal = closeSettingsModal;
window.saveSettings = saveSettings;
window.resetSettings = resetSettings;
window.restoreDismissed = restoreDismissed;

// ============================================
// AUTONOMOUS TRADING (Phase 7)
// ============================================

let autonomousEnabled = false;
let autonomousMode = 'paper';
let paperPortfolio = null;

/**
 * Initialize autonomous trading controls
 */
function initializeAutonomousTrading() {
  const toggle = document.getElementById('autonomous-toggle');
  const modeSelect = document.getElementById('autonomous-mode');
  const positionSizeSlider = document.getElementById('position-size-slider');
  const positionSizeValue = document.getElementById('position-size-value');

  if (toggle) {
    toggle.addEventListener('change', async (e) => {
      if (e.target.checked) {
        await startAutonomousTrading();
      } else {
        await stopAutonomousTrading();
      }
    });
  }

  if (modeSelect) {
    modeSelect.addEventListener('change', async (e) => {
      await setAutonomousMode(e.target.value);
    });
  }

  // Position size slider handler
  if (positionSizeSlider && positionSizeValue) {
    positionSizeSlider.addEventListener('input', (e) => {
      const size = parseFloat(e.target.value).toFixed(2);
      positionSizeValue.textContent = `${size} SOL`;
    });

    positionSizeSlider.addEventListener('change', async (e) => {
      const size = parseFloat(e.target.value);
      await setPositionSize(size);
    });
  }

  // Load initial status
  fetchAutonomousStatus();

  // Refresh status periodically
  setInterval(fetchAutonomousStatus, 30000);

  // Start session runtime timer
  startSessionRuntimeTimer();

  console.log('Autonomous trading controls initialized');
}

/**
 * Set position size via API
 */
async function setPositionSize(size) {
  try {
    const response = await fetch(`/api/dashboard/trading/position-size/${size}`, {
      method: 'POST'
    });
    const result = await response.json();
    if (result.success) {
      console.log(`Position size set to ${size} SOL`);
    }
  } catch (error) {
    console.error('Failed to set position size:', error);
  }
}

/**
 * Session runtime timer - tracks how long the session has been running
 */
let sessionStartTime = Date.now();

function startSessionRuntimeTimer() {
  const runtimeElement = document.getElementById('session-runtime');
  if (!runtimeElement) return;

  setInterval(() => {
    const elapsed = Date.now() - sessionStartTime;
    const hours = Math.floor(elapsed / 3600000);
    const mins = Math.floor((elapsed % 3600000) / 60000);
    runtimeElement.textContent = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
  }, 1000);
}

/**
 * Start autonomous trading
 */
async function startAutonomousTrading() {
  try {
    const response = await fetch('/api/dashboard/autonomous/start', {
      method: 'POST'
    });
    const result = await response.json();

    if (result.success) {
      autonomousEnabled = true;
      updateAutonomousUI();
      document.getElementById('autonomous-mode').disabled = false;
      addChatMessage('bot', `Started autonomous trading in ${result.mode?.toUpperCase() || 'PAPER'} mode`);
      playAlertSound('high');

      // Show paper portfolio panel
      const panel = document.getElementById('paper-portfolio-panel');
      if (panel) panel.style.display = 'block';
    } else {
      document.getElementById('autonomous-toggle').checked = false;
      alert('Failed to start: ' + result.error);
    }
  } catch (error) {
    document.getElementById('autonomous-toggle').checked = false;
    alert('Error starting autonomous trading: ' + error.message);
  }
}

/**
 * Stop autonomous trading
 */
async function stopAutonomousTrading() {
  try {
    const response = await fetch('/api/dashboard/autonomous/stop', {
      method: 'POST'
    });
    const result = await response.json();

    if (result.success) {
      autonomousEnabled = false;
      updateAutonomousUI();
      document.getElementById('autonomous-mode').disabled = true;
      addChatMessage('bot', 'Autonomous trading stopped');
    }
  } catch (error) {
    alert('Error stopping autonomous trading: ' + error.message);
  }
}

/**
 * Set autonomous trading mode
 */
async function setAutonomousMode(mode) {
  try {
    const response = await fetch('/api/dashboard/autonomous/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode })
    });
    const result = await response.json();

    if (result.success) {
      autonomousMode = mode;
      addChatMessage('bot', `Switched to ${mode.toUpperCase()} mode`);

      // Warn about live mode
      if (mode === 'live' || mode === 'shadow') {
        addChatMessage('bot', 'REAL FUNDS will be used! Make sure your wallet is unlocked.');
      }
    } else {
      // Revert select
      document.getElementById('autonomous-mode').value = autonomousMode;
      alert('Failed to switch mode: ' + result.error);
    }
  } catch (error) {
    document.getElementById('autonomous-mode').value = autonomousMode;
    alert('Error switching mode: ' + error.message);
  }
}

/**
 * Fetch autonomous status from server
 */
async function fetchAutonomousStatus() {
  try {
    const response = await fetch('/api/dashboard/autonomous/status');
    const data = await response.json();

    if (data.success) {
      const status = data.status;
      autonomousEnabled = status.isRunning;
      autonomousMode = status.mode;

      // Update UI
      const toggle = document.getElementById('autonomous-toggle');
      const modeSelect = document.getElementById('autonomous-mode');

      if (toggle) toggle.checked = autonomousEnabled;
      if (modeSelect) {
        modeSelect.value = autonomousMode;
        modeSelect.disabled = !autonomousEnabled;
      }

      // Update paper portfolio
      if (status.portfolio) {
        updatePaperPortfolioUI({
          balance: status.portfolio.balance,
          stats: data.status.stats
        });
      }

      // Update graduation progress
      if (data.graduation) {
        updateGraduationUI(data.graduation);
      }

      updateAutonomousUI();

      // Show/hide paper portfolio panel
      const panel = document.getElementById('paper-portfolio-panel');
      if (panel) {
        panel.style.display = autonomousEnabled || (status.stats?.totalTrades > 0) ? 'block' : 'none';
      }
    }
  } catch (error) {
    console.warn('Failed to fetch autonomous status:', error);
  }
}

/**
 * Update autonomous trading UI
 */
function updateAutonomousUI() {
  const statusEl = document.getElementById('auto-status');
  if (statusEl) {
    if (autonomousEnabled) {
      statusEl.textContent = autonomousMode.toUpperCase();
      statusEl.className = 'auto-status active';
    } else {
      statusEl.textContent = 'OFF';
      statusEl.className = 'auto-status';
    }
  }
}

/**
 * Handle autonomous trade WebSocket message
 */
function handleAutonomousTrade(data) {
  console.log('Autonomous trade:', data);

  // Show trade notification
  const emoji = data.action === 'BUY' ? '' : '';
  const message = `${emoji} AUTO ${data.action}: ${data.tokenName}\n${data.decision?.reasoning || ''}`;

  addChatMessage('bot', message);

  // Play sound
  if (data.action === 'BUY') {
    playAlertSound('high');
  } else {
    const pnl = data.results?.paperPnL || 0;
    playAlertSound(pnl >= 0 ? 'high' : 'warning');
  }

  // Flash the auto status indicator
  const statusEl = document.getElementById('auto-status');
  if (statusEl) {
    statusEl.classList.add('flash');
    setTimeout(() => statusEl.classList.remove('flash'), 500);
  }
}

/**
 * Handle autonomous status WebSocket message
 */
function handleAutonomousStatus(data) {
  autonomousEnabled = data.isRunning;
  autonomousMode = data.mode;
  updateAutonomousUI();

  if (data.portfolio) {
    updatePaperPortfolioUI(data.portfolio);
  }
}

/**
 * Handle mode change WebSocket message
 */
function handleAutonomousModeChange(data) {
  autonomousMode = data.mode;
  const modeSelect = document.getElementById('autonomous-mode');
  if (modeSelect) modeSelect.value = data.mode;
  updateAutonomousUI();
}

/**
 * Handle paper portfolio update WebSocket message
 */
function handlePaperPortfolioUpdate(data) {
  updatePaperPortfolioUI(data);

  // Render trade history if provided
  if (data.tradeHistory) {
    renderTradeHistory(data.tradeHistory);
  }
}

/**
 * Update paper portfolio UI
 */
function updatePaperPortfolioUI(data) {
  paperPortfolio = data;

  // Balance
  const balanceEl = document.getElementById('paper-balance');
  if (balanceEl) {
    balanceEl.textContent = `${(data.balance || 0).toFixed(4)} SOL`;
  }

  // P&L
  const pnlEl = document.getElementById('paper-pnl');
  if (pnlEl && data.stats) {
    const pnl = data.stats.totalPnLPercent || 0;
    const sign = pnl >= 0 ? '+' : '';
    pnlEl.textContent = `${sign}${pnl.toFixed(2)}%`;
    pnlEl.className = `paper-stat-value ${pnl >= 0 ? 'positive' : 'negative'}`;
  }

  // Trades - show open/closed count
  const tradesEl = document.getElementById('paper-trades');
  if (tradesEl && data.stats) {
    const open = data.stats.openPositions || 0;
    const closed = data.stats.closedTrades || 0;
    tradesEl.textContent = `${open} open / ${closed} closed`;
  }

  // Win rate
  const winrateEl = document.getElementById('paper-winrate');
  if (winrateEl && data.stats) {
    winrateEl.textContent = `${data.stats.winRate || 0}%`;
  }

  // Positions list
  const positionsEl = document.getElementById('paper-positions-list');
  if (positionsEl && data.positions) {
    if (data.positions.length === 0) {
      positionsEl.innerHTML = '<div class="empty-paper-positions">No open positions</div>';
    } else {
      positionsEl.innerHTML = data.positions.map(pos => {
        const pnl = pos.pnlPercent || 0;
        const sign = pnl >= 0 ? '+' : '';
        return `
          <div class="paper-position-item">
            <span class="paper-pos-name">${pos.tokenName || 'Token'}</span>
            <span class="paper-pos-pnl ${pnl >= 0 ? 'positive' : 'negative'}">${sign}${pnl.toFixed(1)}%</span>
          </div>
        `;
      }).join('');
    }
  }
}

/**
 * Render trade history list
 * @param {Array} trades - Array of trade records
 */
function renderTradeHistory(trades) {
  const container = document.getElementById('trade-history-list');
  if (!container) return;

  if (!trades || trades.length === 0) {
    container.innerHTML = '<div class="no-trades">No trades yet</div>';
    return;
  }

  // Sort by timestamp descending (newest first)
  const sortedTrades = [...trades].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  container.innerHTML = sortedTrades.map(trade => {
    const isBuy = trade.action === 'BUY';
    const pnlClass = (trade.pnlPercent || 0) >= 0 ? 'profit' : 'loss';
    const pnlSign = (trade.pnlPercent || 0) >= 0 ? '+' : '';
    const timeAgo = formatTimeAgo(trade.timestamp);

    return `
      <div class="trade-entry ${trade.action.toLowerCase()}">
        <div class="trade-header">
          <span class="trade-type ${trade.action.toLowerCase()}">${trade.action}</span>
          <span class="trade-token">${trade.tokenName || 'Unknown'}</span>
          <span class="trade-time">${timeAgo}</span>
        </div>
        <div class="trade-details">
          ${isBuy ? `
            <span>Size: ${(trade.amountSOL || 0).toFixed(3)} SOL</span>
          ` : `
            <span class="${pnlClass}">P&L: ${pnlSign}${(trade.pnlPercent || 0).toFixed(1)}%</span>
            <span class="${pnlClass}">${pnlSign}${(trade.pnlSOL || 0).toFixed(4)} SOL</span>
          `}
        </div>
        ${trade.trigger ? `<div class="trade-trigger">${trade.trigger}</div>` : ''}
      </div>
    `;
  }).join('');
}

/**
 * Format timestamp as relative time ago
 * @param {number} timestamp - Unix timestamp in milliseconds
 * @returns {string} Formatted time ago string
 */
function formatTimeAgo(timestamp) {
  if (!timestamp) return 'Unknown';
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

/**
 * Update graduation progress UI
 */
function updateGraduationUI(graduation) {
  const barEl = document.getElementById('graduation-bar');
  const percentEl = document.getElementById('graduation-percent');

  if (barEl) {
    barEl.style.width = `${graduation.score || 0}%`;
    barEl.className = `graduation-bar ${graduation.ready ? 'ready' : ''}`;
  }

  if (percentEl) {
    percentEl.textContent = `${graduation.score || 0}%`;
  }
}

/**
 * Reset paper portfolio
 */
async function resetPaperPortfolio() {
  if (!confirm('Reset paper portfolio to starting balance? All trade history will be cleared.')) return;

  try {
    const response = await fetch('/api/dashboard/autonomous/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const result = await response.json();

    if (result.success) {
      addChatMessage('bot', 'Paper portfolio reset to starting balance');
      fetchAutonomousStatus();
    } else {
      alert('Failed to reset: ' + result.error);
    }
  } catch (error) {
    alert('Error resetting portfolio: ' + error.message);
  }
}

// Make autonomous functions globally accessible
window.resetPaperPortfolio = resetPaperPortfolio;

// Initialize autonomous trading controls on load
document.addEventListener('DOMContentLoaded', () => {
  setTimeout(initializeAutonomousTrading, 1000);
});

console.log('Autonomous Trading UI loaded (Phase 7)');
