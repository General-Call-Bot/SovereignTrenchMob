// priceTracker.js - Real-time price tracking module
// Fetches price from Helius API every 30 seconds and tracks changes

import { logInfo, logWarning, logError } from '../utils/logger.js';

// Cache prices to avoid excessive API calls
const priceCache = new Map();
const athCache = new Map(); // All-time high cache

/**
 * Get current price and price change data for a token
 * @param {string} mintAddress - Token mint address
 * @returns {Object} Price data including USD price, % change, ATH
 */
export async function getTokenPrice(mintAddress) {
  try {
    // Check cache first (valid for 30 seconds)
    const cached = priceCache.get(mintAddress);
    const now = Date.now();
    
    if (cached && now - cached.timestamp < 30000) {
      return cached.data;
    }
    
    // Fetch from Helius API
    const heliusApiKey = process.env.HELIUS_API_KEY;
    const heliusApiUrl = process.env.HELIUS_API_URL;
    
    if (!heliusApiKey || !heliusApiUrl) {
      logWarning('Missing Helius API configuration, using backup price source');
      return await getDexScreenerPrice(mintAddress);
    }
    
    // Try Helius API first (better data)
    const price = await fetchHeliusPrice(mintAddress, heliusApiUrl, heliusApiKey);
    
    // If Helius doesn't have price data yet, try DexScreener
    if (!price.hasPrice) {
      return await getDexScreenerPrice(mintAddress);
    }
    
    // Cache the result
    priceCache.set(mintAddress, {
      timestamp: now,
      data: price
    });
    
    // Update ATH if current price is higher
    updateAllTimeHigh(mintAddress, price.priceUSD);
    
    return price;
    
  } catch (error) {
    logError(`Failed to get price for ${mintAddress}:`, error.message);
    return createNoPriceResponse();
  }
}

/**
 * Fetch price using Helius API
 */
async function fetchHeliusPrice(mintAddress, apiUrl, apiKey) {
  try {
    // Use the Helius token API to get price data
    const url = `${apiUrl}/token-metadata?api-key=${apiKey}`;
    
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mintAccounts: [mintAddress],
        includeOffChain: true,
        disableCache: false
      })
    });
    
    if (!response.ok) {
      throw new Error(`Helius API error: ${response.status}`);
    }
    
    const data = await response.json();
    
    // Check if we got valid price data
    if (!data || !data[0] || !data[0].price) {
      return createNoPriceResponse();
    }
    
    const tokenData = data[0];
    const price = tokenData.price;
    
    // Get launch price (if we have it in the ATH cache)
    const athData = athCache.get(mintAddress);
    const launchPrice = athData ? athData.launchPrice : price;
    
    // Calculate price change since launch (or return 0 if they're the same)
    const priceChangePercent = launchPrice === price ? 0 : 
      ((price - launchPrice) / launchPrice) * 100;
    
    return {
      hasPrice: true,
      priceUSD: price,
      priceChangePercent: priceChangePercent,
      ath: athData ? athData.ath : price,
      athTime: athData ? athData.athTime : new Date().toISOString(),
      source: 'helius'
    };
    
  } catch (error) {
    logWarning(`Helius price fetch failed: ${error.message}`);
    return createNoPriceResponse();
  }
}

/**
 * Backup: Get price from DexScreener API
 */
async function getDexScreenerPrice(mintAddress) {
  try {
    const url = `https://api.dexscreener.com/latest/dex/tokens/${mintAddress}`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' }
    });
    
    if (!response.ok) {
      throw new Error(`DexScreener API error: ${response.status}`);
    }
    
    const data = await response.json();
    
    // Check if we have pairs data
    if (!data.pairs || data.pairs.length === 0) {
      return createNoPriceResponse();
    }
    
    // Get the first pair (usually the most liquid one)
    const pair = data.pairs[0];
    
    if (!pair.priceUsd) {
      return createNoPriceResponse();
    }
    
    const price = parseFloat(pair.priceUsd);
    
    // Get price change if available, otherwise 0
    const priceChangePercent = pair.priceChange ? 
      parseFloat(pair.priceChange.h24) : 0;
    
    // Update ATH if current price is higher
    updateAllTimeHigh(mintAddress, price);
    
    // Cache the result
    priceCache.set(mintAddress, {
      timestamp: Date.now(),
      data: {
        hasPrice: true,
        priceUSD: price,
        priceChangePercent: priceChangePercent,
        ath: athCache.get(mintAddress)?.ath || price,
        athTime: athCache.get(mintAddress)?.athTime || new Date().toISOString(),
        source: 'dexscreener'
      }
    });
    
    return priceCache.get(mintAddress).data;
    
  } catch (error) {
    logWarning(`DexScreener price fetch failed: ${error.message}`);
    return createNoPriceResponse();
  }
}

/**
 * Update the all-time high price if current is higher
 */
function updateAllTimeHigh(mintAddress, currentPrice) {
  const athData = athCache.get(mintAddress);
  
  if (!athData) {
    // First time seeing this token, set initial values
    athCache.set(mintAddress, {
      launchPrice: currentPrice,
      ath: currentPrice,
      athTime: new Date().toISOString()
    });
    return;
  }
  
  // Update ATH if current price is higher
  if (currentPrice > athData.ath) {
    athCache.set(mintAddress, {
      ...athData,
      ath: currentPrice,
      athTime: new Date().toISOString()
    });
  }
}

/**
 * Create response for when no price data is available
 */
function createNoPriceResponse() {
  return {
    hasPrice: false,
    priceUSD: 0,
    priceChangePercent: 0,
    ath: 0,
    athTime: null,
    source: 'none'
  };
}

// Export the module
export default { getTokenPrice };
