// app.js - Frontend application logic
// Handles WebSocket, UI updates, and training feedback

// State
let ws = null;
let isPaused = false;
let tokenCount = 0;
let graduatedCount = 0;
let tokens = [];
let validatedTokens = []; // Tokens that have received market data
let corrections = [];
let graduations = [];
let metaData = {};
let notifications = []; // AI notifications history
let trenchingStartTime = Date.now();

// Connect to WebSocket
function connectWebSocket() {
  try {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}`;
    
    ws = new WebSocket(wsUrl);
    
    ws.onopen = () => {
      updateConnectionStatus(true);
      console.log('✅ Connected to server');
    };
    
    ws.onmessage = (event) => {
      // CRITICAL: Wrap in try-catch so bad messages don't crash the entire app
      try {
        // Validate we actually got data
        if (!event || !event.data) {
          console.warn('⚠️ Received empty WebSocket message');
          return;
        }
        
        // Parse JSON safely
        let message;
        try {
          message = JSON.parse(event.data);
        } catch (parseError) {
          console.error('❌ Failed to parse WebSocket message:', parseError);
          console.error('Raw data:', event.data.substring(0, 200));
          return;
        }
        
        // Validate message structure
        if (!message || typeof message !== 'object') {
          console.warn('⚠️ Invalid message format (not an object):', message);
          return;
        }
        
        // Handle the message
        handleWebSocketMessage(message);
        
      } catch (error) {
        // Something went wrong but don't crash - log it and keep going
        console.error('❌ Error handling WebSocket message:', error);
        console.error('Stack trace:', error.stack);
        // Show user-friendly error if available
        showErrorToast('Connection hiccup - data may be delayed');
      }
    };
    
    ws.onclose = () => {
      updateConnectionStatus(false);
      console.log('🔌 Disconnected from server - reconnecting...');
      setTimeout(connectWebSocket, 3000);
    };
    
    ws.onerror = (error) => {
      console.error('❌ WebSocket error:', error);
      showErrorToast('Connection issue - attempting to reconnect');
    };
    
  } catch (error) {
    console.error('❌ Failed to initialize WebSocket:', error);
    showErrorToast('Failed to connect to server');
    // Try to reconnect after a delay
    setTimeout(connectWebSocket, 5000);
  }
}

// Handle incoming messages
function handleWebSocketMessage(message) {
  try {
    // Validate message has a type field
    if (!message.type) {
      console.warn('⚠️ Message missing type field:', message);
      return;
    }
    
    // Route message to appropriate handler with error boundaries
    switch (message.type) {
      case 'new_token':
        if (!isPaused) {
          // Validate token data exists
          if (!message.data) {
            console.warn('⚠️ new_token message missing data');
            return;
          }
          addToken(message.data);
        }
        break;
        
      case 'token_update':
        if (!isPaused) {
          if (!message.data) {
            console.warn('⚠️ token_update message missing data');
            return;
          }
          updateTokenWithMarketData(message.data);
        }
        break;
        
      case 'graduation':
        if (!message.data) {
          console.warn('⚠️ graduation message missing data');
          return;
        }
        addGraduation(message.data);
        if (!isPaused) {
          markTokenGraduated(message.data);
        }
        break;
        
      case 'ai_notification':
        if (!message.data) {
          console.warn('⚠️ ai_notification message missing data');
          return;
        }
        handleAINotification(message.data);
        break;
        
      default:
        console.warn('⚠️ Unknown message type:', message.type);
    }
    
  } catch (error) {
    console.error('❌ Error in handleWebSocketMessage:', error);
    console.error('Message that caused error:', message);
    // Don't crash - just log and continue
  }
}

// Add token to feed
function addToken(tokenData) {
  try {
    // Validate required fields exist
    if (!tokenData) {
      console.warn('⚠️ addToken called with null/undefined data');
      return;
    }
    
    // Check for minimum required fields
    if (!tokenData.name && !tokenData.mint) {
      console.warn('⚠️ Token missing both name and mint address:', tokenData);
      return;
    }
    
    // Increment counter
    tokenCount++;
    updateTotalTokens();
    
    // Add to tokens array
    tokens.unshift(tokenData);
    if (tokens.length > 50) {
      tokens = tokens.slice(0, 50);
    }
    
    // Get feed element safely
    const feed = document.getElementById('token-feed');
    if (!feed) {
      console.error('❌ token-feed element not found in DOM');
      return;
    }
    
    // Remove empty state if it exists
    const emptyState = feed.querySelector('.empty-state');
    if (emptyState) {
      emptyState.remove();
    }
    
    // Create and insert token card (if passes current filter)
    try {
      // Check if token passes current filter (if any)
      if (currentThemeFilter && tokenData.theme !== currentThemeFilter) {
        // Token doesn't match filter - still keep in array but don't display
        console.log(`Token ${tokenData.name} hidden by filter (${tokenData.theme} != ${currentThemeFilter})`);
        return;
      }
      
      const card = createTokenCard(tokenData);
      feed.insertBefore(card, feed.firstChild);
    } catch (cardError) {
      console.error('❌ Failed to create token card:', cardError);
      console.error('Token data:', tokenData);
      // Continue even if card creation fails
    }
    
    // Clean up old cards
    const cards = feed.querySelectorAll('.token-card');
    if (cards.length > 50) {
      cards[cards.length - 1].remove();
    }
    
    // Update meta data
    try {
      updateMetaData();
    } catch (metaError) {
      console.error('❌ Failed to update meta data:', metaError);
      // Continue even if meta update fails
    }
    
  } catch (error) {
    console.error('❌ Error in addToken:', error);
    console.error('Token data:', tokenData);
    // Don't crash the app - just log and continue
  }
}

// Re-render all token cards (used when filter changes)
function renderTokenCards() {
  const feed = document.getElementById('token-feed');
  if (!feed) return;
  
  // Clear existing cards
  feed.innerHTML = '';
  
  // Get tokens to display (apply filter if active)
  let tokensToDisplay = tokens;
  if (currentThemeFilter) {
    tokensToDisplay = tokens.filter(t => t.theme === currentThemeFilter);
  }
  
  if (tokensToDisplay.length === 0) {
    feed.innerHTML = `
      <div class="empty-state">
        <p>${currentThemeFilter ? `No ${currentThemeFilter} tokens in feed` : 'Waiting for tokens...'}</p>
      </div>
    `;
    return;
  }
  
  // Re-create cards
  tokensToDisplay.forEach(token => {
    try {
      const card = createTokenCard(token);
      feed.appendChild(card);
    } catch (err) {
      console.error('Error creating card for', token.name, err);
    }
  });
}

// Show success toast notification
function showSuccessToast(message) {
  showToast(message, 'success');
}

// Generic toast function
function showToast(message, type = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  
  // Auto-remove after 3 seconds
  setTimeout(() => {
    toast.classList.add('fade-out');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// Add graduation to ticker
function addGraduation(data) {
  try {
    // Validate data exists
    if (!data) {
      console.warn('⚠️ addGraduation called with null/undefined data');
      return;
    }
    
    // Validate required fields
    if (!data.mint && !data.name) {
      console.warn('⚠️ Graduation missing both mint and name:', data);
      // Continue anyway with what we have
    }
    
    // Increment counter
    graduatedCount++;
    
    // Safely update DOM element
    const graduatedElement = document.getElementById('total-graduated');
    if (graduatedElement) {
      graduatedElement.textContent = graduatedCount;
    } else {
      console.warn('⚠️ total-graduated element not found');
    }
    
    // Add to graduations array
    graduations.unshift(data);
    if (graduations.length > 20) {
      graduations = graduations.slice(0, 20);
    }
    
    // Update ticker
    try {
      updateGraduationTicker();
    } catch (tickerError) {
      console.error('❌ Failed to update graduation ticker:', tickerError);
      // Continue even if ticker update fails
    }
    
    // Update meta data
    try {
      updateMetaData();
    } catch (metaError) {
      console.error('❌ Failed to update meta data:', metaError);
      // Continue even if meta update fails
    }
    
  } catch (error) {
    console.error('❌ Error in addGraduation:', error);
    console.error('Graduation data:', data);
    // Don't crash - just log and continue
  }
}

// Update graduation ticker
function updateGraduationTicker() {
  const ticker = document.getElementById('ticker-content');
  
  if (graduations.length === 0) {
    ticker.innerHTML = '<span class="ticker-item">🎓 Waiting for graduations...</span>';
    return;
  }
  
  // Create ticker items (duplicate for seamless scroll)
  const items = graduations.map(g => 
    `<span class="ticker-item">🎓 ${escapeHtml(g.name || 'Unknown')} graduated in ${g.timeToGrad || '?'} min | Theme: ${escapeHtml(g.theme || 'Unknown')}</span>`
  ).join('');
  
  ticker.innerHTML = items + items; // Duplicate for seamless loop
}

// Update meta data (theme distribution)
function updateMetaData() {
  // Calculate theme distribution from recent tokens
  const themeCounts = {};
  const themeGrads = {};
  
  tokens.forEach(token => {
    const theme = token.theme || 'UNKNOWN';
    themeCounts[theme] = (themeCounts[theme] || 0) + 1;
    
    if (token.is_graduated) {
      themeGrads[theme] = (themeGrads[theme] || 0) + 1;
    }
  });
  
  // Build meta data object
  const meta = Object.entries(themeCounts).map(([theme, count]) => ({
    theme,
    launches: count,
    graduated: themeGrads[theme] || 0,
    gradRate: (themeGrads[theme] || 0) / count,
    percentOfTotal: count / tokens.length
  })).sort((a, b) => b.launches - a.launches);
  
  metaData = meta;
  updateMetaTable();
  updateThemeChart();
  updateOpportunity();
}

// Update meta analysis table
function updateMetaTable() {
  const tbody = document.getElementById('meta-table-body');
  
  if (metaData.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="loading">No data yet...</td></tr>';
    return;
  }
  
  const rows = metaData.slice(0, 15).map(m => {
    const gradRateClass = m.gradRate > 0.1 ? 'grad-rate-high' : 
                          m.gradRate > 0.05 ? 'grad-rate-medium' : 'grad-rate-low';
    const fireEmoji = m.gradRate > 0.1 ? ' 🔥' : '';
    
    return `
      <tr>
        <td class="theme-cell">${escapeHtml(m.theme)}</td>
        <td>${m.launches}</td>
        <td>${(m.percentOfTotal * 100).toFixed(1)}%</td>
        <td>${m.graduated}</td>
        <td class="${gradRateClass}">${(m.gradRate * 100).toFixed(1)}%${fireEmoji}</td>
        <td>-</td>
      </tr>
    `;
  }).join('');
  
  tbody.innerHTML = rows;
}

// Update theme chart
function updateThemeChart() {
  const chart = document.getElementById('theme-chart');
  
  if (metaData.length === 0) {
    chart.innerHTML = '<p class="loading">Loading...</p>';
    return;
  }
  
  const maxCount = Math.max(...metaData.map(m => m.launches));
  const top10 = metaData.slice(0, 10);
  
  const bars = top10.map(m => {
    const width = (m.launches / maxCount) * 100;
    return `
      <div class="theme-bar-item">
        <div class="theme-bar-label">${escapeHtml(m.theme)}</div>
        <div class="theme-bar-track">
          <div class="theme-bar-fill" style="width: ${width}%">
            <span class="theme-bar-count">${m.launches}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
  
  chart.innerHTML = bars;
}

