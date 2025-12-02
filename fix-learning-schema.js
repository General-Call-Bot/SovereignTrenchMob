// Fix schema for learning system
import db from './src/database/connection.js';

async function fixSchema() {
  console.log('Fixing schema...');
  
  // Fix weight_adjustments to match what code expects
  await db.query(`
    ALTER TABLE weight_adjustments 
    ADD COLUMN IF NOT EXISTS timestamp TIMESTAMP DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS adjustments TEXT,
    ADD COLUMN IF NOT EXISTS weights_after TEXT,
    ADD COLUMN IF NOT EXISTS source TEXT
  `);
  console.log('✅ Fixed weight_adjustments table');
  
  // Create trades table for tradeOutcomeTracker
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
  await db.query('CREATE INDEX IF NOT EXISTS idx_trades_mint ON trades(mint_address)');
  await db.query('CREATE INDEX IF NOT EXISTS idx_trades_outcome ON trades(outcome)');
  console.log('✅ Created trades table');
  
  process.exit(0);
}

fixSchema().catch(e => { console.error(e); process.exit(1); });
