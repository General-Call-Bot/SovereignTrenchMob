// trainingQueries.js - Database queries for AI training feedback
// Stores user corrections and feedback on theme classifications

import { query } from './connection.js';

/**
 * Save user feedback on a theme classification
 */
export async function saveFeedback({ tokenMint, tokenName, tokenDescription, aiTheme, isCorrect, correctedTheme, context, notes }) {
  const sql = `
    INSERT INTO training_feedback 
      (token_mint, token_name, token_description, ai_theme, is_correct, corrected_theme, context, notes, created_at)
    VALUES 
      ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
    RETURNING id
  `;
  
  const result = await query(sql, [
    tokenMint,
    tokenName,
    tokenDescription || null,
    aiTheme,
    isCorrect,
    correctedTheme || null,
    context || null,
    notes || null
  ]);
  
  return result.rows[0];
}

/**
 * Get feedback statistics
 */
export async function getFeedbackStats() {
  const sql = `
    SELECT 
      COUNT(*) as total_feedback,
      SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) as correct_count,
      SUM(CASE WHEN NOT is_correct THEN 1 ELSE 0 END) as incorrect_count,
      ROUND(
        100.0 * SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) / COUNT(*), 
        1
      ) as accuracy_percent
    FROM training_feedback
    WHERE created_at > NOW() - INTERVAL '24 hours'
  `;
  
  const result = await query(sql);
  return result.rows[0];
}

/**
 * Get recent corrections (for learning)
 */
export async function getRecentCorrections(limit = 100) {
  const sql = `
    SELECT 
      token_name,
      ai_theme,
      corrected_theme,
      notes,
      created_at
    FROM training_feedback
    WHERE corrected_theme IS NOT NULL
    ORDER BY created_at DESC
    LIMIT $1
  `;
  
  const result = await query(sql, [limit]);
  return result.rows;
}

/**
 * Get most common corrections (shows where AI struggles)
 */
export async function getCommonMisclassifications() {
  const sql = `
    SELECT 
      ai_theme,
      corrected_theme,
      COUNT(*) as occurrence_count
    FROM training_feedback
    WHERE corrected_theme IS NOT NULL
      AND created_at > NOW() - INTERVAL '7 days'
    GROUP BY ai_theme, corrected_theme
    ORDER BY occurrence_count DESC
    LIMIT 10
  `;
  
  const result = await query(sql);
  return result.rows;
}

/**
 * Get corrections with full context for AI learning
 * These are the "lessons" the AI learns from
 */
export async function getCorrectionsWithContext(limit = 50) {
  const sql = `
    SELECT 
      token_name,
      token_description,
      ai_theme,
      corrected_theme,
      context,
      notes,
      created_at
    FROM training_feedback
    WHERE corrected_theme IS NOT NULL
      AND (context IS NOT NULL OR notes IS NOT NULL)
    ORDER BY created_at DESC
    LIMIT $1
  `;
  
  const result = await query(sql, [limit]);
  return result.rows;
}

/**
 * Get pattern-based learning examples
 * Groups similar corrections to find patterns
 */
export async function getLearningPatterns() {
  const sql = `
    SELECT 
      corrected_theme,
      array_agg(DISTINCT token_name ORDER BY token_name) as example_names,
      array_agg(DISTINCT COALESCE(context, notes) ORDER BY COALESCE(context, notes)) as explanations,
      COUNT(*) as pattern_strength
    FROM training_feedback
    WHERE corrected_theme IS NOT NULL
      AND (context IS NOT NULL OR notes IS NOT NULL)
    GROUP BY corrected_theme
    HAVING COUNT(*) >= 2
    ORDER BY pattern_strength DESC
    LIMIT 20
  `;
  
  const result = await query(sql);
  return result.rows;
}

export default {
  saveFeedback,
  getFeedbackStats,
  getRecentCorrections,
  getCommonMisclassifications,
  getCorrectionsWithContext,
  getLearningPatterns
};