// Update best opportunity
function updateOpportunity() {
  const section = document.getElementById('best-opportunity');
  
  if (metaData.length === 0) {
    section.querySelector('.opportunity-value').textContent = '--';
    return;
  }
  
  // Find best opportunity (high grad rate, decent volume)
  const opportunities = metaData
    .filter(m => m.launches >= 3 && m.graduated >= 1)
    .sort((a, b) => {
      const scoreA = (a.gradRate * 100) + (a.launches * 0.5);
      const scoreB = (b.gradRate * 100) + (b.launches * 0.5);
      return scoreB - scoreA;
    });
  
  if (opportunities.length > 0) {
    const best = opportunities[0];
    section.querySelector('.opportunity-value').textContent = 
      `${best.theme} (${(best.gradRate * 100).toFixed(1)}% • ${best.launches} launches)`;
  } else {
    section.querySelector('.opportunity-value').textContent = 'Not enough data';
  }
}

// Create token card HTML
function createTokenCard(token) {
  const card = document.createElement('div');
  card.className = 'token-card';
  card.dataset.mint = token.mint;
  
  const confidence = token.confidence || 0;
  const confidencePercent = Math.round(confidence * 100);
  const confidenceColor = confidence > 0.8 ? 'var(--success)' : 
                          confidence > 0.6 ? 'var(--warning)' : 'var(--error)';
  
  // Determine if AI needs help (low confidence)
  const needsHelp = token.needsHelp || confidence < 0.6;
  const uncertainBadge = needsHelp ? '<span class="uncertain-badge">🤔 AI Needs Help!</span>' : '';
  
  // Format theme with sub-category
  const displayTheme = token.subTheme 
    ? `${escapeHtml(token.theme || 'UNKNOWN')} › ${escapeHtml(token.subTheme)}`
    : escapeHtml(token.theme || 'UNKNOWN');
  
  // Social signal badge
  const socialScore = token.socialScore || 0;
  const socialBadge = socialScore > 0 ? `
    <span class="social-badge social-${socialScore >= 80 ? 'strong' : socialScore >= 40 ? 'moderate' : 'weak'}">
      🌐 ${socialScore}/100
    </span>
  ` : '';
  
  // Vision indicator
  const visionBadge = token.hasVision ? '<span class="vision-badge">👁️ Vision</span>' : '';
  
  card.innerHTML = `
    <div class="token-header">
      <div class="token-info">
        <div class="token-image-container">
          ${token.image ? `<img src="${escapeHtml(token.image)}" alt="${escapeHtml(token.name)}" class="token-image" onerror="this.style.display='none'">` : '<div class="token-image-placeholder">?</div>'}
        </div>
        <div class="token-text-info">
          <h3>${escapeHtml(token.name || 'Unknown')}</h3>
          <div class="token-symbol">${escapeHtml(token.symbol || 'N/A')}</div>
        </div>
      </div>
      <div>
        <div class="theme-badge ${needsHelp ? 'theme-badge-uncertain' : ''}">${displayTheme}</div>
        ${uncertainBadge}
        ${socialBadge}
        ${visionBadge}
        <div class="confidence-indicator">${confidencePercent}% confidence</div>
        <div class="confidence-bar">
          <div class="confidence-fill" style="width: ${confidencePercent}%; background: ${confidenceColor}"></div>
        </div>
      </div>
    </div>
    
    <div class="token-description">
      ${token.description ? escapeHtml(token.description) : '<span style="color: var(--text-secondary); font-style: italic;">No description</span>'}
    </div>
    
    ${needsHelp ? `
      <div class="uncertainty-alert">
        <div class="uncertainty-icon">🤔</div>
        <div class="uncertainty-text">
          <strong>I need your help!</strong>
          <p>${escapeHtml(token.uncertaintyReason || 'I\'m not confident about this classification.')}</p>
        </div>
      </div>
    ` : ''}
    
    <div class="token-links">
      <a href="https://pump.fun/coin/${token.mint}" target="_blank" class="token-link">
        🚀 Trade on Pump.fun
      </a>
      <a href="https://solscan.io/token/${token.mint}" target="_blank" class="token-link">
        🔍 View on Solscan
      </a>
      ${token.twitter ? `<a href="${escapeHtml(token.twitter)}" target="_blank" class="token-link">🐦 Twitter</a>` : ''}
      ${token.telegram ? `<a href="${escapeHtml(token.telegram)}" target="_blank" class="token-link">💬 Telegram</a>` : ''}
      ${token.website ? `<a href="${escapeHtml(token.website)}" target="_blank" class="token-link">🌐 Website</a>` : ''}
    </div>
    
    <div class="token-meta">
      <span>🕐 ${new Date(token.launched_at || Date.now()).toLocaleTimeString()}</span>
      <span>👤 ${truncateAddress(token.creator_address)}</span>
    </div>
    
    <div class="token-actions">
      <button class="btn ${needsHelp ? 'btn-warning pulse' : 'btn-primary'} btn-small" onclick="openChatModal('${token.mint}')">
        ${needsHelp ? '🆘 Help Me Learn' : '💬 Chat with AI'}
      </button>
      <button class="btn btn-success btn-small" onclick="handleCorrectFeedback('${token.mint}')">
        👍 Correct
      </button>
      <button class="btn btn-error btn-small" onclick="toggleFullFeedback('${token.mint}')">
        👎 Wrong - Tell Me Why
      </button>
    </div>
    
    <div class="feedback-input" id="feedback-${token.mint}">
      <div class="input-group">
        <label>Correct Theme:</label>
        <input type="text" id="theme-input-${token.mint}" placeholder="e.g., PEPE, AI_BOTS, DEGEN">
      </div>
      <div class="input-group">
        <label>Why is this the correct theme? (Help AI learn patterns)</label>
        <textarea id="context-input-${token.mint}" placeholder="e.g., 'Has frog imagery and references Pepe meme character' or 'Mentions AI agents and autonomous behavior'" rows="3"></textarea>
      </div>
      <div class="feedback-actions">
        <button class="btn btn-primary btn-small" onclick="submitCorrectionWithContext('${token.mint}')">
          💾 Submit & Teach AI
        </button>
        <button class="btn btn-secondary btn-small" onclick="toggleFullFeedback('${token.mint}')">
          Cancel
        </button>
      </div>
    </div>
  `;
  
  return card;
}

