// Quick migration to add correction_source column
import pg from 'pg';
const { Pool } = pg;

const pool = new Pool({
  connectionString: 'postgresql://postgres:93DewTruck308$@localhost:5432/pump_trends'
});

async function addColumn() {
  try {
    await pool.query(`
      ALTER TABLE tokens 
      ADD COLUMN IF NOT EXISTS correction_source TEXT;
    `);
    console.log('✅ Successfully added correction_source column');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

addColumn();
