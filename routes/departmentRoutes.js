const express = require("express");
const router = express.Router();
const departmentController = require("../controller/departmentController");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// Validation middleware
const validateId = (req, res, next) => {
  const id = req.params.id || req.params.teacher_id;
  if (id && (isNaN(parseInt(id)) || parseInt(id) <= 0)) {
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
      message: "Department name/code is required"
    });
  }
  next();
};

// =============================================
// PUBLIC ROUTES (Read-only)
// =============================================

router.get("/", departmentController.getAllDepartments);
router.get("/stats", departmentController.getDepartmentStats);
router.get("/code/:code", validateDepartment, departmentController.getDepartmentByCode);
router.get("/:id", validateId, departmentController.getDepartmentById);

// =============================================
// PROTECTED ROUTES (All authenticated users)
// =============================================

router.get(
  "/teachers/:department/:teacher_id",
  authMiddleware,
  validateId,
  validateDepartment,
  departmentController.getTeachersByDepartment
);

router.get(
  "/courses/:department/:teacher_id",
  authMiddleware,
  validateId,
  validateDepartment,
  departmentController.getCoursesByDepartment
);

router.get(
  "/:department/summary/:teacher_id",
  authMiddleware,
  validateId,
  validateDepartment,
  departmentController.getDepartmentSummary
);

router.get(
  "/students/:department/:teacher_id",
  authMiddleware,
  validateId,
  validateDepartment,
  departmentController.getStudentsByDepartment
);

router.get(
  "/my-department/:teacher_id",
  authMiddleware,
  validateId,
  departmentController.getMyDepartmentData
);

router.get(
  "/teacher/dashboard/:teacher_id",
  authMiddleware,
  validateId,
  departmentController.getTeacherDashboard
);

// =============================================
// ADMIN ROUTES
// =============================================

router.post(
  "/",
  authMiddleware,
  roleMiddleware(["admin"]),
  departmentController.createDepartment
);

router.put(
  "/:id",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateId,
  departmentController.updateDepartment
);

router.patch(
  "/:id/assign-head",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateId,
  departmentController.assignDepartmentHead
);

router.patch(
  "/:id/remove-head",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateId,
  departmentController.removeDepartmentHead
);

router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateId,
  departmentController.deleteDepartment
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
  console.error("Department Route Error:", err);
  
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
      message: err.message || "Department not found"
    });
  }
  
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      message: "Department code or name already exists"
    });
  }
  
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;