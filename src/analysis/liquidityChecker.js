// liquidityChecker.js - Liquidity safety analysis module
// Checks LP amount, burn status, and calculates rug risk

import { logInfo, logWarning, logError } from '../utils/logger.js';

// Cache liquidity data to reduce API calls
const liquidityCache = new Map();

/**
 * Check liquidity details for a token
 * @param {string} mintAddress - Token mint address
 * @returns {Object} Liquidity data including USD amount and safety metrics
 */
export async function checkLiquidity(mintAddress) {
  try {
    // Check cache first (valid for 2 minutes)
    const cached = liquidityCache.get(mintAddress);
    const now = Date.now();
    
    if (cached && now - cached.timestamp < 120000) {
      return cached.data;
    }
    
    // Try Jupiter API first (more reliable)
    let liquidityData = await checkJupiterLiquidity(mintAddress);
    
    // If Jupiter doesn't have data, fallback to Raydium
    if (!liquidityData.hasLiquidity) {
      liquidityData = await checkRaydiumLiquidity(mintAddress);
    }
    
    // If we still don't have data, check DEX Screener as last resort
    if (!liquidityData.hasLiquidity) {
      liquidityData = await checkDexScreenerLiquidity(mintAddress);
    }
    
    // Check LP token status (if we have liquidity data)
    if (liquidityData.hasLiquidity) {
      await enrichLiquidityData(mintAddress, liquidityData);
    }
    
    // Cache the result
    liquidityCache.set(mintAddress, {
      timestamp: now,
      data: liquidityData
    });
    
    return liquidityData;
    
  } catch (error) {
    logError(`Failed to check liquidity for ${mintAddress}:`, error.message);
    return createNoLiquidityResponse();
  }
}

/**
 * Check liquidity using Jupiter API
 */
async function checkJupiterLiquidity(mintAddress) {
  try {
    // Jupiter API endpoint for token information
    const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=${mintAddress}&amount=10000000&slippageBps=50`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' }
    });
    
    if (!response.ok) {
      return createNoLiquidityResponse();
    }
    
    const data = await response.json();
    
    // Check if we have valid liquidity data
    if (!data || !data.outAmount || !data.marketInfos || data.marketInfos.length === 0) {
      return createNoLiquidityResponse();
    }
    
    // Extract the liquidity pool information
    const marketInfo = data.marketInfos[0];
    
    // Jupiter doesn't directly expose liquidity, but we can estimate it
    // based on the available market data
    const estimatedLiquidityUSD = marketInfo.lpFee ? 
      marketInfo.lpFee.amount * 10000 : 0; // Rough estimate
    
    return {
      hasLiquidity: true,
      liquidityUSD: estimatedLiquidityUSD,
      lpAddress: marketInfo.id || null,
      source: 'jupiter'
    };
    
  } catch (error) {
    logWarning(`Jupiter liquidity check failed: ${error.message}`);
    return createNoLiquidityResponse();
  }
}

/**
 * Check liquidity using Raydium API
 */
async function checkRaydiumLiquidity(mintAddress) {
  try {
    // Raydium API for pool information
    const url = `https://api.raydium.io/v2/main/pairs`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' }
    });
    
    if (!response.ok) {
      return createNoLiquidityResponse();
    }
    
    const data = await response.json();
    
    // Find the pool that matches our token
    const pool = data.find(p => 
      p.baseMint === mintAddress || p.quoteMint === mintAddress
    );
    
    if (!pool || !pool.liquidity || !pool.lpMint) {
      return createNoLiquidityResponse();
    }
    
    // Extract liquidity information
    const liquidityUSD = parseFloat(pool.liquidity);
    
    return {
      hasLiquidity: true,
      liquidityUSD,
      lpAddress: pool.lpMint,
      source: 'raydium'
    };
    
  } catch (error) {
    logWarning(`Raydium liquidity check failed: ${error.message}`);
    return createNoLiquidityResponse();
  }
}

/**
 * Check liquidity using DexScreener API (fallback)
 */
