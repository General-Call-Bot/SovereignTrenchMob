/**
 * Helius Price Service - Reliable on-chain price data for War Mode
 *
 * Uses Helius RPC to fetch bonding curve data directly from Solana
 * and calculate accurate token prices.
 */

import { PublicKey } from '@solana/web3.js';
import { logInfo, logWarning, logError } from '../utils/logger.js';

class HeliusPriceService {
  constructor() {
    this.apiKey = process.env.HELIUS_API_KEY;
    this.rpcUrl = `https://mainnet.helius-rpc.com/?api-key=${this.apiKey}`;
    this.cache = new Map();
    this.CACHE_TTL = 1000;  // 1 second cache (fast updates for war mode)

    // Pump.fun program ID
    this.PUMP_PROGRAM_ID = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';

    // SOL price (update periodically)
    this.solPriceUSD = 140;
    this.updateSolPrice();
    setInterval(() => this.updateSolPrice(), 60000);  // Every minute

    if (!this.apiKey) {
      logWarning('HELIUS_API_KEY not set - price service will not work');
    } else {
      logInfo('Helius Price Service initialized');
    }
  }

  async updateSolPrice() {
    try {
      const response = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
      const data = await response.json();
      if (data.solana?.usd) {
        this.solPriceUSD = data.solana.usd;
        logInfo(`SOL price updated: $${this.solPriceUSD}`);
      }
    } catch (err) {
      logWarning(`Could not update SOL price, using cached: $${this.solPriceUSD}`);
    }
  }

  /**
   * Get current price for a token from Helius
   * @param {string} mintAddress - Token mint address
   * @returns {Object|null} Price data or null if failed
   */
  async getTokenPrice(mintAddress) {
    // Check cache first
    const cached = this.cache.get(mintAddress);
    if (cached && Date.now() - cached.timestamp < this.CACHE_TTL) {
      return cached.data;
    }

    try {
      // Derive bonding curve PDA
      const bondingCurveAddress = this.deriveBondingCurvePDA(mintAddress);

      // Fetch bonding curve account data via Helius RPC
      const bondingData = await this.fetchBondingCurve(bondingCurveAddress);

      if (!bondingData) {
        logWarning(`No bonding curve data for ${mintAddress.slice(0, 8)}...`);
        return null;
      }

      // Calculate price from bonding curve
      const priceData = this.calculatePrice(bondingData);

      // Cache it
      this.cache.set(mintAddress, {
        data: priceData,
        timestamp: Date.now()
      });

      return priceData;

    } catch (err) {
      logError(`Helius price fetch error: ${err.message}`);
      return null;
    }
  }

  /**
   * Derive the bonding curve PDA for a pump.fun token
   * @param {string} mintAddress - Token mint address
   * @returns {string} Bonding curve account address
   */
  deriveBondingCurvePDA(mintAddress) {
    // Pump.fun bonding curve PDA derivation
    // Seeds: ["bonding-curve", mint_pubkey]
    const [bondingCurvePDA] = PublicKey.findProgramAddressSync(
      [
        Buffer.from('bonding-curve'),
        new PublicKey(mintAddress).toBuffer()
      ],
      new PublicKey(this.PUMP_PROGRAM_ID)
    );

    return bondingCurvePDA.toString();
  }

  /**
   * Fetch bonding curve account data from Helius RPC
   * @param {string} bondingCurveAddress - Bonding curve account address
   * @returns {Object|null} Decoded bonding curve data
   */
  async fetchBondingCurve(bondingCurveAddress) {
    const response = await fetch(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getAccountInfo',
        params: [
          bondingCurveAddress,
          { encoding: 'base64' }
        ]
      })
    });

    const result = await response.json();

    if (result.error) {
      logError(`Helius RPC error: ${result.error.message}`);
      return null;
    }

    if (!result.result?.value?.data) {
      return null;
    }

    // Decode bonding curve data
    const data = Buffer.from(result.result.value.data[0], 'base64');
    return this.decodeBondingCurve(data);
  }

  /**
   * Decode the bonding curve account data
   * @param {Buffer} data - Raw account data
   * @returns {Object|null} Decoded bonding curve fields
   */
  decodeBondingCurve(data) {
    // Pump.fun bonding curve struct layout:
    // - 8 bytes: discriminator
    // - 8 bytes: virtualTokenReserves (u64)
    // - 8 bytes: virtualSolReserves (u64)
    // - 8 bytes: realTokenReserves (u64)
    // - 8 bytes: realSolReserves (u64)
    // - 8 bytes: tokenTotalSupply (u64)
    // - 1 byte: complete (bool)

    try {
      const virtualTokenReserves = data.readBigUInt64LE(8);
      const virtualSolReserves = data.readBigUInt64LE(16);
      const realTokenReserves = data.readBigUInt64LE(24);
      const realSolReserves = data.readBigUInt64LE(32);
      const tokenTotalSupply = data.readBigUInt64LE(40);
      const complete = data.readUInt8(48) === 1;

      return {
        virtualTokenReserves: Number(virtualTokenReserves),
        virtualSolReserves: Number(virtualSolReserves),
        realTokenReserves: Number(realTokenReserves),
        realSolReserves: Number(realSolReserves),
        tokenTotalSupply: Number(tokenTotalSupply),
        complete
      };
    } catch (err) {
      logError(`Failed to decode bonding curve: ${err.message}`);
      return null;
    }
  }

  /**
   * Calculate price and market cap from bonding curve data
   * @param {Object} bondingData - Decoded bonding curve data
   * @returns {Object} Price data
   */
  calculatePrice(bondingData) {
    // Convert from lamports to SOL
    const virtualSolReserves = bondingData.virtualSolReserves / 1e9;
    const virtualTokenReserves = bondingData.virtualTokenReserves / 1e6;  // Token has 6 decimals
    const realSolReserves = bondingData.realSolReserves / 1e9;

    // Price in SOL per token (using AMM constant product formula)
    const priceSOL = virtualSolReserves / virtualTokenReserves;

    // Price in USD
    const priceUSD = priceSOL * this.solPriceUSD;

    // Market cap calculation
    // virtualSolReserves represents the total value locked
    const marketCapSOL = virtualSolReserves;
    const marketCapUSD = marketCapSOL * this.solPriceUSD;

    // Bonding curve progress (0-100%)
    // Graduation happens when realSolReserves reaches ~85 SOL
    const graduationProgress = Math.min((realSolReserves / 85) * 100, 100);

    return {
      priceSOL,
      priceUSD,
      marketCapSOL,
      marketCapUSD,
      realSolReserves,
      graduationProgress,
      isGraduated: bondingData.complete,
      solPriceUSD: this.solPriceUSD,
      source: 'helius',
      timestamp: Date.now()
    };
  }

  /**
   * Get prices for multiple tokens at once
   * @param {string[]} mintAddresses - Array of token mint addresses
   * @returns {Map} Map of mintAddress -> priceData
   */
  async getMultiplePrices(mintAddresses) {
    const results = await Promise.all(
      mintAddresses.map(mint => this.getTokenPrice(mint))
    );

    const priceMap = new Map();
    mintAddresses.forEach((mint, i) => {
      if (results[i]) {
        priceMap.set(mint, results[i]);
      }
    });

    return priceMap;
  }

  /**
   * Get current SOL price in USD
   * @returns {number} SOL price in USD
   */
  getSolPrice() {
    return this.solPriceUSD;
  }

  /**
   * Clear the price cache (useful when entering war mode)
   */
  clearCache() {
    this.cache.clear();
  }
}

// Export singleton instance
export const heliusPriceService = new HeliusPriceService();
export default heliusPriceService;
