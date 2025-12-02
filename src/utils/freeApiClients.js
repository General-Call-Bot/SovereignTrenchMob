/**
 * Free API Clients - DexScreener, Birdeye, Jupiter
 * These APIs provide additional market data without requiring authentication
 * or with generous free tiers
 */

import axios from 'axios';
import { logInfo, logWarning, logError } from './logger.js';
import config from '../config.js';

// API Endpoints
const DEXSCREENER_API = 'https://api.dexscreener.com/latest/dex';
const JUPITER_PRICE_API = 'https://price.jup.ag/v6';
const BIRDEYE_API = 'https://public-api.birdeye.so/public';
const COINGECKO_API = 'https://api.coingecko.com/api/v3';

// Simple in-memory cache with configurable TTL
const cache = new Map();
const CACHE_TTL = config.apiCache?.ttlMs || 30000; // 30 seconds default

/**
 * Get cached data or fetch fresh
 */
function getCached(key) {
  const cached = cache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }
  return null;
}

function setCache(key, data) {
  cache.set(key, { data, timestamp: Date.now() });
}

// ============================================
// DEXSCREENER API (No auth required)
// ============================================

/**
 * Get token data from DexScreener
 * Returns: priceUsd, volume24h, liquidity, priceChange, txns
 */
export async function getDexScreenerToken(mintAddress) {
  const cacheKey = `dex_${mintAddress}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const response = await axios.get(
      `${DEXSCREENER_API}/tokens/${mintAddress}`,
      { timeout: 5000 }
    );

    if (response.data?.pairs && response.data.pairs.length > 0) {
      // Get the pair with highest liquidity (usually the main one)
      const pairs = response.data.pairs;
      const mainPair = pairs.reduce((best, pair) =>
        (pair.liquidity?.usd || 0) > (best.liquidity?.usd || 0) ? pair : best
      , pairs[0]);

      const data = {
        success: true,
        priceUsd: parseFloat(mainPair.priceUsd) || 0,
        priceNative: parseFloat(mainPair.priceNative) || 0,
        volume24h: mainPair.volume?.h24 || 0,
        volumeChange24h: mainPair.volumeChange?.h24 || 0,
        priceChange24h: mainPair.priceChange?.h24 || 0,
        priceChange1h: mainPair.priceChange?.h1 || 0,
        priceChange5m: mainPair.priceChange?.m5 || 0,
        liquidityUsd: mainPair.liquidity?.usd || 0,
        liquidityBase: mainPair.liquidity?.base || 0,
        liquidityQuote: mainPair.liquidity?.quote || 0,
        txns24h: {
          buys: mainPair.txns?.h24?.buys || 0,
          sells: mainPair.txns?.h24?.sells || 0,
          total: (mainPair.txns?.h24?.buys || 0) + (mainPair.txns?.h24?.sells || 0)
        },
        fdv: mainPair.fdv || 0,
        pairAddress: mainPair.pairAddress,
        dexId: mainPair.dexId,
        url: mainPair.url
      };

      setCache(cacheKey, data);
      return data;
    }

    return { success: false, reason: 'No pairs found' };

  } catch (error) {
    logWarning(`DexScreener API error for ${mintAddress.substring(0, 8)}: ${error.message}`);
    return { success: false, reason: error.message };
  }
}

/**
 * Search for tokens on DexScreener
 */
export async function searchDexScreener(query) {
  try {
    const response = await axios.get(
      `${DEXSCREENER_API}/search?q=${encodeURIComponent(query)}`,
      { timeout: 5000 }
    );

    return response.data?.pairs || [];

  } catch (error) {
    logWarning(`DexScreener search error: ${error.message}`);
    return [];
  }
}

// ============================================
// JUPITER PRICE API (No auth required)
// ============================================

/**
 * Get token price from Jupiter
 * Validates price across DEX aggregator
 */
export async function getJupiterPrice(mintAddress) {
  const cacheKey = `jup_${mintAddress}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const response = await axios.get(
      `${JUPITER_PRICE_API}/price?ids=${mintAddress}`,
      { timeout: 5000 }
    );

    if (response.data?.data?.[mintAddress]) {
      const priceData = response.data.data[mintAddress];

      const data = {
        success: true,
        id: priceData.id,
        mintSymbol: priceData.mintSymbol,
        vsToken: priceData.vsToken,
        vsTokenSymbol: priceData.vsTokenSymbol,
        price: priceData.price,
        confidence: priceData.confidence || 'high'
      };

      setCache(cacheKey, data);
      return data;
    }

    return { success: false, reason: 'Token not found' };

  } catch (error) {
    logWarning(`Jupiter API error for ${mintAddress.substring(0, 8)}: ${error.message}`);
    return { success: false, reason: error.message };
  }
}

/**
 * Get multiple token prices from Jupiter in one call
 */
