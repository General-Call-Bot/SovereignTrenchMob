// queries.js - All database operations (save, update, retrieve data)
// This file contains functions that talk to the database

import db from './connection.js';

/**
 * Save a new token to the database
 * @param {Object} tokenData - The token information
 */
export async function saveToken(tokenData) {
  // Start building the query with required fields
  let fields = [
    'mint_address', 'name', 'symbol', 'creator_address',
    'launched_at', 'block_number', 'is_graduated'
  ];
  
  // Start collecting values array with required fields
  let values = [
    tokenData.mint,
    tokenData.name,
    tokenData.symbol,
    tokenData.creator_address,
    tokenData.timestamp,
    tokenData.block_number,
    false
  ];
  
  // Optionally add meta trend data if available
  if (tokenData.metaTrend) {
    fields.push('meta_trend');
    values.push(tokenData.metaTrend);
    
    fields.push('trend_status');
    values.push(tokenData.trendStatus);
    
    fields.push('position_in_trend');
    values.push(tokenData.positionInTrend);
  }
  
  // Add description if available
  if (tokenData.description) {
    fields.push('description');
    values.push(tokenData.description);
  }
  
  // Add social media links if available
  if (tokenData.twitter) {
    fields.push('twitter');
    values.push(tokenData.twitter);
  }
  
  if (tokenData.telegram) {
    fields.push('telegram');
    values.push(tokenData.telegram);
  }
  
  if (tokenData.website) {
    fields.push('website');
    values.push(tokenData.website);
  }
  
  if (tokenData.image) {
    fields.push('image_url');
    values.push(tokenData.image);
  }
  
  // Create placeholders for values ($1, $2, etc.)
  const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
  
  // Create update parts array for the ON CONFLICT clause
  const updateParts = [
    'name = EXCLUDED.name',
    'symbol = EXCLUDED.symbol'
  ];
  
  // Add conditional update parts
  if (tokenData.metaTrend) updateParts.push('meta_trend = EXCLUDED.meta_trend');
  if (tokenData.trendStatus) updateParts.push('trend_status = EXCLUDED.trend_status');
  if (tokenData.positionInTrend) updateParts.push('position_in_trend = EXCLUDED.position_in_trend');
  if (tokenData.description) updateParts.push('description = EXCLUDED.description');
  if (tokenData.twitter) updateParts.push('twitter = EXCLUDED.twitter');
  if (tokenData.telegram) updateParts.push('telegram = EXCLUDED.telegram');
  if (tokenData.website) updateParts.push('website = EXCLUDED.website');
  if (tokenData.image) updateParts.push('image_url = EXCLUDED.image_url');
  
  // Construct the final query with ON CONFLICT UPDATE
  const query = `
    INSERT INTO tokens (${fields.join(', ')})
    VALUES (${placeholders})
    ON CONFLICT (mint_address) DO UPDATE SET
      ${updateParts.join(',\n      ')}
  `;
  
  await db.query(query, values);
}

/**
 * Update a token when it graduates
 * @param {string} mintAddress - The token's mint address
 * @param {Date} graduatedAt - When it graduated
 */
export async function markAsGraduated(mintAddress, graduatedAt) {
  // First, get the token's launch time to calculate time to graduation
  const tokenResult = await db.query(
    'SELECT launched_at FROM tokens WHERE mint_address = $1',
    [mintAddress]
  );
  
  if (tokenResult.rows.length === 0) {
    console.warn(`Token ${mintAddress} not found in database`);
    return;
  }
  
  const launchedAt = tokenResult.rows[0].launched_at;
  const timeToGradMinutes = Math.round((graduatedAt - new Date(launchedAt)) / (1000 * 60));
  
  // Update the token
  const updateQuery = `
    UPDATE tokens
    SET graduated_at = $1,
        is_graduated = true,
        time_to_graduation_minutes = $2
    WHERE mint_address = $3
  `;
  
  await db.query(updateQuery, [graduatedAt, timeToGradMinutes, mintAddress]);
  
  return { timeToGradMinutes };
}

/**
 * Get a token by mint address
 * @param {string} mintAddress - The token's mint address
 */
export async function getTokenByMint(mintAddress) {
  const result = await db.query(
    'SELECT * FROM tokens WHERE mint_address = $1',
    [mintAddress]
  );
  return result.rows[0];
}

/**
 * Delete old tokens based on retention settings
 * @param {number} nonGraduatedRetention - Minutes to keep non-graduated tokens
 * @param {number} graduatedRetention - Minutes to keep graduated tokens
 */
