// connection.js - Manages the connection to PostgreSQL database
// Creates a "pool" of connections that can be reused (more efficient than creating new connections each time)

import pg from 'pg';
import config from '../config.js';

const { Pool } = pg;

// Track if tables have been initialized
let tablesInitialized = false;

// Create a connection pool
// Think of this as a "waiting room" of database connections ready to be used
const pool = new Pool({
  connectionString: config.database?.url || 'postgresql://postgres:password@localhost:5432/pump_trends',
  max: 20,                    // Maximum 20 connections in the pool
  idleTimeoutMillis: 30000,   // Close idle connections after 30 seconds
  connectionTimeoutMillis: 2000, // Wait max 2 seconds for a connection
});

// Handle pool errors
pool.on('error', (err) => {
  console.error('Unexpected database error:', err);
});

/**
 * Initialize database connection and create tables if they don't exist
 * @returns {Promise<boolean>} - True if connection successful
 */
export async function initializeDatabase() {
  try {
    // Test the connection by executing a simple query
    const result = await pool.query('SELECT NOW()');
    console.log(`Database connection successful: ${result.rows[0].now}`);

    // Auto-create tables if not already initialized
    if (!tablesInitialized) {
      console.log('Initializing database tables...');
      await initializeTables();
      tablesInitialized = true;
    }

    return true;
  } catch (error) {
    console.error('Error initializing database connection:', error.message);

    // Don't throw the error, just return false to indicate failure
    // This allows the application to still start even if the database is unavailable
    return false;
  }
}

/**
 * Create all required database tables (called automatically on startup)
 * Uses CREATE TABLE IF NOT EXISTS so safe to call multiple times
 */