export async function getJupiterPrices(mintAddresses) {
  try {
    const ids = mintAddresses.join(',');
    const response = await axios.get(
      `${JUPITER_PRICE_API}/price?ids=${ids}`,
      { timeout: 8000 }
    );

    return response.data?.data || {};

  } catch (error) {
    logWarning(`Jupiter batch price error: ${error.message}`);
    return {};
  }
}

/**
 * Get SOL price in USD from Jupiter (with CoinGecko fallback)
 */
export async function getSolPrice() {
  const SOL_MINT = 'So11111111111111111111111111111111111111112';
  const cacheKey = 'sol_price';
  const cached = getCached(cacheKey);
  if (cached) return cached;

  // Try Jupiter first
  try {
    const response = await axios.get(
      `${JUPITER_PRICE_API}/price?ids=${SOL_MINT}&vsToken=USDC`,
      { timeout: 5000 }
    );

    if (response.data?.data?.[SOL_MINT]) {
      const price = response.data.data[SOL_MINT].price;
      setCache(cacheKey, price);
      logInfo(`💰 SOL price from Jupiter: $${price.toFixed(2)}`);
      return price;
    }
  } catch (error) {
    logWarning(`Jupiter API failed: ${error.message}, trying CoinGecko...`);
  }

  // Fallback to CoinGecko
  try {
    const response = await axios.get(
      `${COINGECKO_API}/simple/price?ids=solana&vs_currencies=usd`,
      { timeout: 5000 }
    );

    if (response.data?.solana?.usd) {
      const price = response.data.solana.usd;
      setCache(cacheKey, price);
      logInfo(`💰 SOL price from CoinGecko: $${price.toFixed(2)}`);
      return price;
    }
  } catch (error) {
    logWarning(`CoinGecko API also failed: ${error.message}`);
  }

  return null;
}

// ============================================
// BIRDEYE API (Free tier - 1000 req/day)
// ============================================

/**
 * Get token overview from Birdeye
 * Includes holder data and analytics
 */
export async function getBirdeyeToken(mintAddress) {
  const cacheKey = `bird_${mintAddress}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const response = await axios.get(
      `${BIRDEYE_API}/token/${mintAddress}`,
      {
        timeout: 5000,
        headers: {
          'Accept': 'application/json'
        }
      }
    );

    if (response.data?.success && response.data?.data) {
      const token = response.data.data;

      const data = {
        success: true,
        address: token.address,
        symbol: token.symbol,
        name: token.name,
        decimals: token.decimals,
        price: token.price,
        priceChange24h: token.priceChange24hPercent,
        volume24h: token.v24hUSD,
        mc: token.mc, // Market cap
        holder: token.holder, // Number of holders
        supply: token.supply,
        logoURI: token.logoURI
      };

      setCache(cacheKey, data);
      return data;
    }

    return { success: false, reason: 'Token not found' };

  } catch (error) {
    // Birdeye might rate limit or not have the token
    logWarning(`Birdeye API error for ${mintAddress.substring(0, 8)}: ${error.message}`);
    return { success: false, reason: error.message };
  }
}

/**
 * Get top holders from Birdeye
 * Useful for holder concentration analysis
 */
export async function getBirdeyeHolders(mintAddress, limit = 10) {
  const cacheKey = `bird_holders_${mintAddress}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const response = await axios.get(
      `${BIRDEYE_API}/token/${mintAddress}/top-holder?limit=${limit}`,
      {
        timeout: 5000,
        headers: {
          'Accept': 'application/json'
        }
      }
    );

    if (response.data?.success && response.data?.data) {
      const holders = response.data.data;

      // Calculate concentration
      const totalTopHoldersPercent = holders.reduce((sum, h) => sum + (h.share || 0), 0);

      const data = {
        success: true,
        holders: holders.map(h => ({
          address: h.address,
          balance: h.amount,
          share: h.share, // Percentage
          value: h.value
        })),
        topHoldersCount: holders.length,
        concentrationPercent: totalTopHoldersPercent
      };

      setCache(cacheKey, data);
      return data;
    }

    return { success: false, reason: 'Holder data not available' };

  } catch (error) {
    logWarning(`Birdeye holders error for ${mintAddress.substring(0, 8)}: ${error.message}`);
    return { success: false, reason: error.message };
  }
}

// ============================================
// COMBINED DATA FETCHER
// ============================================

/**
 * Get enriched token data from multiple sources
 * Combines DexScreener, Jupiter, and Birdeye data
 */
