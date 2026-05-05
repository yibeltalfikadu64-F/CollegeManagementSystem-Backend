const express = require("express");
const router = express.Router();
const departmentHeadController = require("../controller/departmentHeadController");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// Validation middleware for teacher ID
const validateTeacherId = (req, res, next) => {
  const { teacher_id } = req.params;
  
  if (!teacher_id) {
    return res.status(400).json({
      success: false,
      message: "Teacher ID is required"
    });
  }
  
  if (isNaN(parseInt(teacher_id))) {
    return res.status(400).json({
      success: false,
      message: "Invalid teacher ID. Must be a number."
    });
  }
  
  next();
};

// Validation middleware for grade approval
const validateGradeApproval = (req, res, next) => {
  const { grade_id, action, remarks } = req.body;
  const errors = [];
  
  if (!grade_id) {
    errors.push("Grade ID is required");
  }
  
  if (!action) {
    errors.push("Action is required");
  } else if (!['approved', 'rejected', 'returned'].includes(action)) {
    errors.push("Action must be 'approved', 'rejected', or 'returned'");
  }
  
  if ((action === 'rejected' || action === 'returned') && (!remarks || remarks.trim() === '')) {
    errors.push("Remarks are required when rejecting or returning grades");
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

// Validation middleware for bulk approval
const validateBulkApproval = (req, res, next) => {
  const { grade_ids, action, remarks } = req.body;
  const errors = [];
  
  if (!grade_ids || !Array.isArray(grade_ids) || grade_ids.length === 0) {
    errors.push("Grade IDs array is required and cannot be empty");
  }
  
  if (!action) {
    errors.push("Action is required");
  } else if (!['approved', 'rejected', 'returned'].includes(action)) {
    errors.push("Action must be 'approved', 'rejected', or 'returned'");
  }
  
  if ((action === 'rejected' || action === 'returned') && (!remarks || remarks.trim() === '')) {
    errors.push("Remarks are required when rejecting or returning grades");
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

// =============================================
// DEPARTMENT HEAD ROUTES
// =============================================

// GET /api/department/grades/:teacher_id
router.get(
  "/grades/:teacher_id",
  authMiddleware,
  roleMiddleware(["department_head", "admin", "dean"]),
  validateTeacherId,
  departmentHeadController.getDepartmentGrades
);

// POST /api/department/approve-grade/:teacher_id
router.post(
  "/approve-grade/:teacher_id",
  authMiddleware,
  roleMiddleware(["department_head", "admin", "dean"]),
  validateTeacherId,
  validateGradeApproval,
  departmentHeadController.approveRejectGrade
);

// POST /api/department/bulk-approve/:teacher_id
router.post(
  "/bulk-approve/:teacher_id",
  authMiddleware,
  roleMiddleware(["department_head", "admin", "dean"]),
  validateTeacherId,
  validateBulkApproval,
  departmentHeadController.bulkApproveRejectGrades
);

// GET /api/department/progress/:teacher_id
router.get(
  "/progress/:teacher_id",
  authMiddleware,
  roleMiddleware(["department_head", "admin", "dean"]),
  validateTeacherId,
  departmentHeadController.getDepartmentProgress
);

// GET /api/department/returned-grades/:teacher_id
router.get(
  "/returned-grades/:teacher_id",
  authMiddleware,
  roleMiddleware(["department_head", "admin", "dean"]),
  validateTeacherId,
  departmentHeadController.getReturnedGrades
);

// GET /api/department/approval-logs/:teacher_id
router.get(
  "/approval-logs/:teacher_id",
  authMiddleware,
  roleMiddleware(["department_head", "admin", "dean"]),
  validateTeacherId,
  departmentHeadController.getApprovalLogs
);

// 404 handler
router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found`,
    available_routes: [
      "GET /api/department/grades/:teacher_id",
      "POST /api/department/approve-grade/:teacher_id",
      "POST /api/department/bulk-approve/:teacher_id",
      "GET /api/department/progress/:teacher_id",
      "GET /api/department/returned-grades/:teacher_id",
      "GET /api/department/approval-logs/:teacher_id"
    ]
  });
});

// Error handling
router.use((err, req, res, next) => {
  console.error("Department Head Route Error:", err);
  
  if (err.name === 'UnauthorizedError' || err.status === 401) {
    return res.status(401).json({ success: false, message: "Unauthorized access" });
  }
  
  if (err.name === 'ForbiddenError' || err.status === 403) {
    return res.status(403).json({ success: false, message: "Insufficient permissions" });
  }
  
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;