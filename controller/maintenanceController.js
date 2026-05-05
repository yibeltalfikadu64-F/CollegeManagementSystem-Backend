const dbConnection = require("../db/dbConfig");
const SystemLogger = require("../utils/logger");

/**
 * Get maintenance status for all dashboards
 * GET /api/maintenance/status
 */
const getMaintenanceStatus = async (req, res) => {
  try {
    const [results] = await dbConnection.execute(
      `SELECT dashboard_name, under_maintenance, maintenance_message, 
              start_time, end_time, updated_by, updated_at
       FROM dashboard_maintenance
       ORDER BY dashboard_name`
    );

    res.json({
      success: true,
      data: results,
      count: results.length,
    });
  } catch (error) {
    console.error("Error fetching maintenance status:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch maintenance status",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Check if a specific dashboard is under maintenance
 * GET /api/maintenance/status/:dashboard_name
 */
const checkDashboardStatus = async (req, res) => {
  try {
    const { dashboard_name } = req.params;

    const [results] = await dbConnection.execute(
      `SELECT dashboard_name, under_maintenance, maintenance_message,
              start_time, end_time, updated_at
       FROM dashboard_maintenance 
       WHERE dashboard_name = ?`,
      [dashboard_name]
    );

    if (results.length === 0) {
      return res.json({
        success: true,
        data: {
          dashboard_name,
          under_maintenance: false,
          maintenance_message: null,
          is_active: true,
          server_time: new Date().toISOString(),
        },
      });
    }

    const status = results[0];
    let is_under_maintenance = status.under_maintenance === 1;
    let current_message = status.maintenance_message;

    // Check scheduled maintenance
    if (status.start_time && status.end_time) {
      const now = new Date();
      const startTime = new Date(status.start_time);
      const endTime = new Date(status.end_time);

      if (now >= startTime && now <= endTime) {
        is_under_maintenance = true;
        if (!current_message) {
          current_message = `Scheduled maintenance from ${startTime.toLocaleString()} to ${endTime.toLocaleString()}`;
        }
      } else if (now > endTime && status.under_maintenance === 1) {
        // Auto-disable expired maintenance
        await dbConnection.execute(
          "UPDATE dashboard_maintenance SET under_maintenance = 0, updated_at = CURRENT_TIMESTAMP WHERE dashboard_name = ?",
          [dashboard_name]
        );
        is_under_maintenance = false;
      }
    }

    res.json({
      success: true,
      data: {
        ...status,
        under_maintenance: is_under_maintenance,
        maintenance_message: current_message,
        is_active: !is_under_maintenance,
        server_time: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("Error checking dashboard status:", error);
    res.status(500).json({
      success: false,
      message: "Failed to check dashboard status",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Toggle maintenance mode for a dashboard
 * POST /api/maintenance/toggle/:dashboard_name
 */
const toggleMaintenance = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { dashboard_name } = req.params;
    const { under_maintenance, maintenance_message, start_time, end_time } = req.body;
    const user_id = req.user?.id;
    const username = req.user?.username;

    // Validate dashboard name
    const validDashboards = [
      'admin_dashboard', 'teacher_dashboard', 'student_dashboard',
      'department_head_dashboard', 'dean_dashboard', 'registrar_dashboard'
    ];

    if (!validDashboards.includes(dashboard_name)) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Invalid dashboard name. Must be one of: ${validDashboards.join(', ')}`,
      });
    }

    // Check if record exists
    const [existing] = await connection.execute(
      "SELECT id FROM dashboard_maintenance WHERE dashboard_name = ?",
      [dashboard_name]
    );

    if (existing.length === 0) {
      await connection.execute(
        `INSERT INTO dashboard_maintenance 
         (dashboard_name, under_maintenance, maintenance_message, start_time, end_time, updated_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [dashboard_name, under_maintenance ? 1 : 0, maintenance_message || null, start_time || null, end_time || null, user_id || null]
      );
    } else {
      await connection.execute(
        `UPDATE dashboard_maintenance 
         SET under_maintenance = ?, maintenance_message = ?, start_time = ?, end_time = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
         WHERE dashboard_name = ?`,
        [under_maintenance ? 1 : 0, maintenance_message || null, start_time || null, end_time || null, user_id || null, dashboard_name]
      );
    }

    await connection.commit();

    // Log the action
    await SystemLogger.logAction({
      user_id,
      username,
      action: under_maintenance ? "MAINTENANCE_ENABLED" : "MAINTENANCE_DISABLED",
      resource: "dashboard_maintenance",
      resource_id: dashboard_name,
      description: `${under_maintenance ? "Enabled" : "Disabled"} maintenance for ${dashboard_name}`,
      ip_address: req.ip,
      user_agent: req.get("User-Agent"),
      severity: under_maintenance ? "WARN" : "INFO",
    });

    res.json({
      success: true,
      message: `Maintenance mode ${under_maintenance ? "enabled" : "disabled"} for ${dashboard_name}`,
      data: {
        dashboard_name,
        under_maintenance,
        maintenance_message,
        start_time,
        end_time,
        updated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    await connection.rollback();
    console.error("Error toggling maintenance:", error);

    await SystemLogger.logError(
      req.user,
      "dashboard_maintenance",
      "Failed to toggle maintenance mode",
      error,
      req.ip,
      req.get("User-Agent")
    );

    res.status(500).json({
      success: false,
      message: "Failed to toggle maintenance mode",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Bulk update maintenance status
 * POST /api/maintenance/bulk-update
 */
const bulkUpdateMaintenance = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { dashboards } = req.body;
    const user_id = req.user?.id;
    const username = req.user?.username;

    if (!Array.isArray(dashboards) || dashboards.length === 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Dashboards array is required",
      });
    }

    const results = [];

    for (const dashboard of dashboards) {
      const { dashboard_name, under_maintenance, maintenance_message, start_time, end_time } = dashboard;

      const [existing] = await connection.execute(
        "SELECT id FROM dashboard_maintenance WHERE dashboard_name = ?",
        [dashboard_name]
      );

      if (existing.length === 0) {
        await connection.execute(
          `INSERT INTO dashboard_maintenance 
           (dashboard_name, under_maintenance, maintenance_message, start_time, end_time, updated_by)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [dashboard_name, under_maintenance ? 1 : 0, maintenance_message || null, start_time || null, end_time || null, user_id || null]
        );
      } else {
        await connection.execute(
          `UPDATE dashboard_maintenance 
           SET under_maintenance = ?, maintenance_message = ?, start_time = ?, end_time = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
           WHERE dashboard_name = ?`,
          [under_maintenance ? 1 : 0, maintenance_message || null, start_time || null, end_time || null, user_id || null, dashboard_name]
        );
      }

      results.push({ dashboard_name, under_maintenance, updated: true });
    }

    await connection.commit();

    await SystemLogger.logAction({
      user_id,
      username,
      action: "BULK_MAINTENANCE_UPDATE",
      resource: "dashboard_maintenance",
      description: `Bulk updated maintenance for ${results.length} dashboards`,
      ip_address: req.ip,
      user_agent: req.get("User-Agent"),
      severity: "INFO",
    });

    res.json({
      success: true,
      message: `Updated maintenance status for ${results.length} dashboard(s)`,
      data: results,
    });
  } catch (error) {
    await connection.rollback();
    console.error("Error in bulk update:", error);

    await SystemLogger.logError(
      req.user,
      "dashboard_maintenance",
      "Failed to bulk update maintenance",
      error,
      req.ip,
      req.get("User-Agent")
    );

    res.status(500).json({
      success: false,
      message: "Failed to update maintenance status",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Get maintenance history
 * GET /api/maintenance/history
 */
const getMaintenanceHistory = async (req, res) => {
  try {
    const [history] = await dbConnection.execute(
      `SELECT dm.*, u.username as updated_by_username
       FROM dashboard_maintenance dm
       LEFT JOIN users u ON dm.updated_by = u.id
       ORDER BY dm.updated_at DESC
       LIMIT 100`
    );

    res.json({
      success: true,
      data: history,
    });
  } catch (error) {
    console.error("Error fetching maintenance history:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch maintenance history",
    });
  }
};

/**
 * Schedule maintenance
 * POST /api/maintenance/schedule
 */
const scheduleMaintenance = async (req, res) => {
  try {
    const { dashboard_name, maintenance_message, start_time, end_time } = req.body;
    const user_id = req.user?.id;

    if (!dashboard_name || !start_time || !end_time) {
      return res.status(400).json({
        success: false,
        message: "Dashboard name, start time, and end time are required",
      });
    }

    const [existing] = await dbConnection.execute(
      "SELECT id FROM dashboard_maintenance WHERE dashboard_name = ?",
      [dashboard_name]
    );

    if (existing.length === 0) {
      await dbConnection.execute(
        `INSERT INTO dashboard_maintenance 
         (dashboard_name, under_maintenance, maintenance_message, start_time, end_time, updated_by)
         VALUES (?, 0, ?, ?, ?, ?)`,
        [dashboard_name, maintenance_message, start_time, end_time, user_id]
      );
    } else {
      await dbConnection.execute(
        `UPDATE dashboard_maintenance 
         SET maintenance_message = ?, start_time = ?, end_time = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
         WHERE dashboard_name = ?`,
        [maintenance_message, start_time, end_time, user_id, dashboard_name]
      );
    }

    await SystemLogger.logAction({
      user_id,
      username: req.user?.username,
      action: "MAINTENANCE_SCHEDULED",
      resource: "dashboard_maintenance",
      resource_id: dashboard_name,
      description: `Scheduled maintenance for ${dashboard_name} from ${start_time} to ${end_time}`,
      severity: "INFO",
    });

    res.json({
      success: true,
      message: `Maintenance scheduled for ${dashboard_name}`,
      data: { dashboard_name, maintenance_message, start_time, end_time },
    });
  } catch (error) {
    console.error("Error scheduling maintenance:", error);
    res.status(500).json({
      success: false,
      message: "Failed to schedule maintenance",
    });
  }
};

/**
 * Cancel scheduled maintenance
 * DELETE /api/maintenance/schedule/:schedule_id
 */
const cancelScheduledMaintenance = async (req, res) => {
  try {
    const { schedule_id } = req.params;

    await dbConnection.execute(
      "UPDATE dashboard_maintenance SET start_time = NULL, end_time = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [schedule_id]
    );

    res.json({
      success: true,
      message: "Scheduled maintenance cancelled",
    });
  } catch (error) {
    console.error("Error cancelling maintenance:", error);
    res.status(500).json({
      success: false,
      message: "Failed to cancel maintenance",
    });
  }
};

/**
 * Get active maintenance
 * GET /api/maintenance/active
 */
const getActiveMaintenance = async (req, res) => {
  try {
    const [active] = await dbConnection.execute(
      `SELECT * FROM dashboard_maintenance 
       WHERE under_maintenance = 1 
       OR (start_time IS NOT NULL AND end_time IS NOT NULL AND NOW() BETWEEN start_time AND end_time)`
    );

    res.json({
      success: true,
      data: active,
      count: active.length,
    });
  } catch (error) {
    console.error("Error fetching active maintenance:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch active maintenance",
    });
  }
};

module.exports = {
  getMaintenanceStatus,
  checkDashboardStatus,
  toggleMaintenance,
  bulkUpdateMaintenance,
  getMaintenanceHistory,
  scheduleMaintenance,
  cancelScheduledMaintenance,
  getActiveMaintenance,
};