// WRAPPED VERSIONS OF CRITICAL FUNCTIONS - Replace existing implementations with these

// Update token with market signal data (after 60-second analysis) - WRAPPED WITH ERROR HANDLING
function updateTokenWithMarketData(data) {
  try {
    // Validate input data
    if (!data || !data.mint) {
      console.warn('⚠️ updateTokenWithMarketData called with invalid data:', data);
      return;
    }
    
    // Safely find card in DOM
    const card = safeQuerySelector(`[data-mint="${data.mint}"]`);
    
    // Find token in our array and update it
    const token = tokens.find(t => t && t.mint === data.mint);
    if (token) {
      // Safely update all fields with fallbacks
      token.theme = data.theme || token.theme || 'UNKNOWN';
      token.confidence = data.confidence !== undefined ? data.confidence : token.confidence;
      token.marketHeat = data.marketHeat || 0;
      token.marketData = {
        uniqueBuyers: safeGet(data, 'uniqueBuyers', 0),
        txVelocity: safeGet(data, 'txVelocity', 0),
        interpretation: safeGet(data, 'interpretation', 'Unknown')
      };
      
      // ENHANCED FEATURES with safe defaults
      token.priceUSD = safeGet(data, 'priceUSD', 0);
      token.hasPrice = safeGet(data, 'hasPrice', false);
      token.whaleCount = safeGet(data, 'whaleCount', 0);
      token.largestWhale = safeGet(data, 'largestWhale', 0);
      token.hasWhales = safeGet(data, 'hasWhales', false);
      token.liquidityUSD = safeGet(data, 'liquidityUSD', 0);
      token.rugRisk = safeGet(data, 'rugRisk', 'unknown');
      token.lpBurned = safeGet(data, 'lpBurned', false);
      token.lpLocked = safeGet(data, 'lpLocked', false);
      
      // TREND DATA with safe defaults
      token.heatTrend = safeGet(data, 'heatTrend', null);
      token.heatChange = safeGet(data, 'heatChange', 0);
      token.priceTrend = safeGet(data, 'priceTrend', null);
      token.priceChange = safeGet(data, 'priceChange', 0);
      token.priceChangePercent = safeGet(data, 'priceChangePercent', 0);
    }
    
    // REMOVE TOKEN FROM LEFT FEED safely
    if (card && card.parentElement && card.parentElement.id === 'token-feed') {
      try {
        card.remove();
      } catch (removeError) {
        console.warn('⚠️ Failed to remove card from feed:', removeError);
      }
    }
    
    // ADD TOKEN TO VALIDATED FEED (with error handling)
    try {
      addTokenToValidatedFeed(data);
      console.log(`✅ Moved ${data.name || 'token'} to validated feed with heat: ${data.marketHeat || 0}`);
    } catch (addError) {
      console.error('❌ Failed to add to validated feed:', addError);
      showErrorToast('Failed to update token display');
    }
    
  } catch (error) {
    console.error('❌ Error in updateTokenWithMarketData:', error);
    console.error('Data that caused error:', data);
    showErrorToast('Failed to update token data');
    // Don't crash - just log and continue
  }
}