export async function getEnrichedTokenData(mintAddress) {
  const startTime = Date.now();

  // Fetch from all sources in parallel
  const [dexData, jupiterData, birdeyeData, birdeyeHolders] = await Promise.all([
    getDexScreenerToken(mintAddress),
    getJupiterPrice(mintAddress),
    getBirdeyeToken(mintAddress),
    getBirdeyeHolders(mintAddress)
  ]);

  // Calculate price divergence (if both sources have price)
  let priceDivergence = null;
  if (dexData.success && jupiterData.success && dexData.priceUsd && jupiterData.price) {
    const avgPrice = (dexData.priceUsd + jupiterData.price) / 2;
    priceDivergence = Math.abs(dexData.priceUsd - jupiterData.price) / avgPrice * 100;
  }

  // Analyze holder concentration risk
  let holderRisk = 'unknown';
  if (birdeyeHolders.success) {
    const concentration = birdeyeHolders.concentrationPercent;
    if (concentration >= 50) holderRisk = 'high';
    else if (concentration >= 30) holderRisk = 'medium';
    else holderRisk = 'low';
  }

  const enrichedData = {
    mintAddress,
    fetchTimeMs: Date.now() - startTime,

    // DexScreener data
    dex: dexData.success ? {
      priceUsd: dexData.priceUsd,
      volume24h: dexData.volume24h,
      priceChange24h: dexData.priceChange24h,
      priceChange1h: dexData.priceChange1h,
      priceChange5m: dexData.priceChange5m,
      liquidityUsd: dexData.liquidityUsd,
      txns24h: dexData.txns24h,
      fdv: dexData.fdv,
      dexId: dexData.dexId
    } : null,

    // Jupiter data
    jupiter: jupiterData.success ? {
      price: jupiterData.price,
      confidence: jupiterData.confidence
    } : null,

    // Birdeye data
    birdeye: birdeyeData.success ? {
      price: birdeyeData.price,
      priceChange24h: birdeyeData.priceChange24h,
      volume24h: birdeyeData.volume24h,
      marketCap: birdeyeData.mc,
      holders: birdeyeData.holder
    } : null,

    // Holder analysis
    holders: birdeyeHolders.success ? {
      topHolders: birdeyeHolders.holders,
      concentrationPercent: birdeyeHolders.concentrationPercent,
      risk: holderRisk
    } : null,

    // Calculated signals
    signals: {
      priceDivergencePercent: priceDivergence,
      holderConcentrationRisk: holderRisk,
      hasLiquidity: dexData.success && dexData.liquidityUsd > 1000,
      hasVolume: dexData.success && dexData.volume24h > 1000
    }
  };

  logInfo(`📊 Enriched data for ${mintAddress.substring(0, 8)}: ${enrichedData.fetchTimeMs}ms`);

  return enrichedData;
}

/**
 * Generate alert signals from enriched data
 * Returns signals that can be added to alertAggregator
 */
export function generateSignalsFromEnrichedData(enrichedData, tokenName) {
  const signals = [];

  // Signal: DEX Volume Spike (high 24h volume)
  if (enrichedData.dex?.volume24h > 10000) {
    signals.push({
      type: 'dex_volume_spike',
      severity: enrichedData.dex.volume24h > 50000 ? 'critical' : 'high',
      message: `📊 High DEX volume: $${(enrichedData.dex.volume24h / 1000).toFixed(1)}K 24h`,
      data: { volume24h: enrichedData.dex.volume24h }
    });
  }

  // Signal: Liquidity Healthy
  if (enrichedData.signals.hasLiquidity && enrichedData.dex?.liquidityUsd > 5000) {
    signals.push({
      type: 'liquidity_healthy',
      severity: enrichedData.dex.liquidityUsd > 20000 ? 'high' : 'warning',
      message: `💧 Healthy liquidity: $${(enrichedData.dex.liquidityUsd / 1000).toFixed(1)}K`,
      data: { liquidityUsd: enrichedData.dex.liquidityUsd }
    });
  }

  // Signal: Price Divergence (arbitrage opportunity)
  if (enrichedData.signals.priceDivergencePercent > 5) {
    signals.push({
      type: 'price_divergence',
      severity: enrichedData.signals.priceDivergencePercent > 15 ? 'critical' : 'high',
      message: `⚡ Price divergence: ${enrichedData.signals.priceDivergencePercent.toFixed(1)}% between DEX/Jupiter`,
      data: { divergencePercent: enrichedData.signals.priceDivergencePercent }
    });
  }

  // Signal: Holder Concentration Risk (negative signal)
  if (enrichedData.signals.holderConcentrationRisk === 'high') {
    signals.push({
      type: 'holder_concentration',
      severity: 'warning',
      message: `⚠️ High holder concentration: Top 10 own ${enrichedData.holders.concentrationPercent.toFixed(1)}%`,
      data: { concentrationPercent: enrichedData.holders.concentrationPercent }
    });
  }

  return signals;
}

// Export default object for convenience
export default {
  getDexScreenerToken,
  searchDexScreener,
  getJupiterPrice,
  getJupiterPrices,
  getSolPrice,
  getBirdeyeToken,
  getBirdeyeHolders,
  getEnrichedTokenData,
  generateSignalsFromEnrichedData
};
