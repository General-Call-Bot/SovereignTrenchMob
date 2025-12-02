import { heliusClient, solscanClient } from '../utils/apiClients.js';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import dataHealthMonitor from './dataHealthMonitor.js';
import { apiCache } from '../services/apiCache.js';

/**
 * Fetch comprehensive market metrics for a token using real blockchain data
 * Combines data from Helius (blockchain state) and Solscan (analytics)
 */
export async function fetchTokenMetrics(mintAddress) {
  try {
    // Silenced - too noisy
    // logInfo(`📊 Fetching real market data for ${mintAddress.substring(0, 8)}...`);

    // Fetch data from Helius in parallel
    const [holderData, transactions] = await Promise.all([
      heliusClient.getTokenAccounts(mintAddress),
      heliusClient.getRecentTransactions(mintAddress, 50)
    ]);

    // Try Solscan but don't fail if it's down
    // Note: Solscan is optional since we have bonding curve data
    let marketData = null;
    try {
      marketData = await solscanClient.getTokenMarketData(mintAddress);
    } catch (error) {
      // Silently fail - bonding curve data is more accurate anyway
      // Only log if it's not an authorization error
      if (!error.message?.includes('Unauthorized')) {
        logWarning(`⚠️  Solscan market data failed for ${mintAddress.substring(0, 8)}`);
      }
    }

    // Fetch bonding curve data for real-time pricing
    const bondingCurve = await fetchBondingCurveData(mintAddress);

    // Parse and combine the data
    const metrics = {
      // Holder count from Helius
      holderCount: holderData.holderCount,

      // Transaction count from recent transaction history
      transactionCount: transactions.length,

      // Market cap and price - prefer bonding curve data over Solscan
      marketCap: bondingCurve?.marketCapSol || marketData?.market_cap || 0,
      price: bondingCurve?.currentPrice || marketData?.price || 0,

      // Liquidity from market data
      liquidity: marketData?.liquidity || 0,

      // Last transaction timestamp
      lastTransactionTime: transactions.length > 0 ?
        transactions[0].blockTime * 1000 : null,

      // Volume metrics if available
      volume24h: marketData?.volume_24h || 0,

      // Bonding curve specific data
      bondingCurve: bondingCurve ? {
        graduationProgress: bondingCurve.graduationProgress,
        solNeededToGraduate: bondingCurve.solNeededToGraduate,
        realSolReserves: bondingCurve.realSolReserves,
        hasGraduated: bondingCurve.hasGraduated
      } : null,

      // Metadata
      fetchedAt: Date.now(),
      dataSource: bondingCurve ? 'helius+bonding_curve' : (marketData ? 'helius+solscan' : 'helius_only')
    };
    
    // Validate metrics make sense
    if (metrics.holderCount < 0 || metrics.transactionCount < 0) {
      logWarning(`Invalid metrics detected for ${mintAddress.substring(0, 8)}`);
      return null;
    }
    
    logSuccess(`✅ Fetched metrics: ${metrics.holderCount} holders, ${metrics.transactionCount} tx, $${(metrics.marketCap || 0).toFixed(2)} mcap`);
    
    return metrics;
    
  } catch (error) {
    logError(`Failed to fetch comprehensive metrics for ${mintAddress}:`, error.message);
    return null;
  }
}

/**
 * Get Pump.fun bonding curve data if token is still on curve
 * Fetches real-time reserves, pricing, and graduation progress
 * Now uses API caching to reduce duplicate calls across modules
 */
export async function fetchBondingCurveData(mintAddress) {
  // Use API cache to avoid duplicate fetches across modules
  return apiCache.fetchBondingCurve(mintAddress, async () => {
    return _fetchBondingCurveDataUncached(mintAddress);
  });
}

/**
 * Internal uncached bonding curve fetch
 */
