const express = require("express");
const router = express.Router();
const systemHealthController = require("../controller/systemHealthController");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// Validation middleware for query parameters
const validateMetricsQuery = (req, res, next) => {
  const { period, limit } = req.query;
  
  // Validate period
  if (period && !['1h', '6h', '12h', '24h', '7d', '30d'].includes(period)) {
    return res.status(400).json({
      success: false,
      message: "Invalid period. Must be one of: 1h, 6h, 12h, 24h, 7d, 30d"
    });
  }
  
  // Validate limit
  if (limit) {
    const limitNum = parseInt(limit);
    if (isNaN(limitNum) || limitNum < 1 || limitNum > 1000) {
      return res.status(400).json({
        success: false,
        message: "Limit must be between 1 and 1000"
      });
    }
  }
  
  next();
};

// Validation middleware for maintenance operations
const validateMaintenance = (req, res, next) => {
  const { action, options } = req.body;
  
  if (!action) {
    return res.status(400).json({
      success: false,
      message: "Maintenance action is required"
    });
  }
  
  const validActions = [
    'clear_cache',
    'optimize_tables',
    'clear_logs',
    'backup_database',
    'restart_services',
    'clear_sessions'
  ];
  
  if (!validActions.includes(action)) {
    return res.status(400).json({
      success: false,
      message: `Invalid action. Must be one of: ${validActions.join(', ')}`
    });
  }
  
  // Validate options for specific actions
  if (action === 'clear_logs' && options) {
    if (options.daysToKeep && (isNaN(parseInt(options.daysToKeep)) || parseInt(options.daysToKeep) < 1)) {
      return res.status(400).json({
        success: false,
        message: "Days to keep must be a positive number"
      });
    }
  }
  
  next();
};

// =============================================
// SYSTEM HEALTH ROUTES (Admin only)
// =============================================

// GET /api/admin/system-health/health
// Get overall system health status
router.get(
  "/health",
  authMiddleware,
  roleMiddleware(["admin"]),
  systemHealthController.getSystemHealth
);

// GET /api/admin/system-health/metrics
// Get system metrics (CPU, memory, uptime, etc.)
// Query: ?period=24h
router.get(
  "/metrics",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateMetricsQuery,
  systemHealthController.getSystemMetrics
);

// GET /api/admin/system-health/logs
// Get recent system logs
// Query: ?limit=50&severity=ERROR
router.get(
  "/logs",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateMetricsQuery,
  systemHealthController.getRecentLogs
);

// GET /api/admin/system-health/database-metrics
// Get database performance metrics
router.get(
  "/database-metrics",
  authMiddleware,
  roleMiddleware(["admin"]),
  systemHealthController.getDatabaseMetrics
);

// POST /api/admin/system-health/maintenance
// Perform system maintenance tasks
router.post(
  "/maintenance",
  authMiddleware,
  roleMiddleware(["admin"]),
  validateMaintenance,
  systemHealthController.performMaintenance
);

// =============================================
// ADDITIONAL SYSTEM HEALTH ROUTES
// =============================================

// GET /api/admin/system-health/performance
// Get detailed performance report
router.get(
  "/performance",
  authMiddleware,
  roleMiddleware(["admin"]),
  systemHealthController.getPerformanceReport
);

// GET /api/admin/system-health/errors
// Get recent system errors
router.get(
  "/errors",
  authMiddleware,
  roleMiddleware(["admin"]),
  systemHealthController.getRecentErrors
);

// GET /api/admin/system-health/connections
// Get active database connections
router.get(
  "/connections",
  authMiddleware,
  roleMiddleware(["admin"]),
  systemHealthController.getActiveConnections
);

// POST /api/admin/system-health/clear-cache
// Clear application cache
router.post(
  "/clear-cache",
  authMiddleware,
  roleMiddleware(["admin"]),
  systemHealthController.clearCache
);

// GET /api/admin/system-health/backup-status
// Get last backup status
router.get(
  "/backup-status",
  authMiddleware,
  roleMiddleware(["admin"]),
  systemHealthController.getBackupStatus
);

// POST /api/admin/system-health/backup
// Trigger manual backup
router.post(
  "/backup",
  authMiddleware,
  roleMiddleware(["admin"]),
  systemHealthController.triggerBackup
);

// GET /api/admin/system-health/disk-usage
// Get disk usage statistics
router.get(
  "/disk-usage",
  authMiddleware,
  roleMiddleware(["admin"]),
  systemHealthController.getDiskUsage
);

// GET /api/admin/system-health/uptime
// Get server uptime
router.get(
  "/uptime",
  authMiddleware,
  roleMiddleware(["admin"]),
  systemHealthController.getUptime
);

// =============================================
// ERROR HANDLING
// =============================================

router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found in system health routes`,
    available_routes: [
      "GET /api/admin/system-health/health",
      "GET /api/admin/system-health/metrics",
      "GET /api/admin/system-health/logs",
      "GET /api/admin/system-health/database-metrics",
      "POST /api/admin/system-health/maintenance",
      "GET /api/admin/system-health/performance",
      "GET /api/admin/system-health/errors",
      "GET /api/admin/system-health/connections",
      "POST /api/admin/system-health/clear-cache",
      "GET /api/admin/system-health/backup-status",
      "POST /api/admin/system-health/backup",
      "GET /api/admin/system-health/disk-usage",
      "GET /api/admin/system-health/uptime"
    ]
  });
});

router.use((err, req, res, next) => {
  console.error("System Health Route Error:", err);
  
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
      message: "Unauthorized access. Admin authentication required."
    });
  }
  
  if (err.name === 'ForbiddenError' || err.status === 403) {
    return res.status(403).json({
      success: false,
      message: "Insufficient permissions. Admin access required."
    });
  }
  
  if (err.name === 'MaintenanceError') {
    return res.status(500).json({
      success: false,
      message: err.message || "Maintenance operation failed"
    });
  }
  
  if (err.name === 'BackupError') {
    return res.status(500).json({
      success: false,
      message: err.message || "Backup operation failed"
    });
  }
  
  if (err.code && err.code.startsWith('ER_')) {
    return res.status(500).json({
      success: false,
      message: "Database error occurred during operation"
    });
  }
  
  res.status(err.status || 500).json({
    success: false,
    message: "Internal server error in system health routes",
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = router;