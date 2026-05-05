const express = require("express");
const router = express.Router();
const teacherController = require("../controller/teacherController");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// Validation middleware
const validateId = (req, res, next) => {
  const id = req.params.id || req.params.teacherId || req.params.userId || req.params.courseId;
  
  if (id && isNaN(parseInt(id)) && id.length < 2) {
    return res.status(400).json({
      success: false,
      message: "Invalid ID parameter"
    });
  }
  next();
};

const validateDepartment = (req, res, next) => {
  const { department } = req.params;
  if (!department || department.trim() === '') {
    return res.status(400).json({
      success: false,
      message: "Department parameter is required"
    });
  }
  next();
};

const validateTeacherData = (req, res, next) => {
  if (req.method === 'POST' || req.method === 'PUT') {
    const { first_name, last_name, email, department, academic_rank, qualification } = req.body;
    const errors = [];
    
    if (req.method === 'POST') {
      if (!first_name) errors.push("First name is required");
      if (!last_name) errors.push("Last name is required");
      if (!email) errors.push("Email is required");
      if (!department) errors.push("Department is required");
      if (!academic_rank) errors.push("Academic rank is required");
      if (!qualification) errors.push("Qualification is required");
    }
    
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push("Invalid email format");
    }
    
    if (academic_rank && !['Assistant Professor', 'Associate Professor', 'Professor', 'Lecturer'].includes(academic_rank)) {
      errors.push("Invalid academic rank");
    }
    
    if (qualification && !['MSc', 'PhD', 'MPhil', 'BSc'].includes(qualification)) {
      errors.push("Invalid qualification");
    }
    
    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors
      });
    }
  }
  next();
};

// =============================================
// PUBLIC ROUTES (Read-only)
// =============================================

// GET /api/teachers - Get all teachers
// Query: ?department=CS&is_active=true&page=1&limit=20
router.get("/", teacherController.getAllTeachers);

// GET /api/teachers/department/:department - Get teachers by department
router.get(
  "/department/:department",
  authMiddleware,
  validateDepartment,
  teacherController.getTeachersByDepartment
);

// =============================================
// TEACHER PROFILE ROUTES
// =============================================

// GET /api/teachers/by-user/:userId - Get teacher by user ID
router.get(
  "/by-user/:userId",
  authMiddleware,
  validateId,
  teacherController.getTeacherByUserId
);

// GET /api/teachers/:teacherId - Get teacher by teacher ID
router.get(
  "/:teacherId",
  authMiddleware,
  validateId,
  teacherController.getTeacherById
);

// =============================================
// TEACHER COURSE ROUTES
// =============================================

// GET /api/teachers/:teacherId/courses - Get courses assigned to teacher
router.get(
  "/:teacherId/courses",
  authMiddleware,
  validateId,
  teacherController.getTeacherCourses
);

// GET /api/teachers/:teacherId/courses/completed - Get completed courses
router.get(
  "/:teacherId/courses/completed",
  authMiddleware,
  validateId,
  teacherController.getTeacherCompletedCourses
);

// GET /api/teachers/:teacherId/courses/:courseId/students - Get students for course
router.get(
  "/:teacherId/courses/:courseId/students",
  authMiddleware,
  validateId,
  teacherController.getStudentsByTeacherCourse
);

// POST /api/teachers/:teacherId/courses/:courseId/complete - Mark course complete
router.post(
  "/:teacherId/courses/:courseId/complete",
  authMiddleware,
  roleMiddleware(["teacher", "department_head", "admin"]),
  validateId,
  teacherController.markCourseCompleteForStudents
);

// =============================================
// ADMIN ROUTES
// =============================================

// POST /api/teachers - Create new teacher
router.post(
  "/",
  authMiddleware,
  roleMiddleware(["admin", "hr"]),
  validateTeacherData,
  teacherController.createTeacher
);

// PUT /api/teachers/:id - Update teacher
router.put(
  "/:id",
  authMiddleware,
  roleMiddleware(["admin", "hr"]),
  validateId,
  validateTeacherData,
  teacherController.updateTeacher
);

// DELETE /api/teachers/:id - Delete teacher
router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateId,
  teacherController.deleteTeacher
);

// =============================================
// ADDITIONAL TEACHER ROUTES
// =============================================

// GET /api/teachers/:teacherId/statistics - Get teacher statistics
router.get(
  "/:teacherId/statistics",
  authMiddleware,
  validateId,
  teacherController.getTeacherStatistics
);

// GET /api/teachers/:teacherId/schedule - Get teacher schedule
router.get(
  "/:teacherId/schedule",
  authMiddleware,
  validateId,
  teacherController.getTeacherSchedule
);

// GET /api/teachers/:teacherId/students - Get all students for teacher
router.get(
  "/:teacherId/students",
  authMiddleware,
  validateId,
  teacherController.getTeacherStudents
);

// PUT /api/teachers/:teacherId/toggle-active - Toggle teacher active status
router.put(
  "/:teacherId/toggle-active",
  authMiddleware,
  roleMiddleware(["admin", "hr"]),
  validateId,
  teacherController.toggleTeacherStatus
);

// =============================================
// ERROR HANDLING
// =============================================

router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found in teacher routes`,
    available_routes: [
      "GET /api/teachers",
      "GET /api/teachers/department/:department",
      "GET /api/teachers/by-user/:userId",
      "GET /api/teachers/:teacherId",
      "GET /api/teachers/:teacherId/courses",
      "GET /api/teachers/:teacherId/courses/completed",
      "GET /api/teachers/:teacherId/courses/:courseId/students",
      "POST /api/teachers/:teacherId/courses/:courseId/complete",
      "POST /api/teachers",
      "PUT /api/teachers/:id",
      "DELETE /api/teachers/:id",
      "GET /api/teachers/:teacherId/statistics",
      "GET /api/teachers/:teacherId/schedule",
      "GET /api/teachers/:teacherId/students",
      "PUT /api/teachers/:teacherId/toggle-active"
    ]
  });
});

router.use((err, req, res, next) => {
  console.error("Teacher Route Error:", err);
  
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      message: "Validation Error",
      errors: Array.isArray(err.message) ? err.message : [err.message]
    });
  }
  
  if (err.name === 'UnauthorizedError' || err.status === 401) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized access"
    });
  }
  
  if (err.name === 'ForbiddenError' || err.status === 403) {
    return res.status(403).json({
      success: false,
      message: "Insufficient permissions"
    });
  }
  
  if (err.name === 'NotFoundError' || err.status === 404) {
    return res.status(404).json({
      success: false,
      message: err.message || "Teacher not found"
    });
  }
  
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      message: "Teacher with this email already exists"
    });
  }
  
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;