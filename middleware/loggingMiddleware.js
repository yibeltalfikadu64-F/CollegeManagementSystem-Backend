const SystemLogger = require('../utils/logger');

/**
 * Main logging middleware
 * Logs all HTTP requests and responses
 */
const loggingMiddleware = async (req, res, next) => {
  const start = Date.now();
  
  // Store the original response methods
  const originalSend = res.send;
  const originalJson = res.json;
  const originalRedirect = res.redirect;

  // Capture response data
  let responseBody;
  
  // Override res.send
  res.send = function(body) {
    responseBody = body;
    return originalSend.apply(this, arguments);
  };

  // Override res.json
  res.json = function(body) {
    responseBody = body;
    return originalJson.apply(this, arguments);
  };

  // Override res.redirect
  res.redirect = function(url) {
    responseBody = { redirect: url };
    return originalRedirect.apply(this, arguments);
  };

  // After response is sent
  res.on('finish', async () => {
    const duration = Date.now() - start;
    
    try {
      // Get user from request
      const user = req.user || null;

      // Parse response body if it's a string
      let parsedBody = responseBody;
      if (typeof parsedBody === 'string') {
        try {
          parsedBody = JSON.parse(parsedBody);
        } catch (e) {
          // Keep as string if not valid JSON
        }
      }

      // Determine severity based on status code
      let severity = 'INFO';
      if (res.statusCode >= 500) {
        severity = 'ERROR';
      } else if (res.statusCode >= 400) {
        severity = 'WARN';
      } else if (req.method === 'DELETE') {
        severity = 'WARN';
      }

      // Log the HTTP request
      await SystemLogger.logAction({
        user_id: user?.id || null,
        username: user?.username || null,
        email: user?.email || null,
        action: `${req.method}_REQUEST`,
        resource: getResourceName(req),
        resource_id: getResourceId(req, parsedBody),
        description: `${req.method} ${req.originalUrl} - ${res.statusCode} (${duration}ms)`,
        ip_address: req.ip || req.connection?.remoteAddress,
        user_agent: req.get('User-Agent') || req.get('user-agent'),
        request_method: req.method,
        request_url: req.originalUrl,
        status_code: res.statusCode,
        response_time: duration,
        old_values: req.method === 'PUT' || req.method === 'PATCH' ? req.body : null,
        new_values: req.method === 'POST' ? req.body : 
                   (req.method === 'PUT' || req.method === 'PATCH') ? parsedBody : null,
        severity: severity
      });

      // Log specific CRUD operations
      await logCrudOperation(req, res, parsedBody, user, duration);

      // Log slow requests
      if (duration > 3000) {
        await SystemLogger.logPerformance(
          getResourceName(req),
          `${req.method} ${req.originalUrl}`,
          duration,
          { threshold: '3000ms' }
        );
      }

      // Log failed requests
      if (res.statusCode >= 500) {
        await SystemLogger.logError(
          user,
          getResourceName(req),
          `Server error: ${req.method} ${req.originalUrl} returned ${res.statusCode}`,
          new Error(`HTTP ${res.statusCode}: ${parsedBody?.message || 'Internal server error'}`),
          req.ip,
          req.get('User-Agent')
        );
      }

      // Log unauthorized attempts
      if (res.statusCode === 401 || res.statusCode === 403) {
        await SystemLogger.logSecurityEvent(
          user,
          res.statusCode === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN',
          `${req.method} ${req.originalUrl} - ${res.statusCode}`,
          req.ip,
          req.get('User-Agent')
        );
      }

    } catch (error) {
      console.error('Logging middleware error:', error.message);
      // Don't break the response if logging fails
    }
  });

  next();
};

/**
 * Log specific CRUD operations based on HTTP method
 */