// Update token with market signal data (after 60-second analysis)
function updateTokenWithMarketData(data) {
  const card = document.querySelector(`[data-mint="${data.mint}"]`);
  
  // Find token in our array and update it
  const token = tokens.find(t => t.mint === data.mint);
  if (token) {
    token.theme = data.theme;
    token.confidence = data.confidence;
    token.marketHeat = data.marketHeat;
    token.marketData = {
      uniqueBuyers: data.uniqueBuyers || 0,
      txVelocity: data.txVelocity || 0,
      interpretation: data.interpretation || 'Unknown'
    };
    // ENHANCED FEATURES
    token.priceUSD = data.priceUSD || 0;
    token.hasPrice = data.hasPrice || false;
    token.whaleCount = data.whaleCount || 0;
    token.largestWhale = data.largestWhale || 0;
    token.hasWhales = data.hasWhales || false;
    token.liquidityUSD = data.liquidityUSD || 0;
    token.rugRisk = data.rugRisk || 'unknown';
    token.lpBurned = data.lpBurned || false;
    token.lpLocked = data.lpLocked || false;
    // HEAT TREND (new!)
    token.heatTrend = data.heatTrend || null;
    token.heatChange = data.heatChange || 0;
    // PRICE TREND (new!)
    token.priceTrend = data.priceTrend || null;
    token.priceChange = data.priceChange || 0;
    token.priceChangePercent = data.priceChangePercent || 0;
  }
  
  // REMOVE TOKEN FROM LEFT FEED (it's moving to validated feed)
  if (card && card.parentElement && card.parentElement.id === 'token-feed') {
    card.remove();
  }
  
  // ADD TOKEN TO VALIDATED FEED (sorted by heat)
  addTokenToValidatedFeed(data);
  
  console.log(`✅ Moved ${data.name} to validated feed with heat: ${data.marketHeat}`);
}

// Add token to validated feed (right column)
function addTokenToValidatedFeed(data) {
  // Check if already in validated feed
  const existingIndex = validatedTokens.findIndex(t => t.mint === data.mint);
  
  // Find the full token data from tokens array
  const fullToken = tokens.find(t => t.mint === data.mint);
  if (!fullToken) return;
  
  // Create validated token object with market data
  const validatedToken = {
    ...fullToken,
    theme: data.theme,
    confidence: data.confidence,
    marketHeat: data.marketHeat || 0,
    uniqueBuyers: data.uniqueBuyers || 0,
    txVelocity: data.txVelocity || 0,
    interpretation: data.interpretation || 'Unknown',
    // ENHANCED FEATURES
    priceUSD: data.priceUSD || 0,
    hasPrice: data.hasPrice || false,
    whaleCount: data.whaleCount || 0,
    largestWhale: data.largestWhale || 0,
    hasWhales: data.hasWhales || false,
    liquidityUSD: data.liquidityUSD || 0,
    rugRisk: data.rugRisk || 'unknown',
    lpBurned: data.lpBurned || false,
    lpLocked: data.lpLocked || false,
    // HEAT TREND (new!)
    heatTrend: data.heatTrend || null,
    heatChange: data.heatChange || 0,
    // PRICE TREND (new!)
    priceTrend: data.priceTrend || null,
    priceChange: data.priceChange || 0,
    priceChangePercent: data.priceChangePercent || 0
  };
  
  // Update or add to validated tokens array
  if (existingIndex >= 0) {
    validatedTokens[existingIndex] = validatedToken; // Update existing
  } else {
    validatedTokens.push(validatedToken); // Add new
  }
  
  // Keep only top 50 tokens
  if (validatedTokens.length > 50) {
    validatedTokens = validatedTokens.slice(0, 50);
  }
  
  // SORT BY MARKET HEAT (HOTTEST FIRST)
  validatedTokens.sort((a, b) => (b.marketHeat || 0) - (a.marketHeat || 0));
  
  // Re-render the entire validated feed in sorted order
  renderValidatedFeed();
  
  // Update validated count
  updateValidatedCount();
  
  // Highlight the validated feed briefly
  const validatedFeed = document.getElementById('validated-feed');
  validatedFeed.style.boxShadow = '0 0 20px rgba(16, 185, 129, 0.5)';
  setTimeout(() => {
    validatedFeed.style.boxShadow = '';
  }, 1500);
  
  console.log(`✅ Added ${data.name} to validated feed with heat: ${data.marketHeat}`);
}

