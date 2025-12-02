CREATE TABLE IF NOT EXISTS trades (
  id SERIAL PRIMARY KEY,
  mint_address VARCHAR(255) NOT NULL,
  token_name VARCHAR(255),
  meta_trend VARCHAR(255),
  trend_status VARCHAR(50),
  position_in_trend INTEGER,
  
  -- Entry data
  entry_time BIGINT NOT NULL,
  entry_price DECIMAL(20, 10),
  opportunity_score INTEGER,
  momentum_score INTEGER,
  buyer_quality VARCHAR(50),
  bot_percentage DECIMAL(5, 2),
  rotation_count INTEGER DEFAULT 0,
  entry_market_cap DECIMAL(20, 2),
  entry_holder_count INTEGER,
  
  -- Exit data
  exit_time BIGINT,
  exit_price DECIMAL(20, 10),
  profit_loss DECIMAL(20, 10),
  profit_loss_percent DECIMAL(10, 2),
  hold_time BIGINT,
  outcome VARCHAR(50) DEFAULT 'active',
  
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_trades_outcome ON trades(outcome);
CREATE INDEX idx_trades_meta_trend ON trades(meta_trend);
CREATE INDEX idx_trades_entry_time ON trades(entry_time);