export async function cleanupOldTokens(nonGraduatedRetention, graduatedRetention) {
  // Delete non-graduated tokens older than retention period
  const deleteNonGraduated = await db.query(`
    DELETE FROM tokens
    WHERE is_graduated = false
    AND launched_at < NOW() - INTERVAL '${nonGraduatedRetention} minutes'
  `);
  
  // Delete graduated tokens older than retention period
  const deleteGraduated = await db.query(`
    DELETE FROM tokens
    WHERE is_graduated = true
    AND graduated_at < NOW() - INTERVAL '${graduatedRetention} minutes'
  `);
  
  return {
    nonGraduatedDeleted: deleteNonGraduated.rowCount,
    graduatedDeleted: deleteGraduated.rowCount
  };
}

/**
 * Get theme statistics for a time window
 * @param {number} minutesBack - How many minutes to look back
 */
export async function getThemeStats(minutesBack) {
  const query = `
    SELECT 
      theme,
      COUNT(*) as total_launches,
      SUM(CASE WHEN is_graduated THEN 1 ELSE 0 END) as total_graduated,
      ROUND(AVG(CASE WHEN is_graduated THEN time_to_graduation_minutes END), 1) as avg_time_to_grad
    FROM tokens
    WHERE launched_at > NOW() - INTERVAL '${minutesBack} minutes'
    GROUP BY theme
    ORDER BY total_launches DESC
  `;

  const result = await db.query(query);
  return result.rows;
}

/**
 * Save a theme snapshot
 */
export async function saveThemeSnapshot(snapshotData) {
  const query = `
    INSERT INTO theme_snapshots (
      snapshot_time, theme, time_window, total_launches,
      total_graduated, graduation_rate, avg_time_to_grad, percent_of_total
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  `;
  
  const values = [
    snapshotData.snapshot_time,
    snapshotData.theme,
    snapshotData.time_window,
    snapshotData.total_launches,
    snapshotData.total_graduated,
    snapshotData.graduation_rate,
    snapshotData.avg_time_to_grad,
    snapshotData.percent_of_total
  ];
  
  await db.query(query, values);
}

/**
 * Get the last processed block number
 */
export async function getLastProcessedBlock() {
  const result = await db.query(
    "SELECT value FROM system_state WHERE key = 'last_processed_block'"
  );
  return parseInt(result.rows[0]?.value || '0');
}

/**
 * Update the last processed block number
 */
export async function updateLastProcessedBlock(blockNumber) {
  await db.query(
    `UPDATE system_state 
     SET value = $1, updated_at = NOW() 
     WHERE key = 'last_processed_block'`,
    [blockNumber.toString()]
  );
}

/**
 * Get previous snapshot for comparison (trend arrows)
 */
export async function getPreviousSnapshot(theme, timeWindow) {
  const query = `
    SELECT * FROM theme_snapshots
    WHERE theme = $1 AND time_window = $2
    ORDER BY snapshot_time DESC
    LIMIT 1 OFFSET 1
  `;
  
  const result = await db.query(query, [theme, timeWindow]);
  return result.rows[0];
}

/**
 * Update token theme with enhanced market signal data
 * @param {Object} updateData - Updated theme and market data
 */
export async function updateTokenMarketSignals(updateData) {
  // Build dynamic query based on available fields
  let setClause = `
    market_heat = $1,
    unique_buyers = $2,
    tx_velocity = $3,
    updated_at = NOW()
  `;
  
  // Create base values array with required fields
  let values = [
    updateData.marketHeat || 0,
    updateData.uniqueBuyers || 0,
    updateData.txVelocity || 0,
    updateData.mint  // This will be the last parameter for WHERE clause
  ];
  
  let paramCounter = 5;  // Start after the base parameters
  
  // Add market data if provided
  if (updateData.liquidityUSD !== undefined) {
    setClause += `, liquidity_usd = $${paramCounter++}`;
    values.push(updateData.liquidityUSD);
  }
  
  if (updateData.priceUSD !== undefined) {
    setClause += `, price_usd = $${paramCounter++}`;
    values.push(updateData.priceUSD);
  }
  
  if (updateData.hasPrice !== undefined) {
    setClause += `, has_price = $${paramCounter++}`;
    values.push(updateData.hasPrice);
  }
  
  // Create the final query
  const query = `
    UPDATE tokens
    SET ${setClause}
    WHERE mint_address = $4
  `;
  
  await db.query(query, values);
}

/**
 * Update token meta trend assignment manually
 * @param {string} mintAddress - Token mint address
 * @param {string} metaTrend - Meta trend name
 * @param {string} trendStatus - Status of the trend (hot, critical, etc)
 */
export async function updateTokenMetaTrend(mintAddress, metaTrend, trendStatus = 'hot') {
  const query = `
    UPDATE tokens
    SET 
      meta_trend = $1,
      trend_status = $2,
      updated_at = NOW()
    WHERE mint_address = $3
    RETURNING *
  `;
  
  const values = [metaTrend, trendStatus, mintAddress];
  const result = await db.query(query, values);
  return result.rows[0];
}
