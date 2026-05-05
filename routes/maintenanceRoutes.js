const express = require("express");
const router = express.Router();
const maintenanceController = require("../controller/maintenanceController");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// Validation middleware for dashboard name
const validateDashboardName = (req, res, next) => {
  const { dashboard_name } = req.params;
  
  if (!dashboard_name || dashboard_name.trim() === '') {
    return res.status(400).json({
      success: false,
      message: "Dashboard name is required"
    });
  }
  
  const validDashboards = [
    'admin_dashboard',
    'teacher_dashboard',
    'student_dashboard',
    'department_head_dashboard',
    'dean_dashboard',
    'registrar_dashboard',
    'hr_dashboard'
  ];
  
  if (!validDashboards.includes(dashboard_name)) {
    return res.status(400).json({
      success: false,
      message: `Invalid dashboard name. Must be one of: ${validDashboards.join(', ')}`
    });
  }
  
  next();
};

// Validation middleware for toggle maintenance
const validateToggleData = (req, res, next) => {
  const { maintenance_message, start_time, end_time } = req.body;
  
  if (req.body.under_maintenance === undefined || req.body.under_maintenance === null) {
    return res.status(400).json({
      success: false,
      message: "under_maintenance field is required (true/false)"
    });
  }
  
  if (typeof req.body.under_maintenance !== 'boolean') {
    return res.status(400).json({
      success: false,
      message: "under_maintenance must be a boolean value"
    });
  }
  
  // Validate dates if provided
  if (start_time && isNaN(Date.parse(start_time))) {
    return res.status(400).json({
      success: false,
      message: "Invalid start time format"
    });
  }
  
  if (end_time && isNaN(Date.parse(end_time))) {
    return res.status(400).json({
      success: false,
      message: "Invalid end time format"
    });
  }
  
  if (start_time && end_time && new Date(start_time) >= new Date(end_time)) {
    return res.status(400).json({
      success: false,
      message: "End time must be after start time"
    });
  }
  
  // Validate message length
  if (maintenance_message && maintenance_message.length > 500) {
    return res.status(400).json({
      success: false,
      message: "Maintenance message must be less than 500 characters"
    });
  }
  
  next();
};

// Validation middleware for bulk update
const validateBulkUpdate = (req, res, next) => {
  const { dashboards, under_maintenance, maintenance_message } = req.body;
  
  if (!dashboards || !Array.isArray(dashboards)) {
    return res.status(400).json({
      success: false,
      message: "Dashboards array is required"
    });
  }
  
  if (dashboards.length === 0) {
    return res.status(400).json({
      success: false,
      message: "At least one dashboard must be specified"
    });
  }
  
  if (dashboards.length > 20) {
    return res.status(400).json({
      success: false,
      message: "Cannot update more than 20 dashboards at once"
    });
  }
  
  if (typeof under_maintenance !== 'boolean') {
    return res.status(400).json({
      success: false,
      message: "under_maintenance must be a boolean value"
    });
  }
  
  const validDashboards = [
    'admin_dashboard',
    'teacher_dashboard',
    'student_dashboard',
    'department_head_dashboard',
    'dean_dashboard',
    'registrar_dashboard',
    'hr_dashboard'
  ];
  
  const invalidDashboards = dashboards.filter(d => !validDashboards.includes(d));
  if (invalidDashboards.length > 0) {
    return res.status(400).json({
      success: false,
      message: `Invalid dashboard names: ${invalidDashboards.join(', ')}`
    });
  }
  
  if (maintenance_message && maintenance_message.length > 500) {
    return res.status(400).json({
      success: false,
      message: "Maintenance message must be less than 500 characters"
    });
  }
  
  next();
};

// =============================================
// MAINTENANCE ROUTES (Admin only)
// =============================================

// GET /api/maintenance/status
// Get maintenance status for all dashboards
router.get(
  "/status",
  authMiddleware,
  roleMiddleware(["admin"]),
  maintenanceController.getMaintenanceStatus
);

// GET /api/maintenance/status/:dashboard_name
// Get maintenance status for specific dashboard
router.get(
  "/status/:dashboard_name",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateDashboardName,
  maintenanceController.checkDashboardStatus
);

// POST /api/maintenance/toggle/:dashboard_name
// Toggle maintenance mode for specific dashboard
router.post(
  "/toggle/:dashboard_name",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateDashboardName,
  validateToggleData,
  maintenanceController.toggleMaintenance
);

// POST /api/maintenance/bulk-update
// Bulk update maintenance mode for multiple dashboards
router.post(
  "/bulk-update",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateBulkUpdate,
  maintenanceController.bulkUpdateMaintenance
);

// GET /api/maintenance/history
// Get maintenance history
router.get(
  "/history",
  authMiddleware,
  roleMiddleware(["admin"]),
  maintenanceController.getMaintenanceHistory
);

// POST /api/maintenance/schedule
// Schedule maintenance
router.post(
  "/schedule",
  authMiddleware,
  roleMiddleware(["admin"]),
  maintenanceController.scheduleMaintenance
);

// DELETE /api/maintenance/schedule/:schedule_id
// Cancel scheduled maintenance
router.delete(
  "/schedule/:schedule_id",
  authMiddleware,
  roleMiddleware(["admin"]),
  maintenanceController.cancelScheduledMaintenance
);

// GET /api/maintenance/active
// Get all currently active maintenances
router.get(
  "/active",
  authMiddleware,
  maintenanceController.getActiveMaintenance
);

// =============================================
// ERROR HANDLING
// =============================================

router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found in maintenance routes`,
    available_routes: [
      "GET /api/maintenance/status",
      "GET /api/maintenance/status/:dashboard_name",
      "POST /api/maintenance/toggle/:dashboard_name",
      "POST /api/maintenance/bulk-update",
      "GET /api/maintenance/history",
      "POST /api/maintenance/schedule",
      "DELETE /api/maintenance/schedule/:schedule_id",
      "GET /api/maintenance/active"
    ]
  });
});

router.use((err, req, res, next) => {
  console.error("Maintenance Route Error:", err);
  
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
      message: "Unauthorized access. Please login as admin."
    });
  }
  
  if (err.name === 'ForbiddenError' || err.status === 403) {
    return res.status(403).json({
      success: false,
      message: "Insufficient permissions. Admin access required."
    });
  }
  
  if (err.name === 'NotFoundError' || err.status === 404) {
    return res.status(404).json({
      success: false,
      message: err.message || "Dashboard not found"
    });
  }
  
  if (err.code && err.code.startsWith('ER_')) {
    return res.status(500).json({
      success: false,
      message: "Database error occurred"
    });
  }
  
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;