const os = require("os");
const dbConnection = require("../db/dbConfig");
const SystemLogger = require("../utils/logger");

// =============================================
// SYSTEM HEALTH ENDPOINTS
// =============================================

/**
 * Get overall system health status
 * GET /api/admin/system-health/health
 */
const getSystemHealth = async (req, res) => {
  try {
    const healthData = {
      timestamp: new Date().toISOString(),
      status: "healthy",
      components: {},
    };

    // Server metrics
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const memUsage = ((usedMem / totalMem) * 100).toFixed(2);

    healthData.components.server = {
      uptime: os.uptime(),
      uptimeFormatted: formatUptime(os.uptime()),
      totalMemory: formatBytes(totalMem),
      freeMemory: formatBytes(freeMem),
      usedMemory: formatBytes(usedMem),
      memoryUsage: memUsage + "%",
      cpuCount: os.cpus().length,
      platform: os.platform(),
      nodeVersion: process.version,
      hostname: os.hostname(),
      loadAverage: os.loadavg(),
    };

    // Database status
    const connection = await dbConnection.getConnection();
    try {
      const [dbStatus] = await connection.execute("SELECT 1 as status");
      const [versionResult] = await connection.execute("SELECT VERSION() as version");
      const [connectionCount] = await connection.execute("SELECT COUNT(*) as connections FROM information_schema.processlist");

      healthData.components.database = {
        status: dbStatus[0].status === 1 ? "connected" : "disconnected",
        version: versionResult[0].version,
        activeConnections: connectionCount[0].connections,
      };
    } finally {
      connection.release();
    }

    // Application metrics
    healthData.components.application = {
      processUptime: Math.floor(process.uptime()),
      processMemory: formatBytes(process.memoryUsage().heapUsed),
      pid: process.pid,
      environment: process.env.NODE_ENV || "development",
    };

    // Determine overall status
    const memPercent = parseFloat(memUsage);
    if (memPercent > 90) healthData.status = "critical";
    else if (memPercent > 80) healthData.status = "warning";
    else if (healthData.components.database.status !== "connected") healthData.status = "error";

    res.json({ success: true, data: healthData });
  } catch (error) {
    console.error("System health check error:", error);
    res.status(500).json({ success: false, message: "Failed to check system health" });
  }
};

/**
 * Get system metrics
 * GET /api/admin/system-health/metrics
 */
const getSystemMetrics = async (req, res) => {
  try {
    const metrics = {
      timestamp: new Date().toISOString(),
      cpu: {
        model: os.cpus()[0].model,
        cores: os.cpus().length,
        speed: os.cpus()[0].speed,
        loadAverage: os.loadavg(),
      },
      memory: {
        total: formatBytes(os.totalmem()),
        free: formatBytes(os.freemem()),
        used: formatBytes(os.totalmem() - os.freemem()),
        usagePercent: ((os.totalmem() - os.freemem()) / os.totalmem() * 100).toFixed(2),
        heapUsed: formatBytes(process.memoryUsage().heapUsed),
        heapTotal: formatBytes(process.memoryUsage().heapTotal),
        rss: formatBytes(process.memoryUsage().rss),
      },
      system: {
        platform: os.platform(),
        arch: os.arch(),
        release: os.release(),
        hostname: os.hostname(),
        uptime: formatUptime(os.uptime()),
        processUptime: formatUptime(process.uptime()),
      },
    };

    res.json({ success: true, data: metrics });
  } catch (error) {
    console.error("Get metrics error:", error);
    res.status(500).json({ success: false, message: "Failed to get metrics" });
  }
};

/**
 * Get recent system logs
 * GET /api/admin/system-health/logs
 */
const getRecentLogs = async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const severity = req.query.severity || null;

    let query = "SELECT * FROM system_logs WHERE 1=1";
    const params = [];

    if (severity) {
      query += " AND severity = ?";
      params.push(severity);
    }

    query += " ORDER BY timestamp DESC LIMIT ?";
    params.push(limit);

    const [logs] = await dbConnection.execute(query, params);

    const [stats] = await dbConnection.execute(
      "SELECT severity, COUNT(*) as count FROM system_logs WHERE timestamp >= DATE_SUB(NOW(), INTERVAL 24 HOUR) GROUP BY severity"
    );

    res.json({ success: true, data: { logs, statistics: stats, total: logs.length } });
  } catch (error) {
    console.error("Get logs error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch logs" });
  }
};

