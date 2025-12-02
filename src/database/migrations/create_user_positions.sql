-- User Positions Table (PostgreSQL)
-- Tracks positions the user manually enters via "I'm In This" button

CREATE TABLE IF NOT EXISTS user_positions (
  id TEXT PRIMARY KEY,
  mint_address TEXT NOT NULL,
  token_name TEXT,
  token_symbol TEXT,

  -- Entry data
  entry_price REAL NOT NULL,
  entry_time BIGINT NOT NULL,
  amount_sol REAL,
  amount_usd REAL,

  -- Current state
  current_price REAL,
  exit_price REAL,
  exit_time BIGINT,

  -- P&L
  pnl_percent REAL,
  pnl_usd REAL,

  -- Meta data
  meta_trend TEXT,
  composite_score INTEGER,

  -- Status: active, closed
  status TEXT DEFAULT 'active',

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- User Trades Table (closed positions for learning)
CREATE TABLE IF NOT EXISTS user_trades (
  id TEXT PRIMARY KEY,
  mint_address TEXT NOT NULL,
  token_name TEXT,

  -- Entry/Exit data
  entry_time BIGINT NOT NULL,
  exit_time BIGINT,
  entry_price REAL,
  exit_price REAL,

  -- Amounts
  amount_sol REAL,
  amount_usd REAL,

  -- P&L
  pnl_percent REAL,
  pnl_usd REAL,
  pnl_sol REAL,
  hold_time_ms BIGINT,

  -- Meta data
  meta_trend TEXT,
  composite_score INTEGER,
  was_winner INTEGER DEFAULT 0,

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_user_positions_status ON user_positions(status);
CREATE INDEX IF NOT EXISTS idx_user_positions_mint ON user_positions(mint_address);
CREATE INDEX IF NOT EXISTS idx_user_trades_exit_time ON user_trades(exit_time);
CREATE INDEX IF NOT EXISTS idx_user_trades_winner ON user_trades(was_winner);
