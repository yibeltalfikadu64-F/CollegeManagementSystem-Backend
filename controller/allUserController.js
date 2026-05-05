const dbConnection = require("../db/dbConfig");
const SystemLogger = require("../utils/logger");
const bcrypt = require("bcrypt");

/**
 * Get all users with filtering, pagination, and search
 * GET /api/all-users
 */
const getAllUsers = async (req, res) => {
  try {
    const { 
      role, 
      status, 
      page = 1, 
      limit = 10, 
      search,
      sort_by = 'created_at',
      sort_order = 'DESC'
    } = req.query;

    // Validate sort parameters
    const validSortFields = ['id', 'username', 'firstname', 'lastname', 'email', 'role', 'status', 'created_at'];
    const validSortOrders = ['ASC', 'DESC'];
    
    const sortField = validSortFields.includes(sort_by) ? sort_by : 'created_at';
    const sortOrder = validSortOrders.includes(sort_order?.toUpperCase()) ? sort_order.toUpperCase() : 'DESC';

    let query = `
      SELECT 
        id, username, firstname, lastname, email, role, status, 
        created_at, first_login, failed_attempts, account_locked
      FROM users 
      WHERE 1=1
    `;
    const queryParams = [];

    // Apply filters
    if (role) {
      query += " AND role = ?";
      queryParams.push(role);
    }
    
    if (status) {
      query += " AND status = ?";
      queryParams.push(status);
    }
    
    if (search) {
      query += " AND (username LIKE ? OR firstname LIKE ? OR lastname LIKE ? OR email LIKE ?)";
      const searchTerm = `%${search}%`;
      queryParams.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }

    // Count total records
    const countQuery = `SELECT COUNT(*) as total FROM (${query}) as filtered`;
    const [countResult] = await dbConnection.execute(countQuery, queryParams);
    const total = countResult[0].total;

    // Apply sorting and pagination
    const offset = (parseInt(page) - 1) * parseInt(limit);
    query += ` ORDER BY ${sortField} ${sortOrder} LIMIT ? OFFSET ?`;
    queryParams.push(parseInt(limit), offset);

    const [users] = await dbConnection.execute(query, queryParams);

    // Remove sensitive data
    const sanitizedUsers = users.map(user => {
      const { password, ...userData } = user;
      return userData;
    });

    res.json({
      success: true,
      data: sanitizedUsers,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit)),
        has_next: parseInt(page) * parseInt(limit) < total,
        has_previous: parseInt(page) > 1,
      },
    });
  } catch (error) {
    console.error("Get all users error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch users",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get user by username
 * GET /api/all-users/:username
 */
const getUserByUsername = async (req, res) => {
  try {
    const { username } = req.params;

    const [users] = await dbConnection.execute(
      `SELECT 
        id, username, firstname, lastname, email, role, status, 
        created_at, first_login, failed_attempts, account_locked, locked_until
       FROM users WHERE username = ?`,
      [username]
    );

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Remove sensitive information
    const { password, ...userData } = users[0];

    // Get additional user details if student or teacher
    let additionalInfo = null;
    if (userData.role === 'student') {
      const [studentInfo] = await dbConnection.execute(
        "SELECT student_id, department, program, current_year FROM students WHERE user_id = ?",
        [userData.id]
      );
      if (studentInfo.length > 0) {
        additionalInfo = studentInfo[0];
      }
    } else if (userData.role === 'teacher') {
      const [teacherInfo] = await dbConnection.execute(
        "SELECT teacher_id, department, academic_rank FROM teachers WHERE user_id = ?",
        [userData.id]
      );
      if (teacherInfo.length > 0) {
        additionalInfo = teacherInfo[0];
      }
    }

    res.json({
      success: true,
      data: {
        ...userData,
        additional_info: additionalInfo,
      },
    });
  } catch (error) {
    console.error("Get user by username error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch user",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Toggle user status (activate/deactivate)
 * PATCH /api/all-users/:username/status
 */
const toggleUserStatus = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { username } = req.params;
    const { status, reason } = req.body;

    // Validate input
    if (!status || !["active", "inactive"].includes(status)) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Status must be either 'active' or 'inactive'",
      });
    }

    // Check if user exists
    const [users] = await connection.execute(
      `SELECT id, username, email, role, status 
       FROM users WHERE username = ?`,
      [username]
    );

    if (users.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const user = users[0];
    const oldStatus = user.status;

    // Check if status is already the same
    if (oldStatus === status) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `User is already ${status}`,
      });
    }

    // Prevent self-deactivation
    if (req.user && req.user.username === username && status === "inactive") {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "You cannot deactivate your own account",
      });
    }

    // Prevent deactivating the last admin
    if (status === "inactive" && user.role === "admin") {
      const [adminCount] = await connection.execute(
        "SELECT COUNT(*) as count FROM users WHERE role = 'admin' AND status = 'active'"
      );
      if (adminCount[0].count <= 1) {
        await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "Cannot deactivate the last active admin account",
        });
      }
    }

    // Update user status
    await connection.execute(
      `UPDATE users SET status = ? WHERE username = ?`,
      [status, username]
    );

    // If deactivating, clear any active sessions/tokens
    if (status === "inactive") {
      await connection.execute(
        `UPDATE users SET account_locked = FALSE, locked_until = NULL WHERE username = ?`,
        [username]
      );
    }

    await connection.commit();

    // Log the status change
    await SystemLogger.logAction({
      user_id: req.user?.id || null,
      username: req.user?.username || null,
      email: req.user?.email || null,
      action: status === "active" ? "ACTIVATE_USER" : "DEACTIVATE_USER",
      resource: "users",
      resource_id: user.id,
      description: `${status === "active" ? "Activated" : "Deactivated"} user: ${username}. Reason: ${reason || "Not specified"}`,
      ip_address: req.ip,
      user_agent: req.get("User-Agent"),
      old_values: { status: oldStatus },
      new_values: { status, reason },
      severity: status === "inactive" ? "WARN" : "INFO",
    });

    res.json({
      success: true,
      message: `User ${status === "active" ? "activated" : "deactivated"} successfully`,
      data: {
        username: user.username,
        email: user.email,
        role: user.role,
        old_status: oldStatus,
        new_status: status,
        reason: reason || null,
        updated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    await connection.rollback();

    // Log error
    await SystemLogger.logError(
      req.user,
      "users",
      "Failed to toggle user status",
      error,
      req.ip,
      req.get("User-Agent")
    );

    res.status(500).json({
      success: false,
      message: "Failed to update user status",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Activate user (convenience function)
 * PATCH /api/all-users/:username/activate
 */
const activateUser = async (req, res) => {
  req.body = { status: "active", ...req.body };
  return toggleUserStatus(req, res);
};

/**
 * Deactivate user (convenience function)
 * PATCH /api/all-users/:username/deactivate
 */
const deactivateUser = async (req, res) => {
  req.body = { status: "inactive", ...req.body };
  return toggleUserStatus(req, res);
};

/**
 * Admin force password reset
 * PATCH /api/all-users/:username/force-reset-password
 */
const adminForcePasswordReset = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { username } = req.params;
    const { new_password, confirm_password } = req.body;

    // Validate input
    if (!new_password || !confirm_password) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "New password and confirmation are required",
      });
    }

    if (new_password !== confirm_password) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Passwords do not match",
      });
    }

    // Validate password strength
    if (new_password.length < 8) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters long",
      });
    }

    // Check if user exists
    const [users] = await connection.execute(
      `SELECT id, username, email, role, status
       FROM users WHERE username = ?`,
      [username]
    );

    if (users.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const user = users[0];

    // Prevent admin from resetting their own password this way
    if (req.user && req.user.username === username) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Please use the change password feature for your own account",
      });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(new_password, 10);

    // Update password and reset login attempts
    await connection.execute(
      `UPDATE users SET 
       password = ?,
       failed_attempts = 0,
       account_locked = FALSE,
       locked_until = NULL,
       first_login = TRUE
       WHERE username = ?`,
      [hashedPassword, username]
    );

    await connection.commit();

    // Log the action
    await SystemLogger.logAction({
      user_id: req.user?.id || null,
      username: req.user?.username || null,
      email: req.user?.email || null,
      action: "ADMIN_FORCE_PASSWORD_RESET",
      resource: "users",
      resource_id: user.id,
      description: `Admin forced password reset for user: ${username}`,
      ip_address: req.ip,
      user_agent: req.get("User-Agent"),
      severity: "WARN",
    });

    res.json({
      success: true,
      message: "Password reset successfully. User must change password on next login.",
      data: {
        username: user.username,
        email: user.email,
        reset_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    await connection.rollback();

    await SystemLogger.logError(
      req.user,
      "users",
      "Failed to force password reset",
      error,
      req.ip,
      req.get("User-Agent")
    );

    res.status(500).json({
      success: false,
      message: "Failed to reset password",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Delete user (soft delete or hard delete)
 * DELETE /api/all-users/:username
 */
const deleteUser = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { username } = req.params;

    // Check if user exists
    const [users] = await connection.execute(
      "SELECT id, username, email, role FROM users WHERE username = ?",
      [username]
    );

    if (users.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const user = users[0];

    // Prevent self-deletion
    if (req.user && req.user.username === username) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "You cannot delete your own account",
      });
    }

    // Prevent deleting the last admin
    if (user.role === "admin") {
      const [adminCount] = await connection.execute(
        "SELECT COUNT(*) as count FROM users WHERE role = 'admin' AND status = 'active'"
      );
      if (adminCount[0].count <= 1) {
        await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "Cannot delete the last active admin account",
        });
      }
    }

    // Delete related records first
    await connection.execute("DELETE FROM system_logs WHERE user_id = ?", [user.id]);
    
    // Delete user
    await connection.execute("DELETE FROM users WHERE id = ?", [user.id]);

    await connection.commit();

    // Log the deletion
    await SystemLogger.logAction({
      user_id: req.user?.id || null,
      username: req.user?.username || null,
      email: req.user?.email || null,
      action: "DELETE_USER",
      resource: "users",
      resource_id: user.id,
      description: `Deleted user: ${username} (${user.role})`,
      ip_address: req.ip,
      user_agent: req.get("User-Agent"),
      old_values: { username: user.username, email: user.email, role: user.role },
      severity: "ERROR",
    });

    res.json({
      success: true,
      message: "User deleted successfully",
      data: {
        username: user.username,
        email: user.email,
        deleted_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    await connection.rollback();

    await SystemLogger.logError(
      req.user,
      "users",
      "Failed to delete user",
      error,
      req.ip,
      req.get("User-Agent")
    );

    res.status(500).json({
      success: false,
      message: "Failed to delete user",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Get user statistics
 * GET /api/all-users/stats/summary
 */
const getUserStats = async (req, res) => {
  try {
    const [stats] = await dbConnection.execute(`
      SELECT 
        COUNT(*) as total_users,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_users,
        SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END) as inactive_users,
        SUM(CASE WHEN account_locked = TRUE THEN 1 ELSE 0 END) as locked_accounts,
        SUM(CASE WHEN first_login = TRUE THEN 1 ELSE 0 END) as first_time_users,
        COUNT(DISTINCT role) as total_roles
      FROM users
    `);

    const [roleDistribution] = await dbConnection.execute(`
      SELECT 
        role,
        COUNT(*) as count,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_count
      FROM users 
      GROUP BY role 
      ORDER BY count DESC
    `);

    res.json({
      success: true,
      data: {
        summary: stats[0],
        role_distribution: roleDistribution,
      },
    });
  } catch (error) {
    console.error("Get user stats error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch user statistics",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

module.exports = {
  getAllUsers,
  getUserByUsername,
  toggleUserStatus,
  activateUser,
  deactivateUser,
  adminForcePasswordReset,
  deleteUser,
  getUserStats,
};