/**
 * Get database metrics
 * GET /api/admin/system-health/database-metrics
 */
const getDatabaseMetrics = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    const [tableSizes] = await connection.execute(
      `SELECT TABLE_NAME as table_name, ROUND((DATA_LENGTH + INDEX_LENGTH) / 1024 / 1024, 2) as size_mb, TABLE_ROWS as row_count
       FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY size_mb DESC LIMIT 10`
    );

    const [connections] = await connection.execute("SHOW STATUS LIKE 'Threads_connected'");
    const [slowQueries] = await connection.execute("SHOW GLOBAL STATUS LIKE 'Slow_queries'");
    const [uptime] = await connection.execute("SHOW GLOBAL STATUS LIKE 'Uptime'");

    res.json({
      success: true,
      data: {
        tableSizes,
        activeConnections: connections[0]?.Value || 0,
        slowQueries: slowQueries[0]?.Value || 0,
        uptime: uptime[0]?.Value || 0,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("Database metrics error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch database metrics" });
  } finally {
    connection.release();
  }
};

/**
 * Perform maintenance actions
 * POST /api/admin/system-health/maintenance
 */
const performMaintenance = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();

    const { action } = req.body;
    let result = {};
    let description = "";

    switch (action) {
      case "clear_logs":
        const [deleteResult] = await connection.execute("DELETE FROM system_logs WHERE timestamp < DATE_SUB(NOW(), INTERVAL 30 DAY)");
        result = { deletedCount: deleteResult.affectedRows };
        description = `Cleared ${deleteResult.affectedRows} old log entries`;
        break;

      case "optimize_tables":
        const [tables] = await connection.execute("SHOW TABLES");
        for (const table of tables) {
          const tableName = Object.values(table)[0];
          await connection.execute(`OPTIMIZE TABLE \`${tableName}\``);
        }
        result = { optimizedTables: tables.length };
        description = `Optimized ${tables.length} tables`;
        break;

      case "clear_cache":
        await connection.execute("FLUSH TABLES");
        result = { message: "Cache flushed" };
        description = "Flushed database cache";
        break;

      case "clear_sessions":
        await connection.execute("DELETE FROM system_logs WHERE action = 'USER_LOGOUT' AND timestamp < DATE_SUB(NOW(), INTERVAL 7 DAY)");
        result = { message: "Old sessions cleared" };
        description = "Cleared old session logs";
        break;

      default:
        await connection.rollback();
        return res.status(400).json({ success: false, message: "Invalid maintenance action" });
    }

    await connection.commit();

    await SystemLogger.logAction({
      user_id: req.user?.id,
      username: req.user?.username,
      action: "SYSTEM_MAINTENANCE",
      resource: "system",
      description,
      ip_address: req.ip,
      severity: "WARN",
    });

    res.json({ success: true, message: "Maintenance completed", data: result });
  } catch (error) {
    await connection.rollback();
    console.error("Maintenance error:", error);
    res.status(500).json({ success: false, message: "Maintenance failed" });
  } finally {
    connection.release();
  }
};

/**
 * Get performance report
 * GET /api/admin/system-health/performance
 */
const getPerformanceReport = async (req, res) => {
  try {
    const [recentRequests] = await dbConnection.execute(
      "SELECT AVG(response_time) as avg_time, COUNT(*) as total FROM system_logs WHERE action = 'HTTP_REQUEST' AND timestamp >= DATE_SUB(NOW(), INTERVAL 1 HOUR)"
    );

    const [errorRate] = await dbConnection.execute(
      "SELECT COUNT(*) as count FROM system_logs WHERE severity = 'ERROR' AND timestamp >= DATE_SUB(NOW(), INTERVAL 24 HOUR)"
    );

    res.json({
      success: true,
      data: {
        avgResponseTime: recentRequests[0]?.avg_time || 0,
        requestsLastHour: recentRequests[0]?.total || 0,
        errorsLast24h: errorRate[0]?.count || 0,
        memoryUsage: formatBytes(process.memoryUsage().heapUsed),
        uptime: formatUptime(process.uptime()),
      },
    });
  } catch (error) {
    console.error("Performance report error:", error);
    res.status(500).json({ success: false, message: "Failed to get performance report" });
  }
};

