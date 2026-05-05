const express = require("express");
const cors = require("cors");
const dbConnection = require("./db/dbConfig");
const app = express();
require("dotenv").config();
const PORT = process.env.PORT || 3700;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Logging Middleware
const {
  loggingMiddleware,
  errorLoggingMiddleware,
} = require("./middleware/loggingMiddleware");

// Import Routes
const courseRoutes = require("./routes/courseRoutes");
const studentRoutes = require("./routes/studentRoutes");
const teacherRoutes = require("./routes/teacherRoutes");
const courseAssignmentRoutes = require("./routes/courseAssignmentRoutes");
const gradeRoutes = require("./routes/gradeRoutes");
const departmentRoutes = require("./routes/departmentRoutes");
const allUserRoutes = require("./routes/allUserRoutes");
const authRoutes = require("./routes/authRoutes");
const academicResultsRoutes = require("./routes/academicResultsRoutes");
const systemLogRoutes = require("./routes/logRoutes");
const systemHealthRoutes = require("./routes/systemHealthRouts");
const maintenanceRoutes = require("./routes/maintenanceRoutes");
const departmentHeadRoutes = require("./routes/departmentHeadRoutes");
const roleRoutes = require("./routes/roleRoutes");

// Import Database Initialization
const { initializeDatabase } = require("./db/initDatabase");

// Import Utils (auto-start services)
require("./utils/accountUnlocker");

// Apply logging middleware
app.use(loggingMiddleware);

// =============================================
// API ROUTES
// =============================================

// Authentication
app.use("/api/auth", authRoutes);

// User Management
app.use("/api/all-users", allUserRoutes);
app.use("/api/role", roleRoutes);

// Academic
app.use("/api/courses", courseRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/teachers", teacherRoutes);
app.use("/api/departments", departmentRoutes);

// Assignments & Grades
app.use("/api/course-assignments", courseAssignmentRoutes);
app.use("/api/grades", gradeRoutes);
app.use("/api/academic-results", academicResultsRoutes);

// Department Head
app.use("/api/department", departmentHeadRoutes);

// Admin
app.use("/api/admin", systemLogRoutes);
app.use("/api/admin/system-health", systemHealthRoutes);
app.use("/api/maintenance", maintenanceRoutes);

// Health Check
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Server is running",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// =============================================
// ERROR HANDLING
// =============================================

// Error logging middleware
app.use(errorLoggingMiddleware);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found`,
    available_endpoints: [
      "/api/auth/*",
      "/api/all-users/*",
      "/api/role/*",
      "/api/courses/*",
      "/api/students/*",
      "/api/teachers/*",
      "/api/departments/*",
      "/api/course-assignments/*",
      "/api/grades/*",
      "/api/academic-results/*",
      "/api/department/*",
      "/api/admin/*",
      "/api/maintenance/*",
      "/api/health",
    ],
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Server Error:", err.message);

  // Handle specific errors
  if (err.name === "UnauthorizedError") {
    return res.status(401).json({
      success: false,
      message: "Unauthorized access",
      code: "UNAUTHORIZED",
    });
  }

  if (err.name === "ForbiddenError") {
    return res.status(403).json({
      success: false,
      message: "Forbidden",
      code: "FORBIDDEN",
    });
  }

  if (err.name === "NotFoundError") {
    return res.status(404).json({
      success: false,
      message: err.message || "Resource not found",
      code: "NOT_FOUND",
    });
  }

  if (err.name === "ValidationError") {
    return res.status(400).json({
      success: false,
      message: "Validation error",
      errors: err.errors || [err.message],
      code: "VALIDATION_ERROR",
    });
  }

  if (err.code === "ER_DUP_ENTRY") {
    return res.status(409).json({
      success: false,
      message: "Duplicate entry",
      code: "DUPLICATE",
    });
  }

  // Default error
  res.status(err.status || 500).json({
    success: false,
    message: err.message || "Internal server error",
    code: err.code || "SERVER_ERROR",
    error: process.env.NODE_ENV === "development" ? err.stack : undefined,
  });
});

// =============================================
// DATABASE INITIALIZATION & SERVER START
// =============================================

async function start() {
  try {
    console.log("=".repeat(50));
    console.log("🚀 Starting College Management System...");
    console.log("=".repeat(50));

    // Verify database connection
    console.log("📡 Checking database connection...");
    await dbConnection.execute("SELECT 1");
    console.log("✅ Database connection established");

    // Initialize all database tables
    console.log("🔄 Initializing database tables...");
    await initializeDatabase();
    console.log("✅ Database tables ready");

    // Start server
    const server = app.listen(PORT, () => {
      console.log("=".repeat(50));
      console.log(`🚀 Server running on port ${PORT}`);
      console.log(`📍 API: http://localhost:${PORT}/api`);
      console.log(`❤️  Health: http://localhost:${PORT}/api/health`);
      console.log(`🌍 Environment: ${process.env.NODE_ENV || "development"}`);
      console.log(`📅 Started at: ${new Date().toISOString()}`);
      console.log("=".repeat(50));
    });

    // Handle server errors
    server.on("error", (error) => {
      if (error.code === "EADDRINUSE") {
        console.error(`❌ Port ${PORT} is already in use`);
      } else {
        console.error("❌ Server error:", error);
      }
      process.exit(1);
    });

    // Graceful shutdown
    const gracefulShutdown = async (signal) => {
      console.log(`\n👋 ${signal} signal received. Shutting down gracefully...`);
      server.close(async () => {
        console.log("🔒 HTTP server closed");
        try {
          await dbConnection.end();
          console.log("🔒 Database connection closed");
        } catch (err) {
          console.error("Error closing database:", err);
        }
        console.log("👋 Server stopped");
        process.exit(0);
      });

      // Force exit after 10 seconds
      setTimeout(() => {
        console.error("⚠️ Could not close connections in time, forcefully shutting down");
        process.exit(1);
      }, 10000);
    };

    process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
    process.on("SIGINT", () => gracefulShutdown("SIGINT"));

  } catch (err) {
    console.error("=".repeat(50));
    console.error("❌ Failed to start server:", err.message);
    if (process.env.NODE_ENV === "development") {
      console.error("Full error:", err);
    }
    console.error("=".repeat(50));
    console.error("💡 Tips:");
    console.error("  1. Check if MySQL is running");
    console.error("  2. Verify .env credentials");
    console.error("  3. Ensure database exists");
    process.exit(1);
  }
}

// Handle unhandled promise rejections
process.on("unhandledRejection", (reason, promise) => {
  console.error("❌ Unhandled Rejection at:", promise, "reason:", reason);
});

// Handle uncaught exceptions
process.on("uncaughtException", (error) => {
  console.error("❌ Uncaught Exception:", error);
  process.exit(1);
});

// Start the application
start();

module.exports = app;