-- Migration 006: User Settings & Dismissed Tokens
-- Adds tables for runtime configuration and permanent token dismissal

-- Dismissed tokens table (permanent storage)
CREATE TABLE IF NOT EXISTS dismissed_tokens (
  id SERIAL PRIMARY KEY,
  mint_address VARCHAR(64) UNIQUE NOT NULL,
  token_name VARCHAR(255),
  token_symbol VARCHAR(20),
  reason VARCHAR(50) NOT NULL DEFAULT 'dismissed',  -- 'dismissed', 'manual_rug', 'auto_rug'
  dismissed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  signals_at_dismissal JSONB,   -- Capture signals for learning
  score_at_dismissal INTEGER,
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_dismissed_mint ON dismissed_tokens(mint_address);
CREATE INDEX IF NOT EXISTS idx_dismissed_reason ON dismissed_tokens(reason);

-- User settings table (runtime configuration persistence)
CREATE TABLE IF NOT EXISTS user_settings (
  id SERIAL PRIMARY KEY,
  setting_key VARCHAR(100) UNIQUE NOT NULL,
  setting_value JSONB NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_settings_key ON user_settings(setting_key);
