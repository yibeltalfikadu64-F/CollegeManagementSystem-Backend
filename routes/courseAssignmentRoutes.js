const express = require("express");
const router = express.Router();
const courseAssignmentController = require("../controller/courseAssignmentController");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// Validation middleware for IDs
const validateId = (req, res, next) => {
  const { id, teacherId, courseId, head_teacher_id, assignment_id, teacher_id } = req.params;
  
  // Check if any ID parameter exists and validate it
  const idToValidate = id || teacherId || courseId || head_teacher_id || assignment_id || teacher_id;
  
  if (idToValidate && isNaN(parseInt(idToValidate))) {
    return res.status(400).json({
      success: false,
      message: "Invalid ID parameter. Must be a number."
    });
  }
  
  next();
};

// Validation middleware for assignment data
const validateAssignmentData = (req, res, next) => {
  const { course_id, teacher_id, section } = req.body;
  
  if (req.method === 'POST' || req.method === 'PUT') {
    const errors = [];
    
    if (req.path.includes('/assign') && !course_id && !teacher_id) {
      return res.status(400).json({
        success: false,
        message: "Course ID and Teacher ID are required for assignment"
      });
    }
    
    if (course_id && isNaN(parseInt(course_id))) {
      errors.push("Invalid course ID");
    }
    
    if (teacher_id && isNaN(parseInt(teacher_id))) {
      errors.push("Invalid teacher ID");
    }
    
    if (section && section.trim() === '') {
      errors.push("Section is required");
    }
    
    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: errors
      });
    }
  }
  
  next();
};

// PUBLIC ROUTES (with auth)
router.get(
  "/",
  authMiddleware,
  courseAssignmentController.getAllCourseAssignments
);

router.get(
  "/stats",
  authMiddleware,
  courseAssignmentController.getAssignmentStats
);

router.get(
  "/:id",
  authMiddleware,
  validateId,
  courseAssignmentController.getAssignmentById
);

router.get(
  "/teacher/:teacherId",
  authMiddleware,
  validateId,
  courseAssignmentController.getCoursesByTeacher
);

router.get(
  "/course/:courseId",
  authMiddleware,
  validateId,
  courseAssignmentController.getTeachersByCourse
);

// DEPARTMENT HEAD ROUTES
router.post(
  "/assign/:head_teacher_id",
  authMiddleware,
  roleMiddleware(["department_head", "admin"]),
  validateId,
  validateAssignmentData,
  courseAssignmentController.assignCourseToTeacher
);

router.put(
  "/:id",
  authMiddleware,
  roleMiddleware(["department_head", "admin"]),
  validateId,
  validateAssignmentData,
  courseAssignmentController.updateAssignment
);

router.delete(
  "/:head_teacher_id/:assignment_id",
  authMiddleware,
  roleMiddleware(["department_head", "admin"]),
  validateId,
  courseAssignmentController.removeCourseAssignment
);

router.get(
  "/:teacher_id/courses/:is_active",
  authMiddleware,
  roleMiddleware(["department_head", "admin"]),
  validateId,
  courseAssignmentController.getAvailableCoursesInMyDepartment
);

router.get(
  "/teacher_id/teachers/:is_active",
  authMiddleware,
  roleMiddleware(["department_head", "admin"]),
  courseAssignmentController.getTeachersInMyDepartment
);

router.get(
  "/department-head/:head_teacher_id/assignments-history",
  authMiddleware,
  roleMiddleware(["department_head", "admin"]),
  validateId,
  courseAssignmentController.getCourseAssignmentsHistory
);

// 404 handler
router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found in course assignment routes`
  });
});

// Error handling middleware
router.use((err, req, res, next) => {
  console.error("Course Assignment Route Error:", err);
  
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
      message: "Unauthorized access"
    });
  }
  
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      message: "This course is already assigned to this teacher"
    });
  }
  
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;