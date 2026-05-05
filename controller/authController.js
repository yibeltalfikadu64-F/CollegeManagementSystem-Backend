const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const dbConnection = require("../db/dbConfig");
const SystemLogger = require("../utils/logger");

// Constants
const MAX_FAILED_ATTEMPTS = 3;
const LOCK_DURATION_MINUTES = 15;

/**
 * Login user
 * POST /api/auth/login
 */
const loginUser = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { username, password } = req.body;

    if (!username || !password) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Username and password are required",
      });
    }

    // Find user by username or email
    const [users] = await connection.execute(
      `SELECT id, username, email, password, firstname, lastname, role, status, 
              failed_attempts, account_locked, locked_until, last_failed_attempt, first_login
       FROM users WHERE username = ? OR email = ?`,
      [username, username]
    );

    if (users.length === 0) {
      await connection.rollback();

      // Log failed attempt for non-existent user
      await SystemLogger.logAction({
        action: "LOGIN_FAILED",
        resource: "auth",
        description: `Failed login attempt for non-existent user: ${username}`,
        ip_address: req.ip,
        user_agent: req.get("User-Agent"),
        severity: "WARN",
      });

      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }

    const user = users[0];

    // Check if account is locked
    if (user.account_locked && user.locked_until) {
      const lockTime = new Date(user.locked_until);
      const now = new Date();

      if (lockTime > now) {
        await connection.rollback();

        const minutesRemaining = Math.ceil((lockTime - now) / (1000 * 60));

        await SystemLogger.logAction({
          user_id: user.id,
          username: user.username,
          action: "LOGIN_BLOCKED",
          resource: "auth",
          resource_id: user.id,
          description: `Login blocked - account locked. Time remaining: ${minutesRemaining} minutes`,
          ip_address: req.ip,
          user_agent: req.get("User-Agent"),
          severity: "WARN",
        });

        return res.status(423).json({
          success: false,
          message: `Account temporarily locked. Try again in ${minutesRemaining} minutes.`,
          locked_until: user.locked_until,
          minutes_remaining: minutesRemaining,
        });
      } else {
        // Lock period expired, unlock account
        await connection.execute(
          `UPDATE users SET account_locked = FALSE, locked_until = NULL, failed_attempts = 0 WHERE id = ?`,
          [user.id]
        );
        user.account_locked = false;
        user.failed_attempts = 0;
      }
    }

    // Check if user is active
    if (user.status !== "active") {
      await connection.rollback();
      return res.status(401).json({
        success: false,
        message: "Account is inactive. Please contact administrator.",
      });
    }

    // Verify password
    const validPassword = await bcrypt.compare(password, user.password);

    if (!validPassword) {
      // Handle failed login attempt
      const newFailedAttempts = user.failed_attempts + 1;
      const now = new Date();

      if (newFailedAttempts >= MAX_FAILED_ATTEMPTS) {
        // Lock account
        const lockUntil = new Date(now.getTime() + LOCK_DURATION_MINUTES * 60 * 1000);
        
        await connection.execute(
          `UPDATE users SET failed_attempts = ?, last_failed_attempt = ?, account_locked = TRUE, locked_until = ? WHERE id = ?`,
          [newFailedAttempts, now, lockUntil, user.id]
        );
        await connection.commit();

        await SystemLogger.logLogin(
          { id: user.id, username: user.username, email: user.email },
          req.ip,
          req.get("User-Agent"),
          "LOCKED"
        );

        return res.status(423).json({
          success: false,
          message: `Account locked due to ${MAX_FAILED_ATTEMPTS} failed attempts. Try again in ${LOCK_DURATION_MINUTES} minutes.`,
          locked_until: lockUntil,
          minutes_remaining: LOCK_DURATION_MINUTES,
        });
      }

      // Update failed attempts
      await connection.execute(
        `UPDATE users SET failed_attempts = ?, last_failed_attempt = ? WHERE id = ?`,
        [newFailedAttempts, now, user.id]
      );
      await connection.commit();

      const attemptsLeft = MAX_FAILED_ATTEMPTS - newFailedAttempts;

      await SystemLogger.logLogin(
        { id: user.id, username: user.username, email: user.email },
        req.ip,
        req.get("User-Agent"),
        "FAILED"
      );

      return res.status(401).json({
        success: false,
        message: `Invalid credentials. ${attemptsLeft} attempt(s) remaining.`,
        attempts_remaining: attemptsLeft,
      });
    }

    // Successful login
    await connection.execute(
      `UPDATE users SET failed_attempts = 0, account_locked = FALSE, locked_until = NULL, last_failed_attempt = NULL WHERE id = ?`,
      [user.id]
    );

    // Get additional user details based on role
    let additionalInfo = {};
    
    if (user.role === "teacher") {
      const [teachers] = await connection.execute(
        `SELECT teacher_id, department, academic_rank, is_dept_head FROM teachers WHERE user_id = ?`,
        [user.id]
      );
      if (teachers.length > 0) {
        additionalInfo = teachers[0];
      }
    } else if (user.role === "student") {
      const [students] = await connection.execute(
        `SELECT student_id, department, program, current_year, semester FROM students WHERE user_id = ?`,
        [user.id]
      );
      if (students.length > 0) {
        additionalInfo = students[0];
      }
    }

    await connection.commit();

    // Create JWT token
    const tokenPayload = {
      userId: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      firstname: user.firstname,
      lastname: user.lastname,
      first_login: user.first_login,
      ...additionalInfo,
    };

    const token = jwt.sign(tokenPayload, process.env.JWT_SECRET, {
      expiresIn: "24h",
    });

    const refreshToken = jwt.sign(
      { userId: user.id },
      process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    // Remove password from response
    const { password: _, ...userWithoutPassword } = user;

    // Log successful login
    await SystemLogger.logLogin(
      userWithoutPassword,
      req.ip,
      req.get("User-Agent"),
      "SUCCESS"
    );

    res.json({
      success: true,
      message: "Login successful",
      data: {
        user: {
          ...userWithoutPassword,
          ...additionalInfo,
        },
        token,
        refreshToken,
      },
    });
  } catch (error) {
    await connection.rollback();
    
    await SystemLogger.logError(
      null,
      "auth",
      "Login process failed",
      error,
      req.ip,
      req.get("User-Agent")
    );

    res.status(500).json({
      success: false,
      message: "Login failed",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Forgot password
 * POST /api/auth/forgot-password
 */
const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Email is required",
      });
    }

    const [users] = await dbConnection.execute(
      "SELECT id, username, email, firstname FROM users WHERE email = ?",
      [email]
    );

    if (users.length === 0) {
      // Don't reveal if email exists or not (security)
      return res.json({
        success: true,
        message: "If the email exists, a password reset link has been sent.",
      });
    }

    const user = users[0];

    // Generate reset token
    const resetToken = jwt.sign(
      { userId: user.id, type: "password_reset" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // In production, send email with reset link
    // await sendPasswordResetEmail(user.email, resetToken);

    await SystemLogger.logAction({
      user_id: user.id,
      username: user.username,
      action: "PASSWORD_RESET_REQUESTED",
      resource: "auth",
      resource_id: user.id,
      description: `Password reset requested for ${user.email}`,
      ip_address: req.ip,
      severity: "INFO",
    });

    res.json({
      success: true,
      message: "If the email exists, a password reset link has been sent.",
      ...(process.env.NODE_ENV === 'development' && { resetToken }),
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to process password reset request",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Reset password
 * POST /api/auth/reset-password/:token
 */
const resetPassword = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { token } = req.params;
    const { new_password, confirm_password } = req.body;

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

    // Verify token
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset token",
      });
    }

    if (decoded.type !== "password_reset") {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Invalid reset token",
      });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(new_password, 10);

    // Update password
    await connection.execute(
      "UPDATE users SET password = ?, first_login = FALSE WHERE id = ?",
      [hashedPassword, decoded.userId]
    );

    await connection.commit();

    await SystemLogger.logAction({
      user_id: decoded.userId,
      action: "PASSWORD_RESET_COMPLETED",
      resource: "auth",
      resource_id: decoded.userId,
      description: "Password reset completed successfully",
      ip_address: req.ip,
      severity: "INFO",
    });

    res.json({
      success: true,
      message: "Password reset successfully. You can now login with your new password.",
    });
  } catch (error) {
    await connection.rollback();
    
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
 * Logout user
 * POST /api/auth/logout
 */
const logoutUser = async (req, res) => {
  try {
    await SystemLogger.logLogout(
      req.user,
      req.ip,
      req.get("User-Agent")
    );

    res.json({
      success: true,
      message: "Logged out successfully",
    });
  } catch (error) {
    console.error("Logout error:", error);
    res.status(500).json({
      success: false,
      message: "Logout failed",
    });
  }
};

/**
 * Refresh token
 * POST /api/auth/refresh-token
 */
const refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: "Refresh token is required",
      });
    }

    // Verify refresh token
    let decoded;
    try {
      decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET);
    } catch (err) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired refresh token",
      });
    }

    // Get user
    const [users] = await dbConnection.execute(
      "SELECT id, username, email, role, firstname, lastname, first_login, status FROM users WHERE id = ?",
      [decoded.userId]
    );

    if (users.length === 0 || users[0].status !== 'active') {
      return res.status(401).json({
        success: false,
        message: "User not found or inactive",
      });
    }

    const user = users[0];

    // Generate new tokens
    const newToken = jwt.sign(
      {
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        firstname: user.firstname,
        lastname: user.lastname,
        first_login: user.first_login,
      },
      process.env.JWT_SECRET,
      { expiresIn: "24h" }
    );

    const newRefreshToken = jwt.sign(
      { userId: user.id },
      process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({
      success: true,
      data: {
        token: newToken,
        refreshToken: newRefreshToken,
      },
    });
  } catch (error) {
    console.error("Refresh token error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to refresh token",
    });
  }
};

