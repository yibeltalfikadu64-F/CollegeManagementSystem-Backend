const { body, param, query } = require("express-validator");

// Valid roles constant
const VALID_ROLES = [
  "admin",
  "student",
  "department_head",
  "dean",
  "register",
  "teacher",
  "hr",
];

// Common validation messages
const MESSAGES = {
  USER_ID_REQUIRED: "User ID is required",
  USER_ID_INTEGER: "User ID must be an integer",
  USER_ID_POSITIVE: "User ID must be a positive number",
  ROLE_REQUIRED: "Role is required",
  ROLE_INVALID: "Invalid role specified",
  REASON_LENGTH: "Reason cannot exceed 255 characters",
  ASSIGNMENTS_REQUIRED: "Assignments array is required",
  ASSIGNMENTS_NOT_EMPTY: "Assignments array cannot be empty",
  ASSIGNMENTS_MAX: "Cannot process more than 100 assignments at once",
};

/**
 * Validate single role assignment
 */
const assignRoleValidator = [
  param("user_id")
    .notEmpty()
    .withMessage(MESSAGES.USER_ID_REQUIRED)
    .isInt({ min: 1 })
    .withMessage(MESSAGES.USER_ID_POSITIVE)
    .toInt(),

  body("role")
    .notEmpty()
    .withMessage(MESSAGES.ROLE_REQUIRED)
    .trim()
    .isIn(VALID_ROLES)
    .withMessage(`Invalid role. Must be one of: ${VALID_ROLES.join(", ")}`),

  body("reason")
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 3, max: 255 })
    .withMessage("Reason must be between 3 and 255 characters")
    .escape(),

  body("notify_user")
    .optional()
    .isBoolean()
    .withMessage("notify_user must be a boolean value"),
];

/**
 * Validate bulk role assignments
 */
const bulkAssignRolesValidator = [
  body("assignments")
    .isArray()
    .withMessage(MESSAGES.ASSIGNMENTS_REQUIRED)
    .notEmpty()
    .withMessage(MESSAGES.ASSIGNMENTS_NOT_EMPTY)
    .isArray({ max: 100 })
    .withMessage(MESSAGES.ASSIGNMENTS_MAX),

  body("assignments.*.userId")
    .notEmpty()
    .withMessage(MESSAGES.USER_ID_REQUIRED)
    .isInt({ min: 1 })
    .withMessage(MESSAGES.USER_ID_POSITIVE),

  body("assignments.*.role")
    .notEmpty()
    .withMessage(MESSAGES.ROLE_REQUIRED)
    .trim()
    .isIn(VALID_ROLES)
    .withMessage(`Invalid role. Must be one of: ${VALID_ROLES.join(", ")}`),

  body("assignments.*.reason")
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 3, max: 255 })
    .withMessage("Reason must be between 3 and 255 characters")
    .escape(),

  body("assignments.*.notify_user")
    .optional()
    .isBoolean()
    .withMessage("notify_user must be a boolean value"),

  // Check for duplicate user IDs
  body("assignments")
    .custom((assignments) => {
      const userIds = assignments.map((a) => a.userId);
      const uniqueIds = new Set(userIds);
      if (userIds.length !== uniqueIds.size) {
        throw new Error("Duplicate user IDs found in assignments");
      }
      return true;
    }),
];

/**
 * Validate role parameter in URL
 */
const roleParamValidator = [
  param("role")
    .notEmpty()
    .withMessage("Role parameter is required")
    .trim()
    .toLowerCase()
    .isIn(VALID_ROLES)
    .withMessage(`Invalid role. Must be one of: ${VALID_ROLES.join(", ")}`),
];

/**
 * Validate role creation/update
 */
const roleBodyValidator = [
  body("role")
    .notEmpty()
    .withMessage(MESSAGES.ROLE_REQUIRED)
    .trim()
    .isIn(VALID_ROLES)
    .withMessage(`Invalid role. Must be one of: ${VALID_ROLES.join(", ")}`),

  body("description")
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 10, max: 500 })
    .withMessage("Description must be between 10 and 500 characters")
    .escape(),

  body("permissions")
    .optional()
    .isArray()
    .withMessage("Permissions must be an array"),
];

/**
 * Validate role filtering query parameters
 */
const roleQueryValidator = [
  query("role")
    .optional()
    .trim()
    .toLowerCase()
    .isIn(VALID_ROLES)
    .withMessage(`Invalid role filter. Must be one of: ${VALID_ROLES.join(", ")}`),

  query("status")
    .optional()
    .trim()
    .isIn(["active", "inactive"])
    .withMessage("Status must be 'active' or 'inactive'"),

  query("page")
    .optional()
    .isInt({ min: 1 })
    .withMessage("Page must be a positive integer")
    .toInt(),

  query("limit")
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage("Limit must be between 1 and 100")
    .toInt(),

  query("sort_by")
    .optional()
    .trim()
    .isIn(["username", "role", "created_at", "updated_at"])
    .withMessage("Invalid sort field"),

  query("sort_order")
    .optional()
    .trim()
    .toUpperCase()
    .isIn(["ASC", "DESC"])
    .withMessage("Sort order must be 'ASC' or 'DESC'"),
];

/**
 * Validate user ID parameter
 */
const userIdValidator = [
  param("user_id")
    .notEmpty()
    .withMessage(MESSAGES.USER_ID_REQUIRED)
    .isInt({ min: 1 })
    .withMessage(MESSAGES.USER_ID_POSITIVE)
    .toInt(),
];

/**
 * Validate role permissions
 */
const rolePermissionsValidator = [
  param("role")
    .notEmpty()
    .withMessage("Role parameter is required")
    .trim()
    .toLowerCase()
    .isIn(VALID_ROLES)
    .withMessage(`Invalid role. Must be one of: ${VALID_ROLES.join(", ")}`),

  body("permissions")
    .isArray()
    .withMessage("Permissions must be an array")
    .notEmpty()
    .withMessage("Permissions array cannot be empty"),

  body("permissions.*")
    .isString()
    .withMessage("Each permission must be a string")
    .trim()
    .notEmpty()
    .withMessage("Permission cannot be empty"),
];

/**
 * Validate role revoke
 */
const revokeRoleValidator = [
  param("user_id")
    .notEmpty()
    .withMessage(MESSAGES.USER_ID_REQUIRED)
    .isInt({ min: 1 })
    .withMessage(MESSAGES.USER_ID_POSITIVE)
    .toInt(),

  body("reason")
    .notEmpty()
    .withMessage("Reason is required for revoking role")
    .trim()
    .isLength({ min: 10, max: 500 })
    .withMessage("Reason must be between 10 and 500 characters")
    .escape(),

  body("permanent")
    .optional()
    .isBoolean()
    .withMessage("permanent must be a boolean value"),
];

// Export all validators
module.exports = {
  assignRoleValidator,
  bulkAssignRolesValidator,
  roleParamValidator,
  roleBodyValidator,
  roleQueryValidator,
  userIdValidator,
  rolePermissionsValidator,
  revokeRoleValidator,
  VALID_ROLES,
};