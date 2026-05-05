const express = require("express");
const router = express.Router();
const studentController = require("../controller/studentController");
const {
  validateStudent,
  validateStudentUpdate,
} = require("../middleware/validation");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// Validation middleware
const validateId = (req, res, next) => {
  const id = req.params.id || req.params.student_id || req.params.courseId || req.params.course_id;
  
  if (id && isNaN(parseInt(id)) && id.length < 3) {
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

const validateQueryParams = (req, res, next) => {
  const { page, limit, status, program, academic_year } = req.query;
  
  if (page && (isNaN(parseInt(page)) || parseInt(page) < 1)) {
    return res.status(400).json({ success: false, message: "Invalid page number" });
  }
  
  if (limit && (isNaN(parseInt(limit)) || parseInt(limit) < 1 || parseInt(limit) > 100)) {
    return res.status(400).json({ success: false, message: "Limit must be between 1 and 100" });
  }
  
  if (status && !['active', 'inactive', 'graduated', 'suspended', 'withdrawn'].includes(status)) {
    return res.status(400).json({ success: false, message: "Invalid status" });
  }
  
  if (program && !['Undergraduate', 'Diploma', 'Postgraduate'].includes(program)) {
    return res.status(400).json({ success: false, message: "Invalid program" });
  }
  
  next();
};

// =============================================
// PUBLIC & AUTHENTICATED ROUTES
// =============================================

// GET /api/students - Get all students
router.get("/", authMiddleware, validateQueryParams, studentController.getAllStudents);

// GET /api/students/stats/summary - Get student statistics
router.get("/stats/summary", authMiddleware, studentController.getStudentStats);

// GET /api/students/stats/progress - Get student progress statistics
router.get("/stats/progress", authMiddleware, studentController.getStudentProgressStats);

// GET /api/students/search/:query - Search students
router.get("/search/:query", authMiddleware, studentController.searchStudents);

// GET /api/students/department/:department - Get students by department
router.get("/department/:department", authMiddleware, validateDepartment, studentController.getStudentsByDepartment);

// GET /api/students/course/:courseId - Get students by course
router.get("/course/:courseId", authMiddleware, validateId, studentController.getStudentsByCourse);

// GET /api/students/program/:program/:academicYear - Get students by program and year
router.get("/program/:program/:academicYear", authMiddleware, studentController.getStudentsByProgramAndYear);

// GET /api/students/top/student - Get top performing students
router.get("/top/student", authMiddleware, studentController.getTopStudentsByDepartment);

// GET /api/students/:id - Get student by ID
router.get("/:id", authMiddleware, validateId, studentController.getStudentById);

// GET /api/students/progress/:id - Get student progress and CGPA
router.get("/progress/:id", authMiddleware, validateId, studentController.getStudentProgress);

// =============================================
// STUDENT ACADEMIC ROUTES
// =============================================

// GET /api/students/:student_id/courses - Get enrolled courses
router.get("/:student_id/courses", authMiddleware, validateId, studentController.getStudentEnrolledCourses);

// GET /api/students/:student_id/courses/completed - Get completed courses
router.get("/:student_id/courses/completed", authMiddleware, validateId, studentController.getStudentCompletedCourses);

// GET /api/students/:student_id/courses/:course_id - Get course details
router.get("/:student_id/courses/:course_id", authMiddleware, validateId, studentController.getCourseDetails);

// GET /api/students/:student_id/academic-history - Get academic history
router.get("/:student_id/academic-history", authMiddleware, validateId, studentController.getStudentAcademicHistory);

// GET /api/students/:student_id/academic-historyy - Get academic history (alternative)
router.get("/:student_id/academic-historyy", authMiddleware, validateId, studentController.getStudentAcademicHistoryy);

// GET /api/students/:student_id/academic-progression - Get academic progression
router.get("/:student_id/academic-progression", authMiddleware, validateId, studentController.getStudentAcademicProgression);

// =============================================
// STUDENT REGISTRATION ROUTES
// =============================================

// POST /api/students/:student_id/register-semester - Register for semester
router.post(
  "/:student_id/register-semester",
  authMiddleware,
  validateId,
  studentController.registerStudentForSemester
);

// PUT /api/students/:student_id/auto-register - Auto register
router.put(
  "/:student_id/auto-register",
  authMiddleware,
  roleMiddleware(["admin", "register"]),
  validateId,
  studentController.triggerAutoRegistration
);

// =============================================
// ADMIN & REGISTRAR ROUTES
// =============================================

// POST /api/students/create - Create new student
router.post(
  "/create",
  authMiddleware,
  roleMiddleware(["admin", "register"]),
  validateStudent,
  studentController.createStudent
);

// PUT /api/students/:student_id - Update student
router.put(
  "/:student_id",
  authMiddleware,
  roleMiddleware(["admin", "register"]),
  validateId,
  validateStudentUpdate,
  studentController.updateStudent
);

// DELETE /api/students/:id - Delete student
router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateId,
  studentController.deleteStudent
);

// POST /api/students/admin/auto-register-all - Batch auto register
router.post(
  "/admin/auto-register-all",
  authMiddleware,
  roleMiddleware(["admin", "register"]),
  studentController.triggerBatchAutoRegistration
);

// =============================================
// ERROR HANDLING
// =============================================

router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found in student routes`
  });
});

router.use((err, req, res, next) => {
  console.error("Student Route Error:", err);
  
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
      message: err.message || "Student not found"
    });
  }
  
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      message: "Student already exists"
    });
  }
  
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;