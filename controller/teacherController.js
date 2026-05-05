const dbConnection = require("../db/dbConfig");
const bcrypt = require("bcrypt");
const SystemLogger = require("../utils/logger");

// =============================================
// TEACHER CRUD OPERATIONS
// =============================================

/**
 * Create new teacher
 * POST /api/teachers
 */
const createTeacher = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();

    const { first_name, middle_name, last_name, phone_number, department, hire_date, academic_rank, qualification, username, email, password } = req.body;

    if (!username || !email || !password) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "Username, email, and password are required" });
    }

    const [existingUser] = await connection.execute("SELECT id FROM users WHERE username = ? OR email = ?", [username, email]);
    if (existingUser.length > 0) {
      await connection.rollback();
      return res.status(409).json({ success: false, message: "Username or email already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const [userResult] = await connection.execute(
      "INSERT INTO users (username, firstname, lastname, email, password, role, status) VALUES (?, ?, ?, ?, ?, 'teacher', 'active')",
      [username, first_name, last_name, email, hashedPassword]
    );

    const [teacherResult] = await connection.execute(
      `INSERT INTO teachers (first_name, middle_name, last_name, email, phone_number, department, hire_date, academic_rank, qualification, password, user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [first_name, middle_name, last_name, email, phone_number, department, hire_date, academic_rank, qualification, hashedPassword, userResult.insertId]
    );

    await connection.commit();

    const [newTeacher] = await dbConnection.execute(
      `SELECT t.*, u.username, u.email as user_email FROM teachers t LEFT JOIN users u ON t.user_id = u.id WHERE t.teacher_id = ?`,
      [teacherResult.insertId]
    );

    await SystemLogger.logCreate(req.user, "teacher", teacherResult.insertId, newTeacher[0], req.ip, req.get("User-Agent"));

    res.status(201).json({ success: true, message: "Teacher created", data: newTeacher[0] });
  } catch (error) {
    await connection.rollback();
    console.error("Create teacher error:", error);
    res.status(500).json({ success: false, message: "Failed to create teacher" });
  } finally {
    connection.release();
  }
};

/**
 * Get all teachers with filtering
 * GET /api/teachers
 */
const getAllTeachers = async (req, res) => {
  try {
    const { department, academic_rank, is_active, page = 1, limit = 10 } = req.query;

    let query = `
      SELECT t.teacher_id, t.first_name, t.middle_name, t.last_name, t.email, t.phone_number,
        t.department, t.hire_date, t.academic_rank, t.qualification, t.is_active,
        u.username, u.status as user_status,
        CONCAT(t.first_name, ' ', t.middle_name, ' ', t.last_name) as full_name
      FROM teachers t LEFT JOIN users u ON t.user_id = u.id WHERE 1=1
    `;
    const params = [];

    if (department) { query += " AND t.department = ?"; params.push(department); }
    if (academic_rank) { query += " AND t.academic_rank = ?"; params.push(academic_rank); }
    if (is_active !== undefined) { query += " AND t.is_active = ?"; params.push(is_active === 'true'); }

    const [countResult] = await dbConnection.execute(`SELECT COUNT(*) as total FROM (${query}) as t`, params);
    const total = countResult[0].total;

    const offset = (parseInt(page) - 1) * parseInt(limit);
    query += " ORDER BY t.first_name, t.last_name LIMIT ? OFFSET ?";
    params.push(parseInt(limit), offset);

    const [teachers] = await dbConnection.execute(query, params);

    res.json({ success: true, data: teachers, pagination: { page: parseInt(page), limit: parseInt(limit), total, pages: Math.ceil(total / parseInt(limit)) } });
  } catch (error) {
    console.error("Get teachers error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch teachers" });
  }
};

/**
 * Get teacher by ID
 * GET /api/teachers/:teacherId
 */
const getTeacherById = async (req, res) => {
  try {
    const { teacherId } = req.params;

    const [teachers] = await dbConnection.execute(
      `SELECT t.*, d.dept_name, u.username, u.role, u.id as user_id
       FROM teachers t LEFT JOIN departments d ON t.department = d.dept_code
       INNER JOIN users u ON t.user_id = u.id WHERE t.teacher_id = ?`,
      [teacherId]
    );

    if (teachers.length === 0) {
      return res.status(404).json({ success: false, message: "Teacher not found" });
    }

    res.json({ success: true, data: teachers[0] });
  } catch (error) {
    console.error("Get teacher error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch teacher" });
  }
};

/**
 * Get teacher by user ID
 * GET /api/teachers/by-user/:userId
 */
const getTeacherByUserId = async (req, res) => {
  try {
    const { userId } = req.params;

    const [teachers] = await dbConnection.execute(
      `SELECT t.*, d.dept_name, u.username, u.role
       FROM teachers t LEFT JOIN departments d ON t.department = d.dept_code
       INNER JOIN users u ON t.user_id = u.id WHERE t.user_id = ?`,
      [userId]
    );

    if (teachers.length === 0) {
      return res.status(404).json({ success: false, message: "Teacher not found" });
    }

    res.json({ success: true, data: teachers[0] });
  } catch (error) {
    console.error("Get teacher by user_id error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch teacher" });
  }
};

/**
 * Update teacher
 * PUT /api/teachers/:id
 */
const updateTeacher = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();

    const { id } = req.params;
    const updateFields = req.body;

    const [existing] = await connection.execute("SELECT teacher_id, user_id FROM teachers WHERE teacher_id = ?", [id]);
    if (existing.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Teacher not found" });
    }

    const teacherFields = ["first_name", "middle_name", "last_name", "phone_number", "department", "hire_date", "academic_rank", "qualification", "is_active"];
    const setClauses = [];
    const params = [];

    teacherFields.forEach(field => {
      if (updateFields[field] !== undefined) {
        setClauses.push(`${field} = ?`);
        params.push(updateFields[field]);
      }
    });

    // Handle password update
    if (updateFields.password) {
      const hashedPassword = await bcrypt.hash(updateFields.password, 10);
      setClauses.push("password = ?");
      params.push(hashedPassword);

      // Also update user password
      await connection.execute("UPDATE users SET password = ? WHERE id = ?", [hashedPassword, existing[0].user_id]);
    }

    if (setClauses.length > 0) {
      params.push(id);
      await connection.execute(`UPDATE teachers SET ${setClauses.join(", ")} WHERE teacher_id = ?`, params);
    }

    await connection.commit();

    const [updated] = await dbConnection.execute(
      `SELECT t.*, u.username, u.email as user_email FROM teachers t LEFT JOIN users u ON t.user_id = u.id WHERE t.teacher_id = ?`, [id]
    );

    await SystemLogger.logUpdate(req.user, "teacher", id, existing[0], updated[0], req.ip, req.get("User-Agent"));

    res.json({ success: true, message: "Teacher updated", data: updated[0] });
  } catch (error) {
    await connection.rollback();
    console.error("Update teacher error:", error);
    res.status(500).json({ success: false, message: "Failed to update teacher" });
  } finally {
    connection.release();
  }
};

/**
 * Delete teacher
 * DELETE /api/teachers/:id
 */
const deleteTeacher = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();

    const { id } = req.params;
    const [teacher] = await connection.execute("SELECT teacher_id, user_id FROM teachers WHERE teacher_id = ?", [id]);
    if (teacher.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Teacher not found" });
    }

    await connection.execute("DELETE FROM course_assignments WHERE teacher_id = ?", [id]);
    await connection.execute("DELETE FROM grade_approval_logs WHERE action_by = ?", [id]);
    await connection.execute("DELETE FROM teachers WHERE teacher_id = ?", [id]);
    await connection.execute("DELETE FROM users WHERE id = ?", [teacher[0].user_id]);

    await connection.commit();

    await SystemLogger.logDelete(req.user, "teacher", id, teacher[0], req.ip, req.get("User-Agent"));

    res.json({ success: true, message: "Teacher deleted" });
  } catch (error) {
    await connection.rollback();
    console.error("Delete teacher error:", error);
    res.status(500).json({ success: false, message: "Failed to delete teacher" });
  } finally {
    connection.release();
  }
};

/**
 * Toggle teacher active status
 * PUT /api/teachers/:teacherId/toggle-active
 */
const toggleTeacherStatus = async (req, res) => {
  try {
    const { teacherId } = req.params;
    const [teacher] = await dbConnection.execute("SELECT teacher_id, is_active FROM teachers WHERE teacher_id = ?", [teacherId]);
    if (teacher.length === 0) return res.status(404).json({ success: false, message: "Teacher not found" });

    const newStatus = !teacher[0].is_active;
    await dbConnection.execute("UPDATE teachers SET is_active = ? WHERE teacher_id = ?", [newStatus, teacherId]);

    res.json({ success: true, message: `Teacher ${newStatus ? "activated" : "deactivated"}`, data: { is_active: newStatus } });
  } catch (error) {
    console.error("Toggle status error:", error);
    res.status(500).json({ success: false, message: "Failed to toggle status" });
  }
};

// =============================================
// TEACHER DEPARTMENT & COURSES
// =============================================

/**
 * Get teachers by department
 * GET /api/teachers/department/:department
 */
const getTeachersByDepartment = async (req, res) => {
  try {
    const { department } = req.params;
    const [teachers] = await dbConnection.execute(
      "SELECT teacher_id, first_name, middle_name, last_name, email, phone_number, academic_rank, qualification, is_active FROM teachers WHERE department = ? AND is_active = true ORDER BY first_name",
      [department]
    );
    res.json({ success: true, data: teachers, count: teachers.length });
  } catch (error) {
    console.error("Get teachers by department error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch teachers" });
  }
};

/**
 * Get teacher courses
 * GET /api/teachers/:teacherId/courses
 */
const getTeacherCourses = async (req, res) => {
  try {
    const { teacherId } = req.params;

    const [teacher] = await dbConnection.execute("SELECT teacher_id FROM teachers WHERE teacher_id = ?", [teacherId]);
    if (teacher.length === 0) return res.status(404).json({ success: false, message: "Teacher not found" });

    const [courses] = await dbConnection.execute(
      `SELECT c.*, COUNT(DISTINCT sc.student_id) as enrolled_students,
        SUM(CASE WHEN sfg.is_complete = 1 THEN 1 ELSE 0 END) as completed_students
       FROM courses c
       INNER JOIN course_assignments ca ON c.course_id = ca.course_id
       LEFT JOIN student_courses sc ON c.course_id = sc.course_id
       LEFT JOIN student_final_grades sfg ON sc.student_id = sfg.student_id AND sc.course_id = sfg.course_id
       WHERE ca.teacher_id = ?
       GROUP BY c.course_id
       HAVING enrolled_students = 0 OR completed_students < enrolled_students OR completed_students IS NULL
       ORDER BY c.course_code`,
      [teacherId]
    );

    res.json({ success: true, data: courses, count: courses.length });
  } catch (error) {
    console.error("Get teacher courses error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch courses" });
  }
};

/**
 * Get teacher completed courses
 * GET /api/teachers/:teacherId/courses/completed
 */
const getTeacherCompletedCourses = async (req, res) => {
  try {
    const { teacherId } = req.params;

    const [teacher] = await dbConnection.execute("SELECT teacher_id FROM teachers WHERE teacher_id = ?", [teacherId]);
    if (teacher.length === 0) return res.status(404).json({ success: false, message: "Teacher not found" });

    const [courses] = await dbConnection.execute(
      `SELECT c.*, ca.section as teacher_section,
        COUNT(DISTINCT s.student_id) as enrolled_students,
        COUNT(DISTINCT CASE WHEN sfg.is_complete = 1 THEN sfg.student_id END) as completed_students
       FROM courses c
       INNER JOIN course_assignments ca ON c.course_id = ca.course_id
       LEFT JOIN student_courses sc ON c.course_id = sc.course_id
       LEFT JOIN students s ON sc.student_id = s.student_id AND s.section = ca.section
       LEFT JOIN student_final_grades sfg ON c.course_id = sfg.course_id AND s.student_id = sfg.student_id
       WHERE ca.teacher_id = ?
       GROUP BY c.course_id, ca.section
       HAVING enrolled_students > 0 AND completed_students = enrolled_students
       ORDER BY c.course_code`,
      [teacherId]
    );

    res.json({ success: true, data: courses, count: courses.length });
  } catch (error) {
    console.error("Get completed courses error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch completed courses" });
  }
};

/**
 * Get students by teacher course
 * GET /api/teachers/:teacherId/courses/:courseId/students
 */
const getStudentsByTeacherCourse = async (req, res) => {
  try {
    const { teacherId, courseId } = req.params;

    const [assignment] = await dbConnection.execute(
      "SELECT ca.*, c.course_code, c.course_name FROM course_assignments ca JOIN courses c ON ca.course_id = c.course_id WHERE ca.teacher_id = ? AND ca.course_id = ?",
      [teacherId, courseId]
    );

    if (assignment.length === 0) return res.status(404).json({ success: false, message: "Teacher not assigned to this course" });

    const teacherSection = assignment[0].section;

    const [students] = await dbConnection.execute(
      `SELECT s.*, sc.enrollment_date, sfg.final_grade_letter, sfg.calculated_grade, sfg.is_complete,
        (s.section = ?) as section_matches
       FROM students s
       INNER JOIN student_courses sc ON s.student_id = sc.student_id
       LEFT JOIN student_final_grades sfg ON s.student_id = sfg.student_id AND sc.course_id = sfg.course_id
       WHERE sc.course_id = ?
       ORDER BY section_matches DESC, s.last_name, s.first_name`,
      [teacherSection, courseId]
    );

    // Get grades for students
    const studentIds = students.filter(s => s.section_matches).map(s => s.student_id);
    let gradesByStudent = {};

    if (studentIds.length > 0) {
      const [grades] = await dbConnection.execute(
        "SELECT * FROM grades WHERE course_id = ? AND student_id IN (?) ORDER BY student_id, assessment_type",
        [courseId, studentIds]
      );
      grades.forEach(g => {
        if (!gradesByStudent[g.student_id]) gradesByStudent[g.student_id] = {};
        gradesByStudent[g.student_id][g.assessment_type] = g;
      });
    }

    const studentsWithGrades = students.map(s => ({
      ...s,
      section_matches: s.section_matches === 1,
      grades: gradesByStudent[s.student_id] || {},
      has_grades: Object.keys(gradesByStudent[s.student_id] || {}).length > 0,
    }));

    const matchedCount = studentsWithGrades.filter(s => s.section_matches).length;

    res.json({
      success: true,
      data: {
        course: assignment[0],
        students: studentsWithGrades,
        section_info: { teacher_section: teacherSection, total: students.length, matched: matchedCount },
      },
    });
  } catch (error) {
    console.error("Get students by course error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch students" });
  }
};

/**
 * Mark course complete for students
 * POST /api/teachers/:teacherId/courses/:courseId/complete
 */
const markCourseCompleteForStudents = async (req, res) => {
  try {
    const { teacherId, courseId } = req.params;

    const [assignment] = await dbConnection.execute(
      "SELECT * FROM course_assignments WHERE course_id = ? AND teacher_id = ?",
      [courseId, teacherId]
    );

    if (assignment.length === 0) return res.status(403).json({ success: false, message: "Not assigned to this course" });

    const [students] = await dbConnection.execute("SELECT student_id FROM student_courses WHERE course_id = ?", [courseId]);
    if (students.length === 0) return res.status(400).json({ success: false, message: "No students enrolled" });

    for (const s of students) {
      const [existing] = await dbConnection.execute("SELECT id FROM student_final_grades WHERE student_id = ? AND course_id = ?", [s.student_id, courseId]);
      if (existing.length > 0) {
        await dbConnection.execute("UPDATE student_final_grades SET is_complete = 1 WHERE student_id = ? AND course_id = ?", [s.student_id, courseId]);
      } else {
        await dbConnection.execute("INSERT INTO student_final_grades (student_id, course_id, is_complete) VALUES (?, ?, 1)", [s.student_id, courseId]);
      }
    }

    res.json({ success: true, message: "Course marked complete", students: students.length });
  } catch (error) {
    console.error("Mark complete error:", error);
    res.status(500).json({ success: false, message: "Failed to mark complete" });
  }
};

// =============================================
// TEACHER STATISTICS & SCHEDULE
// =============================================

/**
 * Get teacher statistics
 * GET /api/teachers/:teacherId/statistics
 */
const getTeacherStatistics = async (req, res) => {
  try {
    const { teacherId } = req.params;

    const [courses] = await dbConnection.execute("SELECT COUNT(*) as count FROM course_assignments WHERE teacher_id = ?", [teacherId]);
    const [students] = await dbConnection.execute(
      "SELECT COUNT(DISTINCT sc.student_id) as count FROM student_courses sc JOIN course_assignments ca ON sc.course_id = ca.course_id WHERE ca.teacher_id = ?",
      [teacherId]
    );

    res.json({ success: true, data: { total_courses: courses[0].count, total_students: students[0].count } });
  } catch (error) {
    console.error("Statistics error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch statistics" });
  }
};

/**
 * Get teacher schedule
 * GET /api/teachers/:teacherId/schedule
 */
const getTeacherSchedule = async (req, res) => {
  try {
    const { teacherId } = req.params;

    const [courses] = await dbConnection.execute(
      `SELECT c.course_code, c.course_name, c.credits, c.academic_year, c.semester, ca.section
       FROM course_assignments ca JOIN courses c ON ca.course_id = c.course_id
       WHERE ca.teacher_id = ? AND c.is_active = true ORDER BY c.academic_year DESC, c.semester`,
      [teacherId]
    );

    res.json({ success: true, data: courses });
  } catch (error) {
    console.error("Schedule error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch schedule" });
  }
};

/**
 * Get all students for teacher
 * GET /api/teachers/:teacherId/students
 */
const getTeacherStudents = async (req, res) => {
  try {
    const { teacherId } = req.params;

    const [students] = await dbConnection.execute(
      `SELECT DISTINCT s.student_id, s.first_name, s.last_name, s.department, s.program
       FROM students s
       JOIN student_courses sc ON s.student_id = sc.student_id
       JOIN course_assignments ca ON sc.course_id = ca.course_id
       WHERE ca.teacher_id = ? ORDER BY s.last_name, s.first_name`,
      [teacherId]
    );

    res.json({ success: true, data: students, count: students.length });
  } catch (error) {
    console.error("Students error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch students" });
  }
};

module.exports = {
  createTeacher,
  getAllTeachers,
  getTeacherById,
  getTeacherByUserId,
  updateTeacher,
  deleteTeacher,
  toggleTeacherStatus,
  getTeachersByDepartment,
  getTeacherCourses,
  getTeacherCompletedCourses,
  getStudentsByTeacherCourse,
  markCourseCompleteForStudents,
  getTeacherStatistics,
  getTeacherSchedule,
  getTeacherStudents,
};