/**
 * Get user profile
 * GET /api/auth/profile
 */
const getProfile = async (req, res) => {
  try {
    const [users] = await dbConnection.execute(
      "SELECT id, username, firstname, lastname, email, role, status, created_at, first_login FROM users WHERE id = ?",
      [req.user.id]
    );

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    res.json({
      success: true,
      data: users[0],
    });
  } catch (error) {
    console.error("Get profile error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch profile",
    });
  }
};

/**
 * Update profile
 * PUT /api/auth/profile
 */
const updateProfile = async (req, res) => {
  try {
    const { firstname, lastname, email } = req.body;
    const userId = req.user.id;

    // Validate email if provided
    if (email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        return res.status(400).json({
          success: false,
          message: "Invalid email format",
        });
      }
    }

    await dbConnection.execute(
      "UPDATE users SET firstname = COALESCE(?, firstname), lastname = COALESCE(?, lastname), email = COALESCE(?, email) WHERE id = ?",
      [firstname, lastname, email, userId]
    );

    await SystemLogger.logUpdate(
      req.user,
      "profile",
      userId,
      null,
      { firstname, lastname, email },
      req.ip,
      req.get("User-Agent")
    );

    res.json({
      success: true,
      message: "Profile updated successfully",
    });
  } catch (error) {
    console.error("Update profile error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to update profile",
    });
  }
};

