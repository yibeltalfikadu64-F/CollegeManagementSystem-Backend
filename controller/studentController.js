const dbConnection = require("../db/dbConfig");
const bcrypt = require("bcrypt");
const SystemLogger = require("../utils/logger");

// =============================================
// STUDENT CRUD OPERATIONS
// =============================================

/**
 * Get all students with filtering and pagination
 * GET /api/students
 */
const getAllStudents = async (req, res) => {
  try {
    const { department, program, classification, academic_year, current_year, semester, status, page = 1, limit = 10 } = req.query;

    let query = `
      SELECT s.student_id, s.first_name, s.middle_name, s.last_name, s.age, s.sex,
        s.department, s.program, s.classification, s.academic_year,
        s.current_year, s.semester, s.register_date, s.email, s.status,
        CONCAT(s.first_name, ' ', COALESCE(s.middle_name, ''), ' ', s.last_name) as full_name
      FROM students s WHERE 1=1
    `;
    const params = [];

    if (department) { query += " AND s.department = ?"; params.push(department); }
    if (program) { query += " AND s.program = ?"; params.push(program); }
    if (classification) { query += " AND s.classification = ?"; params.push(classification); }
    if (academic_year) { query += " AND s.academic_year = ?"; params.push(academic_year); }
    if (current_year) { query += " AND s.current_year = ?"; params.push(current_year); }
    if (semester) { query += " AND s.semester = ?"; params.push(semester); }
    if (status) { query += " AND s.status = ?"; params.push(status); }

    const [countResult] = await dbConnection.execute(`SELECT COUNT(*) as total FROM (${query}) as t`, params);
    const total = countResult[0].total;

    const offset = (parseInt(page) - 1) * parseInt(limit);
    query += " ORDER BY s.first_name, s.last_name LIMIT ? OFFSET ?";
    params.push(parseInt(limit), offset);

    const [students] = await dbConnection.execute(query, params);

    res.json({
      success: true, data: students,
      pagination: { page: parseInt(page), limit: parseInt(limit), total, pages: Math.ceil(total / parseInt(limit)) },
    });
  } catch (error) {
    console.error("Get students error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch students" });
  }
};

/**
 * Get student by ID
 * GET /api/students/:id
 */
const getStudentById = async (req, res) => {
  try {
    const { id } = req.params;

    const [students] = await dbConnection.execute(
      `SELECT s.*, CONCAT(s.first_name, ' ', COALESCE(s.middle_name, ''), ' ', s.last_name) as full_name
       FROM students s WHERE s.student_id = ?`, [id]
    );

    if (students.length === 0) {
      return res.status(404).json({ success: false, message: "Student not found" });
    }

    const [courses] = await dbConnection.execute(
      `SELECT c.course_id, c.course_code, c.course_name, c.credits, sc.enrollment_date
       FROM student_courses sc JOIN courses c ON sc.course_id = c.course_id
       WHERE sc.student_id = ?`, [id]
    );

    const [grades] = await dbConnection.execute(
      `SELECT c.course_code, c.course_name, c.credits, sfg.final_grade_letter, sfg.calculated_grade
       FROM student_final_grades sfg JOIN courses c ON sfg.course_id = c.course_id
       WHERE sfg.student_id = ?`, [id]
    );

    res.json({ success: true, data: { ...students[0], enrolled_courses: courses, academic_results: grades } });
  } catch (error) {
    console.error("Get student error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch student" });
  }
};

/**
 * Get students by department
 * GET /api/students/department/:department
 */
const getStudentsByDepartment = async (req, res) => {
  try {
    const { department } = req.params;
    const [students] = await dbConnection.execute(
      `SELECT student_id, first_name, middle_name, last_name, program, current_year, semester, status
       FROM students WHERE department = ? ORDER BY first_name`, [department]
    );
    res.json({ success: true, data: students, count: students.length });
  } catch (error) {
    console.error("Get students by department error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch students" });
  }
};

/**
 * Get students by course
 * GET /api/students/course/:courseId
 */
