const jwt = require("jsonwebtoken");
const dbConnection = require("../db/dbConfig");
const SystemLogger = require("../utils/logger");

/**
 * Main authentication middleware
 * Verifies JWT token and attaches user to request
 */
const authMiddleware = async (req, res, next) => {
  try {
    // Get token from header
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1]; // Bearer TOKEN

    // Check if token exists
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Access denied. No token provided.",
        code: "TOKEN_MISSING"
      });
    }

    // Verify token
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      
      // Check if user still exists in database
      const [users] = await dbConnection.execute(
        "SELECT id, username, email, role, firstname, lastname, first_login, status, account_locked FROM users WHERE id = ?",
        [decoded.userId || decoded.id]
      );

      if (users.length === 0) {
        return res.status(401).json({
          success: false,
          message: "User no longer exists.",
          code: "USER_NOT_FOUND"
        });
      }

      const user = users[0];

      // Check if user account is active
      if (user.status !== 'active') {
        return res.status(403).json({
          success: false,
          message: "Account is deactivated. Please contact administrator.",
          code: "ACCOUNT_INACTIVE"
        });
      }

      // Check if account is locked
      if (user.account_locked) {
        return res.status(423).json({
          success: false,
          message: "Account is locked. Please try again later or contact administrator.",
          code: "ACCOUNT_LOCKED",
          locked_until: user.locked_until
        });
      }

      // Check if token is expired
      if (decoded.exp && Date.now() >= decoded.exp * 1000) {
        return res.status(401).json({
          success: false,
          message: "Token has expired. Please login again.",
          code: "TOKEN_EXPIRED"
        });
      }

      // Set user info in request
      req.user = {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        firstname: user.firstname,
        lastname: user.lastname,
        first_login: user.first_login,
        status: user.status,
      };

      // Store token for potential use in controllers
      req.token = token;

      next();
    } catch (jwtError) {
      // Handle specific JWT errors
      if (jwtError.name === 'TokenExpiredError') {
        return res.status(401).json({
          success: false,
          message: "Token has expired. Please login again.",
          code: "TOKEN_EXPIRED"
        });
      }
      
      if (jwtError.name === 'JsonWebTokenError') {
        return res.status(401).json({
          success: false,
          message: "Invalid token. Please login again.",
          code: "TOKEN_INVALID"
        });
      }

      if (jwtError.name === 'NotBeforeError') {
        return res.status(401).json({
          success: false,
          message: "Token not yet active.",
          code: "TOKEN_NOT_ACTIVE"
        });
      }

      throw jwtError;
    }
  } catch (error) {
    console.error("Auth middleware error:", error);
    
    // Log the error
    await SystemLogger.logError(
      null,
      "authentication",
      "Authentication middleware error",
      error,
      req.ip,
      req.headers['user-agent']
    );

    return res.status(500).json({
      success: false,
      message: "Internal server error during authentication.",
      code: "AUTH_ERROR"
    });
  }
};

/**
 * Optional authentication middleware
 * Attaches user if token is valid, but doesn't require authentication
 */
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];

    if (!token) {
      req.user = null;
      return next();
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const [users] = await dbConnection.execute(
        "SELECT id, username, email, role, firstname, lastname, first_login, status FROM users WHERE id = ?",
        [decoded.userId || decoded.id]
      );

      if (users.length > 0 && users[0].status === 'active') {
        req.user = {
          id: users[0].id,
          username: users[0].username,
          email: users[0].email,
          role: users[0].role,
          firstname: users[0].firstname,
          lastname: users[0].lastname,
          first_login: users[0].first_login,
          status: users[0].status,
        };
      } else {
        req.user = null;
      }
    } catch (jwtError) {
      req.user = null;
    }

    next();
  } catch (error) {
    console.error("Optional auth middleware error:", error);
    req.user = null;
    next();
  }
};

/**
 * Refresh token middleware
 * Validates refresh token and generates new access token
 */
const refreshTokenMiddleware = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: "Refresh token is required.",
        code: "REFRESH_TOKEN_MISSING"
      });
    }

    try {
      const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET);
      
      // Check if user exists and is active
      const [users] = await dbConnection.execute(
        "SELECT id, username, email, role, status FROM users WHERE id = ? AND status = 'active'",
        [decoded.userId || decoded.id]
      );

      if (users.length === 0) {
        return res.status(401).json({
          success: false,
          message: "Invalid refresh token.",
          code: "REFRESH_TOKEN_INVALID"
        });
      }

      req.user = users[0];
      next();
    } catch (jwtError) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired refresh token.",
        code: "REFRESH_TOKEN_INVALID"
      });
    }
  } catch (error) {
    console.error("Refresh token middleware error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error.",
      code: "REFRESH_TOKEN_ERROR"
    });
  }
};

/**
 * First login check middleware
 * Redirects users who haven't changed their password
 */
const requirePasswordChange = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
        code: "AUTH_REQUIRED"
      });
    }

    if (req.user.first_login) {
      return res.status(403).json({
        success: false,
        message: "Password change required before accessing this resource.",
        code: "PASSWORD_CHANGE_REQUIRED",
        redirectTo: "/api/auth/change-password"
      });
    }

    next();
  } catch (error) {
    console.error("Password change middleware error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error.",
      code: "SERVER_ERROR"
    });
  }
};

/**
 * Rate limiting by user middleware
 */
const rateLimitByUser = (maxRequests = 100, windowMs = 15 * 60 * 1000) => {
  const requestCounts = new Map();

  return async (req, res, next) => {
    try {
      const userId = req.user?.id || req.ip;
      const now = Date.now();
      
      // Clean up old entries
      if (requestCounts.has(userId)) {
        const userRequests = requestCounts.get(userId);
        const recentRequests = userRequests.filter(time => now - time < windowMs);
        requestCounts.set(userId, recentRequests);
        
        if (recentRequests.length >= maxRequests) {
          return res.status(429).json({
            success: false,
            message: "Too many requests. Please try again later.",
            code: "RATE_LIMIT_EXCEEDED",
            retryAfter: Math.ceil(windowMs / 1000)
          });
        }
        
        recentRequests.push(now);
      } else {
        requestCounts.set(userId, [now]);
      }

      next();
    } catch (error) {
      console.error("Rate limit middleware error:", error);
      next();
    }
  };
};

// Export all middleware functions
module.exports = authMiddleware;
module.exports.optionalAuth = optionalAuth;
module.exports.refreshToken = refreshTokenMiddleware;
module.exports.requirePasswordChange = requirePasswordChange;
module.exports.rateLimitByUser = rateLimitByUser;