async function initializeTables() {
  try {
    // ============================================
    // CORE TABLES
    // ============================================

    // Tokens table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tokens (
        mint_address VARCHAR(44) PRIMARY KEY,
        name VARCHAR(255),
        symbol VARCHAR(20),
        creator_address VARCHAR(44),
        theme VARCHAR(50),
        launched_at TIMESTAMP,
        graduated_at TIMESTAMP,
        is_graduated BOOLEAN DEFAULT false,
        time_to_graduation_minutes INTEGER,
        block_number BIGINT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // System state table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS system_state (
        key VARCHAR(50) PRIMARY KEY,
        value TEXT,
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // ============================================
    // LEARNING SYSTEM TABLES
    // ============================================

    // Alert outcomes table (for learning system)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS alert_outcomes (
        id TEXT PRIMARY KEY,
        mint_address TEXT NOT NULL,
        token_name TEXT,
        alerted_at BIGINT NOT NULL,
        initial_price DECIMAL(20,10),
        initial_mcap DECIMAL(20,10),
        initial_holders INTEGER,
        composite_score INTEGER,
        signals TEXT,
        signal_action TEXT,
        rug_risk TEXT,
        volume_pattern TEXT,
        outcomes TEXT,
        max_gain DECIMAL(10,2),
        max_loss DECIMAL(10,2),
        was_winner INTEGER,
        was_rug INTEGER,
        completed INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Weight adjustments table (for learning)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS weight_adjustments (
        id SERIAL PRIMARY KEY,
        signal_name TEXT NOT NULL,
        old_weight DECIMAL(10,4),
        new_weight DECIMAL(10,4),
        reason TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // ============================================
    // USER POSITION TRACKING TABLES
    // ============================================

    // User positions table (active positions)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_positions (
        id TEXT PRIMARY KEY,
        mint_address TEXT NOT NULL,
        token_name TEXT,
        token_symbol TEXT,
        entry_price DECIMAL(20,10),
        entry_time BIGINT,
        amount_sol DECIMAL(20,10),
        amount_usd DECIMAL(20,10),
        current_price DECIMAL(20,10),
        exit_price DECIMAL(20,10),
        exit_time BIGINT,
        pnl_percent DECIMAL(10,2),
        pnl_usd DECIMAL(20,10),
        meta_trend TEXT,
        composite_score INTEGER,
        status TEXT DEFAULT 'active',
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // User trades table (completed trades for P/L tracking)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_trades (
        id TEXT PRIMARY KEY,
        mint_address TEXT NOT NULL,
        token_name TEXT,
        entry_time BIGINT,
        exit_time BIGINT,
        entry_price DECIMAL(20,10),
        exit_price DECIMAL(20,10),
        amount_sol DECIMAL(20,10),
        amount_usd DECIMAL(20,10),
        pnl_percent DECIMAL(10,2),
        pnl_usd DECIMAL(20,10),
        pnl_sol DECIMAL(20,10),
        hold_time_ms BIGINT,
        meta_trend TEXT,
        composite_score INTEGER,
        was_winner INTEGER,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Creator history cache (for reputation tracking)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS creator_history (
        creator_address TEXT PRIMARY KEY,
        total_tokens INTEGER DEFAULT 0,
        graduated_count INTEGER DEFAULT 0,
        rug_count INTEGER DEFAULT 0,
        winners INTEGER DEFAULT 0,
        avg_max_gain DECIMAL(10,2) DEFAULT 0,
        reputation TEXT DEFAULT 'unknown',
        avg_lifespan_ms BIGINT,
        last_token_time BIGINT,
        cached_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Add new columns for learning system improvements (Phase 2)
    // These ALTER TABLE statements are safe to run multiple times
    try {
      await pool.query(`ALTER TABLE alert_outcomes ADD COLUMN IF NOT EXISTS signal_contributions JSONB`);
      await pool.query(`ALTER TABLE alert_outcomes ADD COLUMN IF NOT EXISTS outcome_class TEXT`);
      await pool.query(`ALTER TABLE alert_outcomes ADD COLUMN IF NOT EXISTS time_to_max_gain BIGINT`);
      await pool.query(`ALTER TABLE alert_outcomes ADD COLUMN IF NOT EXISTS creator_address TEXT`);

      // Add new columns to creator_history if they don't exist
      await pool.query(`ALTER TABLE creator_history ADD COLUMN IF NOT EXISTS winners INTEGER DEFAULT 0`);
      await pool.query(`ALTER TABLE creator_history ADD COLUMN IF NOT EXISTS avg_max_gain DECIMAL(10,2) DEFAULT 0`);
      await pool.query(`ALTER TABLE creator_history ADD COLUMN IF NOT EXISTS reputation TEXT DEFAULT 'unknown'`);
    } catch (alterError) {
      // Columns might already exist, that's fine
      console.log('Schema migration: columns may already exist');
    }

    // Trade signals table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS trade_signals (
        token_mint VARCHAR(44) PRIMARY KEY,
        signal_level VARCHAR(20) NOT NULL,
        opportunity_score INTEGER NOT NULL,
        confidence_score DECIMAL(3,2) NOT NULL,
        reasoning TEXT,
        position_size_percent DECIMAL(4,2) DEFAULT 0,
        factors JSONB,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Training feedback table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS training_feedback (
        id SERIAL PRIMARY KEY,
        token_mint VARCHAR(44),
        token_name VARCHAR(255),
        token_description TEXT,
        ai_theme VARCHAR(50),
        is_correct BOOLEAN,
        corrected_theme VARCHAR(50),
        context TEXT,
        notes TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Theme snapshots table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS theme_snapshots (
        id SERIAL PRIMARY KEY,
        snapshot_time TIMESTAMP,
        theme VARCHAR(50),
        time_window VARCHAR(20),
        total_launches INTEGER,
        total_graduated INTEGER,
        graduation_rate DECIMAL(5,2),
        avg_time_to_grad DECIMAL(8,2),
        percent_of_total DECIMAL(5,2),
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // ============================================
    // TRADE OUTCOME TRACKING TABLES
    // ============================================

    // Trades table (for tradeOutcomeTracker)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS trades (
        id SERIAL PRIMARY KEY,
        mint_address TEXT NOT NULL,
        token_name TEXT,
        meta_trend TEXT,
        trend_status TEXT,
        position_in_trend INTEGER,
        entry_time BIGINT,
        entry_price DECIMAL(20,10),
        opportunity_score INTEGER,
        momentum_score INTEGER,
        buyer_quality TEXT,
        bot_percentage DECIMAL(5,2),
        rotation_count INTEGER,
        entry_market_cap DECIMAL(20,2),
        entry_holder_count INTEGER,
        exit_time BIGINT,
        exit_price DECIMAL(20,10),
        profit_loss DECIMAL(20,10),
        profit_loss_percent DECIMAL(10,2),
        hold_time BIGINT,
        outcome TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Trade history table (for war mode tracking)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS trade_history (
        id TEXT PRIMARY KEY,
        mint_address TEXT NOT NULL,
        token_name TEXT,
        entry_price DECIMAL(20,10),
        entry_mcap DECIMAL(20,2),
        entry_time BIGINT,
        entry_amount_sol DECIMAL(20,10),
        total_bought_sol DECIMAL(20,10),
        total_sold_sol DECIMAL(20,10),
        remaining_position_sol DECIMAL(20,10),
        exit_price DECIMAL(20,10),
        exit_time BIGINT,
        realized_pnl_sol DECIMAL(20,10) DEFAULT 0,
        realized_pnl_percent DECIMAL(10,2) DEFAULT 0,
        status TEXT DEFAULT 'OPEN',
        events TEXT,
        coaching_log TEXT,
        hold_time_ms BIGINT,
        max_gain_percent DECIMAL(10,2),
        max_drawdown_percent DECIMAL(10,2),
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // ============================================
    // PAPER TRADING TABLE
    // ============================================

    // Paper trades table (autonomous paper trading)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS paper_trades (
        id VARCHAR(64) PRIMARY KEY,
        mint_address VARCHAR(64) NOT NULL,
        token_name VARCHAR(255),
        action VARCHAR(10) NOT NULL,
        amount_sol DECIMAL(20, 10),
        fill_price DECIMAL(20, 10),
        slippage_percent DECIMAL(5, 2),
        fee_sol DECIMAL(20, 10),
        execution_time_ms INTEGER,
        pnl_percent DECIMAL(10, 2),
        pnl_sol DECIMAL(20, 10),
        decision_reasoning TEXT,
        decision_confidence INTEGER,
        composite_score INTEGER,
        trigger VARCHAR(50),
        user_id INTEGER,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Paper trades indexes
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_paper_trades_mint ON paper_trades(mint_address)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_paper_trades_created ON paper_trades(created_at)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_paper_trades_action ON paper_trades(action)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_paper_trades_user ON paper_trades(user_id)`);

    // ============================================
    // AUTHENTICATION TABLES
    // ============================================

    // Users table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(50) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        email VARCHAR(255),
        role VARCHAR(20) DEFAULT 'user',
        created_at TIMESTAMP DEFAULT NOW(),
        last_login TIMESTAMP
      )
    `);

    // Sessions table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS sessions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        token VARCHAR(255) UNIQUE NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`);

    // ============================================
    // USER SETTINGS & DISMISSED TOKENS (Phase 6)
    // ============================================

    // Dismissed tokens table (permanent storage)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS dismissed_tokens (
        id SERIAL PRIMARY KEY,
        mint_address VARCHAR(64) UNIQUE NOT NULL,
        token_name VARCHAR(255),
        token_symbol VARCHAR(20),
        reason VARCHAR(50) NOT NULL DEFAULT 'dismissed',
        dismissed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        signals_at_dismissal JSONB,
        score_at_dismissal INTEGER,
        notes TEXT
      )
    `);

    // User settings table (runtime configuration persistence)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_settings (
        id SERIAL PRIMARY KEY,
        setting_key VARCHAR(100) UNIQUE NOT NULL,
        setting_value JSONB NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    console.log('✅ Database tables initialized successfully');
  } catch (error) {
    console.error('⚠️ Error initializing tables (non-fatal):', error.message);
    // Don't throw - tables might already exist or DB might be read-only
  }
}

/**
 * Execute a database query
 * @param {string} text - The SQL query to run
 * @param {Array} params - Values to safely insert into the query (prevents SQL injection)
 * @returns {Promise<Object>} - The query result
 */
export async function query(text, params) {
  const start = Date.now();
  const result = await pool.query(text, params);
  const duration = Date.now() - start;
  
  // Log slow queries (over 1 second) for debugging
  if (duration > 1000) {
    console.warn(`Slow query detected (${duration}ms):`, text);
  }
  
  return result;
}

/**
 * Get a client from the pool for transactions
 * Transactions = multiple queries that must all succeed or all fail together
 */
export async function getClient() {
  return await pool.connect();
}

/**
 * Close all database connections (call when shutting down)
 */
export async function closePool() {
  await pool.end();
}

export default { query, getClient, closePool, initializeDatabase };
