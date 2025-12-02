-- Trade History Table
-- Comprehensive tracking of all trades with P/L, events, and coaching

CREATE TABLE IF NOT EXISTS trade_history (
  id TEXT PRIMARY KEY,
  mint_address TEXT NOT NULL,
  token_name TEXT,
  token_symbol TEXT,

  -- Entry data
  entry_price REAL,
  entry_mcap REAL,
  entry_time INTEGER,
  entry_amount_sol REAL,
  entry_score INTEGER,
  meta_trend TEXT,

  -- Position management (partial sells tracked)
  total_bought_sol REAL DEFAULT 0,
  total_sold_sol REAL DEFAULT 0,
  remaining_position_sol REAL DEFAULT 0,
  initial_out INTEGER DEFAULT 0,
  profit_taken_sol REAL DEFAULT 0,

  -- Exit data (final close)
  exit_price REAL,
  exit_time INTEGER,

  -- P/L calculations
  realized_pnl_sol REAL DEFAULT 0,
  realized_pnl_percent REAL DEFAULT 0,
  unrealized_pnl_sol REAL DEFAULT 0,
  final_pnl_sol REAL,
  final_pnl_percent REAL,

  -- Status
  status TEXT DEFAULT 'OPEN',

  -- Trade events (JSON array of all buys/sells)
  events TEXT,

  -- Coaching interactions
  coaching_log TEXT,

  -- Performance stats
  hold_time_ms INTEGER,
  max_gain_percent REAL DEFAULT 0,
  max_drawdown_percent REAL DEFAULT 0,
  highest_price REAL,
  lowest_price REAL,

  -- Timestamps
  created_at BIGINT DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
  updated_at BIGINT DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
);

-- Indexes for fast lookups
CREATE INDEX IF NOT EXISTS idx_trades_status ON trade_history(status);
CREATE INDEX IF NOT EXISTS idx_trades_mint ON trade_history(mint_address);
CREATE INDEX IF NOT EXISTS idx_trades_entry_time ON trade_history(entry_time);
CREATE INDEX IF NOT EXISTS idx_trades_created ON trade_history(created_at);

-- P/L Summary View (daily aggregation)
CREATE OR REPLACE VIEW daily_pnl AS
SELECT
  (TO_TIMESTAMP(entry_time / 1000) AT TIME ZONE 'UTC')::DATE as trade_date,
  COUNT(*) as total_trades,
  SUM(CASE WHEN final_pnl_sol > 0 THEN 1 ELSE 0 END) as wins,
  SUM(CASE WHEN final_pnl_sol <= 0 THEN 1 ELSE 0 END) as losses,
  SUM(final_pnl_sol) as daily_pnl_sol,
  AVG(final_pnl_percent) as avg_pnl_percent,
  MAX(final_pnl_percent) as best_trade,
  MIN(final_pnl_percent) as worst_trade
FROM trade_history
WHERE status = 'CLOSED'
GROUP BY (TO_TIMESTAMP(entry_time / 1000) AT TIME ZONE 'UTC')::DATE
ORDER BY trade_date DESC;
