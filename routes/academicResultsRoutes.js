const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const router = express.Router();
const {
  getStudentAcademicResults,
  getStudentAcademicSummary,
  getStudentTranscript,
  getStudentPerformanceTrend,
  getAcademicProgressByYear
} = require("../controller/academicResultsController");

// Validation middleware for student ID
const validateStudentId = (req, res, next) => {
  const { student_id } = req.params;
  
  if (!student_id || student_id.trim() === '') {
    return res.status(400).json({
      success: false,
      message: "Student ID is required"
    });
  }
  
  // Optional: Add specific student ID format validation
  // Example: if student IDs follow a specific pattern
  // const studentIdPattern = /^STU\d{6}$/;
  // if (!studentIdPattern.test(student_id)) {
  //   return res.status(400).json({
  //     success: false,
  //     message: "Invalid student ID format"
  //   });
  // }
  
  next();
};

// Validation middleware for year parameter
const validateYear = (req, res, next) => {
  const { year } = req.params;
  const currentYear = new Date().getFullYear();
  
  if (!year || isNaN(year)) {
    return res.status(400).json({
      success: false,
      message: "Valid academic year is required"
    });
  }
  
  const yearNum = parseInt(year);
  if (yearNum < 2000 || yearNum > currentYear + 1) {
    return res.status(400).json({
      success: false,
      message: `Academic year must be between 2000 and ${currentYear + 1}`
    });
  }
  
  next();
};

// Student academic results routes with proper middleware chain
// Public routes (or with appropriate authentication)
router.get(
  "/students/:student_id/results", 
  authMiddleware,                    // Authentication required
  validateStudentId,                 // Validate student ID
  getStudentAcademicResults          // Controller function
);

router.get(
  "/students/:student_id/summary", 
  authMiddleware,                    // Authentication required
  validateStudentId,                 // Validate student ID
  getStudentAcademicSummary          // Controller function
);

// Protected route - requires authentication
router.get(
  "/students/:student_id/transcript", 
  authMiddleware,                    // Authentication required
  validateStudentId,                 // Validate student ID
  getStudentTranscript               // Controller function
);

router.get(
  "/students/:student_id/performance-trend", 
  authMiddleware,                    // Authentication required
  validateStudentId,                 // Validate student ID
  getStudentPerformanceTrend         // Controller function
);

router.get(
  "/students/:student_id/progress/:year", 
  authMiddleware,                    // Authentication required
  validateStudentId,                 // Validate student ID
  validateYear,                      // Validate year parameter
  getAcademicProgressByYear          // Controller function
);

// Error handling for academic results routes
router.use((err, req, res, next) => {
  console.error("Academic Results Route Error:", err);
  
  // Handle specific errors
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      message: "Validation Error",
      errors: err.message
    });
  }
  
  if (err.name === 'UnauthorizedError') {
    return res.status(401).json({
      success: false,
      message: "Unauthorized access"
    });
  }
  
  // Generic error response
  res.status(500).json({
    success: false,
    message: "Internal server error in academic results routes",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;