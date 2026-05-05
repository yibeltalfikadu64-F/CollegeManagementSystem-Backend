const express = require('express');
const router = express.Router();
const SystemLogger = require('../utils/logger');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require("../middleware/roleMiddleware");
const dbConnection = require("../db/dbConfig");

// Validation middleware for query parameters
const validateLogQuery = (req, res, next) => {
  const { page, limit, severity, start_date, end_date, resource, action, user_id } = req.query;
  
  // Validate pagination
  if (page && (isNaN(parseInt(page)) || parseInt(page) < 1)) {
    return res.status(400).json({
      success: false,
      message: "Page must be a positive number"
    });
  }
  
  if (limit && (isNaN(parseInt(limit)) || parseInt(limit) < 1 || parseInt(limit) > 100)) {
    return res.status(400).json({
      success: false,
      message: "Limit must be between 1 and 100"
    });
  }
  
  // Validate severity
  if (severity && !['INFO', 'WARN', 'ERROR', 'DEBUG'].includes(severity)) {
    return res.status(400).json({
      success: false,
      message: "Invalid severity level"
    });
  }
  
  // Validate dates
  if (start_date && isNaN(Date.parse(start_date))) {
    return res.status(400).json({
      success: false,
      message: "Invalid start date format"
    });
  }
  
  if (end_date && isNaN(Date.parse(end_date))) {
    return res.status(400).json({
      success: false,
      message: "Invalid end date format"
    });
  }
  
  // Validate user ID
  if (user_id && isNaN(parseInt(user_id))) {
    return res.status(400).json({
      success: false,
      message: "Invalid user ID"
    });
  }
  
  next();
};

// Validation middleware for delete logs
const validateDeleteLogs = (req, res, next) => {
  const { deleteAll, daysToKeep, severity, resource } = req.body;
  
  // At least one criteria should be provided
  if (!deleteAll && !daysToKeep && !severity && !resource) {
    return res.status(400).json({
      success: false,
      message: "Please provide at least one deletion criteria"
    });
  }
  
  // Validate daysToKeep
  if (daysToKeep && (isNaN(parseInt(daysToKeep)) || parseInt(daysToKeep) < 1)) {
    return res.status(400).json({
      success: false,
      message: "Days to keep must be a positive number"
    });
  }
  
  // Validate severity
  if (severity && !['INFO', 'WARN', 'ERROR', 'DEBUG'].includes(severity)) {
    return res.status(400).json({
      success: false,
      message: "Invalid severity level"
    });
  }
  
  // Validate resource
  if (resource && resource.trim() === '') {
    return res.status(400).json({
      success: false,
      message: "Resource name cannot be empty"
    });
  }
  
  // Prevent deleting all logs without confirmation
  if (deleteAll && !req.body.confirmDelete) {
    return res.status(400).json({
      success: false,
      message: "Please confirm deletion of all logs"
    });
  }
  
  next();
};

// Validation middleware for export
const validateExportQuery = (req, res, next) => {
  const { format } = req.query;
  
  if (format && !['json', 'csv', 'pdf'].includes(format)) {
    return res.status(400).json({
      success: false,
      message: "Invalid export format. Must be json, csv, or pdf"
    });
  }
  
  next();
};

// =============================================
// LOG RETRIEVAL ROUTES
// =============================================

