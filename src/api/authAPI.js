// authAPI.js - Authentication API endpoints
import express from 'express';
import {
  authenticateUser,
  createSession,
  deleteSession,
  changePassword,
  requireAuth,
  cleanExpiredSessions
} from '../auth/authMiddleware.js';
import { logInfo, logWarning } from '../utils/logger.js';

const router = express.Router();

// Session cookie options
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  maxAge: 7 * 24 * 60 * 60 * 1000 // 1 week
};

/**
 * POST /api/auth/login
 * Authenticate user and create session
 */
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }

    const authResult = await authenticateUser(username, password);

    if (!authResult.success) {
      logWarning(`Login failed for user: ${username}`);
      return res.status(401).json({ error: authResult.error });
    }

    // Create session
    const session = await createSession(authResult.user.id);

    // Set session cookie
    res.cookie('session_token', session.token, COOKIE_OPTIONS);

    logInfo(`User logged in: ${username}`);

    res.json({
      success: true,
      user: {
        id: authResult.user.id,
        username: authResult.user.username,
        role: authResult.user.role,
        email: authResult.user.email
      },
      expiresAt: session.expiresAt
    });
  } catch (err) {
    logWarning(`Login error: ${err.message}`);
    res.status(500).json({ error: 'Login failed' });
  }
});

/**
 * POST /api/auth/logout
 * End current session
 */
router.post('/logout', async (req, res) => {
  try {
    const token = req.cookies?.session_token ||
                  req.headers.authorization?.replace('Bearer ', '');

    if (token) {
      await deleteSession(token);
    }

    // Clear cookie
    res.clearCookie('session_token');

    res.json({ success: true });
  } catch (err) {
    logWarning(`Logout error: ${err.message}`);
    res.status(500).json({ error: 'Logout failed' });
  }
});

/**
 * GET /api/auth/me
 * Get current user info (requires auth)
 */
router.get('/me', requireAuth, (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      username: req.user.username,
      role: req.user.role,
      email: req.user.email
    }
  });
});

/**
 * POST /api/auth/change-password
 * Change current user's password (requires auth)
 */
router.post('/change-password', requireAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current and new password required' });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' });
    }

    const result = await changePassword(req.user.id, currentPassword, newPassword);

    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }

    // Clear cookie since all sessions were invalidated
    res.clearCookie('session_token');

    logInfo(`Password changed for user: ${req.user.username}`);

    res.json({ success: true, message: 'Password changed. Please log in again.' });
  } catch (err) {
    logWarning(`Password change error: ${err.message}`);
    res.status(500).json({ error: 'Password change failed' });
  }
});

/**
 * GET /api/auth/check
 * Check if current session is valid (for frontend)
 */
router.get('/check', async (req, res) => {
  const token = req.cookies?.session_token ||
                req.headers.authorization?.replace('Bearer ', '');

  if (!token) {
    return res.json({ authenticated: false });
  }

  try {
    const { validateSession } = await import('../auth/authMiddleware.js');
    const result = await validateSession(token);

    if (result.valid) {
      return res.json({
        authenticated: true,
        user: result.user
      });
    }
  } catch (err) {
    // Ignore errors
  }

  res.json({ authenticated: false });
});

// Start periodic session cleanup (every 6 hours)
setInterval(() => {
  cleanExpiredSessions().catch(() => {});
}, 6 * 60 * 60 * 1000);

export default router;