/**
 * Change password
 * PATCH /api/auth/change-password
 */
const changePassword = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { current_password, new_password, confirm_password } = req.body;
    const userId = req.user.id;

    if (!current_password || !new_password || !confirm_password) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "All password fields are required",
      });
    }

    if (new_password !== confirm_password) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "New passwords do not match",
      });
    }

    if (new_password.length < 8) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "New password must be at least 8 characters long",
      });
    }

    // Get current password
    const [users] = await connection.execute(
      "SELECT password FROM users WHERE id = ?",
      [userId]
    );

    if (users.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Verify current password
    const validPassword = await bcrypt.compare(current_password, users[0].password);
    if (!validPassword) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect",
      });
    }

    // Hash and update new password
    const hashedPassword = await bcrypt.hash(new_password, 10);
    await connection.execute(
      "UPDATE users SET password = ?, first_login = FALSE WHERE id = ?",
      [hashedPassword, userId]
    );

    await connection.commit();

    await SystemLogger.logPasswordChange(
      req.user,
      req.ip,
      req.get("User-Agent"),
      "USER_CHANGE"
    );

    res.json({
      success: true,
      message: "Password changed successfully",
    });
  } catch (error) {
    await connection.rollback();
    
    res.status(500).json({
      success: false,
      message: "Failed to change password",
    });
  } finally {
    connection.release();
  }
};