// Re-render the entire validated feed (sorted by heat)
function renderValidatedFeed() {
  const validatedFeed = document.getElementById('validated-feed');
  
  // Clear all cards
  const existingCards = validatedFeed.querySelectorAll('.token-card');
  existingCards.forEach(card => card.remove());
  
  // Remove empty state if present
  const emptyState = validatedFeed.querySelector('.empty-state');
  if (emptyState) {
    emptyState.remove();
  }
  
  // If no validated tokens, show empty state
  if (validatedTokens.length === 0) {
    validatedFeed.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⏳</div>
        <p>Waiting for market data...</p>
        <p class="empty-hint">Tokens with 60s analysis appear here</p>
      </div>
    `;
    return;
  }
  
  // Render all validated tokens (already sorted by heat)
  validatedTokens.forEach(tokenData => {
    const card = createTokenCard(tokenData);
    
    // Add the market data section
    const marketSection = document.createElement('div');
    marketSection.className = 'market-data-section';
    
    const heatEmoji = tokenData.marketHeat >= 80 ? '🔥' :
                      tokenData.marketHeat >= 60 ? '📈' :
                      tokenData.marketHeat >= 40 ? '😐' :
                      tokenData.marketHeat >= 20 ? '📉' : '💀';
    
    const heatClass = tokenData.marketHeat >= 80 ? 'heat-viral' :
                      tokenData.marketHeat >= 60 ? 'heat-hot' :
                      tokenData.marketHeat >= 40 ? 'heat-warm' :
                      tokenData.marketHeat >= 20 ? 'heat-cool' : 'heat-cold';
    
    marketSection.innerHTML = `
      <div class="market-header">
        <span class="market-badge">📊 ON-CHAIN ACTIVITY (60s)</span>
      </div>
      <div class="market-stats-grid">
        <div class="market-stat-item">
          <div class="market-stat-label">Market Heat</div>
          <div class="market-stat-value ${heatClass}">
            ${heatEmoji} ${tokenData.marketHeat}/100 ${tokenData.heatTrend || ''}
          </div>
          <div class="market-stat-subtitle">${tokenData.interpretation || 'Analyzing...'}</div>
        </div>
        <div class="market-stat-item">
          <div class="market-stat-label">Unique Buyers</div>
          <div class="market-stat-value">
            👥 ${tokenData.uniqueBuyers || 0}
          </div>
          <div class="market-stat-subtitle">Real wallets</div>
        </div>
        <div class="market-stat-item">
          <div class="market-stat-label">TX Velocity</div>
          <div class="market-stat-value">
            ⚡ ${(tokenData.txVelocity || 0).toFixed(1)}/min
          </div>
          <div class="market-stat-subtitle">Transactions per minute</div>
        </div>
        ${tokenData.hasPrice ? `
          <div class="market-stat-item">
            <div class="market-stat-label">Current Price ${tokenData.priceTrend || ''}</div>
            <div class="market-stat-value price-value ${getPriceChangeClass(tokenData.priceChangePercent)}">
              💵 ${formatPrice(tokenData.priceUSD)}
            </div>
            <div class="market-stat-subtitle">
              ${tokenData.priceChangePercent !== 0 ? 
                `${tokenData.priceChangePercent > 0 ? '+' : ''}${tokenData.priceChangePercent.toFixed(1)}% since 60s` : 
                'Live price (USD)'}
            </div>
          </div>
        ` : ''}
        ${tokenData.hasWhales ? `
          <div class="market-stat-item">
            <div class="market-stat-label">Whale Activity</div>
            <div class="market-stat-value whale-value">
              🐋 ${tokenData.whaleCount} whale${tokenData.whaleCount !== 1 ? 's' : ''}
            </div>
            <div class="market-stat-subtitle">Largest: ${formatWhaleVolume(tokenData.largestWhale)} SOL</div>
          </div>
        ` : ''}
        ${tokenData.liquidityUSD > 0 ? `
          <div class="market-stat-item">
            <div class="market-stat-label">Liquidity</div>
            <div class="market-stat-value liquidity-value">
              💧 ${formatLiquidity(tokenData.liquidityUSD)}
            </div>
            <div class="market-stat-subtitle">${getSafetyBadgeText(tokenData.rugRisk)}</div>
          </div>
        ` : ''}
      </div>
    `;
    
    // Insert market section into card
    const tokenLinks = card.querySelector('.token-links');
    if (tokenLinks) {
      card.insertBefore(marketSection, tokenLinks);
    }
    
    // Add card to validated feed
    validatedFeed.appendChild(card);
  });
}

// Update validated token count
function updateValidatedCount() {
  const countElement = document.getElementById('validated-count');
  if (countElement) {
    countElement.textContent = `${validatedTokens.length} token${validatedTokens.length !== 1 ? 's' : ''} analyzed`;
  }
}

// Mark token as graduated
function markTokenGraduated(data) {
  const card = document.querySelector(`[data-mint="${data.mint}"]`);
  if (card) {
    card.classList.add('graduated');
    const meta = card.querySelector('.token-meta');
    if (meta) {
      meta.innerHTML += `<span>🎓 Graduated in ${data.timeToGrad || '?'} min</span>`;
    }
  }
}

// Handle correct feedback
async function handleCorrectFeedback(mint) {
  const token = tokens.find(t => t.mint === mint);
  if (!token) return;
  
  await submitFeedback({
    tokenMint: mint,
    tokenName: token.name,
    aiTheme: token.theme,
    isCorrect: true
  });
  
  highlightFeedbackSuccess(mint);
}

// Handle incorrect feedback
async function handleIncorrectFeedback(mint) {
  toggleFullFeedback(mint);
}

// Toggle full feedback form
function toggleFullFeedback(mint) {
  const input = document.getElementById(`feedback-${mint}`);
  if (input) {
    input.classList.toggle('active');
    if (input.classList.contains('active')) {
      document.getElementById(`theme-input-${mint}`).focus();
    }
  }
}

// Toggle feedback input (for backwards compatibility)
function toggleFeedbackInput(mint) {
  toggleFullFeedback(mint);
}

// Submit correction with context
async function submitCorrectionWithContext(mint) {
  const token = tokens.find(t => t.mint === mint);
  const themeInput = document.getElementById(`theme-input-${mint}`);
  const contextInput = document.getElementById(`context-input-${mint}`);
  
  if (!token || !themeInput || !themeInput.value.trim()) {
    alert('Please enter a theme name');
    return;
  }
  
  const correctedTheme = themeInput.value.trim().toUpperCase();
  const context = contextInput ? contextInput.value.trim() : '';
  
  await submitFeedback({
    tokenMint: mint,
    tokenName: token.name,
    tokenDescription: token.description || '',
    aiTheme: token.theme,
    isCorrect: false,
    correctedTheme: correctedTheme,
    context: context // NEW: Learning context
  });
  
  addCorrection(token.theme, correctedTheme, token.name, context);
  
  const card = document.querySelector(`[data-mint="${mint}"]`);
  if (card) {
    const badge = card.querySelector('.theme-badge');
    if (badge) {
      badge.textContent = correctedTheme;
      badge.style.background = 'var(--success)';
    }
  }
  
  toggleFullFeedback(mint);
  highlightFeedbackSuccess(mint);
  
  themeInput.value = '';
  if (contextInput) contextInput.value = '';
  
  // Trigger recursive learning check
  checkRecursiveLearning(correctedTheme, context);
}

// Submit old-style correction (for backwards compatibility)
async function submitCorrection(mint) {
  return submitCorrectionWithContext(mint);
}

// Submit feedback to server
async function submitFeedback(data) {
  try {
    const response = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    
    if (!response.ok) {
      throw new Error('Failed to submit feedback');
    }
    
    await loadStats();
  } catch (error) {
    console.error('Error submitting feedback:', error);
    alert('Failed to submit feedback. Please try again.');
  }
}

// Highlight feedback success
function highlightFeedbackSuccess(mint) {
  const card = document.querySelector(`[data-mint="${mint}"]`);
  if (card) {
    card.style.borderColor = 'var(--success)';
    setTimeout(() => {
      card.style.borderColor = '';
    }, 2000);
  }
}

// Add correction to list
function addCorrection(fromTheme, toTheme, tokenName, context) {
  corrections.unshift({
    from: fromTheme,
    to: toTheme,
    token: tokenName,
    context: context || '',
    time: new Date()
  });
  
  if (corrections.length > 10) {
    corrections = corrections.slice(0, 10);
  }
  
  updateCorrectionsList();
}

// Update corrections list
function updateCorrectionsList() {
  const list = document.getElementById('recent-corrections');
  
  if (corrections.length === 0) {
    list.innerHTML = '<p class="loading">No corrections yet</p>';
    return;
  }
  
  list.innerHTML = corrections.map(c => `
    <div class="correction-item">
      <div>
        <span class="correction-from">${escapeHtml(c.from)}</span>
        <span class="correction-arrow">→</span>
        <span class="correction-to">${escapeHtml(c.to)}</span>
      </div>
      <div style="font-size: 0.65rem; color: var(--text-secondary); margin-top: 0.25rem;">
        ${escapeHtml(c.token)} • ${c.time.toLocaleTimeString()}
      </div>
      ${c.context ? `<div style="font-size: 0.65rem; color: var(--accent-primary); margin-top: 0.25rem; font-style: italic;">
        💡 "${escapeHtml(c.context.substring(0, 60))}${c.context.length > 60 ? '...' : ''}"
      </div>` : ''}
    </div>
  `).join('');
}

// Recursive learning - check if past tokens should be re-evaluated
async function checkRecursiveLearning(correctedTheme, context) {
  if (!context) return; // Need context to learn patterns
  
  // Look for similar patterns in past tokens
  const potentialMatches = tokens.filter(t => {
    if (t.theme === correctedTheme) return false; // Already correct
    
    // Simple pattern matching (can be improved with better NLP)
    const nameWords = t.name.toLowerCase().split(/\s+/);
    const descWords = (t.description || '').toLowerCase().split(/\s+/);
    const contextWords = context.toLowerCase().split(/\s+/);
    
    // Check if token contains any keywords from the learning context
    const hasMatch = contextWords.some(word => {
      if (word.length < 4) return false; // Skip short words
      return nameWords.includes(word) || descWords.includes(word);
    });
    
    return hasMatch;
  });
  
  if (potentialMatches.length > 0) {
    console.log(`🧠 Recursive Learning: Found ${potentialMatches.length} potential re-classifications`);
    
    // Show notification (you could expand this to a proper UI element)
    const notification = document.createElement('div');
    notification.className = 'learning-notification';
    notification.innerHTML = `
      <div class="notification-content">
        🧠 <strong>AI Learning:</strong> Found ${potentialMatches.length} token(s) that might also be "${correctedTheme}"
        <button class="btn btn-small btn-primary" onclick="showLearningMatches()">Review</button>
        <button class="btn btn-small btn-secondary" onclick="dismissLearning()">Dismiss</button>
      </div>
    `;
    document.body.appendChild(notification);
    
    // Store for review
    window.learningMatches = potentialMatches;
    window.suggestedTheme = correctedTheme;
    window.learningContext = context;
    
    // Auto-dismiss after 10 seconds
    setTimeout(() => {
      if (notification.parentNode) {
        notification.remove();
      }
    }, 10000);
  }
}

// Load stats from server
async function loadStats() {
  try {
    const response = await fetch('/api/stats');
    const data = await response.json();
    
    if (data.feedback && data.feedback.total_feedback > 0) {
      const accuracy = data.feedback.accuracy_percent || 0;
      document.getElementById('accuracy').textContent = `${accuracy}%`;
    }
  } catch (error) {
    console.error('Error loading stats:', error);
  }
}

// Update connection status
function updateConnectionStatus(connected) {
  const status = document.getElementById('connection-status');
  if (connected) {
    status.textContent = '●';
    status.style.color = 'var(--success)';
  } else {
    status.textContent = '●';
    status.style.color = 'var(--error)';
  }
}

// Update total tokens
function updateTotalTokens() {
  document.getElementById('total-tokens').textContent = tokenCount.toLocaleString();
}

// Utility functions
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text || '';
  return div.innerHTML;
}

function truncateAddress(address) {
  if (!address || address.length < 10) return address || 'Unknown';
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

// Format price for display
function formatPrice(priceUSD) {
  if (!priceUSD || priceUSD === 0) return '$0.00';
  
  if (priceUSD < 0.000001) {
    return `$${priceUSD.toExponential(2)}`;
  } else if (priceUSD < 0.01) {
    return `$${priceUSD.toFixed(6)}`;
  } else if (priceUSD < 1) {
    return `$${priceUSD.toFixed(4)}`;
  } else {
    return `$${priceUSD.toFixed(2)}`;
  }
}

// Get price change CSS class (for color coding)
function getPriceChangeClass(changePercent) {
  if (changePercent > 0) return 'price-up';
  if (changePercent < 0) return 'price-down';
  return 'price-neutral';
}

// Format whale volume for display
function formatWhaleVolume(volumeSOL) {
  if (!volumeSOL || volumeSOL === 0) return '0 SOL';
  
  if (volumeSOL >= 1000) {
    return `${(volumeSOL / 1000).toFixed(1)}K`;
  } else if (volumeSOL >= 1) {
    return `${volumeSOL.toFixed(1)}`;
  } else {
    return `${volumeSOL.toFixed(3)}`;
  }
}

// Format liquidity for display
function formatLiquidity(liquidityUSD) {
  if (!liquidityUSD || liquidityUSD === 0) return 'No data';
  
  if (liquidityUSD >= 1000000) {
    return `$${(liquidityUSD / 1000000).toFixed(2)}M`;
  } else if (liquidityUSD >= 1000) {
    return `$${(liquidityUSD / 1000).toFixed(1)}K`;
  } else {
    return `$${liquidityUSD.toFixed(0)}`;
  }
}

// Get safety badge text based on rug risk
function getSafetyBadgeText(rugRisk) {
  const badges = {
    'very_low': '🔒 LP Burned',
    'low': '🔐 LP Locked',
    'medium': '⚠️ Unlocked LP',
    'high': '🚨 Rug Risk',
    'very_high': '💀 High Risk',
    'unknown': '❓ Unknown'
  };
  return badges[rugRisk] || badges.unknown;
}

// Event listeners
document.getElementById('pause-btn').addEventListener('click', () => {
  isPaused = !isPaused;
  const btn = document.getElementById('pause-btn');
  btn.textContent = isPaused ? '▶️ Resume' : '⏸ Pause';
});

document.getElementById('clear-btn').addEventListener('click', () => {
  if (confirm('Clear all tokens from feed?')) {
    const feed = document.getElementById('token-feed');
    feed.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">👀</div>
        <p>Waiting for tokens to launch...</p>
        <p class="empty-hint">Tokens will appear here in real-time</p>
      </div>
    `;
    tokens = [];
    updateMetaData();
  }
});

