const SystemLogger = require('../utils/logger');

/**
 * Role-based access control middleware
 * @param {Array|String} allowedRoles - Role or array of roles allowed to access the route
 * @param {Object} options - Additional options
 * @param {Boolean} options.allowAdmin - Automatically allow admin role (default: true)
 * @param {Boolean} options.allowSelf - Allow users to access their own resources (default: false)
 * @param {String} options.customMessage - Custom error message
 */
const requireRole = (allowedRoles, options = {}) => {
  const {
    allowAdmin = true,
    allowSelf = false,
    customMessage = null,
  } = options;

  return async (req, res, next) => {
    try {
      // Check if user is authenticated
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required. Please login to continue.",
          code: "AUTH_REQUIRED"
        });
      }

      // Ensure allowedRoles is an array
      const rolesArray = Array.isArray(allowedRoles)
        ? allowedRoles
        : [allowedRoles];

      // Add admin role if allowAdmin is true
      if (allowAdmin && !rolesArray.includes('admin')) {
        rolesArray.push('admin');
      }

      // Normalize roles to lowercase for comparison
      const normalizedRoles = rolesArray.map(role => role.toLowerCase());
      const userRole = (req.user.role || '').toLowerCase();

      // Check if user has one of the allowed roles
      const hasRole = normalizedRoles.includes(userRole);

      // Check self-access if enabled
      let isSelfAccess = false;
      if (allowSelf && !hasRole) {
        const resourceUserId = req.params.user_id || 
                              req.params.student_id || 
                              req.params.teacher_id || 
                              req.params.id;
        
        isSelfAccess = resourceUserId && resourceUserId == req.user.id;
      }

      // Deny access if user doesn't have required role
      if (!hasRole && !isSelfAccess) {
        // Log unauthorized access attempt
        await SystemLogger.logSecurityEvent(
          req.user,
          "ROLE_ACCESS_DENIED",
          `User ${req.user.username} (${req.user.role}) attempted to access ${req.method} ${req.originalUrl}. Required: ${rolesArray.join(', ')}`,
          req.ip,
          req.get('User-Agent')
        );

        return res.status(403).json({
          success: false,
          message: customMessage || `Insufficient permissions. Required role(s): ${rolesArray.join(', ')}. Your role: ${req.user.role || 'none'}`,
          code: "INSUFFICIENT_PERMISSIONS",
          details: {
            required: rolesArray,
            current: req.user.role,
            path: req.originalUrl,
            method: req.method
          }
        });
      }

      // Store authorization info in request
      req.authorization = {
        requiredRoles: rolesArray,
        userRole: req.user.role,
        isSelfAccess,
        grantedAt: new Date().toISOString()
      };

      next();
    } catch (error) {
      console.error("Role middleware error:", error);
      
      // Log the error
      await SystemLogger.logError(
        req.user || null,
        "authorization",
        "Role middleware error",
        error,
        req.ip,
        req.get('User-Agent')
      );

      return res.status(500).json({
        success: false,
        message: "Internal server error in authorization.",
        code: "AUTHORIZATION_ERROR"
      });
    }
  };
};

/**
 * Check if user has multiple required roles (AND condition)
 * @param {Array} requiredRoles - All roles required
 */
const requireAllRoles = (requiredRoles) => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required."
        });
      }

      const userRoles = Array.isArray(req.user.role) 
        ? req.user.role.map(r => r.toLowerCase())
        : [(req.user.role || '').toLowerCase()];
      
      const missingRoles = requiredRoles.filter(
        role => !userRoles.includes(role.toLowerCase())
      );

      if (missingRoles.length > 0) {
        return res.status(403).json({
          success: false,
          message: `Missing required roles: ${missingRoles.join(', ')}`,
          code: "MISSING_ROLES"
        });
      }

      next();
    } catch (error) {
      console.error("All roles middleware error:", error);
      return res.status(500).json({
        success: false,
        message: "Internal server error."
      });
    }
  };
};

/**
 * Role hierarchy check (user must have role level >= required level)
 */
const roleHierarchy = {
  'student': 1,
  'teacher': 2,
  'department_head': 3,
  'register': 4,
  'dean': 5,
  'hr': 6,
  'admin': 7
};

const requireMinRole = (minimumRole) => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required."
        });
      }

      const userRoleLevel = roleHierarchy[req.user.role?.toLowerCase()] || 0;
      const requiredLevel = roleHierarchy[minimumRole.toLowerCase()] || 0;

      if (userRoleLevel < requiredLevel) {
        return res.status(403).json({
          success: false,
          message: `Requires ${minimumRole} role or higher. Your role: ${req.user.role}`,
          code: "INSUFFICIENT_ROLE_LEVEL"
        });
      }

      next();
    } catch (error) {
      console.error("Min role middleware error:", error);
      return res.status(500).json({
        success: false,
        message: "Internal server error."
      });
    }
  };
};

/**
 * Check if user belongs to specific department
 */
const requireDepartment = (departmentParam = 'department') => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required."
        });
      }

      const department = req.params[departmentParam] || req.body.department;
      
      if (!department) {
        return res.status(400).json({
          success: false,
          message: "Department parameter is required."
        });
      }

      // Admin can access any department
      if (req.user.role === 'admin') {
        return next();
      }

      // Check if user belongs to the department
      if (req.user.department !== department) {
        return res.status(403).json({
          success: false,
          message: `You can only access your own department (${req.user.department}).`,
          code: "WRONG_DEPARTMENT"
        });
      }

      next();
    } catch (error) {
      console.error("Department middleware error:", error);
      return res.status(500).json({
        success: false,
        message: "Internal server error."
      });
    }
  };
};

/**
 * Check resource ownership
 */
const requireOwnership = (resourceType, paramName = 'id') => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required."
        });
      }

      // Admin can access any resource
      if (req.user.role === 'admin') {
        return next();
      }

      const resourceId = req.params[paramName];
      
      if (!resourceId) {
        return res.status(400).json({
          success: false,
          message: "Resource ID is required."
        });
      }

      // Check if user owns the resource
      const dbConnection = require("../db/dbConfig");
      let query = '';
      let params = [];

      switch (resourceType) {
        case 'student':
          query = "SELECT user_id FROM students WHERE id = ? OR student_id = ?";
          params = [resourceId, resourceId];
          break;
        case 'teacher':
          query = "SELECT user_id FROM teachers WHERE teacher_id = ?";
          params = [resourceId];
          break;
        case 'grade':
          query = "SELECT s.user_id FROM grades g JOIN students s ON g.student_id = s.student_id WHERE g.grade_id = ?";
          params = [resourceId];
          break;
        default:
          return next();
      }

      const [results] = await dbConnection.execute(query, params);

      if (results.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Resource not found."
        });
      }

      if (results[0].user_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          message: "You can only access your own resources.",
          code: "NOT_OWNER"
        });
      }

      next();
    } catch (error) {
      console.error("Ownership middleware error:", error);
      return res.status(500).json({
        success: false,
        message: "Internal server error."
      });
    }
  };
};

// Export all middleware
module.exports = requireRole;
module.exports.requireAllRoles = requireAllRoles;
module.exports.requireMinRole = requireMinRole;
module.exports.requireDepartment = requireDepartment;
module.exports.requireOwnership = requireOwnership;
module.exports.roleHierarchy = roleHierarchy;