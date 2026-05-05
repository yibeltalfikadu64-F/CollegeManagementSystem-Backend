const express = require("express");
const router = express.Router();
const courseController = require("../controller/courseController");
const {
  validateCourse,
  validateCourseUpdate,
} = require("../middleware/validation");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// Validation middleware for course ID
const validateCourseId = (req, res, next) => {
  const { id } = req.params;
  
  if (!id || isNaN(parseInt(id))) {
    return res.status(400).json({
      success: false,
      message: "Invalid course ID. Must be a number."
    });
  }
  
  if (parseInt(id) <= 0) {
    return res.status(400).json({
      success: false,
      message: "Course ID must be a positive number."
    });
  }
  
  next();
};

// Validation middleware for department parameter
const validateDepartment = (req, res, next) => {
  const { department } = req.params;
  
  if (!department || department.trim() === '') {
    return res.status(400).json({
      success: false,
      message: "Department name is required"
    });
  }
  
  next();
};

// Query parameter validation
const validateQueryParams = (req, res, next) => {
  // Validate pagination
  if (req.query.page) {
    const page = parseInt(req.query.page);
    if (isNaN(page) || page < 1) {
      return res.status(400).json({
        success: false,
        message: "Page must be a positive number"
      });
    }
  }
  
  if (req.query.limit) {
    const limit = parseInt(req.query.limit);
    if (isNaN(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({
        success: false,
        message: "Limit must be between 1 and 100"
      });
    }
  }
  
  // Validate program filter
  if (req.query.program) {
    const validPrograms = ['Undergraduate', 'Diploma', 'Postgraduate'];
    if (!validPrograms.includes(req.query.program)) {
      return res.status(400).json({
        success: false,
        message: `Invalid program. Must be one of: ${validPrograms.join(', ')}`
      });
    }
  }
  
  // Validate classification filter
  if (req.query.classification) {
    const validClassifications = ['Distance', 'Extension', 'Regular'];
    if (!validClassifications.includes(req.query.classification)) {
      return res.status(400).json({
        success: false,
        message: `Invalid classification. Must be one of: ${validClassifications.join(', ')}`
      });
    }
  }
  
  // Validate semester filter
  if (req.query.semester) {
    const validSemesters = ['1', '2'];
    if (!validSemesters.includes(req.query.semester)) {
      return res.status(400).json({
        success: false,
        message: "Invalid semester. Must be 1 or 2"
      });
    }
  }
  
  // Validate academic year
  if (req.query.academic_year) {
    const year = parseInt(req.query.academic_year);
    const currentYear = new Date().getFullYear();
    if (isNaN(year) || year < 2000 || year > currentYear + 1) {
      return res.status(400).json({
        success: false,
        message: `Academic year must be between 2000 and ${currentYear + 1}`
      });
    }
  }
  
  next();
};

// =============================================
// PUBLIC ROUTES (Read-only, no auth required)
// =============================================

// GET /api/courses - Get all courses with filtering and pagination
// Query: ?page=1&limit=10&department=CS&program=Undergraduate&semester=1&academic_year=2024
router.get(
  "/",
  validateQueryParams,
  courseController.getAllCourses
);

// GET /api/courses/stats/summary - Get courses statistics
router.get(
  "/stats/summary",
  courseController.getCourseStats
);

// GET /api/courses/status/active - Get active courses
router.get(
  "/status/active",
  courseController.getActiveCourses
);

// GET /api/courses/department/:department - Get courses by department
router.get(
  "/department/:department",
  validateDepartment,
  courseController.getCoursesByDepartment
);

// GET /api/courses/:id - Get course by ID
router.get(
  "/:id",
  validateCourseId,
  courseController.getCourseById
);

// =============================================
// PROTECTED ROUTES (Authentication required)
// =============================================

// POST /api/courses/create - Create new course
router.post(
  "/create",
  authMiddleware,
  roleMiddleware(["admin", "department_head", "register"]),
  validateCourse,
  courseController.createCourse
);

// PUT /api/courses/:id - Update course
router.put(
  "/:id",
  authMiddleware,
  roleMiddleware(["admin", "department_head", "register"]),
  validateCourseId,
  validateCourseUpdate,
  courseController.updateCourse
);

// PATCH /api/courses/:id/toggle-status - Toggle course status
router.patch(
  "/:id/toggle-status",
  authMiddleware,
  roleMiddleware(["admin", "department_head", "register"]),
  validateCourseId,
  courseController.toggleCourseStatus
);

// DELETE /api/courses/:id - Delete course (soft delete)
router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateCourseId,
  courseController.deleteCourse
);

// =============================================
// BATCH OPERATIONS (Admin only)
// =============================================

// POST /api/courses/bulk-create - Create multiple courses
router.post(
  "/bulk-create",
  authMiddleware,
  roleMiddleware(["admin"]),
  courseController.bulkCreateCourses
);

// PATCH /api/courses/bulk-update-status - Update multiple courses status
router.patch(
  "/bulk-update-status",
  authMiddleware,
  roleMiddleware(["admin"]),
  courseController.bulkUpdateStatus
);

// 404 handler for undefined routes
router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found in course routes`,
    available_routes: [
      "GET /api/courses",
      "GET /api/courses/stats/summary",
      "GET /api/courses/status/active",
      "GET /api/courses/department/:department",
      "GET /api/courses/:id",
      "POST /api/courses/create",
      "POST /api/courses/bulk-create",
      "PUT /api/courses/:id",
      "PATCH /api/courses/:id/toggle-status",
      "PATCH /api/courses/bulk-update-status",
      "DELETE /api/courses/:id"
    ]
  });
});

// Error handling middleware
router.use((err, req, res, next) => {
  console.error("Course Route Error:", err);
  
  // Validation errors
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      message: "Validation Error",
      errors: Array.isArray(err.message) ? err.message : [err.message]
    });
  }
  
  // Authentication errors
  if (err.name === 'UnauthorizedError' || err.status === 401) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized access. Please login to continue."
    });
  }
  
  // Authorization errors
  if (err.name === 'ForbiddenError' || err.status === 403) {
    return res.status(403).json({
      success: false,
      message: "You don't have permission to perform this action."
    });
  }
  
  // Not found errors
  if (err.name === 'NotFoundError' || err.status === 404) {
    return res.status(404).json({
      success: false,
      message: err.message || "Course not found."
    });
  }
  
  // Duplicate entry
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      message: "A course with this code already exists."
    });
  }
  
  // Foreign key constraint
  if (err.code === 'ER_NO_REFERENCED_ROW_2') {
    return res.status(400).json({
      success: false,
      message: "Referenced record does not exist."
    });
  }
  
  // Database errors
  if (err.code && err.code.startsWith('ER_')) {
    return res.status(500).json({
      success: false,
      message: "Database error occurred. Please try again later."
    });
  }
  
  // Generic error
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error in course routes",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;