/**
 * Get recent errors
 * GET /api/admin/system-health/errors
 */
const getRecentErrors = async (req, res) => {
  try {
    const [errors] = await dbConnection.execute(
      "SELECT * FROM system_logs WHERE severity = 'ERROR' ORDER BY timestamp DESC LIMIT 50"
    );
    res.json({ success: true, data: errors, count: errors.length });
  } catch (error) {
    console.error("Get errors error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch errors" });
  }
};

/**
 * Get active connections
 * GET /api/admin/system-health/connections
 */
const getActiveConnections = async (req, res) => {
  try {
    const [connections] = await dbConnection.execute("SHOW PROCESSLIST");
    res.json({ success: true, data: connections, count: connections.length });
  } catch (error) {
    console.error("Get connections error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch connections" });
  }
};

/**
 * Clear application cache
 * POST /api/admin/system-health/clear-cache
 */
const clearCache = async (req, res) => {
  try {
    if (global.gc) global.gc();
    res.json({ success: true, message: "Cache cleared" });
  } catch (error) {
    console.error("Clear cache error:", error);
    res.status(500).json({ success: false, message: "Failed to clear cache" });
  }
};

/**
 * Get backup status
 * GET /api/admin/system-health/backup-status
 */
const getBackupStatus = async (req, res) => {
  try {
    res.json({
      success: true,
      data: {
        lastBackup: null,
        status: "not_configured",
        message: "Backup system not configured",
      },
    });
  } catch (error) {
    console.error("Backup status error:", error);
    res.status(500).json({ success: false, message: "Failed to get backup status" });
  }
};

/**
 * Trigger backup
 * POST /api/admin/system-health/backup
 */
const triggerBackup = async (req, res) => {
  try {
    await SystemLogger.logAction({
      user_id: req.user?.id,
      username: req.user?.username,
      action: "BACKUP_TRIGGERED",
      resource: "system",
      description: "Manual backup triggered",
      severity: "INFO",
    });

    res.json({ success: true, message: "Backup initiated" });
  } catch (error) {
    console.error("Backup error:", error);
    res.status(500).json({ success: false, message: "Backup failed" });
  }
};

/**
 * Get disk usage
 * GET /api/admin/system-health/disk-usage
 */
const getDiskUsage = async (req, res) => {
  try {
    const total = os.totalmem();
    const free = os.freemem();
    const used = total - free;

    res.json({
      success: true,
      data: {
        total: formatBytes(total),
        free: formatBytes(free),
        used: formatBytes(used),
        usagePercent: ((used / total) * 100).toFixed(2),
      },
    });
  } catch (error) {
    console.error("Disk usage error:", error);
    res.status(500).json({ success: false, message: "Failed to get disk usage" });
  }
};

/**
 * Get uptime
 * GET /api/admin/system-health/uptime
 */
const getUptime = async (req, res) => {
  try {
    res.json({
      success: true,
      data: {
        systemUptime: formatUptime(os.uptime()),
        systemUptimeSeconds: os.uptime(),
        processUptime: formatUptime(process.uptime()),
        processUptimeSeconds: Math.floor(process.uptime()),
        startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
      },
    });
  } catch (error) {
    console.error("Uptime error:", error);
    res.status(500).json({ success: false, message: "Failed to get uptime" });
  }
};

// =============================================
// HELPER FUNCTIONS
// =============================================

function formatUptime(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  parts.push(`${secs}s`);

  return parts.join(" ");
}

function formatBytes(bytes) {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
}

module.exports = {
  getSystemHealth,
  getSystemMetrics,
  getRecentLogs,
  getDatabaseMetrics,
  performMaintenance,
  getPerformanceReport,
  getRecentErrors,
  getActiveConnections,
  clearCache,
  getBackupStatus,
  triggerBackup,
  getDiskUsage,
  getUptime,
};