async function logCrudOperation(req, res, parsedBody, user, duration) {
  // Skip if not a successful response
  if (res.statusCode < 200 || res.statusCode >= 300) return;

  const resource = getResourceName(req);
  const resourceId = getResourceId(req, parsedBody);

  try {
    // POST - Create operation
    if (req.method === 'POST' && !req.originalUrl.includes('/login') && !req.originalUrl.includes('/auth')) {
      await SystemLogger.logCreate(
        user,
        resource,
        resourceId,
        req.body,
        req.ip,
        req.get('User-Agent')
      );
    }

    // PUT/PATCH - Update operation
    if ((req.method === 'PUT' || req.method === 'PATCH') && resourceId) {
      // Get old values if available (for PUT operations)
      const oldValues = req.oldValues || null;
      
      await SystemLogger.logUpdate(
        user,
        resource,
        resourceId,
        oldValues,
        req.body,
        req.ip,
        req.get('User-Agent')
      );
    }

    // DELETE - Delete operation
    if (req.method === 'DELETE' && resourceId) {
      await SystemLogger.logDelete(
        user,
        resource,
        resourceId,
        parsedBody,
        req.ip,
        req.get('User-Agent')
      );
    }

    // Log login attempts
    if (req.originalUrl.includes('/login') && req.method === 'POST') {
      const status = res.statusCode === 200 ? 'SUCCESS' : 'FAILED';
      await SystemLogger.logLogin(
        { username: req.body?.username || 'unknown' },
        req.ip,
        req.get('User-Agent'),
        status
      );
    }

    // Log logout
    if (req.originalUrl.includes('/logout') && req.method === 'POST') {
      await SystemLogger.logLogout(
        user,
        req.ip,
        req.get('User-Agent')
      );
    }

    // Log bulk operations
    if (req.originalUrl.includes('bulk') || req.originalUrl.includes('batch')) {
      const count = parsedBody?.data?.length || parsedBody?.affectedRows || req.body?.grade_ids?.length || 0;
      if (count > 0) {
        const action = req.method === 'POST' ? 'CREATE' : 
                      req.method === 'PUT' || req.method === 'PATCH' ? 'UPDATE' : 
                      req.method === 'DELETE' ? 'DELETE' : 'OPERATION';
        
        await SystemLogger.logBulkOperation(
          user,
          action,
          resource,
          count,
          req.ip,
          req.get('User-Agent')
        );
      }
    }

  } catch (error) {
    console.error('CRUD logging error:', error.message);
  }
}

/**
 * Extract resource name from request URL
 */
function getResourceName(req) {
  // Remove '/api/' prefix and get the first path segment
  const path = req.originalUrl.replace(/^\/api\//, '');
  const segments = path.split('/');
  
  // Get the base resource (e.g., 'courses', 'students', 'teachers')
  let resource = segments[0] || 'unknown';
  
  // Convert plural to singular for consistency
  if (resource.endsWith('s') && !resource.endsWith('ss')) {
    resource = resource.slice(0, -1);
  }
  
  // Handle special cases
  const resourceMap = {
    'all-user': 'user',
    'course-assignment': 'course_assignment',
    'academic-result': 'academic_result',
    'system-health': 'system_health',
    'grade-approval': 'grade_approval',
    'student-course': 'student_course',
    'student-enrollment': 'student_enrollment',
  };
  
  return resourceMap[resource] || resource;
}

/**
 * Extract resource ID from request parameters or response body
 */
function getResourceId(req, responseBody) {
  // Check URL parameters
  if (req.params.id) return req.params.id;
  if (req.params.student_id) return req.params.student_id;
  if (req.params.teacher_id) return req.params.teacher_id;
  if (req.params.course_id) return req.params.course_id;
  if (req.params.grade_id) return req.params.grade_id;
  if (req.params.user_id) return req.params.user_id;
  if (req.params.assignment_id) return req.params.assignment_id;
  if (req.params.enrollment_id) return req.params.enrollment_id;
  if (req.params.term_id) return req.params.term_id;
  if (req.params.dept_id) return req.params.dept_id;
  
  // Check response body for ID
  if (responseBody && typeof responseBody === 'object') {
    if (responseBody.data?.id) return responseBody.data.id;
    if (responseBody.id) return responseBody.id;
    if (responseBody.student?.id) return responseBody.student.id;
    if (responseBody.teacher?.id) return responseBody.teacher.id;
    if (responseBody.course?.id) return responseBody.course.id;
    if (responseBody.grade?.id) return responseBody.grade.id;
    if (responseBody.user?.id) return responseBody.user.id;
  }
  
  return null;
}

/**
 * Error logging middleware
 * Logs all errors that occur during request processing
 */
const errorLoggingMiddleware = async (error, req, res, next) => {
  const duration = Date.now() - (req.startTime || Date.now());
  const user = req.user || null;
  
  try {
    // Log the error
    await SystemLogger.logError(
      user,
      getResourceName(req),
      `Request failed: ${req.method} ${req.originalUrl}`,
      error,
      req.ip || req.connection?.remoteAddress,
      req.get('User-Agent') || req.get('user-agent')
    );

    // Log performance for slow errors
    if (duration > 3000) {
      await SystemLogger.logPerformance(
        getResourceName(req),
        `ERROR: ${req.method} ${req.originalUrl}`,
        duration,
        { 
          error_name: error.name,
          error_message: error.message,
          status_code: error.status || error.statusCode || 500
        }
      );
    }

  } catch (logError) {
    console.error('Error logging failed:', logError.message);
  }

  // Pass error to next error handler
  next(error);
};

module.exports = { 
  loggingMiddleware, 
  errorLoggingMiddleware 
};