async function checkDexScreenerLiquidity(mintAddress) {
  try {
    const url = `https://api.dexscreener.com/latest/dex/tokens/${mintAddress}`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' }
    });
    
    if (!response.ok) {
      return createNoLiquidityResponse();
    }
    
    const data = await response.json();
    
    // Check if we have pairs data
    if (!data.pairs || data.pairs.length === 0) {
      return createNoLiquidityResponse();
    }
    
    // Get the first pair (usually the most liquid one)
    const pair = data.pairs[0];
    
    if (!pair.liquidity || !pair.liquidity.usd) {
      return createNoLiquidityResponse();
    }
    
    // Extract liquidity information
    const liquidityUSD = parseFloat(pair.liquidity.usd);
    
    return {
      hasLiquidity: true,
      liquidityUSD,
      lpAddress: pair.pairAddress,
      source: 'dexscreener'
    };
    
  } catch (error) {
    logWarning(`DexScreener liquidity check failed: ${error.message}`);
    return createNoLiquidityResponse();
  }
}

/**
 * Enrich liquidity data with LP token status (burned/locked)
 */
async function enrichLiquidityData(mintAddress, liquidityData) {
  if (!liquidityData.lpAddress) {
    return liquidityData;
  }
  
  try {
    // Check if LP tokens are burned or locked
    const lpStatus = await checkLPTokenStatus(liquidityData.lpAddress);
    
    // Update the liquidity data with LP status
    liquidityData.lpBurned = lpStatus.burned;
    liquidityData.lpLocked = lpStatus.locked;
    liquidityData.rugRisk = calculateRugRisk(liquidityData);
    
    return liquidityData;
    
  } catch (error) {
    logWarning(`Failed to check LP status: ${error.message}`);
    // Keep the liquidity data we have, just can't determine LP status
    liquidityData.lpBurned = false;
    liquidityData.lpLocked = false;
    liquidityData.rugRisk = 'medium'; // Default to medium if we can't verify
    return liquidityData;
  }
}

/**
 * Check if LP tokens are burned or locked
 */
async function checkLPTokenStatus(lpAddress) {
  try {
    const heliusApiKey = process.env.HELIUS_API_KEY;
    const heliusApiUrl = process.env.HELIUS_API_URL;
    
    if (!heliusApiKey || !heliusApiUrl) {
      // Can't verify without Helius
      return { burned: false, locked: false };
    }
    
    // Get account info for the LP token
    const url = `${heliusApiUrl}/token-metadata?api-key=${heliusApiKey}`;
    
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mintAccounts: [lpAddress],
        includeOffChain: true
      })
    });
    
    if (!response.ok) {
      throw new Error(`Helius API error: ${response.status}`);
    }
    
    const data = await response.json();
    
    if (!data || !data[0]) {
      return { burned: false, locked: false };
    }
    
    const tokenData = data[0];
    
    // Check if token is burned
    // LP tokens are considered "burned" if they're sent to a burn address
    // or if the mint authority is disabled
    const burned = tokenData.burnt === true || 
      (tokenData.metaplex && tokenData.metaplex.burnAuthority === null);
      
    // Check if locked - tokens can be locked in various time-lock programs
    // This is a simplified check, in reality, checking for locks requires
    // looking at specific lock program addresses
    const locked = tokenData.metaplex && tokenData.metaplex.isMutable === false;
    
    return { burned, locked };
    
  } catch (error) {
    logWarning(`LP token status check failed: ${error.message}`);
    return { burned: false, locked: false };
  }
}

/**
 * Calculate rug risk based on liquidity and LP status
 * @param {Object} liquidityData - The liquidity data with LP status
 * @returns {string} Risk level: 'low', 'medium', 'high', or 'unknown'
 */
export function calculateRugRisk(liquidityData) {
  if (!liquidityData || !liquidityData.hasLiquidity) {
    return 'unknown';
  }
  
  // If LP is burned, it's the safest scenario
  if (liquidityData.lpBurned) {
    return 'low';
  }
  
  // If LP is locked but not burned, it's medium-safe
  if (liquidityData.lpLocked) {
    return 'medium';
  }
  
  // If liquidity is high enough, it might be safer despite not being burned/locked
  if (liquidityData.liquidityUSD > 50000) {
    return 'medium';
  }
  
  // Default case: neither burned nor locked, and low liquidity
  return 'high';
}

/**
 * Create response for when no liquidity data is available
 */
function createNoLiquidityResponse() {
  return {
    hasLiquidity: false,
    liquidityUSD: 0,
    lpAddress: null,
    lpBurned: false,
    lpLocked: false,
    rugRisk: 'unknown',
    source: 'none'
  };
}

// Export the module
export default { checkLiquidity, calculateRugRisk };
