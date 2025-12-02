import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import config from '../config.js';
import { logInfo, logSuccess, logError } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigration() {
  const client = new pg.Client({
    connectionString: config.database.url
  });

  try {
    await client.connect();
    logInfo('Connected to database for migration...');

    const migrationPath = path.join(__dirname, 'migrations', 'add_meta_trend_columns.sql');
    const sql = fs.readFileSync(migrationPath, 'utf8');

    logInfo('Running migration: add_meta_trend_columns.sql');
    await client.query(sql);
    logSuccess('✅ Migration completed successfully - meta trend columns added');

  } catch (error) {
    logError('Migration failed:', error.message);
    throw error;
  } finally {
    await client.end();
  }
}

// Execute the migration
runMigration()
  .then(() => {
    process.exit(0);
  })
  .catch(error => {
    console.error('Migration failed:', error);
    process.exit(1);
  });
