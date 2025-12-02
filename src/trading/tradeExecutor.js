/**
 * Trade Executor - Jupiter Aggregator Integration
 * Phase 4: Executes actual swaps on Solana via Jupiter
 *
 * Features:
 * - Quote fetching with best route selection
 * - Slippage protection (configurable)
 * - Priority fee support for faster execution
 * - Transaction confirmation tracking
 */

import {
  Connection,
  VersionedTransaction,
  PublicKey,
  LAMPORTS_PER_SOL
} from '@solana/web3.js';
import { walletManager } from '../wallet/walletManager.js';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import config from '../config.js';

// Constants
const WSOL_MINT = 'So11111111111111111111111111111111111111112';
const JUPITER_QUOTE_API = 'https://lite-api.jup.ag/swap/v1/quote';
const JUPITER_SWAP_API = 'https://lite-api.jup.ag/swap/v1/swap';

// Raydium API (fallback)
const RAYDIUM_QUOTE_API = 'https://transaction-v1.raydium.io/compute/swap-base-in';
const RAYDIUM_SWAP_API = 'https://transaction-v1.raydium.io/transaction/swap-base-in';

class TradeExecutor {
  constructor() {
    this.connection = null;
    this.defaultSlippageBps = 200; // 2% default slippage for pump.fun volatility
    this.priorityFee = 0.0005; // SOL - higher priority fee for faster execution on pump.fun
    this.trades = new Map(); // Track active trades
    this.tradeHistory = [];

    this.initConnection();
  }

  /**
   * Initialize Solana connection
   */
  initConnection() {
    const rpcUrl = config.api?.helius?.rpcUrl || 'https://api.mainnet-beta.solana.com';
    this.connection = new Connection(rpcUrl, 'confirmed');
    logInfo('Trade executor connected to Solana RPC');
  }

  /**
   * Get quote from Jupiter or Raydium (with fallback)
   * @param {string} inputMint - Input token mint address
   * @param {string} outputMint - Output token mint address
   * @param {number} amount - Amount in smallest unit (lamports for SOL)
   * @param {number} slippageBps - Slippage in basis points (100 = 1%)
   */
  async getQuote(inputMint, outputMint, amount, slippageBps = null) {
    const slippage = slippageBps || this.defaultSlippageBps;

    // Try Jupiter first
    const jupiterResult = await this.getJupiterQuote(inputMint, outputMint, amount, slippage);
    if (jupiterResult.success) {
      return jupiterResult;
    }

    // If Jupiter fails (DNS issues, etc), try Raydium
    logWarning(`⚠️ Jupiter failed, trying Raydium...`);
    const raydiumResult = await this.getRaydiumQuote(inputMint, outputMint, amount, slippage);
    if (raydiumResult.success) {
      return raydiumResult;
    }

    // Both failed
    return {
      success: false,
      error: `All quote providers failed. Jupiter: ${jupiterResult.error}, Raydium: ${raydiumResult.error}`
    };
  }

  /**
   * Get quote from Jupiter
   */
  async getJupiterQuote(inputMint, outputMint, amount, slippageBps) {
    const params = new URLSearchParams({
      inputMint,
      outputMint,
      amount: amount.toString(),
      slippageBps: slippageBps.toString(),
      onlyDirectRoutes: 'false',
      asLegacyTransaction: 'false'
    });

    const url = `${JUPITER_QUOTE_API}?${params}`;

    try {
      logInfo(`🔍 Jupiter quote request: ${inputMint.slice(0,8)}... → ${outputMint.slice(0,8)}...`);

      const response = await fetch(url, {
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'pump-trend-analyzer/1.0'
        }
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errorText}`);
      }

      const quote = await response.json();
      
      // Validate quote has actual route
      if (!quote.outAmount || parseFloat(quote.outAmount) <= 0) {
        throw new Error('Jupiter returned invalid quote - no output amount');
      }
      
      if (!quote.routePlan || quote.routePlan.length === 0) {
        throw new Error('Jupiter found no route for this swap');
      }
      
      logSuccess(`✅ Jupiter quote: ${quote.outAmount} output tokens via ${quote.routePlan.length} hop(s)`);

      return {
        success: true,
        provider: 'jupiter',
        quote,
        inputAmount: parseFloat(quote.inAmount),
        outputAmount: parseFloat(quote.outAmount),
        priceImpactPct: parseFloat(quote.priceImpactPct || 0),
        routeInfo: quote.routePlan?.map(r => r.swapInfo?.label).join(' → ') || 'Jupiter'
      };
    } catch (error) {
      const cause = error.cause?.message || error.cause || '';
      logError(`❌ Jupiter failed: ${error.message} ${cause}`);
      return { success: false, error: `${error.message} ${cause}`.trim() };
    }
  }

  /**
   * Get quote from Raydium
   */
  async getRaydiumQuote(inputMint, outputMint, amount, slippageBps) {
    try {
      logInfo(`🔍 Raydium quote request: ${inputMint.slice(0,8)}... → ${outputMint.slice(0,8)}...`);

      // Raydium V3 API format
      const url = `${RAYDIUM_QUOTE_API}?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&slippageBps=${slippageBps}&txVersion=V0`;

      const response = await fetch(url, {
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'pump-trend-analyzer/1.0'
        }
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errorText}`);
      }

