const express = require("express");
const router = express.Router();
const gradeController = require("../controller/gradeController");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// Validation middleware
const validateId = (req, res, next) => {
  const id = req.params.id || req.params.grade_id || req.params.studentId || req.params.courseId || req.params.student_id || req.params.course_id || req.params.gradeId;
  
  if (id && isNaN(parseInt(id))) {
    return res.status(400).json({
      success: false,
      message: "Invalid ID parameter"
    });
  }
  next();
};

const validateGradeData = (req, res, next) => {
  const { student_id, course_id, assessment_type, score_received, max_score } = req.body;
  
  if (req.method === 'POST' || req.method === 'PUT') {
    const errors = [];
    
    if (!student_id) errors.push("Student ID is required");
    if (!course_id) errors.push("Course ID is required");
    if (!assessment_type) errors.push("Assessment type is required");
    if (!['mid_exam', 'assignment', 'final_exam'].includes(assessment_type)) {
      errors.push("Assessment type must be mid_exam, assignment, or final_exam");
    }
    if (score_received === undefined || score_received === null) errors.push("Score received is required");
    if (max_score === undefined || max_score === null) errors.push("Max score is required");
    if (parseFloat(score_received) > parseFloat(max_score)) errors.push("Score received cannot exceed max score");
    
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
// GRADE CRUD ROUTES
// =============================================

router.post("/", authMiddleware, roleMiddleware(["teacher", "admin"]), validateGradeData, gradeController.addGrade);
router.get("/", authMiddleware, gradeController.getAllGrades);
router.get("/stats/summary", authMiddleware, gradeController.getGradeStats);
router.get("/:id", authMiddleware, validateId, gradeController.getGradeById);
router.get("/student/:studentId", authMiddleware, validateId, gradeController.getGradesByStudent);
router.get("/course/:courseId", authMiddleware, validateId, gradeController.getGradesByCourse);
router.put("/:id", authMiddleware, roleMiddleware(["teacher", "admin"]), validateId, validateGradeData, gradeController.updateGrade);
router.delete("/:id", authMiddleware, roleMiddleware(["admin"]), validateId, gradeController.deleteGrade);

// =============================================
// STUDENT GRADE ROUTES
// =============================================

router.get(
  "/students/:student_id/final-grade",
  authMiddleware,
  validateId,
  gradeController.getStudentFinalGrade
);

router.get(
  "/students/:student_id/courses/:course_id/assessments",
  authMiddleware,
  validateId,
  gradeController.getStudentAssessmentGrades
);

// =============================================
// GRADE APPROVAL WORKFLOW ROUTES
// =============================================

router.post(
  "/:grade_id/approve/department-head",
  authMiddleware,
  roleMiddleware(["department_head", "admin"]),
  validateId,
  gradeController.approveByDepartmentHead
);

router.post(
  "/:grade_id/approve/dean",
  authMiddleware,
  roleMiddleware(["dean", "admin"]),
  validateId,
  gradeController.approveByDean
);

router.post(
  "/:grade_id/approve/registrar",
  authMiddleware,
  roleMiddleware(["register", "admin"]),
  validateId,
  gradeController.approveByRegistrar
);

router.post(
  "/:grade_id/reject",
  authMiddleware,
  roleMiddleware(["department_head", "dean", "register", "admin"]),
  validateId,
  gradeController.rejectGrade
);

router.post(
  "/:grade_id/resubmit",
  authMiddleware,
  roleMiddleware(["teacher", "department_head"]),
  validateId,
  gradeController.resubmitGrade
);

router.get(
  "/approvals/pending",
  authMiddleware,
  roleMiddleware(["department_head", "dean", "register", "admin"]),
  gradeController.getPendingApprovals
);

router.get(
  "/:grade_id/approval-history",
  authMiddleware,
  validateId,
  gradeController.getApprovalHistory
);

// =============================================
// BATCH OPERATIONS
// =============================================

router.post(
  "/batch-workflow",
  authMiddleware,
  roleMiddleware(["department_head", "dean", "register", "admin"]),
  gradeController.batchUpdateGradeWorkflow
);

router.put(
  "/bulk-approve",
  authMiddleware,
  roleMiddleware(["department_head", "dean", "register", "admin"]),
  gradeController.bulkApproveGrades
);

// =============================================
// WORKFLOW MANAGEMENT
// =============================================

router.post(
  "/:gradeId/workflow",
  authMiddleware,
  roleMiddleware(["department_head", "admin"]),
  validateId,
  gradeController.createOrUpdateGradeWorkflow
);

// =============================================
// DEPARTMENT ROUTES
// =============================================

router.get(
  "/:name",
  authMiddleware,
  roleMiddleware(["department_head", "admin"]),
  gradeController.getStudentGradesByDepartment
);

router.put(
  "/approve/:grade_id",
  authMiddleware,
  roleMiddleware(["department_head", "dean", "register", "admin"]),
  validateId,
  gradeController.approveStudentGrade
);

// =============================================
// ERROR HANDLING
// =============================================

router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found`
  });
});

router.use((err, req, res, next) => {
  console.error("Grade Route Error:", err);
  
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      message: "Validation Error",
      errors: err.message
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
      message: err.message || "Grade not found"
    });
  }
  
  if (err.name === 'GradeAlreadyApprovedError') {
    return res.status(409).json({
      success: false,
      message: "Grade has already been approved"
    });
  }
  
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      message: "Grade already exists for this student and assessment"
    });
  }
  
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;