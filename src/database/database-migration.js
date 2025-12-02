// database-migration.js - Adds missing columns to existing database
// Run this if you already have the database set up but need new columns

import db from './connection.js';
import { logInfo, logSuccess, logError, logWarning } from '../utils/logger.js';

/**
 * Add missing columns to tokens table
 * This is safe to run multiple times - it only adds columns that don't exist
 */
async function migrateDatabaseSchema() {
  try {
    logInfo('🔧 Starting database migration...\n');
    
    // Add correction_source column (tracks where theme corrections came from)
    logInfo('Adding correction_source column...');
    await db.query(`
      ALTER TABLE tokens 
      ADD COLUMN IF NOT EXISTS correction_source VARCHAR(50)
    `);
    logSuccess('✅ correction_source column added\n');
    
    // Add social and metadata columns
    logInfo('Adding social media and metadata columns...');
    await db.query(`
      ALTER TABLE tokens
      ADD COLUMN IF NOT EXISTS twitter VARCHAR(255),
      ADD COLUMN IF NOT EXISTS telegram VARCHAR(255),
      ADD COLUMN IF NOT EXISTS website VARCHAR(255),
      ADD COLUMN IF NOT EXISTS description TEXT,
      ADD COLUMN IF NOT EXISTS image VARCHAR(500),
      ADD COLUMN IF NOT EXISTS social_score INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS has_vision BOOLEAN DEFAULT false
    `);
    logSuccess('✅ Social and metadata columns added\n');
    
    // Add enhanced market data columns
    logInfo('Adding enhanced market analysis columns...');
    await db.query(`
      ALTER TABLE tokens
      ADD COLUMN IF NOT EXISTS price_usd DECIMAL(20,10),
      ADD COLUMN IF NOT EXISTS has_price BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS price_change_percent DECIMAL(10,2),
      ADD COLUMN IF NOT EXISTS whale_count INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS largest_whale DECIMAL(15,2),
      ADD COLUMN IF NOT EXISTS has_whales BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS liquidity_usd DECIMAL(15,2),
      ADD COLUMN IF NOT EXISTS rug_risk VARCHAR(20),
      ADD COLUMN IF NOT EXISTS lp_burned BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS lp_locked BOOLEAN DEFAULT false
    `);
    logSuccess('✅ Enhanced market columns added\n');
    
    // Add AI-related columns
    logInfo('Adding AI theme detection columns...');
    await db.query(`
      ALTER TABLE tokens
      ADD COLUMN IF NOT EXISTS reasoning TEXT,
      ADD COLUMN IF NOT EXISTS needs_help BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS uncertainty_reason TEXT,
      ADD COLUMN IF NOT EXISTS sub_theme VARCHAR(50)
    `);
    logSuccess('✅ AI detection columns added\n');
    
    // Create indexes for new columns
    logInfo('Creating indexes for new columns...');
    await db.query(`
      CREATE INDEX IF NOT EXISTS idx_price_usd ON tokens(price_usd) WHERE price_usd IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_whale_count ON tokens(whale_count) WHERE whale_count > 0;
      CREATE INDEX IF NOT EXISTS idx_needs_help ON tokens(needs_help) WHERE needs_help = true;
      CREATE INDEX IF NOT EXISTS idx_correction_source ON tokens(correction_source);
    `);
    logSuccess('✅ Indexes created\n');
    
    // Update existing rows to have default values
    logInfo('Setting default values for existing rows...');
    await db.query(`
      UPDATE tokens
      SET 
        social_score = COALESCE(social_score, 0),
        has_vision = COALESCE(has_vision, false),
        has_price = COALESCE(has_price, false),
        whale_count = COALESCE(whale_count, 0),
        has_whales = COALESCE(has_whales, false),
        lp_burned = COALESCE(lp_burned, false),
        lp_locked = COALESCE(lp_locked, false),
        needs_help = COALESCE(needs_help, false)
      WHERE updated_at IS NOT NULL OR updated_at IS NULL
    `);
    logSuccess('✅ Default values set\n');
    
    logSuccess('🎉 Database migration complete!\n');
    logInfo('All new columns have been added safely.');
    logInfo('Your existing data is preserved.\n');
    
  } catch (error) {
    logError('❌ Migration failed:', error);
    logWarning('\nIf you see "column already exists" errors, that\'s actually OK!');
    logWarning('It means those columns were already there.\n');
    throw error;
  }
}

// Run migration
migrateDatabaseSchema()
  .then(() => {
    logSuccess('Migration script finished successfully! 🚀');
    process.exit(0);
  })
  .catch((error) => {
    logError('Migration script failed:', error);
    logWarning('Check the error message above for details.');
    process.exit(1);
  });
