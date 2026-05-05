const dbConnection = require("../db/dbConfig");
const SystemLogger = require("../utils/logger");

/**
 * Get department grades
 * GET /api/department/grades/:teacher_id
 */
const getDepartmentGrades = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    const { teacher_id } = req.params;
    const { year_of_study, semester, course_name, academic_year, status, page = 1, limit = 10 } = req.query;

    if (!teacher_id) {
      return res.status(401).json({
        success: false,
        message: "Teacher ID is required",
      });
    }

    // Verify department head
    const [teacherData] = await connection.execute(
      `SELECT t.department as teacher_dept, t.is_dept_head, d.dept_id, d.dept_name 
       FROM teachers t LEFT JOIN departments d ON t.teacher_id = d.dept_head_id 
       WHERE t.teacher_id = ?`,
      [teacher_id]
    );

    if (teacherData.length === 0 || !teacherData[0].is_dept_head || !teacherData[0].dept_id) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Only department heads can access grade management.",
      });
    }

    const dept_id = teacherData[0].dept_id;
    const dept_name = teacherData[0].dept_name || teacherData[0].teacher_dept;

    let query = `
      SELECT s.student_id, s.first_name, s.middle_name, s.last_name,
        c.course_code, c.course_name, c.credits, c.year_of_study, c.semester,
        fg.mid_exam_grade, fg.assignment_grade, fg.final_exam_grade,
        fg.calculated_grade, fg.final_grade_letter, fg.status as grade_status,
        fg.submitted_at, fg.id as grade_id,
        CONCAT(t.first_name, ' ', t.last_name) as teacher_name
      FROM students s
      INNER JOIN student_final_grades fg ON s.student_id = fg.student_id
      INNER JOIN courses c ON fg.course_id = c.course_id
      INNER JOIN course_assignments ca ON c.course_id = ca.course_id
      INNER JOIN teachers t ON ca.teacher_id = t.teacher_id
      INNER JOIN departments d ON s.department = d.dept_name
      WHERE d.dept_id = ?
    `;

    const params = [dept_id];

    if (year_of_study) { query += " AND c.year_of_study = ?"; params.push(year_of_study); }
    if (semester) { query += " AND c.semester = ?"; params.push(semester); }
    if (course_name) { query += " AND c.course_name = ?"; params.push(course_name); }
    if (academic_year) { query += " AND c.academic_year = ?"; params.push(academic_year); }
    if (status) { query += " AND fg.status = ?"; params.push(status); }

    // Count total
    const countQuery = `SELECT COUNT(*) as total FROM (${query.replace(/SELECT.*FROM/, 'SELECT 1 FROM')}) as t`;
    const [countResult] = await connection.execute(countQuery, params);
    const total = countResult[0].total;

    // Pagination
    const offset = (parseInt(page) - 1) * parseInt(limit);
    query += " ORDER BY s.student_id, c.course_code LIMIT ? OFFSET ?";
    params.push(parseInt(limit), offset);

    const [grades] = await connection.execute(query, params);

    res.json({
      success: true,
      department: dept_name,
      data: grades,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (error) {
    console.error("Get department grades error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch department grades",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Approve or reject a single grade
 * POST /api/department/approve-grade/:teacher_id
 */
const approveRejectGrade = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { teacher_id } = req.params;
    const { grade_id, action, remarks } = req.body;

    if (!teacher_id) {
      return res.status(401).json({
        success: false,
        message: "Teacher ID is required",
      });
    }

    // Verify department head
    const [teacherData] = await connection.execute(
      `SELECT t.is_dept_head, d.dept_id 
       FROM teachers t LEFT JOIN departments d ON t.teacher_id = d.dept_head_id 
       WHERE t.teacher_id = ?`,
      [teacher_id]
    );

    if (teacherData.length === 0 || !teacherData[0].is_dept_head) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Only department heads can approve/reject grades.",
      });
    }

    // Validate action
    const validActions = ['approved', 'rejected', 'returned'];
    if (!validActions.includes(action)) {
      return res.status(400).json({
        success: false,
        message: `Invalid action. Use: ${validActions.join(', ')}`,
      });
    }

    // Map action for log table
    const actionMap = { approved: 'approve', rejected: 'reject', returned: 'return' };
    const dbAction = actionMap[action];

    // Verify grade belongs to department
    const [verify] = await connection.execute(
      `SELECT fg.id FROM student_final_grades fg
       INNER JOIN students s ON fg.student_id = s.student_id
       INNER JOIN departments d ON s.department = d.dept_name
       WHERE fg.id = ? AND d.dept_id = ?`,
      [grade_id, teacherData[0].dept_id]
    );

    if (verify.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Grade not found or not in your department",
      });
    }

    // Update grade status
    await connection.execute(
      "UPDATE student_final_grades SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [action, grade_id]
    );

    // Log the action
    await connection.execute(
      "INSERT INTO grade_approval_logs (grade_id, action, remarks, action_by) VALUES (?, ?, ?, ?)",
      [grade_id, dbAction, remarks || null, teacher_id]
    );

    await connection.commit();

    await SystemLogger.logAction({
      user_id: req.user?.id,
      action: `GRADE_${action.toUpperCase()}`,
      resource: "grades",
      resource_id: grade_id,
      description: `Grade ${action} by department head`,
      ip_address: req.ip,
      severity: "INFO",
    });

    res.json({
      success: true,
      message: `Grade ${action} successfully`,
    });
  } catch (error) {
    await connection.rollback();
    console.error("Approve/reject grade error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to process grade action",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Bulk approve or reject grades
 * POST /api/department/bulk-approve/:teacher_id
 */
const bulkApproveRejectGrades = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { teacher_id } = req.params;
    const { grade_ids, action, remarks } = req.body;

    if (!teacher_id) {
      return res.status(401).json({
        success: false,
        message: "Teacher ID is required",
      });
    }

    // Verify department head
    const [teacherData] = await connection.execute(
      `SELECT t.is_dept_head, d.dept_id 
       FROM teachers t LEFT JOIN departments d ON t.teacher_id = d.dept_head_id 
       WHERE t.teacher_id = ?`,
      [teacher_id]
    );

    if (teacherData.length === 0 || !teacherData[0].is_dept_head) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Only department heads can approve/reject grades.",
      });
    }

    if (!Array.isArray(grade_ids) || grade_ids.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Grade IDs array is required",
      });
    }

    // Validate action
    const validActions = ['approved', 'rejected', 'returned'];
    if (!validActions.includes(action)) {
      return res.status(400).json({
        success: false,
        message: `Invalid action. Use: ${validActions.join(', ')}`,
      });
    }

    const actionMap = { approved: 'approve', rejected: 'reject', returned: 'return' };
    const dbAction = actionMap[action];

    const placeholders = grade_ids.map(() => "?").join(",");

    // Verify all grades belong to department
    const [verify] = await connection.execute(
      `SELECT fg.id FROM student_final_grades fg
       INNER JOIN students s ON fg.student_id = s.student_id
       WHERE fg.id IN (${placeholders}) AND s.department = (
         SELECT dept_name FROM departments WHERE dept_id = ?
       )`,
      [...grade_ids, teacherData[0].dept_id]
    );

    if (verify.length !== grade_ids.length) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Some grades are not in your department",
      });
    }

    // Update all grades
    await connection.execute(
      `UPDATE student_final_grades SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`,
      [action, ...grade_ids]
    );

    // Log bulk action
    await connection.execute(
      "INSERT INTO grade_approval_logs (grade_ids, action, remarks, action_by) VALUES (?, ?, ?, ?)",
      [JSON.stringify(grade_ids), dbAction, remarks || null, teacher_id]
    );

    await connection.commit();

    res.json({
      success: true,
      message: `${grade_ids.length} grades ${action} successfully`,
    });
  } catch (error) {
    await connection.rollback();
    console.error("Bulk approve/reject error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to process bulk action",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Get department progress statistics
 * GET /api/department/progress/:teacher_id
 */
const getDepartmentProgress = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    const { teacher_id } = req.params;
    const { academic_year, semester } = req.query;

    if (!teacher_id) {
      return res.status(401).json({
        success: false,
        message: "Teacher ID is required",
      });
    }

    // Verify department head
    const [teacherData] = await connection.execute(
      `SELECT t.department as teacher_dept, t.is_dept_head, d.dept_id, d.dept_name 
       FROM teachers t LEFT JOIN departments d ON t.teacher_id = d.dept_head_id 
       WHERE t.teacher_id = ?`,
      [teacher_id]
    );

    if (teacherData.length === 0 || !teacherData[0].is_dept_head) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Only department heads can access progress statistics.",
      });
    }

    const dept_name = (teacherData[0].dept_name || teacherData[0].teacher_dept).trim();

    // Build WHERE clause
    let whereClause = "WHERE LOWER(TRIM(s.department)) = LOWER(?) AND fg.status = 'approved'";
    const whereParams = [dept_name];

    if (academic_year) { whereClause += " AND c.academic_year = ?"; whereParams.push(academic_year); }
    if (semester) { whereClause += " AND c.semester = ?"; whereParams.push(semester); }

    // Get total students
    const [totalStudents] = await connection.execute(
      "SELECT COUNT(*) as total FROM students WHERE LOWER(TRIM(department)) = LOWER(?) AND status = 'active'",
      [dept_name]
    );

    // Get grade distribution
    const [gradeDistribution] = await connection.execute(
      `SELECT fg.final_grade_letter, COUNT(*) as count
       FROM student_final_grades fg
       INNER JOIN students s ON fg.student_id = s.student_id
       INNER JOIN courses c ON fg.course_id = c.course_id
       ${whereClause}
       GROUP BY fg.final_grade_letter
       ORDER BY FIELD(fg.final_grade_letter, 'A+','A','A-','B+','B','B-','C+','C','C-','D+','D','F')`,
      whereParams
    );

    // Get top students
    const [topStudents] = await connection.execute(
      `SELECT s.student_id, CONCAT(s.first_name, ' ', s.last_name) as student_name,
        AVG(fg.calculated_grade) as average_grade, COUNT(fg.id) as courses_completed
       FROM students s
       INNER JOIN student_final_grades fg ON s.student_id = fg.student_id
       INNER JOIN courses c ON fg.course_id = c.course_id
       ${whereClause}
       GROUP BY s.student_id
       HAVING COUNT(fg.id) >= 3
       ORDER BY average_grade DESC LIMIT 10`,
      whereParams
    );

    res.json({
      success: true,
      department: dept_name,
      data: {
        total_students: totalStudents[0].total,
        grade_distribution: gradeDistribution,
        top_performers: topStudents,
      },
    });
  } catch (error) {
    console.error("Get department progress error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch department progress",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Get returned grades
 * GET /api/department/returned-grades/:teacher_id
 */
const getReturnedGrades = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    const { teacher_id } = req.params;

    if (!teacher_id) {
      return res.status(401).json({
        success: false,
        message: "Teacher ID is required",
      });
    }

    // Verify department head
    const [teacherData] = await connection.execute(
      `SELECT t.is_dept_head, d.dept_id 
       FROM teachers t LEFT JOIN departments d ON t.teacher_id = d.dept_head_id 
       WHERE t.teacher_id = ?`,
      [teacher_id]
    );

    if (teacherData.length === 0 || !teacherData[0].is_dept_head) {
      return res.status(403).json({
        success: false,
        message: "Access denied.",
      });
    }

    const [grades] = await connection.execute(
      `SELECT fg.id as grade_id, fg.student_id,
        CONCAT(s.first_name, ' ', s.last_name) as student_name,
        c.course_code, c.course_name, fg.final_grade_letter,
        fg.status, fg.submitted_at,
        gal.remarks as return_remarks, gal.action_at as returned_date,
        CONCAT(t.first_name, ' ', t.last_name) as teacher_name
       FROM student_final_grades fg
       INNER JOIN students s ON fg.student_id = s.student_id
       INNER JOIN courses c ON fg.course_id = c.course_id
       INNER JOIN course_assignments ca ON c.course_id = ca.course_id
       INNER JOIN teachers t ON ca.teacher_id = t.teacher_id
       INNER JOIN departments d ON s.department = d.dept_name
       LEFT JOIN grade_approval_logs gal ON fg.id = gal.grade_id
       WHERE d.dept_id = ? AND fg.status IN ('returned', 'rejected')
       ORDER BY gal.action_at DESC`,
      [teacherData[0].dept_id]
    );

    res.json({
      success: true,
      data: grades,
      count: grades.length,
    });
  } catch (error) {
    console.error("Get returned grades error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch returned grades",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Get approval logs
 * GET /api/department/approval-logs/:teacher_id
 */
const getApprovalLogs = async (req, res) => {
  try {
    const { teacher_id } = req.params;
    const { start_date, end_date, action } = req.query;

    if (!teacher_id) {
      return res.status(401).json({
        success: false,
        message: "Teacher ID is required",
      });
    }

    // Verify department head
    const [teacherData] = await dbConnection.execute(
      `SELECT t.is_dept_head FROM teachers t WHERE t.teacher_id = ?`,
      [teacher_id]
    );

    if (teacherData.length === 0 || !teacherData[0].is_dept_head) {
      return res.status(403).json({
        success: false,
        message: "Access denied.",
      });
    }

    let query = `
      SELECT gal.id, gal.action, gal.remarks, gal.action_at,
        CONCAT(t.first_name, ' ', t.last_name) as action_by,
        fg.student_id, CONCAT(s.first_name, ' ', s.last_name) as student_name,
        c.course_code, c.course_name
      FROM grade_approval_logs gal
      INNER JOIN teachers t ON gal.action_by = t.teacher_id
      LEFT JOIN student_final_grades fg ON gal.grade_id = fg.id
      LEFT JOIN students s ON fg.student_id = s.student_id
      LEFT JOIN courses c ON fg.course_id = c.course_id
      WHERE gal.action_by = ?
    `;
    const params = [teacher_id];

    if (action) { query += " AND gal.action = ?"; params.push(action); }
    if (start_date) { query += " AND DATE(gal.action_at) >= ?"; params.push(start_date); }
    if (end_date) { query += " AND DATE(gal.action_at) <= ?"; params.push(end_date); }

    query += " ORDER BY gal.action_at DESC LIMIT 100";

    const [logs] = await dbConnection.execute(query, params);

    res.json({
      success: true,
      data: logs,
      count: logs.length,
    });
  } catch (error) {
    console.error("Get approval logs error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch approval logs",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

module.exports = {
  getDepartmentGrades,
  approveRejectGrade,
  bulkApproveRejectGrades,
  getDepartmentProgress,
  getReturnedGrades,
  getApprovalLogs,
};