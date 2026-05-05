const express = require("express");
const router = express.Router();
const authController = require("../controller/authController");
const authMiddleware = require("../middleware/authMiddleware");
const requireRole = require("../middleware/roleMiddleware");

// Validation middleware for login
const validateLoginInput = (req, res, next) => {
  const { username, password } = req.body;
  const errors = [];

  if (!username || username.trim() === '') {
    errors.push("Username is required");
  }

  if (!password || password.trim() === '') {
    errors.push("Password is required");
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: errors
    });
  }

  next();
};

// Validation middleware for username parameter
const validateUsername = (req, res, next) => {
  const { username } = req.params;
  
  if (!username || username.trim() === '') {
    return res.status(400).json({
      success: false,
      message: "Username is required"
    });
  }
  
  // Username validation
  const usernameRegex = /^[a-zA-Z0-9._-]{3,50}$/;
  if (!usernameRegex.test(username)) {
    return res.status(400).json({
      success: false,
      message: "Invalid username format"
    });
  }
  
  next();
};

// Validation middleware for password reset
const validatePasswordReset = (req, res, next) => {
  const { email } = req.body;
  
  if (!email || email.trim() === '') {
    return res.status(400).json({
      success: false,
      message: "Email is required"
    });
  }
  
  // Email validation
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({
      success: false,
      message: "Invalid email format"
    });
  }
  
  next();
};

// Validation middleware for new password
const validateNewPassword = (req, res, next) => {
  const { new_password, confirm_password } = req.body;
  
  if (!new_password || new_password.trim() === '') {
    return res.status(400).json({
      success: false,
      message: "New password is required"
    });
  }
  
  // Password strength validation
  if (new_password.length < 8) {
    return res.status(400).json({
      success: false,
      message: "Password must be at least 8 characters long"
    });
  }
  
  // Check for password complexity
  const hasUpperCase = /[A-Z]/.test(new_password);
  const hasLowerCase = /[a-z]/.test(new_password);
  const hasNumber = /\d/.test(new_password);
  const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>]/.test(new_password);
  
  if (!hasUpperCase || !hasLowerCase || !hasNumber || !hasSpecialChar) {
    return res.status(400).json({
      success: false,
      message: "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character"
    });
  }
  
  if (confirm_password && new_password !== confirm_password) {
    return res.status(400).json({
      success: false,
      message: "Passwords do not match"
    });
  }
  
  next();
};

// =============================================
// PUBLIC ROUTES (No authentication required)
// =============================================

// POST /api/auth/login
router.post(
  "/login",
  validateLoginInput,
  authController.loginUser
);

// POST /api/auth/forgot-password
router.post(
  "/forgot-password",
  validatePasswordReset,
  authController.forgotPassword
);

// POST /api/auth/reset-password/:token
router.post(
  "/reset-password/:token",
  validateNewPassword,
  authController.resetPassword
);

// POST /api/auth/refresh-token
router.post(
  "/refresh-token",
  authController.refreshToken
);

// POST /api/auth/logout
router.post(
  "/logout",
  authMiddleware,
  authController.logoutUser
);

// =============================================
// PROTECTED ROUTES (Authentication required)
// =============================================

// GET /api/auth/profile
router.get(
  "/profile",
  authMiddleware,
  authController.getProfile
);

// PUT /api/auth/profile
router.put(
  "/profile",
  authMiddleware,
  authController.updateProfile
);

// PATCH /api/auth/change-password
router.patch(
  "/change-password",
  authMiddleware,
  validateNewPassword,
  authController.changePassword
);

// GET /api/auth/sessions
router.get(
  "/sessions",
  authMiddleware,
  authController.getActiveSessions
);

// DELETE /api/auth/sessions/:session_id
router.delete(
  "/sessions/:session_id",
  authMiddleware,
  authController.terminateSession
);

// =============================================
// ADMIN ROUTES (Admin authentication required)
// =============================================