/**
 * Unlock user account (Admin)
 * PATCH /api/auth/unlock/:username
 */
const unlockUserAccount = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { username } = req.params;

    const [users] = await connection.execute(
      "SELECT id, username, email, account_locked FROM users WHERE username = ?",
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

    if (!user.account_locked) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Account is not locked",
      });
    }

    await connection.execute(
      `UPDATE users SET account_locked = FALSE, locked_until = NULL, failed_attempts = 0, last_failed_attempt = NULL WHERE username = ?`,
      [username]
    );

    await connection.commit();

    await SystemLogger.logAccountLock(
      { id: user.id, username: user.username },
      req.ip,
      req.get("User-Agent"),
      false
    );

    res.json({
      success: true,
      message: "Account unlocked successfully",
    });
  } catch (error) {
    await connection.rollback();
    
    res.status(500).json({
      success: false,
      message: "Failed to unlock account",
    });
  } finally {
    connection.release();
  }
};

/**
 * Lock user account (Admin)
 * PATCH /api/auth/lock/:username
 */
const lockUserAccount = async (req, res) => {
  try {
    const { username } = req.params;

    const [users] = await dbConnection.execute(
      "SELECT id FROM users WHERE username = ?",
      [username]
    );

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const lockUntil = new Date(Date.now() + LOCK_DURATION_MINUTES * 60 * 1000);

    await dbConnection.execute(
      "UPDATE users SET account_locked = TRUE, locked_until = ? WHERE username = ?",
      [lockUntil, username]
    );

    await SystemLogger.logAccountLock(
      { id: users[0].id, username },
      req.ip,
      req.get("User-Agent"),
      true
    );

    res.json({
      success: true,
      message: `Account locked for ${LOCK_DURATION_MINUTES} minutes`,
    });
  } catch (error) {
    console.error("Lock account error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to lock account",
    });
  }
};

/**
 * Get user security status (Admin)
 * GET /api/auth/security-status/:username
 */
const getUserSecurityStatus = async (req, res) => {
  try {
    const { username } = req.params;

    const [users] = await dbConnection.execute(
      `SELECT username, email, status, failed_attempts, account_locked, locked_until, last_failed_attempt
       FROM users WHERE username = ?`,
      [username]
    );

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const user = users[0];
    let lockStatus = "active";
    let minutesRemaining = 0;

    if (user.account_locked && user.locked_until) {
      const lockTime = new Date(user.locked_until);
      const now = new Date();
      
      if (lockTime > now) {
        lockStatus = "locked";
        minutesRemaining = Math.ceil((lockTime - now) / (1000 * 60));
      } else {
        lockStatus = "lock_expired";
      }
    }

    res.json({
      success: true,
      data: {
        username: user.username,
        email: user.email,
        status: user.status,
        security: {
          failed_attempts: user.failed_attempts,
          max_attempts: MAX_FAILED_ATTEMPTS,
          account_locked: user.account_locked,
          lock_status: lockStatus,
          locked_until: user.locked_until,
          minutes_remaining: minutesRemaining,
          last_failed_attempt: user.last_failed_attempt,
        },
      },
    });
  } catch (error) {
    console.error("Get security status error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get security status",
    });
  }
};

