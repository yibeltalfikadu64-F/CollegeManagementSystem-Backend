const dbConnection = require("../db/dbConfig");
const SystemLogger = require("./logger");

/**
 * Unlock expired locked accounts
 * Runs automatically every 5 minutes
 */
const unlockExpiredAccounts = async () => {
  try {
    const startTime = Date.now();
    
    // Get count of locked accounts before unlocking
    const [lockedBefore] = await dbConnection.execute(
      "SELECT COUNT(*) as count FROM users WHERE account_locked = TRUE"
    );

    // Unlock accounts where lock period has expired
    const [result] = await dbConnection.execute(
      `UPDATE users 
       SET account_locked = FALSE, 
           locked_until = NULL,
           failed_attempts = 0,
           last_failed_attempt = NULL
       WHERE account_locked = TRUE 
       AND locked_until IS NOT NULL
       AND locked_until < NOW()`
    );

    if (result.affectedRows > 0) {
      // Get details of unlocked accounts for logging
      const [unlockedAccounts] = await dbConnection.execute(
        `SELECT id, username, email FROM users 
         WHERE account_locked = FALSE 
         AND locked_until IS NULL 
         AND failed_attempts = 0
         ORDER BY id DESC 
         LIMIT ?`,
        [result.affectedRows]
      );

      console.log(`🔓 Auto-unlocked ${result.affectedRows} expired account(s)`);
      
      // Log the auto-unlock action
      await SystemLogger.logAction({
        user_id: null,
        username: "SYSTEM",
        action: "AUTO_ACCOUNT_UNLOCK",
        resource: "users",
        resource_id: null,
        description: `Automatically unlocked ${result.affectedRows} expired account(s). Remaining locked: ${lockedBefore[0].count - result.affectedRows}`,
        severity: "INFO",
        old_values: JSON.stringify({ 
          locked_before: lockedBefore[0].count,
          unlocked_count: result.affectedRows
        }),
        new_values: JSON.stringify({ 
          locked_after: lockedBefore[0].count - result.affectedRows,
          unlocked_usernames: unlockedAccounts.map(u => u.username)
        }),
        response_time: Date.now() - startTime
      });

      // If many accounts were unlocked, send notification
      if (result.affectedRows >= 5) {
        console.warn(`⚠️ Large number of accounts (${result.affectedRows}) unlocked simultaneously`);
        await SystemLogger.logAction({
          user_id: null,
          username: "SYSTEM",
          action: "MASS_ACCOUNT_UNLOCK",
          resource: "users",
          description: `Large number of accounts (${result.affectedRows}) unlocked at once`,
          severity: "WARN"
        });
      }
    }

    return {
      unlockedCount: result.affectedRows,
      remainingLocked: lockedBefore[0].count - result.affectedRows,
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    console.error("❌ Auto-unlock error:", error.message);
    
    // Log the error
    try {
      await SystemLogger.logAction({
        user_id: null,
        username: "SYSTEM",
        action: "AUTO_ACCOUNT_UNLOCK_ERROR",
        resource: "users",
        description: `Auto-unlock failed: ${error.message}`,
        severity: "ERROR"
      });
    } catch (logError) {
      console.error("Failed to log auto-unlock error:", logError.message);
    }
    
    return {
      unlockedCount: 0,
      error: error.message,
      timestamp: new Date().toISOString()
    };
  }
};

/**
 * Check for accounts that will expire soon
 * Runs every 30 minutes
 */
const checkExpiringLocks = async () => {
  try {
    // Get accounts that will unlock within the next 15 minutes
    const [expiringAccounts] = await dbConnection.execute(
      `SELECT id, username, email, locked_until 
       FROM users 
       WHERE account_locked = TRUE 
       AND locked_until BETWEEN NOW() AND DATE_ADD(NOW(), INTERVAL 15 MINUTE)
       ORDER BY locked_until ASC`
    );

    if (expiringAccounts.length > 0) {
      console.log(`⏰ ${expiringAccounts.length} account(s) will unlock within 15 minutes`);
      
      await SystemLogger.logAction({
        user_id: null,
        username: "SYSTEM",
        action: "EXPIRING_LOCKS_CHECK",
        resource: "users",
        description: `${expiringAccounts.length} account(s) will unlock soon`,
        severity: "INFO",
        new_values: JSON.stringify({
          accounts: expiringAccounts.map(a => ({
            id: a.id,
            username: a.username,
            locked_until: a.locked_until
          }))
        })
      });
    }

    return expiringAccounts;
  } catch (error) {
    console.error("❌ Error checking expiring locks:", error.message);
    return [];
  }
};

/**
 * Get current lock statistics
 */
const getLockStatistics = async () => {
  try {
    const [stats] = await dbConnection.execute(`
      SELECT 
        COUNT(*) as total_users,
        SUM(CASE WHEN account_locked = TRUE THEN 1 ELSE 0 END) as locked_count,
        SUM(CASE WHEN account_locked = TRUE AND locked_until < NOW() THEN 1 ELSE 0 END) as expired_locks,
        SUM(CASE WHEN account_locked = TRUE AND locked_until >= NOW() THEN 1 ELSE 0 END) as active_locks,
        AVG(CASE WHEN account_locked = TRUE THEN failed_attempts ELSE NULL END) as avg_failed_attempts,
        MAX(failed_attempts) as max_failed_attempts
      FROM users
      WHERE status = 'active'
    `);

    return stats[0];
  } catch (error) {
    console.error("❌ Error getting lock statistics:", error);
    return null;
  }
};

/**
 * Manually unlock a specific account
 */
const manuallyUnlockAccount = async (username) => {
  try {
    const [result] = await dbConnection.execute(
      `UPDATE users 
       SET account_locked = FALSE, 
           locked_until = NULL,
           failed_attempts = 0,
           last_failed_attempt = NULL
       WHERE username = ?`,
      [username]
    );

    if (result.affectedRows > 0) {
      console.log(`🔓 Manually unlocked account: ${username}`);
      
      await SystemLogger.logAction({
        user_id: null,
        username: "ADMIN",
        action: "MANUAL_ACCOUNT_UNLOCK",
        resource: "users",
        resource_id: username,
        description: `Manually unlocked account: ${username}`,
        severity: "WARN"
      });
    }

    return result.affectedRows > 0;
  } catch (error) {
    console.error(`❌ Error manually unlocking ${username}:`, error.message);
    return false;
  }
};

/**
 * Notify users about locked accounts via email
 */
const notifyLockedUsers = async () => {
  try {
    const [lockedUsers] = await dbConnection.execute(
      `SELECT id, username, email, failed_attempts, locked_until 
       FROM users 
       WHERE account_locked = TRUE 
       AND locked_until > NOW()
       AND last_failed_attempt > DATE_SUB(NOW(), INTERVAL 1 HOUR)`
    );

    if (lockedUsers.length > 0) {
      console.log(`📧 Would send lock notifications to ${lockedUsers.length} user(s)`);
      
      // Here you would integrate with your email service
      // For each user, send an email notification about account lock
      
      await SystemLogger.logAction({
        user_id: null,
        username: "SYSTEM",
        action: "LOCK_NOTIFICATION",
        resource: "users",
        description: `Lock notifications sent to ${lockedUsers.length} user(s)`,
        severity: "INFO",
        new_values: JSON.stringify({
          notified_users: lockedUsers.map(u => u.username)
        })
      });
    }

    return lockedUsers;
  } catch (error) {
    console.error("❌ Error notifying locked users:", error.message);
    return [];
  }
};

/**
 * Run all maintenance tasks
 */
const runMaintenance = async () => {
  console.log("🔄 Running account maintenance tasks...");
  
  const unlockResult = await unlockExpiredAccounts();
  const expiringLocks = await checkExpiringLocks();
  const lockStats = await getLockStatistics();
  
  console.log("✅ Account maintenance completed:", {
    unlocked: unlockResult.unlockedCount,
    expiring: expiringLocks.length,
    totalLocked: lockStats?.locked_count || 0
  });

  return {
    unlocked: unlockResult,
    expiringLocks,
    statistics: lockStats,
    timestamp: new Date().toISOString()
  };
};

// =============================================
// SCHEDULE TASKS
// =============================================

// Run auto-unlock every 5 minutes
const unlockInterval = setInterval(async () => {
  console.log("🔄 Running scheduled account unlock check...");
  await unlockExpiredAccounts();
}, 5 * 60 * 1000);

// Check for expiring locks every 15 minutes
const checkInterval = setInterval(async () => {
  await checkExpiringLocks();
}, 15 * 60 * 1000);

// Notify locked users every 30 minutes
const notifyInterval = setInterval(async () => {
  await notifyLockedUsers();
}, 30 * 60 * 1000);

// Run full maintenance every hour
const maintenanceInterval = setInterval(async () => {
  await runMaintenance();
}, 60 * 60 * 1000);

// Run immediately on startup
(async () => {
  console.log("🚀 Starting account unlocker service...");
  await unlockExpiredAccounts();
  console.log("✅ Account unlocker service initialized");
})();

// Graceful shutdown
const cleanup = () => {
  console.log("🛑 Stopping account unlocker service...");
  clearInterval(unlockInterval);
  clearInterval(checkInterval);
  clearInterval(notifyInterval);
  clearInterval(maintenanceInterval);
  console.log("✅ Account unlocker service stopped");
};

process.on("SIGTERM", cleanup);
process.on("SIGINT", cleanup);

module.exports = {
  unlockExpiredAccounts,
  checkExpiringLocks,
  getLockStatistics,
  manuallyUnlockAccount,
  notifyLockedUsers,
  runMaintenance
};