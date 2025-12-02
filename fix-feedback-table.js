// fix-feedback-table.js - Add missing columns to training_feedback table
import { query } from './src/database/connection.js';

async function fixTable() {
  try {
    console.log('Adding missing columns to training_feedback table...');
    
    // Add token_description column if it doesn't exist
    await query(`
      ALTER TABLE training_feedback 
      ADD COLUMN IF NOT EXISTS token_description TEXT
    `);
    console.log('✓ Added token_description column');
    
    // Add context column if it doesn't exist
    await query(`
      ALTER TABLE training_feedback 
      ADD COLUMN IF NOT EXISTS context TEXT
    `);
    console.log('✓ Added context column');
    
    console.log('\n✅ Table fixed! You can now submit feedback with context.');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error fixing table:', error);
    process.exit(1);
  }
}

fixTable();
