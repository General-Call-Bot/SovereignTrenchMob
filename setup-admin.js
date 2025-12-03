// setup-admin.js - Create default admin user
import { createUser } from './src/auth/authMiddleware.js';
import { initializeDatabase } from './src/database/connection.js';

async function setupAdmin() {
  try {
    // Connect to database
    await initializeDatabase();
    
    // Create admin user with default password
    const result = await createUser('admin', 'trencher2024', null, 'admin');
    
    if (result.success) {
      console.log('✅ Admin user created successfully!');
      console.log('   Username: admin');
      console.log('   Password: trencher2024');
    } else {
      console.log('ℹ️ ', result.error);
    }
    
    process.exit(0);
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

setupAdmin();
