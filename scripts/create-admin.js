#!/usr/bin/env node
/**
 * Create Admin User Script
 * Usage: node scripts/create-admin.js <username> <password> [email]
 *
 * Creates a new admin user in the database.
 * Requires database connection to be available.
 */

import { config } from 'dotenv';
import { initializeDatabase, query, closePool } from '../src/database/connection.js';
import { hashPassword } from '../src/auth/authMiddleware.js';

// Load environment
config();

async function createAdmin() {
  const args = process.argv.slice(2);

  if (args.length < 2) {
    console.log('Usage: node scripts/create-admin.js <username> <password> [email]');
    console.log('');
    console.log('Creates an admin user for the Pump Trend Analyzer.');
    console.log('');
    console.log('Arguments:');
    console.log('  username  - Username for the admin account');
    console.log('  password  - Password (min 8 characters)');
    console.log('  email     - Optional email address');
    process.exit(1);
  }

  const [username, password, email] = args;

  // Validate inputs
  if (username.length < 3) {
    console.error('Error: Username must be at least 3 characters');
    process.exit(1);
  }

  if (password.length < 8) {
    console.error('Error: Password must be at least 8 characters');
    process.exit(1);
  }

  try {
    console.log('Connecting to database...');
    await initializeDatabase();
    console.log('Connected.');

    // Check if user already exists
    const existing = await query('SELECT id FROM users WHERE username = $1', [username]);
    if (existing.rows.length > 0) {
      console.error(`Error: User '${username}' already exists`);
      process.exit(1);
    }

    // Hash password
    console.log('Creating admin user...');
    const passwordHash = await hashPassword(password);

    // Insert user
    const result = await query(
      `INSERT INTO users (username, password_hash, email, role) VALUES ($1, $2, $3, 'admin') RETURNING id`,
      [username, passwordHash, email || null]
    );

    console.log('');
    console.log('='.repeat(50));
    console.log('Admin user created successfully!');
    console.log('='.repeat(50));
    console.log(`  User ID:  ${result.rows[0].id}`);
    console.log(`  Username: ${username}`);
    console.log(`  Role:     admin`);
    if (email) {
      console.log(`  Email:    ${email}`);
    }
    console.log('='.repeat(50));
    console.log('');
    console.log('You can now log in at: http://localhost:3000/login.html');

  } catch (err) {
    console.error('Error creating admin user:', err.message);
    process.exit(1);
  } finally {
    await closePool();
  }
}

createAdmin();
