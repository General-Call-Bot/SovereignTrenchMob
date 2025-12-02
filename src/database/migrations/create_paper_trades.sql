-- Paper Trades Table - Stores all autonomous paper trading activity
-- Used for performance tracking and graduation monitoring

CREATE TABLE IF NOT EXISTS paper_trades (
  id VARCHAR(64) PRIMARY KEY,
  mint_address VARCHAR(64) NOT NULL,
  token_name VARCHAR(255),

  -- Trade action
  action VARCHAR(10) NOT NULL,  -- 'BUY' | 'SELL'

  -- Execution details
  amount_sol DECIMAL(20, 10),
  fill_price DECIMAL(20, 10),
  slippage_percent DECIMAL(5, 2),
  fee_sol DECIMAL(20, 10),
  execution_time_ms INTEGER,

  -- P&L (for SELL trades)
  pnl_percent DECIMAL(10, 2),
  pnl_sol DECIMAL(20, 10),

  -- Decision context
  decision_reasoning TEXT,
  decision_confidence INTEGER,
  composite_score INTEGER,
  trigger VARCHAR(50),  -- 'manual' | 'stop_loss' | 'take_profit' | 'trailing_stop' | 'time_limit' | 'rug_pattern'

  -- Timestamps
  created_at TIMESTAMP DEFAULT NOW()
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_paper_trades_mint ON paper_trades(mint_address);
CREATE INDEX IF NOT EXISTS idx_paper_trades_created ON paper_trades(created_at);
CREATE INDEX IF NOT EXISTS idx_paper_trades_action ON paper_trades(action);
CREATE INDEX IF NOT EXISTS idx_paper_trades_trigger ON paper_trades(trigger);

-- View for paper trading statistics
CREATE OR REPLACE VIEW paper_trade_stats AS
SELECT
  COUNT(*) FILTER (WHERE action = 'SELL') as total_closed_trades,
  COUNT(*) FILTER (WHERE action = 'SELL' AND pnl_percent >= 0) as wins,
  COUNT(*) FILTER (WHERE action = 'SELL' AND pnl_percent < 0) as losses,
  COALESCE(SUM(pnl_sol) FILTER (WHERE action = 'SELL'), 0) as total_pnl_sol,
  COALESCE(AVG(pnl_percent) FILTER (WHERE action = 'SELL'), 0) as avg_pnl_percent,
  COALESCE(MAX(pnl_percent) FILTER (WHERE action = 'SELL'), 0) as best_trade_percent,
  COALESCE(MIN(pnl_percent) FILTER (WHERE action = 'SELL'), 0) as worst_trade_percent,
  COUNT(DISTINCT DATE(created_at)) as days_active
FROM paper_trades;
