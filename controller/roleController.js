const db = require("../db/dbConfig");
const { validationResult } = require("express-validator");
const SystemLogger = require("../utils/logger");

// Valid roles constant
const VALID_ROLES = ["admin", "department_head", "dean", "register", "teacher", "hr"];

// Role permissions mapping
const ROLE_PERMISSIONS = {
  hr: ["admin", "department_head", "dean", "register", "teacher", "hr"],
  dean: ["teacher", "department_head"],
  admin: [],
  department_head: [],
  teacher: [],
  register: [],
};

/**
 * Assign role to user
 * PUT /api/role/users/:user_id/role
 */
const assignRole = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  try {
    const { user_id } = req.params;
    const { role, reason } = req.body;
    const assignedBy = req.user.id;

    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid role specified",
        validRoles: VALID_ROLES,
      });
    }

    // Check if user exists
    const [userCheck] = await db.execute(
      "SELECT id, role, status, email, username FROM users WHERE id = ?",
      [user_id]
    );

    if (userCheck.length === 0) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const user = userCheck[0];

    if (user.status !== "active") {
      return res.status(400).json({
        success: false,
        message: "Cannot assign role to inactive user",
        userStatus: user.status,
      });
    }

    // Prevent self-modification
    if (parseInt(user_id) === parseInt(assignedBy)) {
      return res.status(400).json({ success: false, message: "Cannot modify your own role" });
    }

    // Check requester permissions
    const [requester] = await db.execute("SELECT role FROM users WHERE id = ?", [assignedBy]);
    if (requester.length === 0) {
      return res.status(403).json({ success: false, message: "Unauthorized" });
    }

    const requesterRole = requester[0].role;

    if (requesterRole !== "hr") {
      if (!ROLE_PERMISSIONS[requesterRole] || !ROLE_PERMISSIONS[requesterRole].includes(role)) {
        return res.status(403).json({
          success: false,
          message: `You don't have permission to assign ${role} role`,
          yourRole: requesterRole,
          allowedRoles: ROLE_PERMISSIONS[requesterRole] || [],
        });
      }
    }

    const oldRole = user.role;

    // Update role
    await db.execute(
      "UPDATE users SET role = ?, first_login = IF(role != ?, FALSE, first_login) WHERE id = ?",
      [role, role, user_id]
    );

    // Get updated user
    const [updatedUser] = await db.execute(
      "SELECT id, username, firstname, lastname, email, role, status FROM users WHERE id = ?",
      [user_id]
    );

    // Log the action
    await SystemLogger.logAction({
      user_id: assignedBy,
      username: req.user.username,
      action: "ROLE_ASSIGNED",
      resource: "users",
      resource_id: user_id,
      description: `Changed role from ${oldRole} to ${role}. Reason: ${reason || "Not specified"}`,
      old_values: { role: oldRole },
      new_values: { role, reason },
      ip_address: req.ip,
      severity: "WARN",
    });

    res.json({
      success: true,
      message: `Role ${oldRole !== role ? "changed" : "assigned"} successfully`,
      data: {
        user: updatedUser[0],
        change: { oldRole, newRole: role, reason: reason || "Role assignment" },
      },
    });
  } catch (error) {
    console.error("Error assigning role:", error);
    res.status(500).json({
      success: false,
      message: "Failed to assign role",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get user role
 * GET /api/role/users/:user_id/role
 */
const getUserRole = async (req, res) => {
  try {
    const { user_id } = req.params;

    const [user] = await db.execute(
      `SELECT id, username, firstname, lastname, email, role, status, 
              created_at, failed_attempts, account_locked, first_login
       FROM users WHERE id = ?`,
      [user_id]
    );

    if (user.length === 0) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    // Get role statistics
    const [roleStats] = await db.execute(
      "SELECT role, COUNT(*) as count FROM users WHERE status = 'active' AND role != 'student' GROUP BY role"
    );

    res.json({
      success: true,
      data: {
        user: user[0],
        statistics: {
          role_distribution: roleStats.reduce((acc, stat) => {
            acc[stat.role] = stat.count;
            return acc;
          }, {}),
        },
      },
    });
  } catch (error) {
    console.error("Error fetching user role:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch user role",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get all users with roles
 * GET /api/role/users
 */
const getAllUsersWithRoles = async (req, res) => {
  try {
    const { page = 1, limit = 20, role, status = "active", search } = req.query;

    let conditions = ["role != 'student'"];
    let params = [];

    if (role) { conditions.push("role = ?"); params.push(role); }
    if (status) { conditions.push("status = ?"); params.push(status); }
    if (search) {
      conditions.push("(username LIKE ? OR email LIKE ? OR firstname LIKE ? OR lastname LIKE ?)");
      const term = `%${search}%`;
      params.push(term, term, term, term);
    }

    const whereClause = "WHERE " + conditions.join(" AND ");
    const offset = (parseInt(page) - 1) * parseInt(limit);

    const [[{ total }]] = await db.execute(`SELECT COUNT(*) as total FROM users ${whereClause}`, params);
    const [users] = await db.execute(
      `SELECT id, username, firstname, lastname, email, role, status, created_at
       FROM users ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), offset]
    );

    res.json({
      success: true,
      data: users,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (error) {
    console.error("Error fetching users:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch users",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get users by role
 * GET /api/role/roles/:role/users
 */
const getUsersByRole = async (req, res) => {
  try {
    const { role } = req.params;
    const { includeInactive = false } = req.query;

    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid role specified",
        validRoles: VALID_ROLES,
      });
    }

    const statusCondition = includeInactive === "true" ? "" : 'AND status = "active"';

    const [users] = await db.execute(
      `SELECT id, username, firstname, lastname, email, role, status, created_at
       FROM users WHERE role = ? ${statusCondition}
       ORDER BY CASE WHEN status = 'active' THEN 1 ELSE 2 END, created_at DESC`,
      [role]
    );

    const [stats] = await db.execute(
      "SELECT status, COUNT(*) as count FROM users WHERE role = ? GROUP BY status",
      [role]
    );

    res.json({
      success: true,
      data: users,
      statistics: { total: users.length, byStatus: stats, role },
    });
  } catch (error) {
    console.error("Error fetching users by role:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch users",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Bulk assign roles
 * POST /api/role/batch-roles
 */
const bulkAssignRoles = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  try {
    const { assignments } = req.body;
    const assignedBy = req.user.id;

    if (!Array.isArray(assignments) || assignments.length === 0) {
      return res.status(400).json({ success: false, message: "Assignments array is required" });
    }

    const [requester] = await db.execute("SELECT role FROM users WHERE id = ?", [assignedBy]);
    if (requester.length === 0) {
      return res.status(403).json({ success: false, message: "Unauthorized" });
    }

    const requesterRole = requester[0].role;
    const results = [];
    const failed = [];

    for (const assignment of assignments) {
      const { userId, role, reason } = assignment;

      try {
        if (!VALID_ROLES.includes(role)) {
          failed.push({ userId, error: "Invalid role" });
          continue;
        }

        if (requesterRole !== "hr") {
          if (!ROLE_PERMISSIONS[requesterRole]?.includes(role)) {
            failed.push({ userId, error: `Cannot assign ${role} role` });
            continue;
          }
        }

        if (parseInt(userId) === parseInt(assignedBy)) {
          failed.push({ userId, error: "Cannot modify own role" });
          continue;
        }

        const [userCheck] = await db.execute("SELECT id, role, status FROM users WHERE id = ?", [userId]);
        if (userCheck.length === 0) { failed.push({ userId, error: "User not found" }); continue; }
        if (userCheck[0].status !== "active") { failed.push({ userId, error: "User inactive" }); continue; }

        const oldRole = userCheck[0].role;
        await db.execute("UPDATE users SET role = ? WHERE id = ?", [role, userId]);

        results.push({ userId, success: true, previousRole: oldRole, newRole: role, reason });
      } catch (err) {
        failed.push({ userId, error: err.message });
      }
    }

    await SystemLogger.logAction({
      user_id: assignedBy,
      username: req.user.username,
      action: "BULK_ROLE_ASSIGNMENT",
      resource: "users",
      description: `Bulk assigned roles: ${results.length} success, ${failed.length} failed`,
      severity: "WARN",
    });

    res.json({
      success: true,
      message: "Bulk role assignment completed",
      summary: { total: assignments.length, successful: results.length, failed: failed.length },
      results,
      errors: failed.length > 0 ? failed : undefined,
    });
  } catch (error) {
    console.error("Error in bulk role assignment:", error);
    res.status(500).json({
      success: false,
      message: "Bulk role assignment failed",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get available roles
 * GET /api/role/available
 */
const getAvailableRoles = async (req, res) => {
  try {
    const [roleCounts] = await db.execute(
      "SELECT role, COUNT(*) as user_count, SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_count FROM users WHERE role != 'student' GROUP BY role"
    );

    const roleDescriptions = {
      admin: { label: "Administrator", description: "Full system access", permissions: ["manage_users", "manage_roles", "system_settings"] },
      teacher: { label: "Teacher", description: "Teaching staff", permissions: ["manage_courses", "grade_students"] },
      department_head: { label: "Department Head", description: "Department administration", permissions: ["manage_teachers", "department_settings"] },
      dean: { label: "Dean", description: "Faculty administration", permissions: ["manage_departments", "college_settings"] },
      register: { label: "Registrar", description: "Registration management", permissions: ["manage_enrollments", "student_records"] },
      hr: { label: "Human Resources", description: "Staff management", permissions: ["manage_staff", "hr_settings"] },
    };

    const roles = Object.keys(roleDescriptions).map(key => ({
      value: key,
      ...roleDescriptions[key],
      statistics: roleCounts.find(rc => rc.role === key) || { user_count: 0, active_count: 0 },
    }));

    res.json({ success: true, data: roles });
  } catch (error) {
    console.error("Error fetching roles:", error);
    res.status(500).json({ success: false, message: "Failed to fetch roles" });
  }
};

/**
 * Get assignable roles
 * GET /api/role/assignable
 */
const getAssignableRoles = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }

    const [requester] = await db.execute("SELECT role FROM users WHERE id = ?", [req.user.id]);
    if (requester.length === 0) {
      return res.status(403).json({ success: false, message: "User not found" });
    }

    const requesterRole = requester[0].role;

    res.json({
      success: true,
      data: {
        yourRole: requesterRole,
        canAssign: ROLE_PERMISSIONS[requesterRole] || [],
        description: `As ${requesterRole}, you can assign these roles to other users`,
      },
    });
  } catch (error) {
    console.error("Error fetching assignable roles:", error);
    res.status(500).json({ success: false, message: "Failed to fetch assignable roles" });
  }
};

/**
 * Get user permissions
 * GET /api/role/users/:user_id/permissions
 */
const getUserPermissions = async (req, res) => {
  try {
    const { user_id } = req.params;
    const [user] = await db.execute("SELECT id, role FROM users WHERE id = ?", [user_id]);
    if (user.length === 0) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const roleDescriptions = {
      admin: ["manage_users", "manage_roles", "system_settings", "view_all_data"],
      teacher: ["manage_courses", "grade_students", "view_students"],
      department_head: ["manage_teachers", "department_settings", "approve_grades"],
      dean: ["manage_departments", "college_settings", "approve_grades"],
      register: ["manage_enrollments", "student_records", "academic_calendar"],
      hr: ["manage_staff", "employee_records", "hr_settings", "assign_roles"],
    };

    res.json({
      success: true,
      data: {
        user: user[0],
        permissions: roleDescriptions[user[0].role] || [],
      },
    });
  } catch (error) {
    console.error("Error fetching permissions:", error);
    res.status(500).json({ success: false, message: "Failed to fetch permissions" });
  }
};

/**
 * Get role permissions
 * GET /api/role/roles/:role/permissions
 */
const getRolePermissions = async (req, res) => {
  try {
    const { role } = req.params;
    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: "Invalid role" });
    }

    const permissions = {
      admin: ["manage_users", "manage_roles", "system_settings", "view_all_data", "manage_courses", "manage_departments"],
      teacher: ["manage_courses", "grade_students", "view_students", "update_profile"],
      department_head: ["manage_teachers", "department_settings", "approve_grades", "view_department_data"],
      dean: ["manage_departments", "college_settings", "approve_grades", "view_college_data"],
      register: ["manage_enrollments", "student_records", "academic_calendar", "manage_registrations"],
      hr: ["manage_staff", "employee_records", "hr_settings", "assign_roles", "manage_users"],
    };

    res.json({
      success: true,
      data: { role, permissions: permissions[role] || [] },
    });
  } catch (error) {
    console.error("Error fetching role permissions:", error);
    res.status(500).json({ success: false, message: "Failed to fetch permissions" });
  }
};

/**
 * Get role statistics
 * GET /api/role/statistics
 */
const getRoleStatistics = async (req, res) => {
  try {
    const [stats] = await db.execute(
      "SELECT role, COUNT(*) as total, SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active FROM users WHERE role != 'student' GROUP BY role"
    );

    const [totalUsers] = await db.execute(
      "SELECT COUNT(*) as total FROM users WHERE role != 'student'"
    );

    res.json({
      success: true,
      data: {
        total_users: totalUsers[0].total,
        role_distribution: stats,
      },
    });
  } catch (error) {
    console.error("Error fetching statistics:", error);
    res.status(500).json({ success: false, message: "Failed to fetch statistics" });
  }
};

/**
 * Revoke user role
 * POST /api/role/users/:user_id/revoke
 */
const revokeUserRole = async (req, res) => {
  try {
    const { user_id } = req.params;
    const { reason } = req.body;

    if (parseInt(user_id) === parseInt(req.user.id)) {
      return res.status(400).json({ success: false, message: "Cannot revoke your own role" });
    }

    const [user] = await db.execute("SELECT id, role FROM users WHERE id = ?", [user_id]);
    if (user.length === 0) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    await db.execute("UPDATE users SET role = 'teacher', status = 'inactive' WHERE id = ?", [user_id]);

    await SystemLogger.logAction({
      user_id: req.user.id,
      username: req.user.username,
      action: "ROLE_REVOKED",
      resource: "users",
      resource_id: user_id,
      description: `Revoked role from ${user[0].role}. Reason: ${reason || "Not specified"}`,
      severity: "ERROR",
    });

    res.json({ success: true, message: "User role revoked successfully" });
  } catch (error) {
    console.error("Error revoking role:", error);
    res.status(500).json({ success: false, message: "Failed to revoke role" });
  }
};

/**
 * Get role audit log
 * GET /api/role/audit-log
 */
const getRoleAuditLog = async (req, res) => {
  try {
    const [logs] = await db.execute(
      `SELECT sl.*, u.username as action_by_user
       FROM system_logs sl
       LEFT JOIN users u ON sl.user_id = u.id
       WHERE sl.resource = 'users' AND sl.action IN ('ROLE_ASSIGNED', 'ROLE_REVOKED', 'BULK_ROLE_ASSIGNMENT')
       ORDER BY sl.timestamp DESC
       LIMIT 100`
    );

    res.json({ success: true, data: logs });
  } catch (error) {
    console.error("Error fetching audit log:", error);
    res.status(500).json({ success: false, message: "Failed to fetch audit log" });
  }
};

module.exports = {
  assignRole,
  getUserRole,
  getAllUsersWithRoles,
  getUsersByRole,
  bulkAssignRoles,
  getAvailableRoles,
  getAssignableRoles,
  getUserPermissions,
  getRolePermissions,
  getRoleStatistics,
  revokeUserRole,
  getRoleAuditLog,
};