// Initialize
window.addEventListener('load', () => {
  connectWebSocket();
  loadStats();
  
  setInterval(loadStats, 30000);
  setInterval(updateMetaData, 5000); // Refresh meta every 5 sec
});

// Make functions global for onclick handlers
window.handleCorrectFeedback = handleCorrectFeedback;
window.handleIncorrectFeedback = handleIncorrectFeedback;
window.toggleFeedbackInput = toggleFeedbackInput;
window.submitCorrection = submitCorrection;

// Show learning matches for review
function showLearningMatches() {
  if (!window.learningMatches || window.learningMatches.length === 0) return;
  
  const modal = document.createElement('div');
  modal.className = 'learning-modal';
  modal.innerHTML = `
    <div class="learning-modal-content">
      <div class="learning-modal-header">
        <h3>🧠 Recursive Learning - Suggested Re-classifications</h3>
        <button class="btn btn-secondary btn-small" onclick="closeLearningModal()">✕</button>
      </div>
      <div class="learning-modal-body">
        <p style="margin-bottom: 1rem; color: var(--text-secondary);">
          Based on your correction context: "${escapeHtml(window.learningContext)}", 
          these tokens might also be <strong>${window.suggestedTheme}</strong>:
        </p>
        <div class="learning-matches">
          ${window.learningMatches.map((t, i) => `
            <div class="learning-match-item" id="match-${i}">
              <div class="match-info">
                <strong>${escapeHtml(t.name)}</strong>
                <span class="match-current-theme">Currently: ${escapeHtml(t.theme)}</span>
              </div>
              <div class="match-actions">
                <button class="btn btn-success btn-small" onclick="applyLearningCorrection(${i})">
                  ✓ Change to ${window.suggestedTheme}
                </button>
                <button class="btn btn-secondary btn-small" onclick="skipLearningMatch(${i})">
                  Skip
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
      <div class="learning-modal-footer">
        <button class="btn btn-primary" onclick="applyAllLearning()">Apply All</button>
        <button class="btn btn-secondary" onclick="closeLearningModal()">Close</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
}

// Close learning modal
function closeLearningModal() {
  const modal = document.querySelector('.learning-modal');
  if (modal) modal.remove();
}

// Dismiss learning notification
function dismissLearning() {
  const notification = document.querySelector('.learning-notification');
  if (notification) notification.remove();
}

// Apply single learning correction
async function applyLearningCorrection(index) {
  const token = window.learningMatches[index];
  if (!token) return;
  
  await submitFeedback({
    tokenMint: token.mint,
    tokenName: token.name,
    tokenDescription: token.description || '',
    aiTheme: token.theme,
    isCorrect: false,
    correctedTheme: window.suggestedTheme,
    context: `Auto-corrected via recursive learning: ${window.learningContext}`
  });
  
  // Update UI
  const card = document.querySelector(`[data-mint="${token.mint}"]`);
  if (card) {
    const badge = card.querySelector('.theme-badge');
    if (badge) {
      badge.textContent = window.suggestedTheme;
      badge.style.background = 'var(--success)';
    }
  }
  
  // Remove from modal
  const matchItem = document.getElementById(`match-${index}`);
  if (matchItem) {
    matchItem.style.opacity = '0.5';
    matchItem.innerHTML = '<div style="text-align: center; color: var(--success);">✓ Applied</div>';
  }
}

// Skip learning match
function skipLearningMatch(index) {
  const matchItem = document.getElementById(`match-${index}`);
  if (matchItem) {
    matchItem.style.opacity = '0.3';
    matchItem.style.textDecoration = 'line-through';
  }
}

// Apply all learning corrections
async function applyAllLearning() {
  if (!window.learningMatches) return;
  
  for (let i = 0; i < window.learningMatches.length; i++) {
    await applyLearningCorrection(i);
    await new Promise(resolve => setTimeout(resolve, 100)); // Small delay between updates
  }
  
  setTimeout(closeLearningModal, 1000);
}

// Make functions global
window.showLearningMatches = showLearningMatches;
window.closeLearningModal = closeLearningModal;
window.dismissLearning = dismissLearning;
window.applyLearningCorrection = applyLearningCorrection;
window.skipLearningMatch = skipLearningMatch;
window.applyAllLearning = applyAllLearning;

// ===== CHAT MODAL FUNCTIONS =====

let currentChatToken = null;
let chatHistory = [];

// Open chat modal for a token
function openChatModal(mint) {
  const token = tokens.find(t => t.mint === mint) || validatedTokens.find(t => t.mint === mint);
  if (!token) {
    console.error('Token not found:', mint);
    return;
  }
  
  currentChatToken = token;
  chatHistory = [];
  
  // Update modal header with token name and theme
  document.getElementById('chat-token-name').textContent = token.name || 'Unknown Token';
  
  const themeBadge = document.getElementById('chat-token-theme');
  themeBadge.textContent = token.theme || 'UNKNOWN';
  themeBadge.className = 'theme-badge-small';
  if (token.needsHelp || (token.confidence || 0) < 0.6) {
    themeBadge.classList.add('theme-badge-uncertain');
  }
  
  // Clear previous messages
  const messagesContainer = document.getElementById('chat-messages');
  messagesContainer.innerHTML = '';
  
  // ADD TOKEN CARD AT TOP OF CHAT
  const tokenCardContainer = document.createElement('div');
  tokenCardContainer.className = 'chat-token-card-container';
  tokenCardContainer.innerHTML = createTokenCardHTML(token);
  messagesContainer.appendChild(tokenCardContainer);
  
  // Add separator
  const separator = document.createElement('div');
  separator.className = 'chat-separator';
  separator.innerHTML = '<span>💬 Chat with AI</span>';
  messagesContainer.appendChild(separator);
  
  // Check if AI needs help (uncertainty mode)
  const needsHelp = token.needsHelp || (token.confidence || 0) < 0.6;
  
  if (needsHelp) {
    // AI ASKS FOR HELP FIRST
    addChatMessage('ai', `🤔 I need your help with "${token.name}"!

I classified this as **${token.theme}** but I'm only ${Math.round((token.confidence || 0) * 100)}% confident.

**${token.uncertaintyReason || 'I\'m not sure about this classification.'}**

Can you teach me what the correct theme should be and why?`);
  } else {
    // AI EXPLAINS ITS CLASSIFICATION
    addChatMessage('ai', `Let me explain my analysis of "${token.name}":

I classified this as **${token.theme}** with ${Math.round((token.confidence || 0) * 100)}% confidence.

**My reasoning:** ${token.reasoning || 'No specific reasoning provided'}

What do you think? Is my analysis correct, or should I look at this differently?`);
  }
  
  // Show modal
  document.getElementById('chat-modal').classList.add('active');
  document.getElementById('chat-input').focus();
}

