// authMiddleware.js - Authentication and session management
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { query } from '../database/connection.js';
import { logInfo, logWarning, logError } from '../utils/logger.js';

const SALT_ROUNDS = 10;
const SESSION_DURATION_HOURS = 24 * 7; // 1 week

/**
 * Hash a password using bcrypt
 * @param {string} password - Plain text password
 * @returns {Promise<string>} - Hashed password
 */
export async function hashPassword(password) {
  return bcrypt.hash(password, SALT_ROUNDS);
}

/**
 * Verify a password against a hash
 * @param {string} password - Plain text password
 * @param {string} hash - Stored hash
 * @returns {Promise<boolean>} - True if password matches
 */
export async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

/**
 * Generate a secure session token
 * @returns {string} - Random token
 */
export function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Create a new session for a user
 * @param {number} userId - User ID
 * @returns {Promise<{token: string, expiresAt: Date}>} - Session info
 */
export async function createSession(userId) {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_DURATION_HOURS * 60 * 60 * 1000);

  await query(
    `INSERT INTO sessions (user_id, token, expires_at) VALUES ($1, $2, $3)`,
    [userId, token, expiresAt]
  );

  // Update last login
  await query(`UPDATE users SET last_login = NOW() WHERE id = $1`, [userId]);

  logInfo(`Session created for user ${userId}`);
  return { token, expiresAt };
}

/**
 * Validate a session token
 * @param {string} token - Session token
 * @returns {Promise<{valid: boolean, user?: object}>} - Validation result
 */
export async function validateSession(token) {
  if (!token) {
    return { valid: false };
  }

  try {
    const result = await query(
      `SELECT s.*, u.id as user_id, u.username, u.role, u.email
       FROM sessions s
       JOIN users u ON s.user_id = u.id
       WHERE s.token = $1 AND s.expires_at > NOW()`,
      [token]
    );

    if (result.rows.length === 0) {
      return { valid: false };
    }

    const session = result.rows[0];
    return {
      valid: true,
      user: {
        id: session.user_id,
        username: session.username,
        role: session.role,
        email: session.email
      }
    };
  } catch (err) {
    logError(`Session validation error: ${err.message}`);
    return { valid: false };
  }
}

/**
 * Delete a session (logout)
 * @param {string} token - Session token to delete
 * @returns {Promise<boolean>} - True if deleted
 */
export async function deleteSession(token) {
  try {
    const result = await query(`DELETE FROM sessions WHERE token = $1`, [token]);
    return result.rowCount > 0;
  } catch (err) {
    logError(`Session deletion error: ${err.message}`);
    return false;
  }
}

/**
 * Delete all sessions for a user
 * @param {number} userId - User ID
 * @returns {Promise<number>} - Number of sessions deleted
 */
export async function deleteAllUserSessions(userId) {
  const result = await query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
  return result.rowCount;
}

/**
 * Clean up expired sessions (call periodically)
 * @returns {Promise<number>} - Number of sessions cleaned
 */
export async function cleanExpiredSessions() {
  const result = await query(`DELETE FROM sessions WHERE expires_at < NOW()`);
  if (result.rowCount > 0) {
    logInfo(`Cleaned ${result.rowCount} expired sessions`);
  }
  return result.rowCount;
}

/**
 * Create a new user
 * @param {string} username - Username
 * @param {string} password - Plain text password
 * @param {string} email - Email (optional)
 * @param {string} role - Role (default: 'user')
 * @returns {Promise<{success: boolean, userId?: number, error?: string}>}
 */
export async function createUser(username, password, email = null, role = 'user') {
  try {
    // Check if username exists
    const existing = await query(`SELECT id FROM users WHERE username = $1`, [username]);
    if (existing.rows.length > 0) {
      return { success: false, error: 'Username already exists' };
    }

    const passwordHash = await hashPassword(password);
    const result = await query(
      `INSERT INTO users (username, password_hash, email, role) VALUES ($1, $2, $3, $4) RETURNING id`,
      [username, passwordHash, email, role]
    );

    logInfo(`User created: ${username} (role: ${role})`);
    return { success: true, userId: result.rows[0].id };
  } catch (err) {
    logError(`User creation error: ${err.message}`);
    return { success: false, error: err.message };
  }
}

/**
 * Authenticate a user
 * @param {string} username - Username
 * @param {string} password - Plain text password
 * @returns {Promise<{success: boolean, user?: object, error?: string}>}
 */
export async function authenticateUser(username, password) {
  try {
    const result = await query(
      `SELECT id, username, password_hash, role, email FROM users WHERE username = $1`,
      [username]
    );

    if (result.rows.length === 0) {
      return { success: false, error: 'Invalid username or password' };
    }

    const user = result.rows[0];
    const passwordValid = await verifyPassword(password, user.password_hash);

    if (!passwordValid) {
      return { success: false, error: 'Invalid username or password' };
    }

    return {
      success: true,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        email: user.email
      }
    };
  } catch (err) {
    logError(`Authentication error: ${err.message}`);
    return { success: false, error: 'Authentication failed' };
  }
}

/**
 * Change user password
 * @param {number} userId - User ID
 * @param {string} currentPassword - Current password
 * @param {string} newPassword - New password
 * @returns {Promise<{success: boolean, error?: string}>}
 */
export async function changePassword(userId, currentPassword, newPassword) {
  try {
    const result = await query(`SELECT password_hash FROM users WHERE id = $1`, [userId]);
    if (result.rows.length === 0) {
      return { success: false, error: 'User not found' };
    }

    const passwordValid = await verifyPassword(currentPassword, result.rows[0].password_hash);
    if (!passwordValid) {
      return { success: false, error: 'Current password is incorrect' };
    }

    const newHash = await hashPassword(newPassword);
    await query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [newHash, userId]);

    // Invalidate all other sessions for security
    await deleteAllUserSessions(userId);

    logInfo(`Password changed for user ${userId}`);
    return { success: true };
  } catch (err) {
    logError(`Password change error: ${err.message}`);
    return { success: false, error: 'Password change failed' };
  }
}

// ============================================
// EXPRESS MIDDLEWARE
// ============================================

/**
 * Express middleware to require authentication
 * Checks for session token in cookie or Authorization header
 * Attaches user to req.user if valid
 */
export function requireAuth(req, res, next) {
  // Get token from cookie or Authorization header
  const token = req.cookies?.session_token ||
                req.headers.authorization?.replace('Bearer ', '');

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  validateSession(token).then(result => {
    if (!result.valid) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    req.user = result.user;
    req.sessionToken = token;
    next();
  }).catch(err => {
    logError(`Auth middleware error: ${err.message}`);
    return res.status(500).json({ error: 'Authentication error' });
  });
}

/**
 * Express middleware to optionally attach user if authenticated
 * Does not require authentication - just attaches user if present
 */
export function optionalAuth(req, res, next) {
  const token = req.cookies?.session_token ||
                req.headers.authorization?.replace('Bearer ', '');

  if (!token) {
    return next();
  }

  validateSession(token).then(result => {
    if (result.valid) {
      req.user = result.user;
      req.sessionToken = token;
    }
    next();
  }).catch(() => {
    next();
  });
}

/**
 * Express middleware to require admin role
 * Must be used after requireAuth
 */
export function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }

  next();
}

export default {
  hashPassword,
  verifyPassword,
  generateToken,
  createSession,
  validateSession,
  deleteSession,
  deleteAllUserSessions,
  cleanExpiredSessions,
  createUser,
  authenticateUser,
  changePassword,
  requireAuth,
  optionalAuth,
  requireAdmin
};