      const data = await response.json();

      if (!data.success || !data.data) {
        throw new Error(data.msg || 'Invalid response from Raydium');
      }

      const quote = data.data;
      
      // Validate Raydium quote
      if (!quote.outputAmount || parseFloat(quote.outputAmount) <= 0) {
        throw new Error('Raydium returned invalid quote - no output amount');
      }
      
      logSuccess(`✅ Raydium quote: ${quote.outputAmount} output tokens`);

      return {
        success: true,
        provider: 'raydium',
        quote: data,
        inputAmount: parseFloat(quote.inputAmount || amount),
        outputAmount: parseFloat(quote.outputAmount),
        priceImpactPct: parseFloat(quote.priceImpact || 0) * 100,
        routeInfo: 'Raydium'
      };
    } catch (error) {
      const cause = error.cause?.message || error.cause || '';
      logError(`❌ Raydium failed: ${error.message} ${cause}`);
      return { success: false, error: `${error.message} ${cause}`.trim() };
    }
  }

  /**
   * Buy tokens with SOL
   * @param {string} tokenMint - Token to buy
   * @param {number} solAmount - Amount of SOL to spend
   * @param {object} options - Trade options
   */
  async buy(tokenMint, solAmount, options = {}) {
    const {
      slippageBps = this.defaultSlippageBps,
      priorityFee = this.priorityFee,
      dryRun = false
    } = options;

    // Validate wallet is unlocked
    if (!walletManager.getStatus().unlocked) {
      throw new Error('Wallet not unlocked. Call loadWallet() first.');
    }

    const tradeId = `buy_${tokenMint.slice(0, 8)}_${Date.now()}`;

    try {
      // Check balance
      const balance = await walletManager.getBalance();
      if (balance < solAmount + 0.01) { // Reserve for fees
        throw new Error(`Insufficient balance. Have ${balance.toFixed(4)} SOL, need ${(solAmount + 0.01).toFixed(4)} SOL`);
      }

      // Get quote
      const lamports = Math.floor(solAmount * LAMPORTS_PER_SOL);
      const quoteResult = await this.getQuote(WSOL_MINT, tokenMint, lamports, slippageBps);

      if (!quoteResult.success) {
        throw new Error(quoteResult.error);
      }

      logInfo(`Buy quote: ${solAmount} SOL → ${(quoteResult.outputAmount / 1e6).toFixed(2)} tokens`);
      logInfo(`Price impact: ${quoteResult.priceImpactPct.toFixed(2)}%`);
      logInfo(`Route: ${quoteResult.routeInfo}`);

      // Warn on high price impact
      if (quoteResult.priceImpactPct > 5) {
        logWarning(`⚠️ High price impact: ${quoteResult.priceImpactPct.toFixed(2)}%`);
      }

      if (dryRun) {
        logInfo('🔍 Dry run - not executing trade');
        return {
          success: true,
          dryRun: true,
          quote: quoteResult,
          estimatedOutput: quoteResult.outputAmount
        };
      }

      // Execute swap - CRITICAL: Pass provider so we use correct swap API
      const result = await this.executeSwap(quoteResult.quote, priorityFee, quoteResult.provider);

      if (result.success) {
        const trade = {
          id: tradeId,
          type: 'buy',
          tokenMint,
          solSpent: solAmount,
          tokensReceived: quoteResult.outputAmount,
          txSignature: result.signature,
          timestamp: Date.now(),
          priceImpact: quoteResult.priceImpactPct
        };

        this.tradeHistory.push(trade);
        logSuccess(`✅ Buy executed: ${result.signature}`);

        return { success: true, trade, signature: result.signature };
      }

      throw new Error(result.error);
    } catch (error) {
      logError(`Buy failed: ${error.message}`);
      return { success: false, error: error.message, tradeId };
    }
  }

  /**
   * Sell tokens for SOL
   * @param {string} tokenMint - Token to sell
   * @param {number} tokenAmount - Amount of tokens to sell (in token units)
   * @param {object} options - Trade options
   */
  async sell(tokenMint, tokenAmount, options = {}) {
    const {
      slippageBps = this.defaultSlippageBps,
      priorityFee = this.priorityFee,
      decimals = 6,
      dryRun = false
    } = options;

    if (!walletManager.getStatus().unlocked) {
      throw new Error('Wallet not unlocked');
    }

    const tradeId = `sell_${tokenMint.slice(0, 8)}_${Date.now()}`;

    try {
      // Convert to smallest unit
      const rawAmount = Math.floor(tokenAmount * Math.pow(10, decimals));

      // Get quote
      const quoteResult = await this.getQuote(tokenMint, WSOL_MINT, rawAmount, slippageBps);

      if (!quoteResult.success) {
        throw new Error(quoteResult.error);
      }

      const solOutput = quoteResult.outputAmount / LAMPORTS_PER_SOL;
      logInfo(`Sell quote: ${tokenAmount} tokens → ${solOutput.toFixed(4)} SOL via ${quoteResult.provider}`);
      logInfo(`Price impact: ${quoteResult.priceImpactPct.toFixed(2)}%`);

      if (dryRun) {
        return {
          success: true,
          dryRun: true,
          quote: quoteResult,
          estimatedSolOutput: solOutput
        };
      }

      // CRITICAL: Pass provider so we use correct swap API
      const result = await this.executeSwap(quoteResult.quote, priorityFee, quoteResult.provider);

      if (result.success) {
        const trade = {
          id: tradeId,
          type: 'sell',
          tokenMint,
          tokensSold: tokenAmount,
          solReceived: solOutput,
          txSignature: result.signature,
          timestamp: Date.now(),
          priceImpact: quoteResult.priceImpactPct
        };

        this.tradeHistory.push(trade);
        logSuccess(`✅ Sell executed: ${result.signature}`);

        return { success: true, trade, signature: result.signature };
      }

      throw new Error(result.error);
    } catch (error) {
      logError(`Sell failed: ${error.message}`);
      return { success: false, error: error.message, tradeId };
    }
  }

  /**
   * Sell a percentage of token holdings
   * @param {string} tokenMint - Token to sell
   * @param {number} percent - Percentage to sell (1-100)
   */
  async sellPercent(tokenMint, percent, options = {}) {
    if (percent < 1 || percent > 100) {
      throw new Error('Percent must be between 1 and 100');
    }

    const balance = await walletManager.getTokenBalance(tokenMint);
    if (balance <= 0) {
      throw new Error('No token balance to sell');
    }

    const amountToSell = balance * (percent / 100);
    logInfo(`Selling ${percent}% of holdings: ${amountToSell.toFixed(4)} tokens`);

    return this.sell(tokenMint, amountToSell, options);
  }

  /**
   * Execute a swap transaction via Jupiter or Raydium
   * @param {Object} quote - Quote from getQuote
   * @param {number} priorityFee - Priority fee in SOL
   * @param {string} provider - 'jupiter' or 'raydium'
   */
  async executeSwap(quote, priorityFee = 0, provider = 'jupiter') {
    try {
      const keypair = walletManager.getKeypair();
      const effectivePriorityFee = priorityFee || this.priorityFee;

      logInfo(`🔄 Executing swap via ${provider.toUpperCase()}`);

      let swapTransaction;

      if (provider === 'raydium') {
        // Raydium swap execution
        const swapResponse = await fetch(RAYDIUM_SWAP_API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            computeUnitPriceMicroLamports: Math.floor(effectivePriorityFee * LAMPORTS_PER_SOL / 1000),
            swapResponse: quote,
            txVersion: 'V0',
            wallet: keypair.publicKey.toBase58(),
            wrapSol: true,
            unwrapSol: true
          })
        });

        if (!swapResponse.ok) {
          const error = await swapResponse.text();
          throw new Error(`Raydium swap request failed: ${error}`);
        }

        const raydiumData = await swapResponse.json();
        if (!raydiumData.success || !raydiumData.data?.transaction) {
          throw new Error(`Raydium swap failed: ${raydiumData.msg || 'No transaction returned'}`);
        }
        swapTransaction = raydiumData.data.transaction;
      } else {
        // Jupiter swap execution (default)
        const swapResponse = await fetch(JUPITER_SWAP_API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            quoteResponse: quote,
            userPublicKey: keypair.publicKey.toBase58(),
            wrapAndUnwrapSol: true,
            dynamicComputeUnitLimit: true,
            dynamicSlippage: true,
            prioritizationFeeLamports: Math.floor(effectivePriorityFee * LAMPORTS_PER_SOL)
          })
        });

        if (!swapResponse.ok) {
          const error = await swapResponse.text();
          throw new Error(`Jupiter swap request failed: ${error}`);
        }

        const jupiterData = await swapResponse.json();
        swapTransaction = jupiterData.swapTransaction;
      }

      if (!swapTransaction) {
        throw new Error('No swap transaction returned from provider');
      }

      // Deserialize and sign transaction
      const swapTransactionBuf = Buffer.from(swapTransaction, 'base64');
      const transaction = VersionedTransaction.deserialize(swapTransactionBuf);

      // Sign with wallet
      transaction.sign([keypair]);

      // Send and confirm - skip preflight for pump.fun tokens (can fail simulation but succeed on-chain)
      const signature = await this.connection.sendTransaction(transaction, {
        skipPreflight: true,
        maxRetries: 3,
        preflightCommitment: 'confirmed'
      });

      logInfo(`Transaction sent: ${signature}`);

      // Wait for confirmation
      const confirmation = await this.connection.confirmTransaction(signature, 'confirmed');

      if (confirmation.value.err) {
        throw new Error(`Transaction failed: ${JSON.stringify(confirmation.value.err)}`);
      }

      return { success: true, signature };
    } catch (error) {
      logError(`Swap execution error: ${error.message}`);
      return { success: false, error: error.message };
    }
  }

  /**
   * Get current token price in SOL
   */
  async getPrice(tokenMint, decimals = 6) {
    // Get quote for 1 token worth
    const oneToken = Math.pow(10, decimals);
    const quote = await this.getQuote(tokenMint, WSOL_MINT, oneToken, 50);

    if (quote.success) {
      return {
        priceSOL: quote.outputAmount / LAMPORTS_PER_SOL,
        priceImpact: quote.priceImpactPct
      };
    }

    return null;
  }

  /**
   * Get trade history
   */
  getTradeHistory(limit = 50) {
    return this.tradeHistory.slice(-limit);
  }

  /**
   * Calculate P/L for a position
   */
  async calculatePnL(tokenMint, entryPriceSOL, holdingAmount, decimals = 6) {
    const currentPrice = await this.getPrice(tokenMint, decimals);

    if (!currentPrice) {
      return null;
    }

    const entryValue = holdingAmount * entryPriceSOL;
    const currentValue = holdingAmount * currentPrice.priceSOL;
    const pnlSOL = currentValue - entryValue;
    const pnlPercent = ((currentPrice.priceSOL - entryPriceSOL) / entryPriceSOL) * 100;

    return {
      entryPriceSOL,
      currentPriceSOL: currentPrice.priceSOL,
      holdingAmount,
      entryValueSOL: entryValue,
      currentValueSOL: currentValue,
      pnlSOL,
      pnlPercent
    };
  }

  /**
   * Set default slippage
   */
  setSlippage(bps) {
    if (bps < 10 || bps > 5000) {
      throw new Error('Slippage must be between 10 (0.1%) and 5000 (50%)');
    }
    this.defaultSlippageBps = bps;
    logInfo(`Default slippage set to ${bps / 100}%`);
  }

  /**
   * Set priority fee
   */
  setPriorityFee(solAmount) {
    if (solAmount < 0 || solAmount > 0.01) {
      throw new Error('Priority fee must be between 0 and 0.01 SOL');
    }
    this.priorityFee = solAmount;
    logInfo(`Priority fee set to ${solAmount} SOL`);
  }

  /**
   * Get executor status
   */
  getStatus() {
    return {
      connected: this.connection !== null,
      walletUnlocked: walletManager.getStatus().unlocked,
      defaultSlippageBps: this.defaultSlippageBps,
      priorityFee: this.priorityFee,
      totalTrades: this.tradeHistory.length
    };
  }
}

// Singleton instance
export const tradeExecutor = new TradeExecutor();
export default tradeExecutor;
