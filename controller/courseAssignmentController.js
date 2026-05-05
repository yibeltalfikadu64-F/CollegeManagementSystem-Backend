const dbConnection = require("../db/dbConfig");
const SystemLogger = require("../utils/logger");

/**
 * Get all course assignments with filtering and pagination
 * GET /api/course-assignments
 */
const getAllCourseAssignments = async (req, res) => {
  try {
    const { course_id, teacher_id, department, page = 1, limit = 10 } = req.query;

    let query = `
      SELECT 
        ca.assignment_id,
        ca.course_id,
        ca.teacher_id,
        ca.section,
        ca.date_assigned,
        c.course_code,
        c.course_name,
        c.credits,
        c.department as course_department,
        c.program,
        c.classification,
        c.academic_year,
        c.semester,
        t.first_name as teacher_first_name,
        t.middle_name as teacher_middle_name,
        t.last_name as teacher_last_name,
        t.department as teacher_department,
        t.academic_rank,
        t.email as teacher_email,
        CONCAT(t.first_name, ' ', t.last_name) as teacher_full_name
      FROM course_assignments ca
      JOIN courses c ON ca.course_id = c.course_id
      JOIN teachers t ON ca.teacher_id = t.teacher_id
      WHERE 1=1
    `;
    const queryParams = [];

    if (course_id) {
      query += " AND ca.course_id = ?";
      queryParams.push(parseInt(course_id));
    }
    if (teacher_id) {
      query += " AND ca.teacher_id = ?";
      queryParams.push(parseInt(teacher_id));
    }
    if (department) {
      query += " AND (c.department = ? OR t.department = ?)";
      queryParams.push(department, department);
    }

    // Count total records
    const countQuery = `SELECT COUNT(*) as total FROM (${query}) as filtered`;
    const [countResult] = await dbConnection.execute(countQuery, queryParams);
    const total = countResult[0].total;

    // Apply pagination
    const offset = (parseInt(page) - 1) * parseInt(limit);
    query += " ORDER BY ca.date_assigned DESC LIMIT ? OFFSET ?";
    queryParams.push(parseInt(limit), offset);

    const [assignments] = await dbConnection.execute(query, queryParams);

    res.json({
      success: true,
      data: assignments,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (error) {
    console.error("Get course assignments error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch course assignments",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get assignment by ID
 * GET /api/course-assignments/:id
 */
const getAssignmentById = async (req, res) => {
  try {
    const { id } = req.params;

    const [assignments] = await dbConnection.execute(
      `SELECT 
        ca.assignment_id,
        ca.course_id,
        ca.teacher_id,
        ca.section,
        ca.date_assigned,
        c.course_code,
        c.course_name,
        c.credits,
        c.department as course_department,
        c.program,
        c.classification,
        c.academic_year,
        c.semester,
        t.first_name as teacher_first_name,
        t.middle_name as teacher_middle_name,
        t.last_name as teacher_last_name,
        t.department as teacher_department,
        t.academic_rank,
        t.qualification,
        t.email as teacher_email,
        t.phone_number,
        CONCAT(t.first_name, ' ', t.last_name) as teacher_full_name
       FROM course_assignments ca
       JOIN courses c ON ca.course_id = c.course_id
       JOIN teachers t ON ca.teacher_id = t.teacher_id
       WHERE ca.assignment_id = ?`,
      [id]
    );

    if (assignments.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Assignment not found",
      });
    }

    res.json({
      success: true,
      data: assignments[0],
    });
  } catch (error) {
    console.error("Get assignment by ID error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch assignment",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get courses by teacher
 * GET /api/course-assignments/teacher/:teacherId
 */
const getCoursesByTeacher = async (req, res) => {
  try {
    const { teacherId } = req.params;

    const [courses] = await dbConnection.execute(
      `SELECT 
        ca.assignment_id,
        ca.section,
        ca.date_assigned,
        c.course_id,
        c.course_code,
        c.course_name,
        c.credits,
        c.department,
        c.program,
        c.classification,
        c.academic_year,
        c.semester
       FROM course_assignments ca
       JOIN courses c ON ca.course_id = c.course_id
       WHERE ca.teacher_id = ? AND c.is_active = true
       ORDER BY c.course_code`,
      [teacherId]
    );

    const [teacher] = await dbConnection.execute(
      "SELECT first_name, middle_name, last_name, department FROM teachers WHERE teacher_id = ?",
      [teacherId]
    );

    res.json({
      success: true,
      data: courses,
      teacher: teacher[0] || null,
      count: courses.length,
    });
  } catch (error) {
    console.error("Get courses by teacher error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch teacher courses",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get teachers by course
 * GET /api/course-assignments/course/:courseId
 */
const getTeachersByCourse = async (req, res) => {
  try {
    const { courseId } = req.params;

    const [teachers] = await dbConnection.execute(
      `SELECT 
        ca.assignment_id,
        ca.section,
        ca.date_assigned,
        t.teacher_id,
        t.first_name,
        t.middle_name,
        t.last_name,
        t.department,
        t.academic_rank,
        t.email,
        t.phone_number,
        CONCAT(t.first_name, ' ', t.last_name) as full_name
       FROM course_assignments ca
       JOIN teachers t ON ca.teacher_id = t.teacher_id
       WHERE ca.course_id = ? AND t.is_active = true
       ORDER BY t.first_name, t.last_name`,
      [courseId]
    );

    const [course] = await dbConnection.execute(
      "SELECT course_code, course_name FROM courses WHERE course_id = ?",
      [courseId]
    );

    res.json({
      success: true,
      data: teachers,
      course: course[0] || null,
      count: teachers.length,
    });
  } catch (error) {
    console.error("Get teachers by course error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch course teachers",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Assign course to teacher (Department Head only)
 * POST /api/course-assignments/assign/:head_teacher_id
 */
const assignCourseToTeacher = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { course_id, teacher_id, section, date_assigned } = req.body;
    const { head_teacher_id } = req.params;

    if (!head_teacher_id) {
      await connection.rollback();
      return res.status(401).json({
        success: false,
        message: "Department head ID is required",
      });
    }

    if (!section) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Section is required for course assignment",
      });
    }

    // Verify department head
    const [headInfo] = await connection.execute(
      `SELECT t.department as head_dept_name, d.dept_name
       FROM teachers t
       LEFT JOIN departments d ON t.teacher_id = d.dept_head_id
       WHERE t.teacher_id = ? AND t.is_dept_head = true`,
      [head_teacher_id]
    );

    if (headInfo.length === 0) {
      await connection.rollback();
      return res.status(403).json({
        success: false,
        message: "Only department heads can assign courses",
      });
    }

    // Check if course exists and is active
    const [course] = await connection.execute(
      "SELECT course_id, course_name, course_code FROM courses WHERE course_id = ? AND is_active = true",
      [course_id]
    );

    if (course.length === 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Course not found or inactive",
      });
    }

    // Check if teacher exists and is active
    const [teacher] = await connection.execute(
      "SELECT teacher_id, first_name, last_name, is_active FROM teachers WHERE teacher_id = ?",
      [teacher_id]
    );

    if (teacher.length === 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Teacher not found",
      });
    }

    if (!teacher[0].is_active) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Teacher is inactive",
      });
    }

    // Check for duplicate assignment
    const [existing] = await connection.execute(
      "SELECT assignment_id FROM course_assignments WHERE course_id = ? AND teacher_id = ?",
      [course_id, teacher_id]
    );

    if (existing.length > 0) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: "Course is already assigned to this teacher",
      });
    }

    // Create assignment
    const [result] = await connection.execute(
      "INSERT INTO course_assignments (course_id, teacher_id, section, date_assigned) VALUES (?, ?, ?, ?)",
      [course_id, teacher_id, section, date_assigned || new Date()]
    );

    await connection.commit();

    // Log the action
    await SystemLogger.logCreate(
      req.user,
      "course_assignment",
      result.insertId,
      { course_id, teacher_id, section },
      req.ip,
      req.get("User-Agent")
    );

    // Get the created assignment
    const [newAssignment] = await connection.execute(
      `SELECT 
        ca.*,
        c.course_code,
        c.course_name,
        CONCAT(t.first_name, ' ', t.last_name) as teacher_name
       FROM course_assignments ca
       JOIN courses c ON ca.course_id = c.course_id
       JOIN teachers t ON ca.teacher_id = t.teacher_id
       WHERE ca.assignment_id = ?`,
      [result.insertId]
    );

    res.status(201).json({
      success: true,
      message: "Course assigned to teacher successfully",
      data: newAssignment[0],
    });
  } catch (error) {
    await connection.rollback();
    console.error("Assign course error:", error);

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "This course is already assigned to this teacher",
      });
    }

    res.status(500).json({
      success: false,
      message: "Failed to assign course",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Update assignment
 * PUT /api/course-assignments/:id
 */
const updateAssignment = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { id } = req.params;
    const { course_id, teacher_id, section, date_assigned } = req.body;

    // Check if assignment exists
    const [existing] = await connection.execute(
      "SELECT assignment_id FROM course_assignments WHERE assignment_id = ?",
      [id]
    );

    if (existing.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Assignment not found",
      });
    }

    // Build update query
    const updateFields = [];
    const updateParams = [];

    if (course_id !== undefined) {
      updateFields.push("course_id = ?");
      updateParams.push(course_id);
    }
    if (teacher_id !== undefined) {
      updateFields.push("teacher_id = ?");
      updateParams.push(teacher_id);
    }
    if (section !== undefined) {
      updateFields.push("section = ?");
      updateParams.push(section);
    }
    if (date_assigned !== undefined) {
      updateFields.push("date_assigned = ?");
      updateParams.push(date_assigned);
    }

    if (updateFields.length === 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "No valid fields to update",
      });
    }

    updateParams.push(id);

    await connection.execute(
      `UPDATE course_assignments SET ${updateFields.join(", ")} WHERE assignment_id = ?`,
      updateParams
    );

    await connection.commit();

    // Get updated assignment
    const [updated] = await dbConnection.execute(
      `SELECT ca.*, c.course_code, c.course_name, 
              CONCAT(t.first_name, ' ', t.last_name) as teacher_name
       FROM course_assignments ca
       JOIN courses c ON ca.course_id = c.course_id
       JOIN teachers t ON ca.teacher_id = t.teacher_id
       WHERE ca.assignment_id = ?`,
      [id]
    );

    res.json({
      success: true,
      message: "Assignment updated successfully",
      data: updated[0],
    });
  } catch (error) {
    await connection.rollback();
    console.error("Update assignment error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to update assignment",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Remove course assignment (Department Head only)
 * DELETE /api/course-assignments/:head_teacher_id/:assignment_id
 */
const removeCourseAssignment = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { head_teacher_id, assignment_id } = req.params;

    // Verify department head
    const [headInfo] = await connection.execute(
      "SELECT teacher_id FROM teachers WHERE teacher_id = ? AND is_dept_head = true",
      [head_teacher_id]
    );

    if (headInfo.length === 0) {
      await connection.rollback();
      return res.status(403).json({
        success: false,
        message: "Only department heads can remove assignments",
      });
    }

    // Get assignment details before deletion
    const [assignment] = await connection.execute(
      `SELECT ca.*, c.course_name, c.course_code,
              CONCAT(t.first_name, ' ', t.last_name) as teacher_name
       FROM course_assignments ca
       JOIN courses c ON ca.course_id = c.course_id
       JOIN teachers t ON ca.teacher_id = t.teacher_id
       WHERE ca.assignment_id = ?`,
      [assignment_id]
    );

    if (assignment.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Assignment not found",
      });
    }

    // Delete the assignment
    await connection.execute(
      "DELETE FROM course_assignments WHERE assignment_id = ?",
      [assignment_id]
    );

    await connection.commit();

    await SystemLogger.logDelete(
      req.user,
      "course_assignment",
      assignment_id,
      assignment[0],
      req.ip,
      req.get("User-Agent")
    );

    res.json({
      success: true,
      message: `Course '${assignment[0].course_name}' removed from ${assignment[0].teacher_name}`,
      data: assignment[0],
    });
  } catch (error) {
    await connection.rollback();
    console.error("Remove assignment error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to remove assignment",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Get assignment statistics
 * GET /api/course-assignments/stats
 */
const getAssignmentStats = async (req, res) => {
  try {
    const [summary] = await dbConnection.execute(`
      SELECT 
        COUNT(*) as total_assignments,
        COUNT(DISTINCT course_id) as unique_courses,
        COUNT(DISTINCT teacher_id) as unique_teachers
      FROM course_assignments
    `);

    const [deptStats] = await dbConnection.execute(`
      SELECT 
        c.department,
        COUNT(*) as assignment_count,
        COUNT(DISTINCT ca.teacher_id) as teacher_count
      FROM course_assignments ca
      JOIN courses c ON ca.course_id = c.course_id
      GROUP BY c.department
      ORDER BY assignment_count DESC
    `);

    res.json({
      success: true,
      data: {
        summary: summary[0],
        by_department: deptStats,
      },
    });
  } catch (error) {
    console.error("Get assignment stats error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch statistics",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get teachers in department head's department
 * GET /api/course-assignments/teacher_id/teachers/:is_active
 */
const getTeachersInMyDepartment = async (req, res) => {
  try {
    const { teacher_id, is_active } = req.params;

    // Get department head's department
    const [headInfo] = await dbConnection.execute(
      `SELECT t.department FROM teachers t 
       WHERE t.teacher_id = ? AND t.is_dept_head = true`,
      [teacher_id]
    );

    if (headInfo.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Only department heads can access this",
      });
    }

    const isActive = is_active === 'true';

    const [teachers] = await dbConnection.execute(
      `SELECT teacher_id, first_name, middle_name, last_name, email, 
              phone_number, academic_rank, qualification, is_active
       FROM teachers 
       WHERE department = ? AND is_active = ? AND teacher_id != ?
       ORDER BY last_name, first_name`,
      [headInfo[0].department, isActive, teacher_id]
    );

    res.json({
      success: true,
      data: teachers,
      count: teachers.length,
    });
  } catch (error) {
    console.error("Get teachers in department error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch teachers",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get available courses in department head's department
 * GET /api/course-assignments/:teacher_id/courses/:is_active
 */
const getAvailableCoursesInMyDepartment = async (req, res) => {
  try {
    const { teacher_id, is_active } = req.params;

    // Get department head's department
    const [headInfo] = await dbConnection.execute(
      `SELECT t.department FROM teachers t 
       WHERE t.teacher_id = ? AND t.is_dept_head = true`,
      [teacher_id]
    );

    if (headInfo.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Only department heads can access this",
      });
    }

    const isActive = is_active === 'true';

    const [courses] = await dbConnection.execute(
      `SELECT course_id, course_code, course_name, credits, program, 
              classification, academic_year, year_of_study, semester
       FROM courses 
       WHERE department = ? AND is_active = ?
       ORDER BY academic_year DESC, semester, course_code`,
      [headInfo[0].department, isActive]
    );

    res.json({
      success: true,
      data: courses,
      count: courses.length,
    });
  } catch (error) {
    console.error("Get available courses error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch courses",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get course assignments history for department
 * GET /api/course-assignments/department-head/:head_teacher_id/assignments-history
 */
const getCourseAssignmentsHistory = async (req, res) => {
  try {
    const { head_teacher_id } = req.params;

    // Verify department head
    const [headInfo] = await dbConnection.execute(
      `SELECT t.department, t.first_name, t.last_name, d.dept_name
       FROM teachers t
       LEFT JOIN departments d ON t.teacher_id = d.dept_head_id
       WHERE t.teacher_id = ? AND t.is_dept_head = true`,
      [head_teacher_id]
    );

    if (headInfo.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Only department heads can view assignment history",
      });
    }

    const department = headInfo[0].department;

    // Get all assignments in the department
    const [assignments] = await dbConnection.execute(
      `SELECT 
        ca.assignment_id,
        ca.course_id,
        ca.teacher_id,
        ca.section,
        ca.date_assigned,
        c.course_code,
        c.course_name,
        c.credits,
        c.academic_year,
        c.semester,
        CONCAT(t.first_name, ' ', t.last_name) as teacher_name,
        t.academic_rank,
        (SELECT COUNT(*) FROM student_courses sc WHERE sc.course_id = c.course_id) as enrolled_students
       FROM course_assignments ca
       JOIN courses c ON ca.course_id = c.course_id
       JOIN teachers t ON ca.teacher_id = t.teacher_id
       WHERE c.department = ? OR t.department = ?
       ORDER BY c.academic_year DESC, c.semester DESC, c.course_code`,
      [department, department]
    );

    res.json({
      success: true,
      data: {
        department,
        head_name: `${headInfo[0].first_name} ${headInfo[0].last_name}`,
        total_assignments: assignments.length,
        assignments,
      },
    });
  } catch (error) {
    console.error("Get assignments history error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch assignment history",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

module.exports = {
  getAllCourseAssignments,
  getAssignmentById,
  getCoursesByTeacher,
  getTeachersByCourse,
  assignCourseToTeacher,
  updateAssignment,
  removeCourseAssignment,
  getAssignmentStats,
  getTeachersInMyDepartment,
  getAvailableCoursesInMyDepartment,
  getCourseAssignmentsHistory,
};