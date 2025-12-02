// schema.js - Creates the database tables if they don't exist
// Run this file first to set up your database

import db from './connection.js';
import { logInfo, logSuccess, logError } from '../utils/logger.js';

/**
 * Create all required database tables
 */
export async function setupDatabase() {
  try {
    logInfo('Setting up database schema...');
    
    // Create tokens table
    await db.query(`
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
    
    logSuccess('Created tokens table');

    // Create indexes for faster queries
    await db.query(`CREATE INDEX IF NOT EXISTS idx_launched_at ON tokens(launched_at)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_graduated_at ON tokens(graduated_at)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_theme ON tokens(theme)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_is_graduated ON tokens(is_graduated)`);
    
    logSuccess('Created indexes on tokens table');
    
    // Add market signal columns if they don't exist
    await db.query(`
      ALTER TABLE tokens 
      ADD COLUMN IF NOT EXISTS confidence DECIMAL(3,2),
      ADD COLUMN IF NOT EXISTS market_heat INTEGER,
      ADD COLUMN IF NOT EXISTS unique_buyers INTEGER,
      ADD COLUMN IF NOT EXISTS tx_velocity DECIMAL(8,2),
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW(),
      ADD COLUMN IF NOT EXISTS sub_theme VARCHAR(50),
      ADD COLUMN IF NOT EXISTS reasoning TEXT,
      ADD COLUMN IF NOT EXISTS needs_help BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS uncertainty_reason TEXT,
      ADD COLUMN IF NOT EXISTS correction_source VARCHAR(50)
    `);
    
    // Add perception fusion and context manager columns
    await db.query(`
      ALTER TABLE tokens
      ADD COLUMN IF NOT EXISTS signal_agreement DECIMAL(5,3),
      ADD COLUMN IF NOT EXISTS signal_conflicts TEXT,
      ADD COLUMN IF NOT EXISTS quality_assessment VARCHAR(50),
      ADD COLUMN IF NOT EXISTS temporal_relevance BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS seasonal_event VARCHAR(50),
      ADD COLUMN IF NOT EXISTS signal_level VARCHAR(20),
      ADD COLUMN IF NOT EXISTS opportunity_score INTEGER,
      ADD COLUMN IF NOT EXISTS trading_reasoning TEXT
    `);
    
    logSuccess('Added market signal columns to tokens table');
    
    // Add price tracking columns
    await db.query(`
      ALTER TABLE tokens
      ADD COLUMN IF NOT EXISTS price_usd DECIMAL(20,10),
      ADD COLUMN IF NOT EXISTS has_price BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS price_at_60s DECIMAL(20,10),
      ADD COLUMN IF NOT EXISTS price_at_120s DECIMAL(20,10),
      ADD COLUMN IF NOT EXISTS price_change_percent DECIMAL(10,2)
    `);
    
    logSuccess('Added price tracking columns to tokens table');
    
    // Add whale detection columns
    await db.query(`
      ALTER TABLE tokens
      ADD COLUMN IF NOT EXISTS whale_count INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS largest_whale DECIMAL(15,2),
      ADD COLUMN IF NOT EXISTS has_whales BOOLEAN DEFAULT false
    `);
    
    logSuccess('Added whale detection columns to tokens table');
    
    // Add liquidity and safety columns
    await db.query(`
      ALTER TABLE tokens
      ADD COLUMN IF NOT EXISTS liquidity_usd DECIMAL(15,2),
      ADD COLUMN IF NOT EXISTS rug_risk VARCHAR(20),
      ADD COLUMN IF NOT EXISTS lp_burned BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS lp_locked BOOLEAN DEFAULT false
    `);
    
    logSuccess('Added liquidity and safety columns to tokens table');
    
    // Add social and metadata columns
    await db.query(`
      ALTER TABLE tokens
      ADD COLUMN IF NOT EXISTS social_score INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS has_vision BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS twitter VARCHAR(255),
      ADD COLUMN IF NOT EXISTS telegram VARCHAR(255),
      ADD COLUMN IF NOT EXISTS website VARCHAR(255),
      ADD COLUMN IF NOT EXISTS description TEXT,
      ADD COLUMN IF NOT EXISTS image_url TEXT
    `);
    
    logSuccess('Added social and metadata columns to tokens table');
    
    // Create theme_snapshots table
    await db.query(`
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
    
    logSuccess('Created theme_snapshots table');
    
    // Create indexes for snapshots
    await db.query(`CREATE INDEX IF NOT EXISTS idx_snapshot_time ON theme_snapshots(snapshot_time)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_theme_window ON theme_snapshots(theme, time_window)`);

    logSuccess('Created indexes on theme_snapshots table');
    
    // Create system_state table to track last processed block
    await db.query(`
      CREATE TABLE IF NOT EXISTS system_state (
        key VARCHAR(50) PRIMARY KEY,
        value TEXT,
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    
    logSuccess('Created system_state table');
    
    // Create training_feedback table for AI learning
    await db.query(`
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
    
    logSuccess('Created training_feedback table');
    
    // Create indexes for feedback
    await db.query(`CREATE INDEX IF NOT EXISTS idx_feedback_created ON training_feedback(created_at)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_feedback_theme ON training_feedback(ai_theme)`);
    
    logSuccess('Created indexes on training_feedback table');
    
    // Create trade_signals table for decision engine
    await db.query(`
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
    
    logSuccess('Created trade_signals table');
    
    // Create indexes for trade signals
    await db.query(`CREATE INDEX IF NOT EXISTS idx_signal_level ON trade_signals(signal_level)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_opportunity_score ON trade_signals(opportunity_score)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_signals_created ON trade_signals(created_at)`);
    
    logSuccess('Created indexes on trade_signals table');
    
    // Initialize last_processed_block if it doesn't exist
    await db.query(`
      INSERT INTO system_state (key, value)
      VALUES ('last_processed_block', '0')
      ON CONFLICT (key) DO NOTHING
    `);

    // ============================================
    // LEARNING SYSTEM TABLES
    // ============================================

    // Alert outcomes table (for learning system)
    await db.query(`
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

    await db.query(`CREATE INDEX IF NOT EXISTS idx_alert_outcomes_mint ON alert_outcomes(mint_address)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_alert_outcomes_completed ON alert_outcomes(completed)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_alert_outcomes_alerted ON alert_outcomes(alerted_at)`);

    logSuccess('Created alert_outcomes table');

    // Weight adjustments table (for learning)
    await db.query(`
      CREATE TABLE IF NOT EXISTS weight_adjustments (
        id SERIAL PRIMARY KEY,
        signal_name TEXT,
        old_weight DECIMAL(10,4),
        new_weight DECIMAL(10,4),
        reason TEXT,
        timestamp TIMESTAMP DEFAULT NOW(),
        adjustments TEXT,
        weights_after TEXT,
        source TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    await db.query(`CREATE INDEX IF NOT EXISTS idx_weight_adj_signal ON weight_adjustments(signal_name)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_weight_adj_created ON weight_adjustments(created_at)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_weight_adj_timestamp ON weight_adjustments(timestamp)`);

    logSuccess('Created weight_adjustments table');

    // ============================================
    // USER POSITION TRACKING TABLES
    // ============================================

    // User positions table (active positions)
    await db.query(`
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

    await db.query(`CREATE INDEX IF NOT EXISTS idx_user_pos_mint ON user_positions(mint_address)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_user_pos_status ON user_positions(status)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_user_pos_entry ON user_positions(entry_time)`);

    logSuccess('Created user_positions table');

    // User trades table (completed trades for P/L tracking)
    await db.query(`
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

    await db.query(`CREATE INDEX IF NOT EXISTS idx_user_trades_mint ON user_trades(mint_address)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_user_trades_exit ON user_trades(exit_time)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_user_trades_winner ON user_trades(was_winner)`);

    logSuccess('Created user_trades table');

    // Creator history cache
    await db.query(`
      CREATE TABLE IF NOT EXISTS creator_history (
        creator_address TEXT PRIMARY KEY,
        total_tokens INTEGER DEFAULT 0,
        graduated_count INTEGER DEFAULT 0,
        rug_count INTEGER DEFAULT 0,
        avg_lifespan_ms BIGINT,
        last_token_time BIGINT,
        cached_at TIMESTAMP DEFAULT NOW()
      )
    `);

    await db.query(`CREATE INDEX IF NOT EXISTS idx_creator_hist_time ON creator_history(last_token_time)`);

    logSuccess('Created creator_history table');

    // Trades table for tradeOutcomeTracker
    await db.query(`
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
        entry_market_cap DECIMAL(20,10),
        entry_holder_count INTEGER,
        exit_time BIGINT,
        exit_price DECIMAL(20,10),
        profit_loss DECIMAL(20,10),
        profit_loss_percent DECIMAL(10,2),
        hold_time BIGINT,
        outcome TEXT DEFAULT 'active',
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    await db.query(`CREATE INDEX IF NOT EXISTS idx_trades_mint ON trades(mint_address)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_trades_outcome ON trades(outcome)`);

    logSuccess('Created trades table');

    logSuccess('Database setup complete! ✨');
    
  } catch (error) {
    logError('Failed to set up database', error);
    throw error;
  }
}

// If this file is run directly (not imported), set up the database
if (import.meta.url === `file://${process.argv[1]}`) {
  setupDatabase()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}
