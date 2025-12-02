-- Add meta trend tracking columns to tokens table

ALTER TABLE tokens 
ADD COLUMN IF NOT EXISTS meta_trend VARCHAR(255),
ADD COLUMN IF NOT EXISTS trend_status VARCHAR(50),
ADD COLUMN IF NOT EXISTS position_in_trend INTEGER;

-- Add index for querying tokens by meta trend
CREATE INDEX IF NOT EXISTS idx_tokens_meta_trend ON tokens(meta_trend);

-- Add index for querying by trend status
CREATE INDEX IF NOT EXISTS idx_tokens_trend_status ON tokens(trend_status);

COMMENT ON COLUMN tokens.meta_trend IS 'Name of the meta trend this token matches (e.g., SOUTH_PARK, DORAEMON)';
COMMENT ON COLUMN tokens.trend_status IS 'Status of the meta when token was matched (emerging, hot, critical)';
COMMENT ON COLUMN tokens.position_in_trend IS 'Position number of this token in the trend sequence';