// Create token card HTML (compact version for chat)
function createTokenCardHTML(token) {
  const confidence = token.confidence || 0;
  const confidencePercent = Math.round(confidence * 100);
  const confidenceColor = confidence > 0.8 ? 'var(--success)' : 
                          confidence > 0.6 ? 'var(--warning)' : 'var(--error)';
  
  const needsHelp = token.needsHelp || confidence < 0.6;
  
  // Social score badge
  const socialScore = token.socialScore || 0;
  const socialBadge = socialScore > 0 ? `
    <span class="social-badge social-${socialScore >= 80 ? 'strong' : socialScore >= 40 ? 'moderate' : 'weak'}">
      🌐 ${socialScore}/100
    </span>
  ` : '';
  
  // Market heat badge (if available)
  const marketBadge = token.marketHeat ? `
    <span class="market-badge market-${token.marketHeat >= 70 ? 'hot' : token.marketHeat >= 40 ? 'warm' : 'cool'}">
      🔥 ${token.marketHeat} Heat
    </span>
  ` : '';
  
  return `
    <div class="chat-token-card">
      <div class="token-header">
        <div class="token-info">
          <div class="token-image-container">
            ${token.image ? `<img src="${escapeHtml(token.image)}" alt="${escapeHtml(token.name)}" class="token-image" onerror="this.style.display='none'">` : '<div class="token-image-placeholder">?</div>'}
          </div>
          <div class="token-text-info">
            <h3>${escapeHtml(token.name || 'Unknown')}</h3>
            <div class="token-symbol">${escapeHtml(token.symbol || 'N/A')}</div>
          </div>
        </div>
        <div>
          <div class="theme-badge ${needsHelp ? 'theme-badge-uncertain' : ''}">${escapeHtml(token.theme || 'UNKNOWN')}</div>
          ${socialBadge}
          ${marketBadge}
          <div class="confidence-indicator">${confidencePercent}% confidence</div>
          <div class="confidence-bar">
            <div class="confidence-fill" style="width: ${confidencePercent}%; background: ${confidenceColor}"></div>
          </div>
        </div>
      </div>
      
      ${token.description ? `
        <div class="token-description">
          ${escapeHtml(token.description)}
        </div>
      ` : ''}
      
      ${token.marketHeat ? `
        <div class="market-stats-inline">
          <span>🔥 ${token.marketHeat} Heat</span>
          <span>👥 ${token.uniqueBuyers || 0} Buyers</span>
          <span>⚡ ${(token.txVelocity || 0).toFixed(1)} tx/min</span>
        </div>
      ` : ''}
      
      <div class="token-links">
        <a href="https://pump.fun/coin/${token.mint}" target="_blank" class="token-link">
          🚀 Trade on Pump.fun
        </a>
        <a href="https://solscan.io/token/${token.mint}" target="_blank" class="token-link">
          🔍 View on Solscan
        </a>
        ${token.twitter ? `<a href="${escapeHtml(token.twitter)}" target="_blank" class="token-link">🐦 Twitter</a>` : ''}
        ${token.telegram ? `<a href="${escapeHtml(token.telegram)}" target="_blank" class="token-link">💬 Telegram</a>` : ''}
        ${token.website ? `<a href="${escapeHtml(token.website)}" target="_blank" class="token-link">🌐 Website</a>` : ''}
      </div>
      
      <div class="token-meta">
        <span>🕐 ${new Date(token.launched_at || Date.now()).toLocaleTimeString()}</span>
        <span>👤 ${truncateAddress(token.creator_address)}</span>
      </div>
    </div>
  `;
}

// Close chat modal
function closeChatModal() {
  document.getElementById('chat-modal').classList.remove('active');
  currentChatToken = null;
  chatHistory = [];
}

// Add message to chat
function addChatMessage(sender, text, reasoning = null) {
  const messagesContainer = document.getElementById('chat-messages');
  
  const messageDiv = document.createElement('div');
  messageDiv.className = `chat-message ${sender}-message`;
  
  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.textContent = sender === 'ai' ? '🧠' : '👤';
  
  const content = document.createElement('div');
  content.className = 'message-content';
  
  const textP = document.createElement('p');
  textP.textContent = text;
  content.appendChild(textP);
  
  if (reasoning) {
    const reasoningDiv = document.createElement('div');
    reasoningDiv.className = 'message-reasoning';
    reasoningDiv.textContent = reasoning;
    content.appendChild(reasoningDiv);
  }
  
  messageDiv.appendChild(avatar);
  messageDiv.appendChild(content);
  messagesContainer.appendChild(messageDiv);
  
  // Scroll to bottom
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
  
  // Add to history
  chatHistory.push({ sender, text, reasoning });
}

// Show typing indicator
function showTypingIndicator() {
  const messagesContainer = document.getElementById('chat-messages');
  
  const typingDiv = document.createElement('div');
  typingDiv.className = 'chat-message ai-message';
  typingDiv.id = 'typing-indicator';
  
  typingDiv.innerHTML = `
    <div class="message-avatar">🧠</div>
    <div class="message-content">
      <div class="typing-indicator">
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
      </div>
    </div>
  `;
  
  messagesContainer.appendChild(typingDiv);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

// Remove typing indicator
function removeTypingIndicator() {
  const indicator = document.getElementById('typing-indicator');
  if (indicator) indicator.remove();
}

// Send chat message
async function sendChatMessage() {
  const input = document.getElementById('chat-input');
  const userMessage = input.value.trim();
  
  if (!userMessage || !currentChatToken) return;
  
  // Add user message to UI
  addChatMessage('user', userMessage);
  
  // Clear input
  input.value = '';
  
  // Show typing indicator
  showTypingIndicator();
  
  try {
    // Send to backend
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tokenMint: currentChatToken.mint,
        tokenName: currentChatToken.name,
        tokenDescription: currentChatToken.description,
        aiTheme: currentChatToken.theme,
        aiReasoning: currentChatToken.reasoning,
        userMessage: userMessage,
        chatHistory: chatHistory.slice(-5) // Send last 5 messages for context
      })
    });
    
    const data = await response.json();
    
    // Check if response contains an error
    if (!response.ok || data.error) {
      throw new Error(data.error || `Server error: ${response.status}`);
    }
    
    // Remove typing indicator
    removeTypingIndicator();
    
    // Add AI response
    addChatMessage('ai', data.response, data.reasoning);
    
    // If AI learned something, show feedback
    if (data.learned) {
      addChatMessage('ai', `✓ Got it! I've saved this correction: "${data.learned}" 

This will help me make better decisions on similar tokens in the future.`);
    }
    
  } catch (error) {
    removeTypingIndicator();
    const errorMsg = error.message || 'Unknown error occurred';
    addChatMessage('ai', `❌ Error: ${errorMsg}`);
    console.error('Chat error details:', error);
  }
}

// ===== AI NOTIFICATION SYSTEM =====

// Handle AI notification
function handleAINotification(data) {
  console.log('🔔 AI Notification:', data);
  
  // Add to notifications history
  notifications.unshift({
    ...data,
    timestamp: Date.now()
  });
  
  // Keep only last 20 notifications
  if (notifications.length > 20) {
    notifications.pop();
  }
  
  // Show desktop notification
  showDesktopNotification(data);
  
  // Show in-app toast
  showToastNotification(data);
  
  // Update notification panel if it exists
  updateNotificationPanel();
}

// Show desktop notification (browser API)
function showDesktopNotification(data) {
  // Request permission if not granted
  if (!("Notification" in window)) {
    return; // Browser doesn't support notifications
  }
  
  if (Notification.permission === "granted") {
    createNotification(data);
  } else if (Notification.permission !== "denied") {
    Notification.requestPermission().then(permission => {
      if (permission === "granted") {
        createNotification(data);
      }
    });
  }
}

// Create actual notification
function createNotification(data) {
  const notification = new Notification(data.title, {
    body: data.message,
    icon: '/favicon.ico',
    badge: '/favicon.ico',
    tag: data.type, // Prevents duplicate notifications
    requireInteraction: data.priority === 'critical'
  });
  
  notification.onclick = () => {
    window.focus();
    notification.close();
  };
}

