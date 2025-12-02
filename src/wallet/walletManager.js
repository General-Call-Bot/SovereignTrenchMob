/**
 * Wallet Manager - Secure Solana wallet management for auto-trading
 * Phase 4: Creates, encrypts, and manages wallet with exportable private key
 *
 * Security Features:
 * - AES-256-GCM encryption with scrypt key derivation
 * - Password never stored (only derived key used)
 * - 30-minute session timeout
 * - Export requires password verification
 */

import { Keypair, Connection, PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto';
import bs58 from 'bs58';
import fs from 'fs';
import path from 'path';
import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import config from '../config.js';

class WalletManager {
  constructor() {
    this.wallet = null;
    this.connection = null;
    this.unlocked = false;
    this.sessionTimeout = null;
    this.walletDir = path.join(process.cwd(), 'data');
    this.walletPath = path.join(this.walletDir, 'wallet.enc');
    this.SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

    // Initialize connection to Helius RPC
    this.initConnection();
  }

  /**
   * Initialize Solana RPC connection
   */
  initConnection() {
    const rpcUrl = config.api.helius.rpcUrl || 'https://api.mainnet-beta.solana.com';
    this.connection = new Connection(rpcUrl, 'confirmed');
    logInfo(`Wallet manager connected to: ${rpcUrl.substring(0, 40)}...`);
  }

  /**
   * Check if a wallet file exists
   */
  walletExists() {
    return fs.existsSync(this.walletPath);
  }

  /**
   * Get wallet status
   */
  getStatus() {
    return {
      exists: this.walletExists(),
      unlocked: this.unlocked,
      publicKey: this.wallet ? this.wallet.publicKey.toBase58() : null,
      sessionActive: this.sessionTimeout !== null
    };
  }

  /**
   * Create a new wallet and encrypt it with password
   * @param {string} password - User's password for encryption
   * @returns {Object} Public key and creation status
   */
  async createWallet(password) {
    if (!password || password.length < 8) {
      throw new Error('Password must be at least 8 characters');
    }

    if (this.walletExists()) {
      throw new Error('Wallet already exists. Use loadWallet() instead.');
    }

    // Generate new keypair
    const keypair = Keypair.generate();

    // Encrypt and save
    await this.encryptAndSave(keypair.secretKey, password);

    // Set as active wallet
    this.wallet = keypair;
    this.unlocked = true;
    this.startSessionTimeout();

    logSuccess(`Wallet created: ${keypair.publicKey.toBase58()}`);

    return {
      publicKey: keypair.publicKey.toBase58(),
      created: true,
      message: 'Wallet created successfully. Fund this address to start trading.'
    };
  }

  /**
   * Load and unlock existing wallet
   * @param {string} password - User's password
   * @returns {string} Public key
   */
  async loadWallet(password) {
    if (!this.walletExists()) {
      throw new Error('No wallet found. Create one first.');
    }

    const secretKey = await this.decryptWallet(password);
    this.wallet = Keypair.fromSecretKey(secretKey);
    this.unlocked = true;
    this.startSessionTimeout();

    logSuccess(`Wallet unlocked: ${this.wallet.publicKey.toBase58()}`);

    return this.wallet.publicKey.toBase58();
  }

  /**
   * Export private key in base58 format (Phantom-compatible)
   * @param {string} password - User's password for verification
   * @returns {string} Base58-encoded private key
   */
  async exportPrivateKey(password) {
    if (!this.walletExists()) {
      throw new Error('No wallet to export');
    }

    // Always verify password, even if wallet is unlocked
    const secretKey = await this.decryptWallet(password);

    // Return as base58 (Phantom import format)
    const base58Key = bs58.encode(secretKey);

    logWarning('Private key exported - keep this safe!');

    return base58Key;
  }

  /**
   * Lock the wallet (clear from memory)
   */
  lockWallet() {
    this.wallet = null;
    this.unlocked = false;
    this.clearSessionTimeout();
    logInfo('Wallet locked');
  }

  /**
   * Get SOL balance
   * @returns {number} Balance in SOL
   */
  async getBalance() {
    if (!this.wallet) {
      throw new Error('Wallet not loaded');
    }

    const balance = await this.connection.getBalance(this.wallet.publicKey);
    return balance / LAMPORTS_PER_SOL;
  }

  /**
   * Get token balance for a specific mint
   * @param {string} mintAddress - Token mint address
   * @returns {number} Token balance
   */
  async getTokenBalance(mintAddress) {
    if (!this.wallet) {
      throw new Error('Wallet not loaded');
    }

    try {
      const tokenAccounts = await this.connection.getParsedTokenAccountsByOwner(
        this.wallet.publicKey,
        { mint: new PublicKey(mintAddress) }
      );

      if (tokenAccounts.value.length === 0) {
        return 0;
      }

      const balance = tokenAccounts.value[0].account.data.parsed.info.tokenAmount;
      return parseFloat(balance.uiAmount || 0);
    } catch (error) {
      logWarning(`Failed to get token balance: ${error.message}`);
      return 0;
    }
  }

  /**
   * Get the wallet's public key
   * @returns {PublicKey|null}
   */
  getPublicKey() {
    return this.wallet ? this.wallet.publicKey : null;
  }

  /**
   * Get the keypair (for signing transactions)
   * @returns {Keypair|null}
   */
  getKeypair() {
    if (!this.unlocked || !this.wallet) {
      throw new Error('Wallet not unlocked');
    }
    return this.wallet;
  }

  // ===========================================
  // ENCRYPTION METHODS
  // ===========================================

  /**
   * Encrypt secret key and save to file
   */
  async encryptAndSave(secretKey, password) {
    // Ensure directory exists
    if (!fs.existsSync(this.walletDir)) {
      fs.mkdirSync(this.walletDir, { recursive: true });
    }

    // Generate salt and IV
    const salt = randomBytes(32);
    const iv = randomBytes(16);

    // Derive key using scrypt (CPU-intensive, good for passwords)
    const key = scryptSync(password, salt, 32, {
      N: 16384,  // CPU/memory cost
      r: 8,      // Block size
      p: 1       // Parallelization
    });

    // Encrypt with AES-256-GCM
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([
      cipher.update(Buffer.from(secretKey)),
      cipher.final()
    ]);
    const authTag = cipher.getAuthTag();

    // Store: version (1 byte) + salt (32) + iv (16) + authTag (16) + encrypted (64)
    const version = Buffer.from([0x01]); // Version byte for future compatibility
    const data = Buffer.concat([version, salt, iv, authTag, encrypted]);

    fs.writeFileSync(this.walletPath, data);
    logInfo(`Wallet encrypted and saved to ${this.walletPath}`);
  }

  /**
   * Decrypt wallet file with password
   */
  async decryptWallet(password) {
    if (!fs.existsSync(this.walletPath)) {
      throw new Error('Wallet file not found');
    }

    const data = fs.readFileSync(this.walletPath);

    // Parse components
    const version = data[0];
    if (version !== 0x01) {
      throw new Error('Unknown wallet file version');
    }

    const salt = data.slice(1, 33);
    const iv = data.slice(33, 49);
    const authTag = data.slice(49, 65);
    const encrypted = data.slice(65);

    // Derive key
    const key = scryptSync(password, salt, 32, {
      N: 16384,
      r: 8,
      p: 1
    });

    // Decrypt
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(authTag);

      const decrypted = Buffer.concat([
        decipher.update(encrypted),
        decipher.final()
      ]);

      return new Uint8Array(decrypted);
    } catch (error) {
      throw new Error('Invalid password');
    }
  }

  // ===========================================
  // SESSION MANAGEMENT
  // ===========================================

  /**
   * Start session timeout (auto-lock after inactivity)
   */
  startSessionTimeout() {
    this.clearSessionTimeout();
    this.sessionTimeout = setTimeout(() => {
      logWarning('Wallet session expired - locking wallet');
      this.lockWallet();
    }, this.SESSION_TIMEOUT_MS);
  }

  /**
   * Clear session timeout
   */
  clearSessionTimeout() {
    if (this.sessionTimeout) {
      clearTimeout(this.sessionTimeout);
      this.sessionTimeout = null;
    }
  }

  /**
   * Refresh session (call on activity to prevent timeout)
   */
  refreshSession() {
    if (this.unlocked) {
      this.startSessionTimeout();
    }
  }

  /**
   * Delete wallet file (dangerous!)
   * @param {string} password - Required for verification
   */
  async deleteWallet(password) {
    // Verify password first
    await this.decryptWallet(password);

    // Delete file
    if (fs.existsSync(this.walletPath)) {
      fs.unlinkSync(this.walletPath);
    }

    // Clear state
    this.wallet = null;
    this.unlocked = false;
    this.clearSessionTimeout();

    logWarning('Wallet deleted');
    return { deleted: true };
  }
}

// Singleton instance
export const walletManager = new WalletManager();
export default walletManager;
