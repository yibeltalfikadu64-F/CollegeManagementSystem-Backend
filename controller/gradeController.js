const dbConnection = require("../db/dbConfig");
const SystemLogger = require("../utils/logger");

// =============================================
// HELPER FUNCTIONS
// =============================================

const getGradePoint = (gradeLetter) => {
  const gradePoints = {
    "A+": 4.0, "A": 4.0, "A-": 3.7,
    "B+": 3.3, "B": 3.0, "B-": 2.7,
    "C+": 2.3, "C": 2.0, "C-": 1.7,
    "D+": 1.3, "D": 1.0, "F": 0.0,
  };
  return gradePoints[gradeLetter] || 0.0;
};

const calculateGradeLetter = (score, maxScore) => {
  const percentage = (score / maxScore) * 100;
  if (percentage >= 90) return "A+";
  if (percentage >= 85) return "A";
  if (percentage >= 80) return "A-";
  if (percentage >= 75) return "B+";
  if (percentage >= 70) return "B";
  if (percentage >= 65) return "B-";
  if (percentage >= 60) return "C+";
  if (percentage >= 55) return "C";
  if (percentage >= 50) return "C-";
  if (percentage >= 45) return "D+";
  if (percentage >= 40) return "D";
  return "F";
};

const calculateFinalGrade = async (connection, student_id, course_id) => {
  try {
    const [assessments] = await connection.execute(
      `SELECT assessment_type, score_received, max_score, (score_received / max_score * 100) as percentage
       FROM grades WHERE student_id = ? AND course_id = ? 
       AND assessment_type IN ('mid_exam', 'assignment', 'final_exam')`,
      [student_id, course_id]
    );

    const assessmentMap = {};
    assessments.forEach(a => { assessmentMap[a.assessment_type] = { percentage: a.percentage }; });

    const hasAll = assessmentMap.mid_exam && assessmentMap.assignment && assessmentMap.final_exam;
    const weights = { mid_exam: 0.3, assignment: 0.2, final_exam: 0.5 };

    let finalPercentage = 0;
    if (hasAll) {
      for (const [type, val] of Object.entries(assessmentMap)) {
        finalPercentage += val.percentage * weights[type];
      }
    }

    const gradeLetter = calculateGradeLetter(finalPercentage, 100);

    await connection.execute(
      `INSERT INTO student_final_grades 
       (student_id, course_id, mid_exam_grade, assignment_grade, final_exam_grade, calculated_grade, final_grade_letter, is_complete)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
       mid_exam_grade = VALUES(mid_exam_grade), assignment_grade = VALUES(assignment_grade),
       final_exam_grade = VALUES(final_exam_grade), calculated_grade = VALUES(calculated_grade),
       final_grade_letter = VALUES(final_grade_letter), is_complete = VALUES(is_complete)`,
      [
        student_id, course_id,
        assessmentMap.mid_exam?.percentage || null,
        assessmentMap.assignment?.percentage || null,
        assessmentMap.final_exam?.percentage || null,
        finalPercentage, gradeLetter, hasAll
      ]
    );

    return { success: true, finalGrade: gradeLetter, percentage: finalPercentage, isComplete: hasAll };
  } catch (error) {
    console.error("Calculate final grade error:", error);
    return { success: false, error: error.message };
  }
};

// =============================================
// CRUD OPERATIONS
// =============================================

/**
 * Add new grade
 * POST /api/grades
 */