// Show in-app toast notification
function showToastNotification(data) {
  const toast = document.createElement('div');
  toast.className = `toast toast-${data.priority || 'medium'}`;
  toast.dataset.notificationId = Date.now(); // Unique ID
  
  const priorityEmoji = {
    'critical': '🚨',
    'high': '🔥',
    'medium': '💬',
    'low': 'ℹ️'
  }[data.priority] || '💬';
  
  toast.innerHTML = `
    <div class="toast-header">
      <span class="toast-icon">${priorityEmoji}</span>
      <span class="toast-title">${escapeHtml(data.title)}</span>
      <button class="toast-close" onclick="removeToast(this)">✕</button>
    </div>
    <div class="toast-message">${escapeHtml(data.message)}</div>
  `;
  
  // Calculate position based on existing toasts
  const existingToasts = document.querySelectorAll('.toast');
  let topPosition = 80; // Start position
  
  existingToasts.forEach(existingToast => {
    const rect = existingToast.getBoundingClientRect();
    topPosition = Math.max(topPosition, rect.bottom + 10); // 10px gap between toasts
  });
  
  toast.style.top = `${topPosition}px`;
  
  // Make it clickable to open inbox with this notification
  toast.style.cursor = 'pointer';
  toast.onclick = (e) => {
    if (!e.target.classList.contains('toast-close')) {
      openNotificationInbox(data);
    }
  };
  
  document.body.appendChild(toast);
  
  // Auto-remove after delay (longer for higher priority)
  const delay = {
    'critical': 10000,
    'high': 7000,
    'medium': 5000,
    'low': 3000
  }[data.priority] || 5000;
  
  setTimeout(() => {
    removeToastElement(toast);
  }, delay);
}

// Remove toast and reposition remaining ones
function removeToast(closeButton) {
  const toast = closeButton.closest('.toast');
  removeToastElement(toast);
}

// Remove toast element and reposition stack
function removeToastElement(toast) {
  toast.classList.add('toast-fade-out');
  setTimeout(() => {
    toast.remove();
    repositionToasts();
  }, 300);
}

// Reposition all toasts after one is removed
function repositionToasts() {
  const toasts = document.querySelectorAll('.toast');
  let topPosition = 80;
  
  toasts.forEach(toast => {
    toast.style.top = `${topPosition}px`;
    topPosition += toast.offsetHeight + 10; // 10px gap
  });
}

// Update notification panel
function updateNotificationPanel() {
  // Update inbox if it's open
  const inbox = document.getElementById('notification-inbox');
  if (inbox && inbox.classList.contains('inbox-open')) {
    renderNotificationInbox();
  }
  
  // Update unread badge
  updateUnreadBadge();
}

// Open notification inbox
function openNotificationInbox(selectedNotification = null) {
  let inbox = document.getElementById('notification-inbox');
  
  if (!inbox) {
    inbox = createNotificationInbox();
  }
  
  inbox.classList.add('inbox-open');
  renderNotificationInbox(selectedNotification);
  
  // Mark all as read after viewing
  setTimeout(() => {
    notifications.forEach(n => n.read = true);
    updateUnreadBadge();
  }, 1000);
}

// Close notification inbox
function closeNotificationInbox() {
  const inbox = document.getElementById('notification-inbox');
  if (inbox) {
    inbox.classList.remove('inbox-open');
  }
}

// Create inbox element
function createNotificationInbox() {
  const inbox = document.createElement('div');
  inbox.id = 'notification-inbox';
  inbox.className = 'notification-inbox';
  
  inbox.innerHTML = `
    <div class="inbox-header">
      <h3>🧠 AI Messages</h3>
      <button class="inbox-close" onclick="closeNotificationInbox()">✕</button>
    </div>
    <div class="inbox-content" id="inbox-content">
      <p class="loading">Loading...</p>
    </div>
  `;
  
  document.body.appendChild(inbox);
  return inbox;
}

// Render notifications in inbox
function renderNotificationInbox(selectedNotification = null) {
  const content = document.getElementById('inbox-content');
  if (!content) return;
  
  if (notifications.length === 0) {
    content.innerHTML = '<div class="empty-state"><p>No messages yet</p></div>';
    return;
  }
  
  const notificationHTML = notifications.map((notif, index) => {
    const isSelected = selectedNotification && 
                      notif.timestamp === selectedNotification.timestamp;
    const priorityClass = `inbox-item-${notif.priority || 'medium'}`;
    const selectedClass = isSelected ? 'inbox-item-selected' : '';
    
    return `
      <div class="inbox-item ${priorityClass} ${selectedClass}" onclick="selectNotificationInInbox(${index})">
        <div class="inbox-item-header">
          <span class="inbox-item-title">${escapeHtml(notif.title)}</span>
          <span class="inbox-item-time">${formatTimestamp(notif.timestamp)}</span>
        </div>
        <div class="inbox-item-message">${escapeHtml(notif.message)}</div>
        ${notif.data ? `
          <div class="inbox-item-actions">
            ${notif.type === 'viral_token' ? `
              <button class="btn btn-primary btn-small" onclick="viewTokenFromNotification('${notif.data.mint}', event)">
                🔍 View Token
              </button>
              <button class="btn btn-secondary btn-small" onclick="addToWatchlist('${notif.data.mint}', event)">
                ⭐ Watch
              </button>
            ` : ''}
            ${notif.type === 'hot_theme' ? `
              <button class="btn btn-primary btn-small" onclick="filterByTheme('${notif.data.theme}', event)">
                📊 Show ${notif.data.theme}
              </button>
            ` : ''}
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
  
  content.innerHTML = notificationHTML;
}

// Select notification in inbox
function selectNotificationInInbox(index) {
  const notification = notifications[index];
  renderNotificationInbox(notification);
}

// View token from notification
function viewTokenFromNotification(mintAddress, event) {
  event?.stopPropagation();
  
  // Find token in our arrays
  const token = tokens.find(t => t.mint === mintAddress) || 
                validatedTokens.find(t => t.mint === mintAddress);
  
  if (token) {
    // Scroll to token card or open chat
    openChatModal(mintAddress);
  } else {
    alert('Token no longer in feed - it may have been cleaned up');
  }
}

// Watchlist storage (persisted in localStorage)
let watchlist = JSON.parse(localStorage.getItem('pumpTrendWatchlist') || '[]');

// Add to watchlist - fully functional
function addToWatchlist(mintAddress, event) {
  event?.stopPropagation();
  
  // Find token data
  const token = tokens.find(t => t.mint === mintAddress) || 
                validatedTokens.find(t => t.mint === mintAddress);
  
  if (!token) {
    showErrorToast('Token not found in feed');
    return;
  }
  
  // Check if already in watchlist
  if (watchlist.some(w => w.mint === mintAddress)) {
    showErrorToast('Already in watchlist');
    return;
  }
  
  // Add to watchlist with relevant data
  const watchlistEntry = {
    mint: mintAddress,
    name: token.name,
    symbol: token.symbol,
    theme: token.theme || 'UNKNOWN',
    addedAt: Date.now(),
    priceAtAdd: token.priceUSD || 0,
    marketCapAtAdd: token.marketCapSOL || 0
  };
  
  watchlist.push(watchlistEntry);
  localStorage.setItem('pumpTrendWatchlist', JSON.stringify(watchlist));
  
  showSuccessToast(`⭐ ${token.name} added to watchlist!`);
  console.log('Added to watchlist:', watchlistEntry);
  
  // Update UI if watchlist panel is open
  updateWatchlistPanel();
}

// Remove from watchlist
function removeFromWatchlist(mintAddress, event) {
  event?.stopPropagation();
  
  watchlist = watchlist.filter(w => w.mint !== mintAddress);
  localStorage.setItem('pumpTrendWatchlist', JSON.stringify(watchlist));
  
  showSuccessToast('Removed from watchlist');
  updateWatchlistPanel();
}

// Toggle watchlist panel
function toggleWatchlistPanel() {
  let panel = document.getElementById('watchlist-panel');
  
  if (!panel) {
    // Create the watchlist panel
    panel = document.createElement('div');
    panel.id = 'watchlist-panel';
    panel.className = 'watchlist-panel';
    document.body.appendChild(panel);
  }
  
  if (panel.classList.contains('open')) {
    panel.classList.remove('open');
  } else {
    panel.classList.add('open');
    updateWatchlistPanel();
  }
}

// Update watchlist panel content
function updateWatchlistPanel() {
  const panel = document.getElementById('watchlist-panel');
  if (!panel) return;
  
  if (watchlist.length === 0) {
    panel.innerHTML = `
      <div class="watchlist-header">
        <h3>⭐ Watchlist</h3>
        <button class="close-btn" onclick="toggleWatchlistPanel()">×</button>
      </div>
      <div class="watchlist-empty">
        <p>No tokens in watchlist</p>
        <p style="font-size: 0.9em; color: var(--text-secondary);">Click ⭐ on any token to add it</p>
      </div>
    `;
    return;
  }
  
  const items = watchlist.map(w => `
    <div class="watchlist-item" onclick="viewTokenFromNotification('${w.mint}', event)">
      <div class="watchlist-item-info">
        <span class="watchlist-name">${escapeHtml(w.name)}</span>
        <span class="watchlist-theme">${w.theme}</span>
      </div>
      <div class="watchlist-item-actions">
        <a href="https://axiom.trade/meme/${w.mint}?chain=sol" target="_blank" class="btn btn-small" onclick="event.stopPropagation()">Trade</a>
        <button class="btn btn-small btn-danger" onclick="removeFromWatchlist('${w.mint}', event)">✕</button>
      </div>
    </div>
  `).join('');
  
  panel.innerHTML = `
    <div class="watchlist-header">
      <h3>⭐ Watchlist (${watchlist.length})</h3>
      <button class="close-btn" onclick="toggleWatchlistPanel()">×</button>
    </div>
    <div class="watchlist-items">
      ${items}
    </div>
  `;
}

// Current filter state
let currentThemeFilter = null;

// Filter by theme - fully functional
function filterByTheme(theme, event) {
  event?.stopPropagation();
  closeNotificationInbox();
  
  // Toggle filter off if clicking same theme
  if (currentThemeFilter === theme) {
    currentThemeFilter = null;
    document.getElementById('filter-indicator')?.remove();
    renderTokenCards(); // Re-render all tokens
    showSuccessToast('Filter cleared');
    return;
  }
  
  currentThemeFilter = theme;
  
  // Show filter indicator
  let indicator = document.getElementById('filter-indicator');
  if (!indicator) {
    indicator = document.createElement('div');
    indicator.id = 'filter-indicator';
    indicator.className = 'filter-indicator';
    const feedHeader = document.querySelector('.feed-header') || document.querySelector('.header-content');
    if (feedHeader) {
      feedHeader.appendChild(indicator);
    }
  }
  indicator.innerHTML = `
    <span>Filtering: <strong>${theme}</strong></span>
    <button onclick="clearThemeFilter()" class="btn btn-small">✕ Clear</button>
  `;
  
  // Re-render with filter
  renderTokenCards();
  
  const filteredCount = tokens.filter(t => t.theme === theme).length;
  showSuccessToast(`Showing ${filteredCount} ${theme} tokens`);
  console.log('Filter by theme:', theme);
}

// Clear theme filter
function clearThemeFilter() {
  currentThemeFilter = null;
  document.getElementById('filter-indicator')?.remove();
  renderTokenCards();
  showSuccessToast('Filter cleared');
}

// Format timestamp
function formatTimestamp(timestamp) {
  const now = Date.now();
  const diff = now - timestamp;
  
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  return `${days}d ago`;
}

// Update unread badge
function updateUnreadBadge() {
  const unreadCount = notifications.filter(n => !n.read).length;
  let badge = document.getElementById('inbox-badge');
  
  if (!badge) {
    badge = document.createElement('div');
    badge.id = 'inbox-badge';
    badge.className = 'inbox-badge';
    
    // Add inbox button to header if not exists
    const header = document.querySelector('.header-content');
    if (header) {
      const inboxButton = document.createElement('button');
      inboxButton.className = 'inbox-button';
      inboxButton.onclick = () => openNotificationInbox();
      inboxButton.innerHTML = '📬';
      inboxButton.appendChild(badge);
      header.appendChild(inboxButton);
    }
  }
  
  if (unreadCount > 0) {
    badge.textContent = unreadCount;
    badge.style.display = 'block';
  } else {
    badge.style.display = 'none';
  }
}

// Update trenching timer
function updateTrenchingTimer() {
  const now = Date.now();
  const elapsed = now - trenchingStartTime;
  
  const hours = Math.floor(elapsed / (1000 * 60 * 60));
  const minutes = Math.floor((elapsed % (1000 * 60 * 60)) / (1000 * 60));
  
  const timerElement = document.getElementById('trenching-timer');
  if (timerElement) {
    timerElement.textContent = `${hours}h ${minutes}m`;
  }
}

// Request notification permission on load
function requestNotificationPermission() {
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission().then(permission => {
      console.log('Notification permission:', permission);
    });
  }
}

// Handle Enter key in chat input
document.addEventListener('DOMContentLoaded', () => {
  const chatInput = document.getElementById('chat-input');
  if (chatInput) {
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendChatMessage();
      }
    });
  }
  
  // Close modal on background click
  document.getElementById('chat-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'chat-modal') {
      closeChatModal();
    }
  });
  
  // Request notification permission
  requestNotificationPermission();
  
  // Update trenching timer every minute
  setInterval(updateTrenchingTimer, 60000);
  updateTrenchingTimer(); // Initial update
});

