/**
 * Run the alert_outcomes migration (PostgreSQL)
 * Creates tables for the learning system
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db from './connection.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigration() {
  console.log('🔄 Running alert_outcomes migration (PostgreSQL)...\n');

  try {
    // Read the SQL file
    const sqlPath = path.join(__dirname, 'migrations', 'create_alert_outcomes.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    // Split into individual statements
    const statements = sql
      .split(';')
      .map(s => s.trim())
      .filter(s => s.length > 0 && !s.startsWith('--'));

    // Execute each statement
    for (const statement of statements) {
      try {
        await db.query(statement);
        console.log('✅ Executed:', statement.substring(0, 60) + '...');
      } catch (error) {
        // Ignore "already exists" errors
        if (error.message.includes('already exists') ||
            error.message.includes('duplicate') ||
            error.code === '42P07' || // relation already exists
            error.code === '42710') { // duplicate object
          console.log('⚠️  Skipped (already exists):', statement.substring(0, 50) + '...');
        } else {
          console.error('❌ Failed:', statement.substring(0, 60));
          console.error('   Error:', error.message);
        }
      }
    }

    console.log('\n✅ Migration complete!');

    // Verify tables exist
    const tables = await db.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public'
      AND table_name IN ('alert_outcomes', 'weight_adjustments')
    `);

    console.log('\n📋 Tables verified:');
    for (const row of tables.rows) {
      console.log(`   - ${row.table_name}`);
    }

    // Show column info for alert_outcomes
    const columns = await db.query(`
      SELECT column_name, data_type FROM information_schema.columns
      WHERE table_name = 'alert_outcomes'
      ORDER BY ordinal_position
    `);

    console.log('\n📋 alert_outcomes columns:');
    for (const col of columns.rows) {
      console.log(`   - ${col.column_name} (${col.data_type})`);
    }

  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    process.exit(1);
  }

  process.exit(0);
}

runMigration();
