const express = require("express");
const router = express.Router();
const roleController = require("../controller/roleController");
const roleValidators = require("../middleware/roleValidators");
const authMiddleware = require("../middleware/authMiddleware");
const requiredRolesMiddleware = require("../middleware/roleMiddleware");

// Validation middleware for user ID
const validateUserId = (req, res, next) => {
  const { user_id } = req.params;
  
  if (!user_id || isNaN(parseInt(user_id)) || parseInt(user_id) <= 0) {
    return res.status(400).json({
      success: false,
      message: "Valid user ID is required"
    });
  }
  
  next();
};

// Validation middleware for role parameter
const validateRoleParam = (req, res, next) => {
  const { role } = req.params;
  
  if (!role || role.trim() === '') {
    return res.status(400).json({
      success: false,
      message: "Role parameter is required"
    });
  }
  
  const validRoles = ['admin', 'department_head', 'dean', 'register', 'teacher', 'hr'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({
      success: false,
      message: `Invalid role. Must be one of: ${validRoles.join(', ')}`
    });
  }
  
  next();
};

// =============================================
// ROLE MANAGEMENT ROUTES
// =============================================

// GET /api/role/users/:user_id/role
router.get(
  "/users/:user_id/role",
  authMiddleware,
  requiredRolesMiddleware(["admin", "hr"]),
  validateUserId,
  roleController.getUserRole
);

// PUT /api/role/users/:user_id/role
router.put(
  "/users/:user_id/role",
  authMiddleware,
  requiredRolesMiddleware(["admin", "hr"]),
  validateUserId,
  roleValidators.assignRoleValidator,
  roleController.assignRole
);

// GET /api/role/users
router.get(
  "/users",
  authMiddleware,
  requiredRolesMiddleware(["admin", "hr"]),
  roleController.getAllUsersWithRoles
);

// GET /api/role/roles/:role/users
router.get(
  "/roles/:role/users",
  authMiddleware,
  requiredRolesMiddleware(["admin", "hr"]),
  validateRoleParam,
  roleController.getUsersByRole
);

// POST /api/role/batch-roles
router.post(
  "/batch-roles",
  authMiddleware,
  requiredRolesMiddleware(["admin", "hr"]),
  roleValidators.bulkAssignRolesValidator,
  roleController.bulkAssignRoles
);

// GET /api/role/available
router.get(
  "/available",
  authMiddleware,
  roleController.getAvailableRoles
);

// GET /api/role/assignable
router.get(
  "/assignable",
  authMiddleware,
  requiredRolesMiddleware(["admin", "hr"]),
  roleController.getAssignableRoles
);

// 404 handler
router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found`
  });
});

// Error handling
router.use((err, req, res, next) => {
  console.error("Role Route Error:", err);
  
  if (err.name === 'UnauthorizedError' || err.status === 401) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }
  
  if (err.name === 'ForbiddenError' || err.status === 403) {
    return res.status(403).json({ success: false, message: "Forbidden" });
  }
  
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error"
  });
});

module.exports = router;