/**
 * Get failed login attempts (Admin)
 * GET /api/auth/failed-attempts
 */
const getFailedLoginAttempts = async (req, res) => {
  try {
    const [users] = await dbConnection.execute(
      `SELECT username, email, failed_attempts, account_locked, locked_until, last_failed_attempt
       FROM users WHERE failed_attempts > 0 OR account_locked = TRUE
       ORDER BY last_failed_attempt DESC`
    );

    res.json({
      success: true,
      data: users,
    });
  } catch (error) {
    console.error("Get failed attempts error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch failed attempts",
    });
  }
};

/**
 * Get all locked accounts (Admin)
 * GET /api/auth/locked-accounts
 */
const getLockedAccounts = async (req, res) => {
  try {
    const [users] = await dbConnection.execute(
      `SELECT username, email, failed_attempts, locked_until, last_failed_attempt
       FROM users WHERE account_locked = TRUE
       ORDER BY locked_until DESC`
    );

    res.json({
      success: true,
      data: users,
    });
  } catch (error) {
    console.error("Get locked accounts error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch locked accounts",
    });
  }
};

/**
 * Force password reset (Admin)
 * POST /api/auth/force-reset-password/:username
 */
const forceResetPassword = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { username } = req.params;
    const { new_password } = req.body;

    const [users] = await connection.execute(
      "SELECT id FROM users WHERE username = ?",
      [username]
    );

    if (users.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const hashedPassword = await bcrypt.hash(new_password, 10);

    await connection.execute(
      "UPDATE users SET password = ?, first_login = TRUE, failed_attempts = 0, account_locked = FALSE WHERE username = ?",
      [hashedPassword, username]
    );

    await connection.commit();

    res.json({
      success: true,
      message: "Password reset successfully",
    });
  } catch (error) {
    await connection.rollback();
    
    res.status(500).json({
      success: false,
      message: "Failed to reset password",
    });
  } finally {
    connection.release();
  }
};

/**
 * Get active sessions (placeholder)
 * GET /api/auth/sessions
 */
const getActiveSessions = async (req, res) => {
  res.json({
    success: true,
    data: [],
    message: "Session tracking not implemented yet",
  });
};

/**
 * Terminate session (placeholder)
 * DELETE /api/auth/sessions/:session_id
 */
const terminateSession = async (req, res) => {
  res.json({
    success: true,
    message: "Session terminated",
  });
};

/**
 * Unlock all accounts (Admin)
 * POST /api/auth/unlock-all
 */
const unlockAllAccounts = async (req, res) => {
  try {
    const [result] = await dbConnection.execute(
      `UPDATE users SET account_locked = FALSE, locked_until = NULL, failed_attempts = 0 WHERE account_locked = TRUE`
    );

    await SystemLogger.logAction({
      user_id: req.user?.id,
      username: req.user?.username,
      action: "UNLOCK_ALL_ACCOUNTS",
      resource: "auth",
      description: `Unlocked ${result.affectedRows} accounts`,
      ip_address: req.ip,
      severity: "WARN",
    });

    res.json({
      success: true,
      message: `Unlocked ${result.affectedRows} account(s)`,
    });
  } catch (error) {
    console.error("Unlock all error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to unlock accounts",
    });
  }
};

module.exports = {
  loginUser,
  forgotPassword,
  resetPassword,
  logoutUser,
  refreshToken,
  getProfile,
  updateProfile,
  changePassword,
  unlockUserAccount,
  lockUserAccount,
  getUserSecurityStatus,
  getFailedLoginAttempts,
  getLockedAccounts,
  forceResetPassword,
  getActiveSessions,
  terminateSession,
  unlockAllAccounts,
};