// GET /api/auth/security-status/:username
router.get(
  "/security-status/:username",
  authMiddleware,
  requireRole(["admin"]),
  validateUsername,
  authController.getUserSecurityStatus
);

// PATCH /api/auth/unlock/:username
router.patch(
  "/unlock/:username",
  authMiddleware,
  requireRole(["admin"]),
  validateUsername,
  authController.unlockUserAccount
);

// PATCH /api/auth/lock/:username
router.patch(
  "/lock/:username",
  authMiddleware,
  requireRole(["admin"]),
  validateUsername,
  authController.lockUserAccount
);

// POST /api/auth/force-reset-password/:username
router.post(
  "/force-reset-password/:username",
  authMiddleware,
  requireRole(["admin"]),
  validateUsername,
  authController.forceResetPassword
);

// GET /api/auth/failed-attempts
router.get(
  "/failed-attempts",
  authMiddleware,
  requireRole(["admin", "hr"]),
  authController.getFailedLoginAttempts
);

// GET /api/auth/locked-accounts
router.get(
  "/locked-accounts",
  authMiddleware,
  requireRole(["admin", "hr"]),
  authController.getLockedAccounts
);

// POST /api/auth/unlock-all
router.post(
  "/unlock-all",
  authMiddleware,
  requireRole(["admin"]),
  authController.unlockAllAccounts
);

// 404 handler for undefined routes in this router
router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found in auth routes`,
    available_routes: [
      "POST /api/auth/login",
      "POST /api/auth/logout",
      "POST /api/auth/forgot-password",
      "POST /api/auth/reset-password/:token",
      "POST /api/auth/refresh-token",
      "GET /api/auth/profile",
      "PUT /api/auth/profile",
      "PATCH /api/auth/change-password",
      "GET /api/auth/sessions",
      "DELETE /api/auth/sessions/:session_id",
      "GET /api/auth/security-status/:username",
      "PATCH /api/auth/unlock/:username",
      "PATCH /api/auth/lock/:username",
      "POST /api/auth/force-reset-password/:username",
      "GET /api/auth/failed-attempts",
      "GET /api/auth/locked-accounts",
      "POST /api/auth/unlock-all"
    ]
  });
});

// Error handling middleware for auth routes
router.use((err, req, res, next) => {
  console.error("Auth Routes Error:", err);
  
  // Handle specific error types
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      message: "Validation Error",
      error: err.message
    });
  }
  
  if (err.name === 'UnauthorizedError' || err.status === 401) {
    return res.status(401).json({
      success: false,
      message: err.message || "Invalid credentials. Please check your username and password."
    });
  }
  
  if (err.name === 'ForbiddenError' || err.status === 403) {
    return res.status(403).json({
      success: false,
      message: err.message || "You don't have permission to perform this action."
    });
  }
  
  if (err.name === 'AccountLockedError') {
    return res.status(423).json({
      success: false,
      message: err.message || "Account is locked. Please try again later or contact administrator.",
      locked_until: err.locked_until || null
    });
  }
  
  if (err.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      message: "Token has expired. Please login again."
    });
  }
  
  if (err.name === 'JsonWebTokenError') {
    return res.status(401).json({
      success: false,
      message: "Invalid token. Please login again."
    });
  }
  
  if (err.name === 'NotFoundError' || err.status === 404) {
    return res.status(404).json({
      success: false,
      message: "User not found."
    });
  }
  
  // Database errors
  if (err.code && err.code.startsWith('ER_')) {
    return res.status(500).json({
      success: false,
      message: "Database error occurred. Please try again later."
    });
  }
  
  // Rate limiting error
  if (err.name === 'RateLimitError' || err.status === 429) {
    return res.status(429).json({
      success: false,
      message: "Too many attempts. Please try again later.",
      retry_after: err.retryAfter || 60
    });
  }
  
  // Generic error response
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error in auth routes",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;