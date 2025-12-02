/**
 * Run all migrations for the learning system
 * Creates tables for: alert_outcomes, user_positions, user_trades
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db from './connection.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigration(filename) {
  console.log(`\n🔄 Running ${filename}...`);

  const sqlPath = path.join(__dirname, 'migrations', filename);

  if (!fs.existsSync(sqlPath)) {
    console.log(`⚠️  File not found: ${filename}`);
    return;
  }

  const sql = fs.readFileSync(sqlPath, 'utf8');

  const statements = sql
    .split(';')
    .map(s => s.trim())
    .filter(s => s.length > 0 && !s.startsWith('--'));

  for (const statement of statements) {
    try {
      await db.query(statement);
      console.log('✅', statement.substring(0, 50) + '...');
    } catch (error) {
      if (error.message.includes('already exists') ||
          error.code === '42P07' ||
          error.code === '42710') {
        console.log('⏭️  Skipped (exists):', statement.substring(0, 40) + '...');
      } else {
        console.error('❌ Failed:', error.message);
      }
    }
  }
}

async function main() {
  console.log('╔════════════════════════════════════════╗');
  console.log('║     DATABASE MIGRATION RUNNER          ║');
  console.log('╚════════════════════════════════════════╝');

  try {
    // Run all migrations
    await runMigration('create_alert_outcomes.sql');
    await runMigration('create_user_positions.sql');
    await runMigration('create_trade_history.sql');
    await runMigration('create_paper_trades.sql');

    console.log('\n✅ All migrations complete!');

    // Verify tables
    const result = await db.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public'
      AND table_name IN ('alert_outcomes', 'user_positions', 'user_trades', 'weight_adjustments', 'trade_history', 'paper_trades')
    `);

    console.log('\n📋 Tables verified:');
    for (const row of result.rows) {
      console.log(`   ✓ ${row.table_name}`);
    }

  } catch (error) {
    console.error('\n❌ Migration failed:', error.message);
  }

  process.exit(0);
}

main();