const getStudentsByCourse = async (req, res) => {
  try {
    const { courseId } = req.params;
    const [students] = await dbConnection.execute(
      `SELECT s.student_id, s.first_name, s.middle_name, s.last_name,
        CONCAT(s.first_name, ' ', s.last_name) as full_name
       FROM students s JOIN student_courses sc ON s.student_id = sc.student_id
       WHERE sc.course_id = ? ORDER BY s.first_name`, [courseId]
    );
    const [course] = await dbConnection.execute("SELECT course_code, course_name FROM courses WHERE course_id = ?", [courseId]);
    res.json({ success: true, data: students, course: course[0] || null, count: students.length });
  } catch (error) {
    console.error("Get students by course error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch students" });
  }
};

/**
 * Create new student
 * POST /api/students/create
 */
const createStudent = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();

    const { first_name, middle_name, last_name, age, sex, department, program, classification, academic_year, section, current_year, semester, register_date, username, email, password } = req.body;

    if (!username || !email || !password) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "Username, email, and password are required" });
    }

    // Check existing user
    const [existing] = await connection.execute("SELECT id FROM users WHERE username = ? OR email = ?", [username, email]);
    if (existing.length > 0) {
      await connection.rollback();
      return res.status(409).json({ success: false, message: "Username or email already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user
    const [userResult] = await connection.execute(
      "INSERT INTO users (username, firstname, lastname, email, password, role, status) VALUES (?, ?, ?, ?, ?, 'student', 'active')",
      [username, first_name, last_name, email, hashedPassword]
    );

    // Generate student ID
    const year = new Date().getFullYear();
    const [lastStudent] = await connection.execute("SELECT student_id FROM students WHERE student_id LIKE ? ORDER BY student_id DESC LIMIT 1", [`IHSC${year}-%`]);
    const lastNum = lastStudent.length > 0 ? parseInt(lastStudent[0].student_id.split("-")[1]) : 0;
    const student_id = `IHSC${year}-${String(lastNum + 1).padStart(3, "0")}`;

    // Create student
    await connection.execute(
      `INSERT INTO students (student_id, first_name, middle_name, last_name, age, sex, department, program, classification, academic_year, section, current_year, semester, register_date, username, email, password, user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [student_id, first_name, middle_name, last_name, age, sex, department, program, classification, academic_year, section, current_year, semester, register_date, username, email, hashedPassword, userResult.insertId]
    );

    // Find matching courses and enroll
    const [courses] = await connection.execute(
      "SELECT course_id FROM courses WHERE department = ? AND program = ? AND classification = ? AND year_of_study = ? AND semester = ? AND is_active = true",
      [department, program, classification, current_year, semester]
    );

    for (const course of courses) {
      await connection.execute("INSERT INTO student_courses (student_id, course_id, enrollment_date) VALUES (?, ?, ?)", [student_id, course.course_id, register_date]);
    }

    await connection.commit();

    const [newStudent] = await dbConnection.execute(
      "SELECT s.*, u.username, u.email FROM students s JOIN users u ON s.user_id = u.id WHERE s.student_id = ?", [student_id]
    );

    await SystemLogger.logCreate(req.user, "student", student_id, newStudent[0], req.ip, req.get("User-Agent"));

    res.status(201).json({ success: true, message: `Student created and enrolled in ${courses.length} courses`, data: newStudent[0] });
  } catch (error) {
    await connection.rollback();
    console.error("Create student error:", error);
    res.status(500).json({ success: false, message: "Failed to create student" });
  } finally {
    connection.release();
  }
};

/**
 * Update student
 * PUT /api/students/:student_id
 */
const updateStudent = async (req, res) => {
  try {
    const { student_id } = req.params;
    const updateFields = req.body;

    const [existing] = await dbConnection.execute("SELECT student_id FROM students WHERE student_id = ?", [student_id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: "Student not found" });
    }

    const allowedFields = ["first_name", "middle_name", "last_name", "age", "sex", "department", "program", "classification", "academic_year", "current_year", "semester", "register_date", "section", "status"];
    const setClauses = [];
    const params = [];

    allowedFields.forEach(field => {
      if (updateFields[field] !== undefined) {
        setClauses.push(`${field} = ?`);
        params.push(updateFields[field]);
      }
    });

    if (setClauses.length === 0) {
      return res.status(400).json({ success: false, message: "No valid fields to update" });
    }

    params.push(student_id);
    await dbConnection.execute(`UPDATE students SET ${setClauses.join(", ")} WHERE student_id = ?`, params);

    const [updated] = await dbConnection.execute("SELECT * FROM students WHERE student_id = ?", [student_id]);

    await SystemLogger.logUpdate(req.user, "student", student_id, existing[0], updated[0], req.ip, req.get("User-Agent"));

    res.json({ success: true, message: "Student updated", data: updated[0] });
  } catch (error) {
    console.error("Update student error:", error);
    res.status(500).json({ success: false, message: "Failed to update student" });
  }
};

/**
 * Delete student
 * DELETE /api/students/:id
 */
const deleteStudent = async (req, res) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();
    const { id } = req.params;

    const [student] = await connection.execute("SELECT * FROM students WHERE student_id = ?", [id]);
    if (student.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Student not found" });
    }

    await connection.execute("DELETE FROM student_courses WHERE student_id = ?", [id]);
    await connection.execute("DELETE FROM grades WHERE student_id = ?", [id]);
    await connection.execute("DELETE FROM student_final_grades WHERE student_id = ?", [id]);
    await connection.execute("DELETE FROM students WHERE student_id = ?", [id]);

    await connection.commit();
    await SystemLogger.logDelete(req.user, "student", id, student[0], req.ip, req.get("User-Agent"));

    res.json({ success: true, message: "Student deleted" });
  } catch (error) {
    await connection.rollback();
    console.error("Delete student error:", error);
    res.status(500).json({ success: false, message: "Failed to delete student" });
  } finally {
    connection.release();
  }
};

// =============================================
// STUDENT STATISTICS & SEARCH
// =============================================

const getStudentStats = async (req, res) => {
  try {
    const [summary] = await dbConnection.execute("SELECT COUNT(*) as total, COUNT(DISTINCT department) as departments, AVG(age) as avg_age FROM students");
    const [deptStats] = await dbConnection.execute("SELECT department, COUNT(*) as count FROM students GROUP BY department ORDER BY count DESC");
    res.json({ success: true, data: { summary: summary[0], by_department: deptStats } });
  } catch (error) {
    console.error("Get stats error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch statistics" });
  }
};

const searchStudents = async (req, res) => {
  try {
    const { query } = req.params;
    const [students] = await dbConnection.execute(
      "SELECT student_id, first_name, middle_name, last_name, department, program FROM students WHERE first_name LIKE ? OR last_name LIKE ? OR student_id LIKE ? LIMIT 20",
      [`%${query}%`, `%${query}%`, `%${query}%`]
    );
    res.json({ success: true, data: students, count: students.length });
  } catch (error) {
    console.error("Search error:", error);
    res.status(500).json({ success: false, message: "Failed to search students" });
  }
};

const getStudentsByProgramAndYear = async (req, res) => {
  try {
    const { program, academicYear } = req.params;
    const [students] = await dbConnection.execute(
      "SELECT student_id, first_name, last_name, department, current_year FROM students WHERE program = ? AND academic_year = ?",
      [program, academicYear]
    );
    res.json({ success: true, data: students, count: students.length });
  } catch (error) {
    console.error("Get by program error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch students" });
  }
};

// =============================================
// SEMESTER REGISTRATION
// =============================================

const registerStudentForSemester = async (req, res) => {
  try {
    const { student_id } = req.params;
    const { academic_year, year_of_study, semester, department, program, classification } = req.body;

    const [existing] = await dbConnection.execute(
      "SELECT history_id FROM student_academic_history WHERE student_id = ? AND academic_year = ? AND year_of_study = ? AND semester = ?",
      [student_id, academic_year, year_of_study, semester]
    );
    if (existing.length > 0) {
      return res.status(400).json({ success: false, message: "Already registered for this semester" });
    }

    await dbConnection.execute(
      "INSERT INTO student_academic_history (student_id, academic_year, year_of_study, semester, department, program, classification, registration_date) VALUES (?, ?, ?, ?, ?, ?, ?, CURDATE())",
      [student_id, academic_year, year_of_study, semester, department, program, classification]
    );

    res.json({ success: true, message: "Registered for semester" });
  } catch (error) {
    console.error("Register semester error:", error);
    res.status(500).json({ success: false, message: "Failed to register" });
  }
};

const getStudentAcademicHistory = async (req, res) => {
  try {
    const { student_id } = req.params;
    const [history] = await dbConnection.execute(
      "SELECT * FROM student_academic_history WHERE student_id = ? ORDER BY academic_year ASC, semester ASC",
      [student_id]
    );
    res.json({ success: true, data: history });
  } catch (error) {
    console.error("Academic history error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch history" });
  }
};

const getStudentAcademicHistoryy = async (req, res) => {
  try {
    const { student_id } = req.params;
    const [history] = await dbConnection.execute(
      `SELECT sah.*, COUNT(DISTINCT sc.course_id) as courses_enrolled
       FROM student_academic_history sah
       LEFT JOIN student_courses sc ON sah.student_id = sc.student_id
       WHERE sah.student_id = ?
       GROUP BY sah.history_id ORDER BY sah.academic_year DESC, sah.semester DESC`,
      [student_id]
    );
    res.json({ success: true, data: history });
  } catch (error) {
    console.error("Academic history error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch history" });
  }
};

// =============================================
// AUTO REGISTRATION
// =============================================

const triggerAutoRegistration = async (req, res) => {
  try {
    const { student_id } = req.params;
    const result = await checkAndRegisterNextSemester(student_id);
    res.json({ success: result.success, message: result.message, data: result });
  } catch (error) {
    console.error("Auto registration error:", error);
    res.status(500).json({ success: false, message: "Failed to auto-register" });
  }
};

const triggerBatchAutoRegistration = async (req, res) => {
  try {
    const [students] = await dbConnection.execute("SELECT student_id FROM students WHERE status = 'active'");
    let registered = 0;
    for (const s of students) {
      const result = await checkAndRegisterNextSemester(s.student_id);
      if (result.success) registered++;
    }
    res.json({ success: true, message: `${registered} students auto-registered`, total: students.length, registered });
  } catch (error) {
    console.error("Batch auto-reg error:", error);
    res.status(500).json({ success: false, message: "Failed batch auto-registration" });
  }
};

const getStudentAcademicProgression = async (req, res) => {
  try {
    const { student_id } = req.params;
    const [student] = await dbConnection.execute("SELECT current_year, semester FROM students WHERE student_id = ?", [student_id]);
    if (student.length === 0) return res.status(404).json({ success: false, message: "Student not found" });

    const [courses] = await dbConnection.execute(
      "SELECT COUNT(*) as total, SUM(CASE WHEN is_complete = 1 THEN 1 ELSE 0 END) as completed FROM student_final_grades WHERE student_id = ?",
      [student_id]
    );

    res.json({ success: true, data: { student: student[0], courses: courses[0], eligible: courses[0].total === courses[0].completed } });
  } catch (error) {
    console.error("Progression error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch progression" });
  }
};

// =============================================
// STUDENT COURSES
// =============================================

const getStudentEnrolledCourses = async (req, res) => {
  try {
    const { student_id } = req.params;
    const [courses] = await dbConnection.execute(
      `SELECT sc.*, c.course_code, c.course_name, c.credits, c.academic_year, c.semester,
        sfg.final_grade_letter, sfg.calculated_grade, sfg.is_complete
       FROM student_courses sc JOIN courses c ON sc.course_id = c.course_id
       LEFT JOIN student_final_grades sfg ON sc.student_id = sfg.student_id AND sc.course_id = sfg.course_id
       WHERE sc.student_id = ? ORDER BY c.academic_year DESC, c.semester DESC`, [student_id]
    );
    res.json({ success: true, data: courses, count: courses.length });
  } catch (error) {
    console.error("Enrolled courses error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch courses" });
  }
};

const getCourseDetails = async (req, res) => {
  try {
    const { student_id, course_id } = req.params;
    const [course] = await dbConnection.execute(
      `SELECT c.*, sc.enrollment_date, sfg.final_grade_letter, sfg.calculated_grade, sfg.is_complete
       FROM courses c JOIN student_courses sc ON c.course_id = sc.course_id
       LEFT JOIN student_final_grades sfg ON sc.student_id = sfg.student_id AND sc.course_id = sfg.course_id
       WHERE sc.student_id = ? AND sc.course_id = ?`, [student_id, course_id]
    );
    if (course.length === 0) return res.status(404).json({ success: false, message: "Course not found" });
    res.json({ success: true, data: course[0] });
  } catch (error) {
    console.error("Course details error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch course" });
  }
};

const getStudentCompletedCourses = async (req, res) => {
  try {
    const { student_id } = req.params;
    const [courses] = await dbConnection.execute(
      `SELECT c.*, sfg.final_grade_letter, sfg.calculated_grade
       FROM student_final_grades sfg JOIN courses c ON sfg.course_id = c.course_id
       WHERE sfg.student_id = ? AND sfg.is_complete = 1`, [student_id]
    );
    res.json({ success: true, data: courses, count: courses.length });
  } catch (error) {
    console.error("Completed courses error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch courses" });
  }
};

// =============================================
// STUDENT PROGRESS & PERFORMANCE
// =============================================

const getStudentProgress = async (req, res) => {
  try {
    const { id } = req.params;
    const [student] = await dbConnection.execute("SELECT * FROM students WHERE student_id = ?", [id]);
    if (student.length === 0) return res.status(404).json({ success: false, message: "Student not found" });

    const cgpa = await calculateStudentCGPA(id);
    const [courses] = await dbConnection.execute(
      "SELECT c.*, sfg.final_grade_letter, sfg.calculated_grade FROM student_final_grades sfg JOIN courses c ON sfg.course_id = c.course_id WHERE sfg.student_id = ?", [id]
    );

    res.json({ success: true, data: { ...student[0], cgpa, courses } });
  } catch (error) {
    console.error("Progress error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch progress" });
  }
};

const getTopStudentsByDepartment = async (req, res) => {
  try {
    const { limit = 10 } = req.query;
    const [students] = await dbConnection.execute("SELECT DISTINCT student_id, first_name, last_name, department FROM students WHERE status = 'active'");

    const withCGPA = await Promise.all(students.map(async (s) => {
      const cgpa = await calculateStudentCGPA(s.student_id);
      return { ...s, cgpa: cgpa.cgpa };
    }));

    const top = withCGPA.filter(s => s.cgpa > 0).sort((a, b) => b.cgpa - a.cgpa).slice(0, parseInt(limit));

    res.json({ success: true, data: top });
  } catch (error) {
    console.error("Top students error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch top students" });
  }
};

const getStudentProgressStats = async (req, res) => {
  try {
    const [stats] = await dbConnection.execute(
      "SELECT COUNT(*) as total, SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active FROM students"
    );
    res.json({ success: true, data: stats[0] });
  } catch (error) {
    console.error("Progress stats error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch stats" });
  }
};

// =============================================
// HELPER FUNCTIONS
// =============================================

const calculateStudentCGPA = async (studentId) => {
  try {
    const [grades] = await dbConnection.execute(
      "SELECT c.credits, sfg.final_grade_letter FROM student_final_grades sfg JOIN courses c ON sfg.course_id = c.course_id WHERE sfg.student_id = ? AND sfg.is_complete = 1",
      [studentId]
    );

    if (grades.length === 0) return { cgpa: 0, totalCredits: 0 };

    const gradePoints = { "A+": 4.0, "A": 4.0, "A-": 3.7, "B+": 3.3, "B": 3.0, "B-": 2.7, "C+": 2.3, "C": 2.0, "C-": 1.7, "D+": 1.3, "D": 1.0, "F": 0.0 };

    let totalPoints = 0, totalCredits = 0;
    grades.forEach(g => {
      const credits = parseFloat(g.credits) || 0;
      totalPoints += (gradePoints[g.final_grade_letter] || 0) * credits;
      totalCredits += credits;
    });

    return { cgpa: totalCredits > 0 ? parseFloat((totalPoints / totalCredits).toFixed(2)) : 0, totalCredits };
  } catch (error) {
    return { cgpa: 0, totalCredits: 0 };
  }
};

const checkAndRegisterNextSemester = async (student_id) => {
  const connection = await dbConnection.getConnection();
  try {
    await connection.beginTransaction();

    const [student] = await connection.execute("SELECT * FROM students WHERE student_id = ?", [student_id]);
    if (student.length === 0) return { success: false, message: "Student not found" };

    const { current_year, semester, department, program, classification, academic_year } = student[0];

    const [completion] = await connection.execute(
      "SELECT COUNT(*) as total, SUM(CASE WHEN is_complete = 1 THEN 1 ELSE 0 END) as completed FROM student_final_grades WHERE student_id = ?",
      [student_id]
    );

    if (completion[0].total === 0 || completion[0].completed < completion[0].total) {
      await connection.rollback();
      return { success: false, message: "Not all courses completed" };
    }

    const next_semester = semester == 1 ? 2 : 1;
    const next_year = semester == 2 ? current_year + 1 : current_year;
    const next_academic_year = semester == 2 ? academic_year + 1 : academic_year;

    const [existing] = await connection.execute(
      "SELECT * FROM student_academic_history WHERE student_id = ? AND academic_year = ? AND year_of_study = ? AND semester = ?",
      [student_id, next_academic_year, next_year, next_semester]
    );
    if (existing.length > 0) {
      await connection.rollback();
      return { success: false, message: "Already registered" };
    }

    await connection.execute(
      "INSERT INTO student_academic_history (student_id, academic_year, year_of_study, semester, department, program, classification, registration_date) VALUES (?, ?, ?, ?, ?, ?, ?, CURDATE())",
      [student_id, next_academic_year, next_year, next_semester, department, program, classification]
    );

    const [courses] = await connection.execute(
      "SELECT course_id FROM courses WHERE year_of_study = ? AND semester = ? AND department = ? AND program = ? AND is_active = true",
      [next_year, next_semester, department, program]
    );

    for (const c of courses) {
      await connection.execute("INSERT INTO student_courses (student_id, course_id, enrollment_date) VALUES (?, ?, NOW())", [student_id, c.course_id]);
    }

    await connection.execute("UPDATE students SET current_year = ?, semester = ?, academic_year = ? WHERE student_id = ?", [next_year, next_semester, next_academic_year, student_id]);
    await connection.commit();

    return { success: true, message: "Registered for next semester", courses_enrolled: courses.length };
  } catch (error) {
    await connection.rollback();
    return { success: false, message: error.message };
  } finally {
    connection.release();
  }
};

module.exports = {
  getAllStudents,
  getStudentById,
  getStudentsByDepartment,
  getStudentsByCourse,
  createStudent,
  updateStudent,
  deleteStudent,
  getStudentStats,
  searchStudents,
  getStudentsByProgramAndYear,
  registerStudentForSemester,
  getStudentAcademicHistory,
  getStudentAcademicHistoryy,
  getStudentAcademicProgression,
  triggerAutoRegistration,
  triggerBatchAutoRegistration,
  getStudentEnrolledCourses,
  getCourseDetails,
  getStudentCompletedCourses,
  getStudentProgress,
  getTopStudentsByDepartment,
  getStudentProgressStats,
};