// GET /api/admin/logs
// Query: ?page=1&limit=50&severity=ERROR&start_date=2024-01-01&end_date=2024-12-31&resource=courses&action=create&user_id=1
router.get(
  '/logs',
  authMiddleware,
  roleMiddleware(["admin", "hr"]),
  validateLogQuery,
  async (req, res) => {
    try {
      const logs = await SystemLogger.getLogs(req.query);
      res.json({
        success: true,
        data: logs,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      console.error("Error fetching logs:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch logs",
        error: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  }
);

// GET /api/admin/logs/stats
// Query: ?start_date=2024-01-01&end_date=2024-12-31
router.get(
  '/logs/stats',
  authMiddleware,
  roleMiddleware(["admin", "hr"]),
  validateLogQuery,
  async (req, res) => {
    try {
      const stats = await SystemLogger.getLogStats(req.query.start_date, req.query.end_date);
      res.json({
        success: true,
        data: stats,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      console.error("Error fetching log statistics:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch log statistics",
        error: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  }
);

// GET /api/admin/logs/:logId
router.get(
  '/logs/:logId',
  authMiddleware,
  roleMiddleware(["admin", "hr"]),
  async (req, res) => {
    try {
      const { logId } = req.params;
      
      if (isNaN(parseInt(logId))) {
        return res.status(400).json({
          success: false,
          message: "Invalid log ID"
        });
      }
      
      const [logs] = await dbConnection.execute(
        "SELECT * FROM system_logs WHERE log_id = ?",
        [logId]
      );
      
      if (logs.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Log entry not found"
        });
      }
      
      res.json({
        success: true,
        data: logs[0]
      });
    } catch (error) {
      console.error("Error fetching log:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch log entry",
        error: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  }
);

// =============================================
// LOG MANAGEMENT ROUTES
// =============================================

// DELETE /api/admin/logs/delete
router.delete(
  '/logs/delete',
  authMiddleware,
  roleMiddleware(["admin"]),
  validateDeleteLogs,
  async (req, res) => {
    try {
      const { deleteAll, daysToKeep, severity, resource } = req.body;
      
      let query = "DELETE FROM system_logs WHERE 1=1";
      const queryParams = [];
      
      if (!deleteAll && daysToKeep) {
        const date = new Date();
        date.setDate(date.getDate() - parseInt(daysToKeep));
        query += " AND timestamp < ?";
        queryParams.push(date.toISOString());
      }
      
      if (severity) {
        query += " AND severity = ?";
        queryParams.push(severity);
      }
      
      if (resource) {
        query += " AND resource = ?";
        queryParams.push(resource);
      }
      
      const [result] = await dbConnection.execute(query, queryParams);
      
      // Log the deletion action
      await SystemLogger.log({
        user_id: req.user.id,
        action: 'delete_logs',
        resource: 'system_logs',
        description: `Deleted ${result.affectedRows} log entries`,
        severity: 'WARN'
      });
      
      res.status(200).json({
        success: true,
        message: "Logs deleted successfully",
        deletedCount: result.affectedRows,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      console.error("Error deleting logs:", error);
      res.status(500).json({
        success: false,
        message: "Failed to delete logs",
        error: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  }
);

// POST /api/admin/logs/archive
router.post(
  '/logs/archive',
  authMiddleware,
  roleMiddleware(["admin"]),
  async (req, res) => {
    try {
      const { daysToKeep = 90 } = req.body;
      
      // Archive logs older than specified days
      const date = new Date();
      date.setDate(date.getDate() - parseInt(daysToKeep));
      
      // Create archive table if not exists
      await dbConnection.execute(`
        CREATE TABLE IF NOT EXISTS system_logs_archive LIKE system_logs
      `);
      
      // Move old logs to archive
      const [result] = await dbConnection.execute(`
        INSERT INTO system_logs_archive 
        SELECT * FROM system_logs 
        WHERE timestamp < ?
      `, [date.toISOString()]);
      
      // Delete archived logs from main table
      await dbConnection.execute(`
        DELETE FROM system_logs 
        WHERE timestamp < ?
      `, [date.toISOString()]);
      
      // Log the archive action
      await SystemLogger.log({
        user_id: req.user.id,
        action: 'archive_logs',
        resource: 'system_logs',
        description: `Archived ${result.affectedRows} log entries`,
        severity: 'INFO'
      });
      
      res.json({
        success: true,
        message: "Logs archived successfully",
        archivedCount: result.affectedRows,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      console.error("Error archiving logs:", error);
      res.status(500).json({
        success: false,
        message: "Failed to archive logs",
        error: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  }
);

// =============================================
// LOG EXPORT ROUTES
// =============================================

// GET /api/admin/logs/export
// Query: ?format=json&start_date=2024-01-01&end_date=2024-12-31
router.get(
  '/logs/export',
  authMiddleware,
  roleMiddleware(["admin", "hr"]),
  validateLogQuery,
  validateExportQuery,
  async (req, res) => {
    try {
      const logs = await SystemLogger.getLogs({ ...req.query, limit: 1000 });
      const format = req.query.format || 'json';
      
      if (format === 'csv') {
        // Convert to CSV
        const csv = convertToCSV(logs.data || logs);
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename=system_logs.csv');
        res.send(csv);
      } else {
        // Default JSON
        res.setHeader('Content-Disposition', 'attachment; filename=system_logs.json');
        res.json({
          success: true,
          data: logs,
          exported_at: new Date().toISOString()
        });
      }
    } catch (error) {
      console.error("Error exporting logs:", error);
      res.status(500).json({
        success: false,
        message: "Failed to export logs",
        error: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  }
);

// =============================================
// HELPER FUNCTION
// =============================================

function convertToCSV(data) {
  if (!data || data.length === 0) return '';
  
  const headers = Object.keys(data[0]);
  const csvRows = [];
  
  // Add headers
  csvRows.push(headers.join(','));
  
  // Add data rows
  for (const row of data) {
    const values = headers.map(header => {
      const value = row[header];
      // Escape quotes and wrap in quotes if contains comma
      const escaped = String(value || '').replace(/"/g, '""');
      return `"${escaped}"`;
    });
    csvRows.push(values.join(','));
  }
  
  return csvRows.join('\n');
}

// =============================================
// ERROR HANDLING
// =============================================

router.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found in system log routes`,
    available_routes: [
      "GET /api/admin/logs",
      "GET /api/admin/logs/stats",
      "GET /api/admin/logs/:logId",
      "DELETE /api/admin/logs/delete",
      "POST /api/admin/logs/archive",
      "GET /api/admin/logs/export"
    ]
  });
});

router.use((err, req, res, next) => {
  console.error("Log Route Error:", err);
  
  if (err.name === 'UnauthorizedError' || err.status === 401) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized access"
    });
  }
  
  if (err.name === 'ForbiddenError' || err.status === 403) {
    return res.status(403).json({
      success: false,
      message: "Insufficient permissions. Admin access required."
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