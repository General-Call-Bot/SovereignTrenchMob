// Quick script to check database tables
import pkg from 'pg';
const { Client } = pkg;

const client = new Client({
  connectionString: 'postgresql://postgres:93DewTruck308$@localhost:5432/pump_trends'
});

client.connect()
  .then(() => {
    return client.query(`
      SELECT tablename 
      FROM pg_tables 
      WHERE schemaname='public' 
      ORDER BY tablename
    `);
  })
  .then(res => {
    console.log('📊 Tables in pump_trends database:');
    if (res.rows.length === 0) {
      console.log('   ❌ Database is empty - no tables created yet');
    } else {
      res.rows.forEach(row => console.log('   ✓', row.tablename));
    }
    client.end();
    process.exit(0);
  })
  .catch(err => {
    console.log('❌ Error:', err.message);
    process.exit(1);
  });
