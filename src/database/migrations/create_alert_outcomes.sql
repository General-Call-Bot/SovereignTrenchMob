-- Alert Outcomes Table (PostgreSQL)
-- Tracks the outcome of every alerted token for learning purposes
-- Used by OutcomeTracker and WeightOptimizer to improve signal weights

CREATE TABLE IF NOT EXISTS alert_outcomes (
  id TEXT PRIMARY KEY,
  mint_address TEXT NOT NULL,
  token_name TEXT,
  alerted_at BIGINT NOT NULL,

  -- Initial snapshot at alert time
  initial_price REAL,
  initial_mcap REAL,
  initial_holders INTEGER,
  composite_score INTEGER,

  -- Signals present at alert time
  signals TEXT,  -- JSON array of signal types
  signal_action TEXT,  -- BUY, WATCH, AVOID from trading intelligence
  rug_risk TEXT,  -- LOW, MEDIUM, HIGH
  volume_pattern TEXT,

  -- Outcomes at each interval (JSON object)
  outcomes TEXT,

  -- Final metrics (calculated after 240min check)
  max_gain REAL,
  max_loss REAL,
  was_winner INTEGER,  -- 1 if max_gain >= 50%
  was_rug INTEGER,     -- 1 if token rugged
  completed INTEGER DEFAULT 0,

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_outcomes_completed ON alert_outcomes(completed);
CREATE INDEX IF NOT EXISTS idx_outcomes_winner ON alert_outcomes(was_winner);
CREATE INDEX IF NOT EXISTS idx_outcomes_rug ON alert_outcomes(was_rug);
CREATE INDEX IF NOT EXISTS idx_outcomes_mint ON alert_outcomes(mint_address);
CREATE INDEX IF NOT EXISTS idx_outcomes_alerted_at ON alert_outcomes(alerted_at);

-- Weight adjustments table (if not exists)
CREATE TABLE IF NOT EXISTS weight_adjustments (
  id SERIAL PRIMARY KEY,
  timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  adjustments TEXT,  -- JSON array of adjustments
  weights_after TEXT,  -- JSON object of all weights after adjustment
  source TEXT DEFAULT 'trade_tracker'
);
