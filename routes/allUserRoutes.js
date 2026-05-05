const express = require("express");
const router = express.Router();
const userController = require("../controller/allUserController");
const authMiddleware = require("../middleware/authMiddleware");
const requireRole = require("../middleware/roleMiddleware");

// Validation middleware for username parameter
const validateUsername = (req, res, next) => {
  const { username } = req.params;
  
  if (!username || username.trim() === '') {
    return res.status(400).json({
      success: false,
      message: "Username is required"
    });
  }
  
  // Username validation rules
  const usernameRegex = /^[a-zA-Z0-9._-]{3,50}$/;
  if (!usernameRegex.test(username)) {
    return res.status(400).json({
      success: false,
      message: "Invalid username format. Username must be 3-50 characters long and can only contain letters, numbers, dots, underscores, and hyphens"
    });
  }
  
  next();
};

// Validation middleware for query parameters
const validateQueryParams = (req, res, next) => {
  // Validate pagination parameters
  if (req.query.page) {
    const page = parseInt(req.query.page);
    if (isNaN(page) || page < 1) {
      return res.status(400).json({
        success: false,
        message: "Invalid page number. Must be a positive integer."
      });
    }
  }
  
  if (req.query.limit) {
    const limit = parseInt(req.query.limit);
    if (isNaN(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({
        success: false,
        message: "Invalid limit. Must be between 1 and 100."
      });
    }
  }
  
  // Validate role filter
  if (req.query.role) {
    const validRoles = ['admin', 'student', 'department_head', 'dean', 'register', 'teacher', 'hr'];
    if (!validRoles.includes(req.query.role)) {
      return res.status(400).json({
        success: false,
        message: `Invalid role. Must be one of: ${validRoles.join(', ')}`
      });
    }
  }
  
  // Validate status filter
  if (req.query.status) {
    const validStatuses = ['active', 'inactive'];
    if (!validStatuses.includes(req.query.status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid status. Must be 'active' or 'inactive'"
      });
    }
  }
  
  // Validate sort parameters
  if (req.query.sort_by) {
    const validSortFields = ['username', 'firstname', 'lastname', 'email', 'role', 'status', 'created_at'];
    if (!validSortFields.includes(req.query.sort_by)) {
      return res.status(400).json({
        success: false,
        message: `Invalid sort field. Must be one of: ${validSortFields.join(', ')}`
      });
    }
  }
  
  if (req.query.sort_order) {
    const validSortOrders = ['asc', 'desc', 'ASC', 'DESC'];
    if (!validSortOrders.includes(req.query.sort_order)) {
      return res.status(400).json({
        success: false,
        message: "Invalid sort order. Must be 'asc' or 'desc'"
      });
    }
  }
  
  next();
};

// Validation middleware for search parameter
const validateSearch = (req, res, next) => {
  if (req.query.search) {
    const searchTerm = req.query.search.trim();
    if (searchTerm.length < 2) {
      return res.status(400).json({
        success: false,
        message: "Search term must be at least 2 characters long"
      });
    }
    // Sanitize search term (basic)
    req.query.search = searchTerm.replace(/[<>'"]/g, '');
  }
  
  next();
};

// GET /api/all-users
// Query params: ?page=1&limit=10&role=student&status=active&search=john&sort_by=username&sort_order=asc
router.get(
  "/",
  authMiddleware,
  requireRole(["admin", "hr"]),
  validateQueryParams,
  validateSearch,
  userController.getAllUsers
);

// GET /api/all-users/:username
router.get(
  "/:username",
  authMiddleware,
  requireRole(["admin", "hr"]),
  validateUsername,
  userController.getUserByUsername
);

// PATCH /api/all-users/:username/status
router.patch(
  "/:username/status",
  authMiddleware,
  requireRole(["admin", "hr"]),
  validateUsername,
  userController.toggleUserStatus
);

// PATCH /api/all-users/:username/activate
router.patch(
  "/:username/activate",
  authMiddleware,
  requireRole(["admin", "hr"]),
  validateUsername,
  userController.activateUser
);

// PATCH /api/all-users/:username/deactivate
router.patch(
  "/:username/deactivate",
  authMiddleware,
  requireRole(["admin", "hr"]),
  validateUsername,
  userController.deactivateUser
);

// PATCH /api/all-users/:username/force-reset-password
router.patch(
  "/:username/force-reset-password",
  authMiddleware,
  requireRole(["admin"]),
  validateUsername,
  userController.adminForcePasswordReset
);

// DELETE /api/all-users/:username (optional - if you need delete functionality)
router.delete(
  "/:username",
  authMiddleware,
  requireRole(["admin"]),  // Only admin can delete users
  validateUsername,
  userController.deleteUser
);

// GET /api/all-users/stats/summary (optional - user statistics)
router.get(
  "/stats/summary",
  authMiddleware,
  requireRole(["admin", "hr"]),
  userController.getUserStats
);

// 404 handler for undefined routes in this router
router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found in user routes`,
    available_routes: [
      "GET /api/all-users",
      "GET /api/all-users/:username",
      "PATCH /api/all-users/:username/status",
      "PATCH /api/all-users/:username/activate",
      "PATCH /api/all-users/:username/deactivate",
      "PATCH /api/all-users/:username/force-reset-password",
      "DELETE /api/all-users/:username",
      "GET /api/all-users/stats/summary"
    ]
  });
});

// Error handling middleware for user routes
router.use((err, req, res, next) => {
  console.error("User Routes Error:", err);
  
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
      message: "Unauthorized access. Please login to continue."
    });
  }
  
  if (err.name === 'ForbiddenError' || err.status === 403) {
    return res.status(403).json({
      success: false,
      message: "You don't have permission to perform this action."
    });
  }
  
  if (err.name === 'NotFoundError' || err.status === 404) {
    return res.status(404).json({
      success: false,
      message: "User not found."
    });
  }
  
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      message: "Duplicate entry. This record already exists."
    });
  }
  
  // Database errors
  if (err.code && err.code.startsWith('ER_')) {
    return res.status(500).json({
      success: false,
      message: "Database error occurred. Please try again later."
    });
  }
  
  // Generic error response
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error in user routes",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;