// Add token to validated feed (right column) - WRAPPED WITH ERROR HANDLING
function addTokenToValidatedFeed(data) {
  try {
    // Validate input
    if (!data || !data.mint) {
      console.warn('⚠️ addTokenToValidatedFeed called with invalid data');
      return;
    }
    
    // Check if already in validated feed
    const existingIndex = validatedTokens.findIndex(t => t && t.mint === data.mint);
    
    // Find the full token data from tokens array
    const fullToken = tokens.find(t => t && t.mint === data.mint);
    if (!fullToken) {
      console.warn('⚠️ Token not found in tokens array:', data.mint);
      return;
    }
    
    // Create validated token object with market data (with safe fallbacks)
    const validatedToken = {
      ...fullToken,
      theme: safeGet(data, 'theme', fullToken.theme),
      confidence: safeGet(data, 'confidence', fullToken.confidence),
      marketHeat: safeGet(data, 'marketHeat', 0),
      uniqueBuyers: safeGet(data, 'uniqueBuyers', 0),
      txVelocity: safeGet(data, 'txVelocity', 0),
      interpretation: safeGet(data, 'interpretation', 'Unknown'),
      priceUSD: safeGet(data, 'priceUSD', 0),
      hasPrice: safeGet(data, 'hasPrice', false),
      whaleCount: safeGet(data, 'whaleCount', 0),
      largestWhale: safeGet(data, 'largestWhale', 0),
      hasWhales: safeGet(data, 'hasWhales', false),
      liquidityUSD: safeGet(data, 'liquidityUSD', 0),
      rugRisk: safeGet(data, 'rugRisk', 'unknown'),
      lpBurned: safeGet(data, 'lpBurned', false),
      lpLocked: safeGet(data, 'lpLocked', false),
      heatTrend: safeGet(data, 'heatTrend', null),
      heatChange: safeGet(data, 'heatChange', 0),
      priceTrend: safeGet(data, 'priceTrend', null),
      priceChange: safeGet(data, 'priceChange', 0),
      priceChangePercent: safeGet(data, 'priceChangePercent', 0)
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
    
    // SORT BY MARKET HEAT (HOTTEST FIRST) - with safe comparison
    validatedTokens.sort((a, b) => {
      const heatA = safeGet(a, 'marketHeat', 0);
      const heatB = safeGet(b, 'marketHeat', 0);
      return heatB - heatA;
    });
    
    // Re-render the entire validated feed in sorted order
    try {
      renderValidatedFeed();
    } catch (renderError) {
      console.error('❌ Failed to render validated feed:', renderError);
      showErrorToast('Display update failed');
    }
    
    // Update validated count
    try {
      updateValidatedCount();
    } catch (countError) {
      console.warn('⚠️ Failed to update validated count:', countError);
    }
    
    // Highlight the validated feed briefly
    try {
      const validatedFeed = safeGetElement('validated-feed');
      if (validatedFeed) {
        validatedFeed.style.boxShadow = '0 0 20px rgba(16, 185, 129, 0.5)';
        setTimeout(() => {
          validatedFeed.style.boxShadow = '';
        }, 1500);
      }
    } catch (highlightError) {
      console.warn('⚠️ Failed to highlight validated feed:', highlightError);
    }
    
    console.log(`✅ Added ${data.name || 'token'} to validated feed with heat: ${data.marketHeat || 0}`);
    
  } catch (error) {
    console.error('❌ Error in addTokenToValidatedFeed:', error);
    console.error('Data that caused error:', data);
    showErrorToast('Failed to add token to validated feed');
    // Don't crash - just log and continue
  }
}

// Re-render the entire validated feed (sorted by heat) - WRAPPED WITH ERROR HANDLING
function renderValidatedFeed() {
  try {
    const validatedFeed = safeGetElement('validated-feed');
    if (!validatedFeed) {
      console.error('❌ validated-feed element not found');
      return;
    }
    
    // Clear all existing cards safely
    try {
      const existingCards = safeQuerySelectorAll('.token-card', validatedFeed);
      existingCards.forEach(card => {
        try {
          card.remove();
        } catch (e) {
          console.warn('⚠️ Failed to remove card:', e);
        }
      });
    } catch (clearError) {
      console.warn('⚠️ Error clearing cards:', clearError);
    }
    
    // Remove empty state if present
    try {
      const emptyState = safeQuerySelector('.empty-state', validatedFeed);
      if (emptyState) {
        emptyState.remove();
      }
    } catch (emptyError) {
      console.warn('⚠️ Error removing empty state:', emptyError);
    }
    
    // If no validated tokens, show empty state
    if (!validatedTokens || validatedTokens.length === 0) {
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
    validatedTokens.forEach((tokenData, index) => {
      try {
        // Validate token data before rendering
        if (!isValidTokenData(tokenData)) {
          console.warn(`⚠️ Skipping invalid token at index ${index}`);
          return;
        }
        
        // Create card with error handling
        const card = createTokenCard(tokenData);
        if (!card) {
          console.warn(`⚠️ Failed to create card for token at index ${index}`);
          return;
        }
        
        // Add the market data section with error handling
        try {
          const marketSection = createMarketDataSection(tokenData);
          if (marketSection) {
            const tokenLinks = safeQuerySelector('.token-links', card);
            if (tokenLinks) {
              card.insertBefore(marketSection, tokenLinks);
            }
          }
        } catch (marketError) {
          console.warn('⚠️ Failed to add market section:', marketError);
          // Continue without market section
        }
        
        // Add card to validated feed
        validatedFeed.appendChild(card);
        
      } catch (tokenError) {
        console.error(`❌ Error rendering token at index ${index}:`, tokenError);
        // Continue with next token
      }
    });
    
  } catch (error) {
    console.error('❌ Error in renderValidatedFeed:', error);
    showErrorToast('Failed to refresh display');
    // Don't crash - just log
  }
}

// Create market data section for validated tokens - NEW HELPER FUNCTION
function createMarketDataSection(tokenData) {
  try {
    const marketSection = document.createElement('div');
    marketSection.className = 'market-data-section';
    
    const marketHeat = safeGet(tokenData, 'marketHeat', 0);
    const heatEmoji = marketHeat >= 80 ? '🔥' :
                      marketHeat >= 60 ? '📈' :
                      marketHeat >= 40 ? '😐' :
                      marketHeat >= 20 ? '📉' : '💀';
    
    const heatClass = marketHeat >= 80 ? 'heat-viral' :
                      marketHeat >= 60 ? 'heat-hot' :
                      marketHeat >= 40 ? 'heat-warm' :
                      marketHeat >= 20 ? 'heat-cool' : 'heat-cold';
    
    marketSection.innerHTML = `
      <div class="market-header">
        <span class="market-badge">📊 ON-CHAIN ACTIVITY (60s)</span>
      </div>
      <div class="market-stats-grid">
        <div class="market-stat-item">
          <div class="market-stat-label">Market Heat</div>
          <div class="market-stat-value ${heatClass}">
            ${heatEmoji} ${marketHeat}/100 ${safeGet(tokenData, 'heatTrend', '') || ''}
          </div>
          <div class="market-stat-subtitle">${escapeHtml(safeGet(tokenData, 'interpretation', 'Analyzing...'))}</div>
        </div>
        <div class="market-stat-item">
          <div class="market-stat-label">Unique Buyers</div>
          <div class="market-stat-value">
            👥 ${safeGet(tokenData, 'uniqueBuyers', 0)}
          </div>
          <div class="market-stat-subtitle">Real wallets</div>
        </div>
        <div class="market-stat-item">
          <div class="market-stat-label">TX Velocity</div>
          <div class="market-stat-value">
            ⚡ ${(safeGet(tokenData, 'txVelocity', 0)).toFixed(1)}/min
          </div>
          <div class="market-stat-subtitle">Transactions per minute</div>
        </div>
        ${safeGet(tokenData, 'hasPrice', false) ? `
          <div class="market-stat-item">
            <div class="market-stat-label">Current Price ${safeGet(tokenData, 'priceTrend', '') || ''}</div>
            <div class="market-stat-value price-value ${getPriceChangeClass(safeGet(tokenData, 'priceChangePercent', 0))}">
              💵 ${formatPrice(safeGet(tokenData, 'priceUSD', 0))}
            </div>
            <div class="market-stat-subtitle">
              ${safeGet(tokenData, 'priceChangePercent', 0) !== 0 ? 
                `${safeGet(tokenData, 'priceChangePercent', 0) > 0 ? '+' : ''}${safeGet(tokenData, 'priceChangePercent', 0).toFixed(1)}% since 60s` : 
                'Live price (USD)'}
            </div>
          </div>
        ` : ''}
        ${safeGet(tokenData, 'hasWhales', false) ? `
          <div class="market-stat-item">
            <div class="market-stat-label">Whale Activity</div>
            <div class="market-stat-value whale-value">
              🐋 ${safeGet(tokenData, 'whaleCount', 0)} whale${safeGet(tokenData, 'whaleCount', 0) !== 1 ? 's' : ''}
            </div>
            <div class="market-stat-subtitle">Largest: ${formatWhaleVolume(safeGet(tokenData, 'largestWhale', 0))} SOL</div>
          </div>
        ` : ''}
        ${safeGet(tokenData, 'liquidityUSD', 0) > 0 ? `
          <div class="market-stat-item">
            <div class="market-stat-label">Liquidity</div>
            <div class="market-stat-value liquidity-value">
              💧 ${formatLiquidity(safeGet(tokenData, 'liquidityUSD', 0))}
            </div>
            <div class="market-stat-subtitle">${getSafetyBadgeText(safeGet(tokenData, 'rugRisk', 'unknown'))}</div>
          </div>
        ` : ''}
      </div>
    `;
    
    return marketSection;
    
  } catch (error) {
    console.error('❌ Error creating market data section:', error);
    return null;
  }
}