async function _fetchBondingCurveDataUncached(mintAddress) {
  try {
    const PUMPFUN_PROGRAM_ID = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
    const GRADUATION_THRESHOLD_SOL = 85; // SOL needed to graduate

    // Derive the bonding curve PDA
    // Pump.fun uses: [b"bonding-curve", mint_address] as seeds
    const bondingCurvePDA = await deriveBondingCurvePDA(mintAddress, PUMPFUN_PROGRAM_ID);

    // Fetch the bonding curve account data
    const accountInfo = await heliusClient.rpcCall('getAccountInfo', [
      bondingCurvePDA,
      { encoding: 'base64' }
    ]);

    if (!accountInfo || !accountInfo.value) {
      logInfo(`No bonding curve found for ${mintAddress.substring(0, 8)} - may have graduated`);
      return {
        exists: false,
        hasGraduated: true,
        graduationProgress: 100
      };
    }

    // Deserialize the account data
    const data = Buffer.from(accountInfo.value.data[0], 'base64');
    const curveData = deserializeBondingCurveAccount(data);

    // Calculate graduation progress
    const graduationProgress = (curveData.realSolReserves / GRADUATION_THRESHOLD_SOL) * 100;
    const solNeededToGraduate = Math.max(0, GRADUATION_THRESHOLD_SOL - curveData.realSolReserves);

    // Debug: Log raw bonding curve values (SILENCED - too noisy)
    // console.log('🔍 Bonding curve raw data:', {
    //   virtualSolReserves: curveData.virtualSolReserves,
    //   virtualTokenReserves: curveData.virtualTokenReserves,
    //   realSolReserves: curveData.realSolReserves,
    //   realTokenReserves: curveData.realTokenReserves
    // });

    // Calculate current price from reserves using constant product formula
    // Pump.fun tokens have 6 decimals, so virtualTokenReserves needs to be normalized
    // price (in SOL per token) = virtualSolReserves / (virtualTokenReserves / 1e6)
    const TOKEN_DECIMALS = 6; // Pump.fun uses 6 decimals for tokens
    const normalizedTokenReserves = curveData.virtualTokenReserves / Math.pow(10, TOKEN_DECIMALS);
    const currentPrice = curveData.virtualSolReserves / normalizedTokenReserves;

    // Debug: Price calculation (SILENCED - too noisy)
    // console.log('🔍 Price calculation:', {
    //   virtualSolReserves: curveData.virtualSolReserves,
    //   normalizedTokenReserves,
    //   currentPrice,
    //   priceInMicroSOL: currentPrice * 1e6
    // });

    // Calculate market cap from real SOL in the curve
    // More accurate: Use the actual SOL in the bonding curve as the market cap baseline
    const marketCapSol = curveData.realSolReserves * 2; // Approximate doubling for full market cap

    // Silenced - this prints for every single token check and floods the console
    // logSuccess(`📊 Bonding curve: ${graduationProgress.toFixed(1)}% grad, ${solNeededToGraduate.toFixed(2)} SOL needed, price: ${currentPrice.toFixed(9)} SOL`);

    return {
      exists: true,
      hasGraduated: false,
      virtualSolReserves: curveData.virtualSolReserves,
      virtualTokenReserves: curveData.virtualTokenReserves,
      realSolReserves: curveData.realSolReserves,
      realTokenReserves: curveData.realTokenReserves,
      graduationProgress: Math.min(100, graduationProgress),
      solNeededToGraduate,
      currentPrice,
      marketCapSol,
      bondingCurveAddress: bondingCurvePDA
    };

  } catch (error) {
    logWarning(`Failed to fetch bonding curve data: ${error.message}`);
    return null;
  }
}

/**
 * Get uncached bonding curve data (bypass cache for critical operations)
 */
export async function fetchBondingCurveDataUncached(mintAddress) {
  return _fetchBondingCurveDataUncached(mintAddress);
}

/**
 * Derive the bonding curve PDA for a given mint address
 * Uses the same derivation logic as Pump.fun's on-chain program
 */
async function deriveBondingCurvePDA(mintAddress, programId) {
  // Import required for PDA derivation
  const { PublicKey } = await import('@solana/web3.js');

  const mintPubkey = new PublicKey(mintAddress);
  const programPubkey = new PublicKey(programId);

  // Derive PDA with seeds: ["bonding-curve", mint_address]
  const [bondingCurvePDA] = PublicKey.findProgramAddressSync(
    [
      Buffer.from('bonding-curve', 'utf-8'),
      mintPubkey.toBuffer()
    ],
    programPubkey
  );

  return bondingCurvePDA.toBase58();
}

/**
 * Deserialize bonding curve account data
 * Account structure (Anchor format):
 * - 8 bytes: discriminator (account type identifier)
 * - 8 bytes: virtualTokenReserves (u64)
 * - 8 bytes: virtualSolReserves (u64)
 * - 8 bytes: realTokenReserves (u64)
 * - 8 bytes: realSolReserves (u64)
 * - 8 bytes: tokenTotalSupply (u64)
 * - 1 byte: complete (bool)
 */