const addGrade = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();

    const { student_id, course_id, assignment_id, score_received, max_score, date_recorded, assessment_type } = req.body;

    if (!student_id || !course_id || !score_received || !max_score || !assessment_type) {
      return res.status(400).json({ success: false, message: "Missing required fields" });
    }

    const validTypes = ["mid_exam", "assignment", "final_exam"];
    if (!validTypes.includes(assessment_type)) {
      return res.status(400).json({ success: false, message: "Invalid assessment type" });
    }

    // Check duplicate
    const [existing] = await connection.execute(
      "SELECT grade_id FROM grades WHERE student_id = ? AND course_id = ? AND assessment_type = ?",
      [student_id, course_id, assessment_type]
    );
    if (existing.length > 0) {
      await connection.rollback();
      return res.status(409).json({ success: false, message: "Grade already exists for this assessment" });
    }

    const scoreNum = parseFloat(score_received);
    const maxNum = parseFloat(max_score);
    if (isNaN(scoreNum) || isNaN(maxNum) || scoreNum < 0 || maxNum <= 0 || scoreNum > maxNum) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "Invalid score values" });
    }

    const grade_letter = calculateGradeLetter(scoreNum, maxNum);

    const [result] = await connection.execute(
      `INSERT INTO grades (student_id, course_id, assignment_id, score_received, max_score, grade_letter, date_recorded, assessment_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [student_id, course_id, assessment_type === "assignment" ? assignment_id : null, scoreNum, maxNum, grade_letter, date_recorded || new Date(), assessment_type]
    );

    await calculateFinalGrade(connection, student_id, course_id);
    await connection.commit();

    const [newGrade] = await connection.execute(
      `SELECT g.*, s.first_name, s.last_name, c.course_code, c.course_name,
        (g.score_received / g.max_score * 100) as percentage
       FROM grades g JOIN students s ON g.student_id = s.student_id JOIN courses c ON g.course_id = c.course_id
       WHERE g.grade_id = ?`, [result.insertId]
    );

    await SystemLogger.logCreate(req.user, "grade", result.insertId, newGrade[0], req.ip, req.get("User-Agent"));

    res.status(201).json({ success: true, message: "Grade added successfully", data: newGrade[0] });
  } catch (error) {
    await connection.rollback();
    console.error("Add grade error:", error);
    res.status(500).json({ success: false, message: "Failed to add grade", error: process.env.NODE_ENV === 'development' ? error.message : undefined });
  } finally {
    connection.release();
  }
};

/**
 * Get all grades with filtering
 * GET /api/grades
 */
const getAllGrades = async (req, res) => {
  try {
    const { student_id, course_id, grade_letter, approval_status, page = 1, limit = 20 } = req.query;

    let query = `
      SELECT g.*, s.first_name, s.last_name, s.department as student_department,
        c.course_code, c.course_name, c.credits,
        (g.score_received / g.max_score * 100) as percentage,
        gw.status as approval_status, gw.current_approver_role
      FROM grades g
      JOIN students s ON g.student_id = s.student_id
      JOIN courses c ON g.course_id = c.course_id
      LEFT JOIN grade_approval_workflow gw ON g.grade_id = gw.grade_id
      WHERE 1=1
    `;
    const params = [];

    if (student_id) { query += " AND g.student_id = ?"; params.push(student_id); }
    if (course_id) { query += " AND g.course_id = ?"; params.push(course_id); }
    if (grade_letter) { query += " AND g.grade_letter = ?"; params.push(grade_letter); }
    if (approval_status) { query += " AND gw.status = ?"; params.push(approval_status); }

    const [countResult] = await dbConnection.execute(`SELECT COUNT(*) as total FROM (${query}) as t`, params);
    const total = countResult[0].total;

    const offset = (parseInt(page) - 1) * parseInt(limit);
    query += " ORDER BY g.date_recorded DESC LIMIT ? OFFSET ?";
    params.push(parseInt(limit), offset);

    const [grades] = await dbConnection.execute(query, params);

    res.json({
      success: true, data: grades,
      pagination: { page: parseInt(page), limit: parseInt(limit), total, pages: Math.ceil(total / parseInt(limit)) }
    });
  } catch (error) {
    console.error("Get grades error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch grades" });
  }
};

/**
 * Get grade by ID
 * GET /api/grades/:id
 */
const getGradeById = async (req, res) => {
  try {
    const { id } = req.params;
    const [grades] = await dbConnection.execute(
      `SELECT g.*, s.first_name, s.last_name, c.course_code, c.course_name,
        (g.score_received / g.max_score * 100) as percentage
       FROM grades g JOIN students s ON g.student_id = s.student_id JOIN courses c ON g.course_id = c.course_id
       WHERE g.grade_id = ?`, [id]
    );
    if (grades.length === 0) return res.status(404).json({ success: false, message: "Grade not found" });
    res.json({ success: true, data: grades[0] });
  } catch (error) {
    console.error("Get grade error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch grade" });
  }
};

/**
 * Get grades by student
 * GET /api/grades/student/:studentId
 */
const getGradesByStudent = async (req, res) => {
  try {
    const { studentId } = req.params;
    const [grades] = await dbConnection.execute(
      `SELECT g.*, c.course_code, c.course_name, c.credits,
        (g.score_received / g.max_score * 100) as percentage
       FROM grades g JOIN courses c ON g.course_id = c.course_id
       WHERE g.student_id = ? ORDER BY c.course_code`, [studentId]
    );
    const [student] = await dbConnection.execute("SELECT student_id, first_name, last_name FROM students WHERE student_id = ?", [studentId]);
    res.json({ success: true, data: grades, student: student[0] || null, count: grades.length });
  } catch (error) {
    console.error("Get student grades error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch grades" });
  }
};

/**
 * Get grades by course
 * GET /api/grades/course/:courseId
 */
const getGradesByCourse = async (req, res) => {
  try {
    const { courseId } = req.params;
    const [grades] = await dbConnection.execute(
      `SELECT g.*, s.first_name, s.last_name,
        CONCAT(s.first_name, ' ', s.last_name) as student_full_name,
        (g.score_received / g.max_score * 100) as percentage
       FROM grades g JOIN students s ON g.student_id = s.student_id
       WHERE g.course_id = ? ORDER BY g.score_received DESC`, [courseId]
    );
    const [course] = await dbConnection.execute("SELECT course_code, course_name FROM courses WHERE course_id = ?", [courseId]);
    res.json({ success: true, data: grades, course: course[0] || null, count: grades.length });
  } catch (error) {
    console.error("Get course grades error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch grades" });
  }
};

/**
 * Update grade
 * PUT /api/grades/:id
 */
const updateGrade = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();
    const { id } = req.params;
    const { score_received, max_score } = req.body;

    const [existing] = await connection.execute("SELECT * FROM grades WHERE grade_id = ?", [id]);
    if (existing.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Grade not found" });
    }

    const grade_letter = calculateGradeLetter(score_received, max_score);
    await connection.execute(
      "UPDATE grades SET score_received = ?, max_score = ?, grade_letter = ? WHERE grade_id = ?",
      [score_received, max_score, grade_letter, id]
    );

    await calculateFinalGrade(connection, existing[0].student_id, existing[0].course_id);
    await connection.commit();

    const [updated] = await dbConnection.execute(
      `SELECT g.*, (g.score_received / g.max_score * 100) as percentage FROM grades g WHERE g.grade_id = ?`, [id]
    );

    res.json({ success: true, message: "Grade updated", data: updated[0] });
  } catch (error) {
    await connection.rollback();
    console.error("Update grade error:", error);
    res.status(500).json({ success: false, message: "Failed to update grade" });
  } finally {
    connection.release();
  }
};

/**
 * Delete grade
 * DELETE /api/grades/:id
 */
const deleteGrade = async (req, res) => {
  try {
    const { id } = req.params;
    const [existing] = await dbConnection.execute("SELECT * FROM grades WHERE grade_id = ?", [id]);
    if (existing.length === 0) return res.status(404).json({ success: false, message: "Grade not found" });

    await dbConnection.execute("DELETE FROM grades WHERE grade_id = ?", [id]);

    await SystemLogger.logDelete(req.user, "grade", id, existing[0], req.ip, req.get("User-Agent"));
    res.json({ success: true, message: "Grade deleted" });
  } catch (error) {
    console.error("Delete grade error:", error);
    res.status(500).json({ success: false, message: "Failed to delete grade" });
  }
};

/**
 * Get grade statistics
 * GET /api/grades/stats/summary
 */
const getGradeStats = async (req, res) => {
  try {
    const [summary] = await dbConnection.execute(`SELECT COUNT(*) as total_grades, AVG(score_received / max_score * 100) as avg_percentage, COUNT(DISTINCT student_id) as unique_students, COUNT(DISTINCT course_id) as unique_courses FROM grades`);
    const [distribution] = await dbConnection.execute(`SELECT grade_letter, COUNT(*) as count FROM grades GROUP BY grade_letter ORDER BY FIELD(grade_letter, 'A+','A','A-','B+','B','B-','C+','C','C-','D+','D','F')`);
    res.json({ success: true, data: { summary: summary[0], grade_distribution: distribution } });
  } catch (error) {
    console.error("Get stats error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch statistics" });
  }
};

// =============================================
// STUDENT FINAL GRADE
// =============================================

/**
 * Get student final grade
 * GET /api/grades/students/:student_id/final-grade
 */
const getStudentFinalGrade = async (req, res) => {
  try {
    const { student_id } = req.params;
    const [grades] = await dbConnection.execute(
      `SELECT sf.*, c.course_code, c.course_name, c.credits
       FROM student_final_grades sf JOIN courses c ON sf.course_id = c.course_id
       WHERE sf.student_id = ? ORDER BY c.course_code`, [student_id]
    );
    res.json({ success: true, data: grades, count: grades.length });
  } catch (error) {
    console.error("Get final grade error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch final grades" });
  }
};

/**
 * Get student assessment grades
 * GET /api/grades/students/:student_id/courses/:course_id/assessments
 */
const getStudentAssessmentGrades = async (req, res) => {
  try {
    const { student_id, course_id } = req.params;
    const [assessments] = await dbConnection.execute(
      `SELECT g.assessment_type, g.score_received, g.max_score, g.grade_letter,
        (g.score_received / g.max_score * 100) as percentage, g.date_recorded
       FROM grades g WHERE g.student_id = ? AND g.course_id = ?
       ORDER BY FIELD(g.assessment_type, 'mid_exam', 'assignment', 'final_exam')`,
      [student_id, course_id]
    );
    const [finalGrade] = await dbConnection.execute(
      "SELECT final_grade_letter, calculated_grade FROM student_final_grades WHERE student_id = ? AND course_id = ?",
      [student_id, course_id]
    );
    res.json({ success: true, data: { assessments, final_grade: finalGrade[0] || null } });
  } catch (error) {
    console.error("Get assessments error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch assessments" });
  }
};

// =============================================
// APPROVAL WORKFLOW
// =============================================

/**
 * Approve by department head
 * POST /api/grades/:grade_id/approve/department-head
 */
const approveByDepartmentHead = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();
    const { grade_id } = req.params;
    const { comments } = req.body;

    const [workflow] = await connection.execute(
      "SELECT * FROM grade_approval_workflow WHERE grade_id = ? AND status = 'pending'",
      [grade_id]
    );
    if (workflow.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Grade not found or not pending" });
    }

    await connection.execute(
      "UPDATE grade_approval_workflow SET current_approver_role = 'dean', department_head_approved = TRUE WHERE grade_id = ?",
      [grade_id]
    );
    await connection.execute(
      "INSERT INTO grade_approval_logs (grade_id, action, remarks, action_by) VALUES (?, 'approve', ?, ?)",
      [grade_id, comments, req.user?.teacher_id || req.user?.id]
    );
    await connection.commit();
    res.json({ success: true, message: "Approved by department head, sent to dean" });
  } catch (error) {
    await connection.rollback();
    console.error("Approve error:", error);
    res.status(500).json({ success: false, message: "Failed to approve" });
  } finally {
    connection.release();
  }
};

/**
 * Approve by dean
 * POST /api/grades/:grade_id/approve/dean
 */
const approveByDean = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();
    const { grade_id } = req.params;
    const { comments } = req.body;

    await connection.execute(
      "UPDATE grade_approval_workflow SET current_approver_role = 'registrar', dean_approved = TRUE WHERE grade_id = ? AND status = 'pending'",
      [grade_id]
    );
    await connection.execute(
      "INSERT INTO grade_approval_logs (grade_id, action, remarks, action_by) VALUES (?, 'approve', ?, ?)",
      [grade_id, comments, req.user?.id]
    );
    await connection.commit();
    res.json({ success: true, message: "Approved by dean, sent to registrar" });
  } catch (error) {
    await connection.rollback();
    console.error("Dean approve error:", error);
    res.status(500).json({ success: false, message: "Failed to approve" });
  } finally {
    connection.release();
  }
};

/**
 * Approve by registrar
 * POST /api/grades/:grade_id/approve/registrar
 */
const approveByRegistrar = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();
    const { grade_id } = req.params;

    await connection.execute(
      "UPDATE grade_approval_workflow SET status = 'approved', registrar_approved = TRUE WHERE grade_id = ?",
      [grade_id]
    );
    await connection.execute(
      "UPDATE student_final_grades SET status = 'approved' WHERE id = (SELECT grade_id FROM grade_approval_workflow WHERE grade_id = ?)",
      [grade_id]
    );
    await connection.commit();
    res.json({ success: true, message: "Grade fully approved" });
  } catch (error) {
    await connection.rollback();
    console.error("Registrar approve error:", error);
    res.status(500).json({ success: false, message: "Failed to approve" });
  } finally {
    connection.release();
  }
};

/**
 * Reject grade
 * POST /api/grades/:grade_id/reject
 */
const rejectGrade = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();
    const { grade_id } = req.params;
    const { comments } = req.body;

    await connection.execute(
      "UPDATE grade_approval_workflow SET status = 'returned', current_approver_role = 'teacher' WHERE grade_id = ?",
      [grade_id]
    );
    await connection.execute(
      "INSERT INTO grade_approval_logs (grade_id, action, remarks, action_by) VALUES (?, 'reject', ?, ?)",
      [grade_id, comments, req.user?.id]
    );
    await connection.commit();
    res.json({ success: true, message: "Grade rejected and returned to teacher" });
  } catch (error) {
    await connection.rollback();
    console.error("Reject error:", error);
    res.status(500).json({ success: false, message: "Failed to reject" });
  } finally {
    connection.release();
  }
};

/**
 * Resubmit grade
 * POST /api/grades/:grade_id/resubmit
 */
const resubmitGrade = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();
    const { grade_id } = req.params;

    await connection.execute(
      "UPDATE grade_approval_workflow SET status = 'pending', current_approver_role = 'department_head' WHERE grade_id = ? AND status = 'returned'",
      [grade_id]
    );
    await connection.commit();
    res.json({ success: true, message: "Grade resubmitted" });
  } catch (error) {
    await connection.rollback();
    console.error("Resubmit error:", error);
    res.status(500).json({ success: false, message: "Failed to resubmit" });
  } finally {
    connection.release();
  }
};

/**
 * Get pending approvals
 * GET /api/grades/approvals/pending
 */
const getPendingApprovals = async (req, res) => {
  try {
    const userRole = req.user?.role;
    const [pending] = await dbConnection.execute(
      `SELECT gw.*, g.student_id, g.course_id, s.first_name, s.last_name, c.course_code, c.course_name
       FROM grade_approval_workflow gw
       JOIN grades g ON gw.grade_id = g.grade_id
       JOIN students s ON g.student_id = s.student_id
       JOIN courses c ON g.course_id = c.course_id
       WHERE gw.status = 'pending' AND gw.current_approver_role = ?`,
      [userRole]
    );
    res.json({ success: true, data: pending, count: pending.length });
  } catch (error) {
    console.error("Get pending error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch pending approvals" });
  }
};

/**
 * Get approval history
 * GET /api/grades/:grade_id/approval-history
 */
const getApprovalHistory = async (req, res) => {
  try {
    const { grade_id } = req.params;
    const [history] = await dbConnection.execute(
      "SELECT * FROM grade_approval_logs WHERE grade_id = ? ORDER BY action_at DESC",
      [grade_id]
    );
    res.json({ success: true, data: history });
  } catch (error) {
    console.error("Get history error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch history" });
  }
};

// =============================================
// WORKFLOW & BATCH OPERATIONS
// =============================================

/**
 * Batch update workflow
 * POST /api/grades/batch-workflow
 */
const batchUpdateGradeWorkflow = async (req, res) => {
  try {
    const { grade_ids, ...workflowData } = req.body;
    if (!Array.isArray(grade_ids)) return res.status(400).json({ success: false, message: "grade_ids must be array" });

    for (const id of grade_ids) {
      const [exists] = await dbConnection.execute("SELECT workflow_id FROM grade_approval_workflow WHERE grade_id = ?", [id]);
      if (exists.length > 0) {
        await dbConnection.execute("UPDATE grade_approval_workflow SET status = ?, current_approver_role = ? WHERE grade_id = ?", [workflowData.status, workflowData.current_approver_role, id]);
      } else {
        await dbConnection.execute("INSERT INTO grade_approval_workflow (grade_id, status, current_approver_role) VALUES (?, ?, ?)", [id, workflowData.status, workflowData.current_approver_role]);
      }
    }
    res.json({ success: true, message: `${grade_ids.length} workflows updated` });
  } catch (error) {
    console.error("Batch workflow error:", error);
    res.status(500).json({ success: false, message: "Failed to update workflows" });
  }
};

/**
 * Create or update workflow
 * POST /api/grades/:gradeId/workflow
 */
const createOrUpdateGradeWorkflow = async (req, res) => {
  try {
    const { gradeId } = req.params;
    const { current_approver_role, status } = req.body;

    const [exists] = await dbConnection.execute("SELECT workflow_id FROM grade_approval_workflow WHERE grade_id = ?", [gradeId]);
    if (exists.length > 0) {
      await dbConnection.execute("UPDATE grade_approval_workflow SET current_approver_role = ?, status = ? WHERE grade_id = ?", [current_approver_role, status, gradeId]);
    } else {
      await dbConnection.execute("INSERT INTO grade_approval_workflow (grade_id, current_approver_role, status) VALUES (?, ?, ?)", [gradeId, current_approver_role, status]);
    }
    res.json({ success: true, message: "Workflow updated" });
  } catch (error) {
    console.error("Workflow error:", error);
    res.status(500).json({ success: false, message: "Failed to update workflow" });
  }
};

/**
 * Get student grades by department
 * GET /api/grades/:name
 */
const getStudentGradesByDepartment = async (req, res) => {
  try {
    const { name } = req.params;
    const [grades] = await dbConnection.execute(
      `SELECT s.student_id, s.first_name, s.last_name, c.course_code, c.course_name,
        sf.calculated_grade, sf.final_grade_letter, sf.status
       FROM student_final_grades sf
       JOIN students s ON sf.student_id = s.student_id
       JOIN courses c ON sf.course_id = c.course_id
       WHERE s.department = ? ORDER BY s.student_id, c.course_code`,
      [name]
    );
    res.json({ success: true, data: grades, count: grades.length });
  } catch (error) {
    console.error("Get department grades error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch grades" });
  }
};

/**
 * Approve student grade
 * PUT /api/grades/approve/:grade_id
 */
const approveStudentGrade = async (req, res) => {
  try {
    const { grade_id } = req.params;
    const { action } = req.body;

    const validActions = { approve: 'approved', reject: 'rejected', return: 'returned' };
    const newStatus = validActions[action];
    if (!newStatus) return res.status(400).json({ success: false, message: "Invalid action" });

    await dbConnection.execute(
      "UPDATE student_final_grades SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [newStatus, grade_id]
    );
    res.json({ success: true, message: `Grade ${action}d` });
  } catch (error) {
    console.error("Approve student grade error:", error);
    res.status(500).json({ success: false, message: "Failed to process grade" });
  }
};

/**
 * Bulk approve grades
 * PUT /api/grades/bulk-approve
 */
const bulkApproveGrades = async (req, res) => {
  try {
    const { grade_ids, action } = req.body;
    if (!Array.isArray(grade_ids)) return res.status(400).json({ success: false, message: "grade_ids must be array" });

    const validActions = { approve: 'approved', reject: 'rejected', return: 'returned' };
    const newStatus = validActions[action];
    if (!newStatus) return res.status(400).json({ success: false, message: "Invalid action" });

    const placeholders = grade_ids.map(() => "?").join(",");
    await dbConnection.execute(
      `UPDATE student_final_grades SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`,
      [newStatus, ...grade_ids]
    );
    res.json({ success: true, message: `${grade_ids.length} grades ${action}d` });
  } catch (error) {
    console.error("Bulk approve error:", error);
    res.status(500).json({ success: false, message: "Failed to process bulk action" });
  }
};

module.exports = {
  addGrade,
  getAllGrades,
  getGradeById,
  getGradesByStudent,
  getGradesByCourse,
  updateGrade,
  deleteGrade,
  getGradeStats,
  calculateGradeLetter,
  getGradePoint,
  getStudentFinalGrade,
  getStudentAssessmentGrades,
  approveByDepartmentHead,
  approveByDean,
  approveByRegistrar,
  rejectGrade,
  resubmitGrade,
  getPendingApprovals,
  getApprovalHistory,
  batchUpdateGradeWorkflow,
  createOrUpdateGradeWorkflow,
  getStudentGradesByDepartment,
  approveStudentGrade,
  bulkApproveGrades,
};