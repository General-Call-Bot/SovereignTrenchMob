// reset-admin.js - Reset admin password
import { hashPassword } from './src/auth/authMiddleware.js';
import { query } from './src/database/connection.js';
import { initializeDatabase } from './src/database/connection.js';

async function resetAdmin() {
  try {
    await initializeDatabase();
    
    const newPassword = 'trencher2024';
    const hash = await hashPassword(newPassword);
    
    await query(`UPDATE users SET password_hash = $1 WHERE username = 'admin'`, [hash]);
    
    console.log('✅ Admin password reset!');
    console.log('   Username: admin');
    console.log('   Password: trencher2024');
    
    process.exit(0);
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

resetAdmin();