// Make chat functions global
window.openChatModal = openChatModal;
window.closeChatModal = closeChatModal;
window.sendChatMessage = sendChatMessage;
window.removeToast = removeToast;
window.closeNotificationInbox = closeNotificationInbox;
window.selectNotificationInInbox = selectNotificationInInbox;
window.viewTokenFromNotification = viewTokenFromNotification;
window.addToWatchlist = addToWatchlist;
window.filterByTheme = filterByTheme;

// ============================================
// ERROR HANDLING UTILITIES
// ============================================

/**
 * Show user-friendly error toast notification
 * This lets users know something went wrong without breaking the UI
 */
function showErrorToast(message, duration = 5000) {
  try {
    // Create toast element
    const toast = document.createElement('div');
    toast.className = 'error-toast';
    toast.innerHTML = `
      <div class="error-toast-content">
        <span class="error-icon">⚠️</span>
        <span class="error-message">${escapeHtml(message)}</span>
        <button class="error-close" onclick="this.parentElement.parentElement.remove()">✕</button>
      </div>
    `;
    
    // Add to page
    document.body.appendChild(toast);
    
    // Auto-remove after duration
    setTimeout(() => {
      if (toast && toast.parentElement) {
        toast.classList.add('error-toast-fade');
        setTimeout(() => {
          if (toast && toast.parentElement) {
            toast.remove();
          }
        }, 300);
      }
    }, duration);
    
  } catch (error) {
    // Last resort - just log to console if toast creation fails
    console.error('❌ Failed to show error toast:', error);
    console.error('Original message:', message);
  }
}

/**
 * Safely get element by ID with fallback
 * Returns null instead of crashing if element doesn't exist
 */
function safeGetElement(id) {
  try {
    return document.getElementById(id);
  } catch (error) {
    console.error(`❌ Failed to get element ${id}:`, error);
    return null;
  }
}

/**
 * Safely update text content of an element
 * Won't crash if element doesn't exist
 */
function safeUpdateText(elementId, text) {
  try {
    const element = document.getElementById(elementId);
    if (element) {
      element.textContent = text;
      return true;
    } else {
      console.warn(`⚠️ Element ${elementId} not found for text update`);
      return false;
    }
  } catch (error) {
    console.error(`❌ Failed to update text for ${elementId}:`, error);
    return false;
  }
}

/**
 * Safely update HTML content of an element
 * Won't crash if element doesn't exist
 */
function safeUpdateHTML(elementId, html) {
  try {
    const element = document.getElementById(elementId);
    if (element) {
      element.innerHTML = html;
      return true;
    } else {
      console.warn(`⚠️ Element ${elementId} not found for HTML update`);
      return false;
    }
  } catch (error) {
    console.error(`❌ Failed to update HTML for ${elementId}:`, error);
    return false;
  }
}

/**
 * Validate token data has required fields
 * Returns true if valid, false if missing critical data
 */
function validateTokenData(tokenData) {
  if (!tokenData) {
    console.warn('⚠️ Token data is null or undefined');
    return false;
  }
  
  // At minimum need either a name or mint address
  if (!tokenData.name && !tokenData.mint) {
    console.warn('⚠️ Token missing both name and mint:', tokenData);
    return false;
  }
  
  return true;
}

/**
 * Global error handler - catches unhandled errors
 * This is the last line of defense before the app freezes
 */
window.addEventListener('error', (event) => {
  console.error('❌ Unhandled error:', event.error);
  console.error('Error message:', event.message);
  console.error('Stack trace:', event.error?.stack);
  
  // Show user-friendly message
  showErrorToast('Something went wrong, but we\'re still running!');
  
  // Prevent default error handling (which would show browser error)
  event.preventDefault();
});

/**
 * Global promise rejection handler
 * Catches promises that reject without .catch()
 */
window.addEventListener('unhandledrejection', (event) => {
  console.error('❌ Unhandled promise rejection:', event.reason);
  
  // Show user-friendly message
  showErrorToast('A background task failed, but the app is still working');
  
  // Prevent default handling
  event.preventDefault();
});

/**
 * Escape HTML to prevent XSS attacks and rendering errors
 * Already exists in the file but adding a safe wrapper
 */
function safeEscapeHtml(text) {
  try {
    if (text === null || text === undefined) {
      return '';
    }
    return escapeHtml(String(text));
  } catch (error) {
    console.error('❌ Failed to escape HTML:', error);
    return String(text || '');
  }
}

console.log('✅ Error handling utilities loaded');

window.filterByTheme = filterByTheme;
