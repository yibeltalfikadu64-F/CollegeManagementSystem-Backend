const dbConnection = require("../db/dbConfig");

class SystemLogger {
  /**
   * Log user actions
   * @param {Object} params - Log parameters
   * @returns {Number|null} Insert ID or null if failed
   */
  static async logAction({
    user_id = null,
    username = null,
    email = null,
    action,
    resource,
    resource_id = null,
    description = null,
    ip_address = null,
    user_agent = null,
    request_method = null,
    request_url = null,
    status_code = null,
    response_time = null,
    old_values = null,
    new_values = null,
    severity = "INFO",
  }) {
    try {
      // Validate required fields
      if (!action || !resource) {
        console.warn("Logging failed: action and resource are required");
        return null;
      }

      // Truncate long values
      const maxLength = 5000;
      const truncate = (str) => {
        if (str && str.length > maxLength) {
          return str.substring(0, maxLength) + "... [truncated]";
        }
        return str;
      };

      const [result] = await dbConnection.execute(
        `INSERT INTO system_logs 
         (user_id, username, email, action, resource, resource_id, description,
          ip_address, user_agent, request_method, request_url, status_code,
          response_time, old_values, new_values, severity) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          user_id,
          username,
          email,
          action,
          resource,
          resource_id,
          truncate(description),
          ip_address,
          truncate(user_agent),
          request_method,
          truncate(request_url),
          status_code !== undefined ? parseInt(status_code) : null,
          response_time !== undefined ? parseInt(response_time) : null,
          old_values ? JSON.stringify(old_values).substring(0, maxLength) : null,
          new_values ? JSON.stringify(new_values).substring(0, maxLength) : null,
          severity,
        ]
      );

      // Log to console in development
      if (process.env.NODE_ENV === 'development' && severity !== 'DEBUG') {
        const logMethod = severity === 'ERROR' ? 'error' : 
                         severity === 'WARN' ? 'warn' : 'log';
        console[logMethod](`[${severity}] ${action} - ${resource} - ${description || 'No description'}`);
      }

      return result.insertId;
    } catch (error) {
      console.error("Logging failed:", error.message);
      // Don't throw error to avoid breaking the main functionality
      return null;
    }
  }

  /**
   * Log debug information
   */
  static async logDebug(message, data = null) {
    return await this.logAction({
      action: "DEBUG",
      resource: "system",
      description: message,
      new_values: data,
      severity: "DEBUG",
    });
  }

  /**
   * Log system information
   */
  static async logInfo(message, data = null) {
    return await this.logAction({
      action: "SYSTEM_INFO",
      resource: "system",
      description: message,
      new_values: data,
      severity: "INFO",
    });
  }

  /**
   * Log system warning
   */
  static async logWarning(message, data = null) {
    return await this.logAction({
      action: "SYSTEM_WARNING",
      resource: "system",
      description: message,
      new_values: data,
      severity: "WARN",
    });
  }

  /**
   * Log login attempts
   */
  static async logLogin(user, ip_address, user_agent, status = "SUCCESS") {
    const severityMap = {
      SUCCESS: "INFO",
      FAILED: "WARN",
      BLOCKED: "ERROR",
      LOCKED: "ERROR"
    };

    return await this.logAction({
      user_id: user?.id || null,
      username: user?.username || null,
      email: user?.email || null,
      action: `LOGIN_${status}`,
      resource: "authentication",
      resource_id: user?.id || null,
      description: `User login ${status.toLowerCase()}${status === 'FAILED' ? ` (Attempts: ${user?.failed_attempts || 0})` : ''}`,
      ip_address,
      user_agent,
      severity: severityMap[status] || "INFO",
    });
  }

  /**
   * Log user logout
   */
  static async logLogout(user, ip_address, user_agent) {
    return await this.logAction({
      user_id: user?.id || null,
      username: user?.username || null,
      email: user?.email || null,
      action: "USER_LOGOUT",
      resource: "authentication",
      resource_id: user?.id || null,
      description: "User logged out successfully",
      ip_address,
      user_agent,
      severity: "INFO",
    });
  }

  /**
   * Log password change
   */
  static async logPasswordChange(user, ip_address, user_agent, changeType = "USER_CHANGE") {
    return await this.logAction({
      user_id: user?.id || null,
      username: user?.username || null,
      email: user?.email || null,
      action: `PASSWORD_${changeType}`,
      resource: "authentication",
      resource_id: user?.id || null,
      description: `Password changed (${changeType.toLowerCase().replace('_', ' ')})`,
      ip_address,
      user_agent,
      severity: "WARN",
    });
  }

  /**
   * Log account lock/unlock
   */
  static async logAccountLock(user, ip_address, user_agent, isLocked = true) {
    return await this.logAction({
      user_id: user?.id || null,
      username: user?.username || null,
      email: user?.email || null,
      action: isLocked ? "ACCOUNT_LOCKED" : "ACCOUNT_UNLOCKED",
      resource: "authentication",
      resource_id: user?.id || null,
      description: `Account ${isLocked ? 'locked' : 'unlocked'} ${isLocked ? 'due to multiple failed attempts' : 'by administrator'}`,
      ip_address,
      user_agent,
      severity: isLocked ? "ERROR" : "WARN",
    });
  }

  /**
   * Log CRUD operations
   */
  static async logCreate(user, resource, resource_id, new_values, ip_address = null, user_agent = null) {
    return await this.logAction({
      user_id: user?.id || null,
      username: user?.username || null,
      email: user?.email || null,
      action: "CREATE",
      resource,
      resource_id,
      description: `Created new ${resource}${resource_id ? ` (ID: ${resource_id})` : ''}`,
      ip_address,
      user_agent,
      new_values,
      severity: "INFO",
    });
  }

  static async logUpdate(user, resource, resource_id, old_values, new_values, ip_address = null, user_agent = null) {
    // Calculate what changed
    let changes = null;
    if (old_values && new_values) {
      changes = this.getChanges(old_values, new_values);
    }

    return await this.logAction({
      user_id: user?.id || null,
      username: user?.username || null,
      email: user?.email || null,
      action: "UPDATE",
      resource,
      resource_id,
      description: `Updated ${resource}${changes ? ` - Changed: ${changes.join(', ')}` : ''}`,
      ip_address,
      user_agent,
      old_values,
      new_values,
      severity: "INFO",
    });
  }

  static async logDelete(user, resource, resource_id, old_values, ip_address = null, user_agent = null) {
    return await this.logAction({
      user_id: user?.id || null,
      username: user?.username || null,
      email: user?.email || null,
      action: "DELETE",
      resource,
      resource_id,
      description: `Deleted ${resource} (ID: ${resource_id})`,
      ip_address,
      user_agent,
      old_values,
      severity: "WARN",
    });
  }

  /**
   * Log bulk operations
   */
  static async logBulkOperation(user, action, resource, count, ip_address = null, user_agent = null) {
    return await this.logAction({
      user_id: user?.id || null,
      username: user?.username || null,
      email: user?.email || null,
      action: `BULK_${action}`,
      resource,
      description: `Bulk ${action.toLowerCase()} - ${count} ${resource}(s) affected`,
      ip_address,
      user_agent,
      new_values: { count },
      severity: "WARN",
    });
  }

  /**
   * Log errors with stack trace
   */
  static async logError(user, resource, description, error, ip_address = null, user_agent = null) {
    return await this.logAction({
      user_id: user?.id || null,
      username: user?.username || null,
      email: user?.email || null,
      action: "ERROR",
      resource,
      description: `${description}: ${error.message}`,
      ip_address,
      user_agent,
      new_values: {
        error_name: error.name,
        error_message: error.message,
        error_stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
      },
      severity: "ERROR",
    });
  }

  /**
   * Log security events
   */
  static async logSecurityEvent(user, event, description, ip_address = null, user_agent = null) {
    return await this.logAction({
      user_id: user?.id || null,
      username: user?.username || null,
      email: user?.email || null,
      action: `SECURITY_${event}`,
      resource: "security",
      description,
      ip_address,
      user_agent,
      severity: "WARN",
    });
  }

  /**
   * Log performance metrics
   */
  static async logPerformance(resource, operation, response_time, metadata = null) {
    return await this.logAction({
      action: "PERFORMANCE",
      resource,
      description: `${operation} took ${response_time}ms`,
      response_time,
      new_values: metadata,
      severity: response_time > 1000 ? "WARN" : response_time > 5000 ? "ERROR" : "INFO",
    });
  }

  /**
   * Log email notifications
   */
  static async logEmail(recipient, subject, status = "SENT", error = null) {
    return await this.logAction({
      action: `EMAIL_${status}`,
      resource: "email",
      description: `Email ${status.toLowerCase()} to ${recipient}: ${subject}`,
      new_values: error ? { error: error.message } : null,
      severity: status === "FAILED" ? "ERROR" : "INFO",
    });
  }

  /**
   * Get changes between old and new values
   */
  static getChanges(oldValues, newValues) {
    const changes = [];
    
    if (typeof oldValues === 'string') {
      try { oldValues = JSON.parse(oldValues); } catch (e) { oldValues = {}; }
    }
    if (typeof newValues === 'string') {
      try { newValues = JSON.parse(newValues); } catch (e) { newValues = {}; }
    }

    if (typeof oldValues !== 'object' || typeof newValues !== 'object') {
      return null;
    }

    for (const key in newValues) {
      if (oldValues[key] !== newValues[key]) {
        changes.push(key);
      }
    }
    
    return changes.length > 0 ? changes : null;
  }

  /**
   * Get logs with advanced filtering
   */
  static async getLogs(filters = {}) {
    const {
      user_id,
      username,
      action,
      resource,
      resource_id,
      severity,
      search,
      start_date,
      end_date,
      page = 1,
      limit = 50,
      sort_by = 'timestamp',
      sort_order = 'DESC',
    } = filters;

    // Validate sort parameters
    const validSortFields = ['log_id', 'timestamp', 'severity', 'action', 'resource', 'user_id', 'response_time'];
    const validSortOrders = ['ASC', 'DESC'];
    
    const sortField = validSortFields.includes(sort_by) ? sort_by : 'timestamp';
    const sortOrder = validSortOrders.includes(sort_order?.toUpperCase()) ? sort_order.toUpperCase() : 'DESC';

    let query = `
      SELECT 
        log_id, user_id, username, email, action, resource, resource_id,
        description, ip_address, user_agent, request_method, request_url,
        status_code, response_time, 
        CASE 
          WHEN old_values IS NOT NULL THEN old_values 
          ELSE NULL 
        END as old_values,
        CASE 
          WHEN new_values IS NOT NULL THEN new_values 
          ELSE NULL 
        END as new_values,
        severity, timestamp
      FROM system_logs 
      WHERE 1=1
    `;
    const queryParams = [];

    // Apply filters
    if (user_id) {
      query += " AND user_id = ?";
      queryParams.push(parseInt(user_id));
    }
    if (username) {
      query += " AND username LIKE ?";
      queryParams.push(`%${username}%`);
    }
    if (action) {
      query += " AND action = ?";
      queryParams.push(action);
    }
    if (resource) {
      query += " AND resource = ?";
      queryParams.push(resource);
    }
    if (resource_id) {
      query += " AND resource_id = ?";
      queryParams.push(resource_id);
    }
    if (severity) {
      query += " AND severity = ?";
      queryParams.push(severity);
    }
    if (search) {
      query += " AND (description LIKE ? OR username LIKE ? OR email LIKE ?)";
      const searchPattern = `%${search}%`;
      queryParams.push(searchPattern, searchPattern, searchPattern);
    }
    if (start_date) {
      query += " AND timestamp >= ?";
      queryParams.push(start_date);
    }
    if (end_date) {
      query += " AND timestamp <= ?";
      queryParams.push(end_date);
    }

    // Count total records
    const countQuery = `SELECT COUNT(*) as total FROM (${query}) as filtered_logs`;
    const [countResult] = await dbConnection.execute(countQuery, queryParams);
    const total = countResult[0].total;

    // Apply sorting and pagination
    const offset = (parseInt(page) - 1) * parseInt(limit);
    query += ` ORDER BY ${sortField} ${sortOrder} LIMIT ? OFFSET ?`;
    queryParams.push(parseInt(limit), offset);

    const [logs] = await dbConnection.execute(query, queryParams);

    // Parse JSON fields
    const parsedLogs = logs.map((log) => {
      try {
        if (log.old_values && typeof log.old_values === 'string') {
          log.old_values = JSON.parse(log.old_values);
        }
      } catch (e) {
        // Keep as string if parsing fails
      }
      try {
        if (log.new_values && typeof log.new_values === 'string') {
          log.new_values = JSON.parse(log.new_values);
        }
      } catch (e) {
        // Keep as string if parsing fails
      }
      return log;
    });

    return {
      logs: parsedLogs,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit)),
        has_next: parseInt(page) * parseInt(limit) < total,
        has_previous: parseInt(page) > 1,
      },
    };
  }

  /**
   * Get log statistics with trend analysis
   */
  static async getLogStats(start_date = null, end_date = null) {
    const queryParams = [];
    let dateFilter = "";

    if (start_date) {
      dateFilter += " AND timestamp >= ?";
      queryParams.push(start_date);
    }
    if (end_date) {
      dateFilter += " AND timestamp <= ?";
      queryParams.push(end_date);
    }

    // Overall statistics
    const [stats] = await dbConnection.execute(`
      SELECT 
        COUNT(*) as total_logs,
        COUNT(DISTINCT user_id) as unique_users,
        SUM(CASE WHEN severity = 'ERROR' THEN 1 ELSE 0 END) as error_count,
        SUM(CASE WHEN severity = 'WARN' THEN 1 ELSE 0 END) as warn_count,
        SUM(CASE WHEN severity = 'INFO' THEN 1 ELSE 0 END) as info_count,
        SUM(CASE WHEN severity = 'DEBUG' THEN 1 ELSE 0 END) as debug_count,
        AVG(response_time) as avg_response_time,
        MAX(response_time) as max_response_time,
        MIN(response_time) as min_response_time
      FROM system_logs 
      WHERE 1=1 ${dateFilter}
    `, queryParams);

    // Top actions
    const [actionStats] = await dbConnection.execute(`
      SELECT 
        action,
        COUNT(*) as count,
        MIN(timestamp) as first_occurrence,
        MAX(timestamp) as last_occurrence
      FROM system_logs 
      WHERE 1=1 ${dateFilter}
      GROUP BY action 
      ORDER BY count DESC
      LIMIT 10
    `, queryParams);

    // Most active users
    const [userStats] = await dbConnection.execute(`
      SELECT 
        username,
        email,
        COUNT(*) as action_count,
        MAX(timestamp) as last_activity
      FROM system_logs 
      WHERE username IS NOT NULL ${dateFilter}
      GROUP BY username, email 
      ORDER BY action_count DESC
      LIMIT 10
    `, queryParams);

    // Hourly activity distribution
    const [hourlyStats] = await dbConnection.execute(`
      SELECT 
        HOUR(timestamp) as hour,
        COUNT(*) as count
      FROM system_logs 
      WHERE 1=1 ${dateFilter}
      GROUP BY HOUR(timestamp)
      ORDER BY hour
    `, queryParams);

    // Daily trend
    const [dailyTrend] = await dbConnection.execute(`
      SELECT 
        DATE(timestamp) as date,
        COUNT(*) as total,
        SUM(CASE WHEN severity = 'ERROR' THEN 1 ELSE 0 END) as errors,
        SUM(CASE WHEN severity = 'WARN' THEN 1 ELSE 0 END) as warnings
      FROM system_logs 
      WHERE 1=1 ${dateFilter}
      GROUP BY DATE(timestamp)
      ORDER BY date DESC
      LIMIT 30
    `, queryParams);

    // Resource usage
    const [resourceStats] = await dbConnection.execute(`
      SELECT 
        resource,
        COUNT(*) as count,
        SUM(CASE WHEN action = 'CREATE' THEN 1 ELSE 0 END) as creates,
        SUM(CASE WHEN action = 'UPDATE' THEN 1 ELSE 0 END) as updates,
        SUM(CASE WHEN action = 'DELETE' THEN 1 ELSE 0 END) as deletes
      FROM system_logs 
      WHERE 1=1 ${dateFilter}
      GROUP BY resource 
      ORDER BY count DESC
    `, queryParams);

    return {
      summary: stats[0],
      top_actions: actionStats,
      top_users: userStats,
      hourly_distribution: hourlyStats,
      daily_trend: dailyTrend,
      resource_usage: resourceStats,
      period: {
        start_date: start_date || 'all time',
        end_date: end_date || new Date().toISOString(),
      }
    };
  }

  /**
   * Cleanup old logs
   */
  static async cleanupOldLogs(daysToKeep = 90) {
    try {
      const [result] = await dbConnection.execute(
        "DELETE FROM system_logs WHERE timestamp < DATE_SUB(NOW(), INTERVAL ? DAY)",
        [daysToKeep]
      );

      console.log(`Cleaned up ${result.affectedRows} old log entries`);
      return result.affectedRows;
    } catch (error) {
      console.error("Log cleanup failed:", error);
      return 0;
    }
  }

  /**
   * Archive old logs
   */
  static async archiveOldLogs(daysToKeep = 90) {
    try {
      // Create archive table if not exists
      await dbConnection.execute(`
        CREATE TABLE IF NOT EXISTS system_logs_archive LIKE system_logs
      `);

      // Move old logs to archive
      const [insertResult] = await dbConnection.execute(`
        INSERT INTO system_logs_archive 
        SELECT * FROM system_logs 
        WHERE timestamp < DATE_SUB(NOW(), INTERVAL ? DAY)
      `, [daysToKeep]);

      // Delete archived logs
      const [deleteResult] = await dbConnection.execute(`
        DELETE FROM system_logs 
        WHERE timestamp < DATE_SUB(NOW(), INTERVAL ? DAY)
      `, [daysToKeep]);

      console.log(`Archived ${insertResult.affectedRows} log entries`);
      return {
        archived: insertResult.affectedRows,
        deleted: deleteResult.affectedRows
      };
    } catch (error) {
      console.error("Log archiving failed:", error);
      return { archived: 0, deleted: 0 };
    }
  }
}

module.exports = SystemLogger;