function deserializeBondingCurveAccount(data) {
  if (data.length < 57) {
    throw new Error('Invalid bonding curve account data length');
  }

  // Skip 8-byte Anchor discriminator
  let offset = 8;

  // Read u64 values as BigInt then convert to number
  // Note: For production, should use proper BigInt handling for values > Number.MAX_SAFE_INTEGER
  const virtualTokenReserves = Number(data.readBigUInt64LE(offset));
  offset += 8;

  const virtualSolReserves = Number(data.readBigUInt64LE(offset)) / 1e9; // Convert lamports to SOL
  offset += 8;

  const realTokenReserves = Number(data.readBigUInt64LE(offset));
  offset += 8;

  const realSolReserves = Number(data.readBigUInt64LE(offset)) / 1e9; // Convert lamports to SOL
  offset += 8;

  const tokenTotalSupply = Number(data.readBigUInt64LE(offset));
  offset += 8;

  const complete = data.readUInt8(offset) === 1;

  return {
    virtualTokenReserves,
    virtualSolReserves,
    realTokenReserves,
    realSolReserves,
    tokenTotalSupply,
    complete
  };
}

/**
 * Calculate transaction velocity from metrics history
 */
export function calculateVelocity(metricsHistory) {
  if (!metricsHistory || metricsHistory.length < 2) return 0;
  
  const recent = metricsHistory[metricsHistory.length - 1];
  const previous = metricsHistory[metricsHistory.length - 2];
  
  const timeDiff = (recent.timestamp - previous.timestamp) / 60000; // minutes
  const txDiff = recent.transactionCount - previous.transactionCount;
  
  if (timeDiff <= 0) return 0;
  
  const velocity = txDiff / timeDiff;
  return Math.max(0, velocity); // Never negative
}

/**
 * Calculate market cap growth percentage
 */
export function calculateMarketCapGrowth(metricsHistory) {
  if (!metricsHistory || metricsHistory.length < 2) return 0;
  
  const recent = metricsHistory[metricsHistory.length - 1];
  const initial = metricsHistory[0];
  
  if (!initial.marketCap || initial.marketCap === 0) return 0;
  
  const growth = ((recent.marketCap - initial.marketCap) / initial.marketCap) * 100;
  return growth;
}

/**
 * Calculate holder growth
 */
export function calculateHolderGrowth(metricsHistory) {
  if (!metricsHistory || metricsHistory.length < 2) return 0;
  
  const recent = metricsHistory[metricsHistory.length - 1];
  const initial = metricsHistory[0];
  
  return recent.holderCount - initial.holderCount;
}

/**
 * Check if token shows positive momentum based on real metrics
 */
export function hasPositiveMomentum(metricsHistory) {
  if (!metricsHistory || metricsHistory.length < 2) return false;
  
  const recent = metricsHistory[metricsHistory.length - 1];
  const initial = metricsHistory[0];
  
  // Positive momentum criteria (using real data now):
  // 1. Market cap growing by at least 15%
  const marketCapGrowth = calculateMarketCapGrowth(metricsHistory);
  const hasMarketCapGrowth = marketCapGrowth > 15;
  
  // 2. Holder count increasing by at least 5
  const holderGrowth = calculateHolderGrowth(metricsHistory);
  const hasHolderGrowth = holderGrowth >= 5;
  
  // 3. Recent transaction activity (tx in last 60 seconds)
  const hasRecentActivity = recent.lastTransactionTime && 
    (Date.now() - recent.lastTransactionTime) < 60000;
  
  // 4. Transaction velocity positive
  const velocity = calculateVelocity(metricsHistory);
  const hasVelocity = velocity > 0.5; // More than 0.5 tx per minute
  
  // Need at least 3 of 4 positive signals
  const positiveSignals = [
    hasMarketCapGrowth,
    hasHolderGrowth, 
    hasRecentActivity,
    hasVelocity
  ].filter(Boolean).length;
  
  return positiveSignals >= 3;
}

/**
 * Generate a momentum score from 0-100
 */
export function calculateMomentumScore(metricsHistory) {
  if (!metricsHistory || metricsHistory.length < 2) return 0;
  
  let score = 0;
  
  // Market cap growth contributes up to 30 points
  const mcapGrowth = calculateMarketCapGrowth(metricsHistory);
  score += Math.min(30, mcapGrowth / 2); // 60% growth = 30 points
  
  // Holder growth contributes up to 25 points
  const holderGrowth = calculateHolderGrowth(metricsHistory);
  score += Math.min(25, holderGrowth); // 25+ new holders = 25 points
  
  // Transaction velocity contributes up to 25 points
  const velocity = calculateVelocity(metricsHistory);
  score += Math.min(25, velocity * 5); // 5 tx/min = 25 points
  
  // Recency of activity contributes up to 20 points
  const recent = metricsHistory[metricsHistory.length - 1];
  if (recent.lastTransactionTime) {
    const secondsSinceLastTx = (Date.now() - recent.lastTransactionTime) / 1000;
    if (secondsSinceLastTx < 30) score += 20; // Very recent
    else if (secondsSinceLastTx < 60) score += 10; // Recent
  }
  
  return Math.min(100, Math.max(0, Math.round(score)));
}
