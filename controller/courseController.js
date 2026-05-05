const dbConnection = require("../db/dbConfig");
const SystemLogger = require("../utils/logger");

/**
 * Get all courses with filtering and pagination
 * GET /api/courses
 */
const getAllCourses = async (req, res) => {
  try {
    const {
      department,
      program,
      classification,
      academic_year,
      year_of_study,
      semester,
      is_active,
      search,
      page = 1,
      limit = 10,
      sort_by = 'course_code',
      sort_order = 'ASC',
    } = req.query;

    // Validate sort parameters
    const validSortFields = ['course_id', 'course_code', 'course_name', 'credits', 'department', 'academic_year'];
    const validSortOrders = ['ASC', 'DESC'];
    const sortField = validSortFields.includes(sort_by) ? sort_by : 'course_code';
    const sortOrder = validSortOrders.includes(sort_order?.toUpperCase()) ? sort_order.toUpperCase() : 'ASC';

    let query = `
      SELECT 
        course_id, course_code, course_name, credits, 
        department, program, classification, academic_year,
        year_of_study, semester, is_active
      FROM courses 
      WHERE 1=1
    `;
    const queryParams = [];

    // Apply filters
    if (department) {
      query += " AND department = ?";
      queryParams.push(department);
    }
    if (program) {
      query += " AND program = ?";
      queryParams.push(program);
    }
    if (classification) {
      query += " AND classification = ?";
      queryParams.push(classification);
    }
    if (academic_year) {
      query += " AND academic_year = ?";
      queryParams.push(parseInt(academic_year));
    }
    if (year_of_study) {
      query += " AND year_of_study = ?";
      queryParams.push(parseInt(year_of_study));
    }
    if (semester) {
      query += " AND semester = ?";
      queryParams.push(semester);
    }
    if (is_active !== undefined) {
      query += " AND is_active = ?";
      queryParams.push(is_active === "true" || is_active === true);
    }
    if (search) {
      query += " AND (course_code LIKE ? OR course_name LIKE ?)";
      const searchTerm = `%${search}%`;
      queryParams.push(searchTerm, searchTerm);
    }

    // Count total records
    const countQuery = `SELECT COUNT(*) as total FROM (${query}) as filtered`;
    const [countResult] = await dbConnection.execute(countQuery, queryParams);
    const total = countResult[0].total;

    // Apply pagination
    const offset = (parseInt(page) - 1) * parseInt(limit);
    query += ` ORDER BY ${sortField} ${sortOrder} LIMIT ? OFFSET ?`;
    queryParams.push(parseInt(limit), offset);

    const [courses] = await dbConnection.execute(query, queryParams);

    res.json({
      success: true,
      data: courses,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit)),
        has_next: parseInt(page) * parseInt(limit) < total,
        has_previous: parseInt(page) > 1,
      },
    });
  } catch (error) {
    console.error("Get courses error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch courses",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get course by ID
 * GET /api/courses/:id
 */
const getCourseById = async (req, res) => {
  try {
    const { id } = req.params;

    const [courses] = await dbConnection.execute(
      `SELECT c.*, d.dept_name, d.building_location,
        (SELECT COUNT(*) FROM course_assignments WHERE course_id = c.course_id) as assignment_count,
        (SELECT COUNT(*) FROM student_courses WHERE course_id = c.course_id) as enrolled_students
       FROM courses c
       LEFT JOIN departments d ON c.department = d.dept_name
       WHERE c.course_id = ?`,
      [id]
    );

    if (courses.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Course not found",
      });
    }

    res.json({
      success: true,
      data: courses[0],
    });
  } catch (error) {
    console.error("Get course by ID error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch course",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get courses by department
 * GET /api/courses/department/:department
 */
const getCoursesByDepartment = async (req, res) => {
  try {
    const { department } = req.params;
    const { is_active = 1 } = req.query;

    const [courses] = await dbConnection.execute(
      `SELECT course_id, course_code, course_name, credits, program, 
       classification, academic_year, year_of_study, semester, is_active
       FROM courses 
       WHERE department = ? AND is_active = ? 
       ORDER BY academic_year DESC, semester, year_of_study, course_code`,
      [department, is_active === '1' || is_active === 1]
    );

    // Get department info
    const [deptInfo] = await dbConnection.execute(
      "SELECT dept_name, building_location, dept_head_id FROM departments WHERE dept_name = ?",
      [department]
    );

    res.json({
      success: true,
      data: courses,
      department: deptInfo[0] || null,
      count: courses.length,
    });
  } catch (error) {
    console.error("Get courses by department error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch department courses",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get active courses
 * GET /api/courses/status/active
 */
const getActiveCourses = async (req, res) => {
  try {
    const { program, department, semester } = req.query;

    let query = `
      SELECT course_id, course_code, course_name, credits, 
       department, program, classification, academic_year, 
       year_of_study, semester
      FROM courses 
      WHERE is_active = true
    `;
    const queryParams = [];

    if (program) {
      query += " AND program = ?";
      queryParams.push(program);
    }
    if (department) {
      query += " AND department = ?";
      queryParams.push(department);
    }
    if (semester) {
      query += " AND semester = ?";
      queryParams.push(semester);
    }

    query += " ORDER BY department, academic_year DESC, course_code";

    const [courses] = await dbConnection.execute(query, queryParams);

    res.json({
      success: true,
      data: courses,
      count: courses.length,
    });
  } catch (error) {
    console.error("Get active courses error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch active courses",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Create new course
 * POST /api/courses/create
 */
const createCourse = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const {
      course_code,
      course_name,
      credits,
      department,
      program,
      classification,
      academic_year,
      year_of_study,
      semester,
    } = req.body;

    // Check if course code already exists
    const [existingCourse] = await connection.execute(
      "SELECT course_id FROM courses WHERE course_code = ?",
      [course_code]
    );

    if (existingCourse.length > 0) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: "Course code already exists",
      });
    }

    // Insert new course
    const [result] = await connection.execute(
      `INSERT INTO courses 
       (course_code, course_name, credits, department, program, 
        classification, academic_year, year_of_study, semester) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [course_code, course_name, credits, department, program, 
       classification, academic_year, year_of_study, semester]
    );

    await connection.commit();

    // Get the created course
    const [newCourse] = await dbConnection.execute(
      "SELECT * FROM courses WHERE course_id = ?",
      [result.insertId]
    );

    // Log the creation
    await SystemLogger.logCreate(
      req.user,
      "course",
      result.insertId,
      newCourse[0],
      req.ip,
      req.get("User-Agent")
    );

    res.status(201).json({
      success: true,
      message: "Course created successfully",
      data: newCourse[0],
    });
  } catch (error) {
    await connection.rollback();
    console.error("Create course error:", error);

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "Course code already exists",
      });
    }

    res.status(500).json({
      success: false,
      message: "Failed to create course",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Update course
 * PUT /api/courses/:id
 */
const updateCourse = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { id } = req.params;
    const updateFields = req.body;

    // Check if course exists
    const [existingCourse] = await connection.execute(
      "SELECT * FROM courses WHERE course_id = ?",
      [id]
    );

    if (existingCourse.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Course not found",
      });
    }

    // Build dynamic update query
    const allowedFields = [
      "course_code", "course_name", "credits", "department",
      "program", "classification", "academic_year", "year_of_study",
      "semester", "is_active"
    ];

    const setClauses = [];
    const updateParams = [];

    allowedFields.forEach((field) => {
      if (updateFields[field] !== undefined) {
        setClauses.push(`${field} = ?`);
        updateParams.push(updateFields[field]);
      }
    });

    if (setClauses.length === 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "No valid fields to update",
      });
    }

    // Check for duplicate course code if being updated
    if (updateFields.course_code) {
      const [duplicate] = await connection.execute(
        "SELECT course_id FROM courses WHERE course_code = ? AND course_id != ?",
        [updateFields.course_code, id]
      );
      if (duplicate.length > 0) {
        await connection.rollback();
        return res.status(409).json({
          success: false,
          message: "Course code already exists",
        });
      }
    }

    updateParams.push(id);

    const query = `UPDATE courses SET ${setClauses.join(", ")} WHERE course_id = ?`;
    await connection.execute(query, updateParams);

    await connection.commit();

    // Get updated course
    const [updatedCourse] = await dbConnection.execute(
      "SELECT * FROM courses WHERE course_id = ?",
      [id]
    );

    // Log the update
    await SystemLogger.logUpdate(
      req.user,
      "course",
      id,
      existingCourse[0],
      updatedCourse[0],
      req.ip,
      req.get("User-Agent")
    );

    res.json({
      success: true,
      message: "Course updated successfully",
      data: updatedCourse[0],
    });
  } catch (error) {
    await connection.rollback();
    console.error("Update course error:", error);

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "Course code already exists",
      });
    }

    res.status(500).json({
      success: false,
      message: "Failed to update course",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Toggle course status
 * PATCH /api/courses/:id/toggle-status
 */
const toggleCourseStatus = async (req, res) => {
  try {
    const { id } = req.params;

    const [course] = await dbConnection.execute(
      "SELECT course_id, course_name, is_active FROM courses WHERE course_id = ?",
      [id]
    );

    if (course.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Course not found",
      });
    }

    const newStatus = !course[0].is_active;

    await dbConnection.execute(
      "UPDATE courses SET is_active = ? WHERE course_id = ?",
      [newStatus, id]
    );

    // Log the status change
    await SystemLogger.logUpdate(
      req.user,
      "course",
      id,
      { is_active: course[0].is_active },
      { is_active: newStatus },
      req.ip,
      req.get("User-Agent")
    );

    res.json({
      success: true,
      message: `Course "${course[0].course_name}" ${newStatus ? "activated" : "deactivated"} successfully`,
      data: { 
        course_id: id, 
        course_name: course[0].course_name,
        is_active: newStatus 
      },
    });
  } catch (error) {
    console.error("Toggle course status error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to toggle course status",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Delete course
 * DELETE /api/courses/:id
 */
const deleteCourse = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { id } = req.params;

    // Get course info before deletion
    const [course] = await connection.execute(
      "SELECT * FROM courses WHERE course_id = ?",
      [id]
    );

    if (course.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Course not found",
      });
    }

    // Check for enrolled students
    const [enrollments] = await connection.execute(
      "SELECT COUNT(*) as count FROM student_courses WHERE course_id = ?",
      [id]
    );

    if (enrollments[0].count > 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Cannot delete course with ${enrollments[0].count} enrolled students. Deactivate instead.`,
      });
    }

    // Check for assignments
    const [assignments] = await connection.execute(
      "SELECT COUNT(*) as count FROM course_assignments WHERE course_id = ?",
      [id]
    );

    if (assignments[0].count > 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Cannot delete course with ${assignments[0].count} teacher assignments. Remove assignments first.`,
      });
    }

    // Delete related grades
    await connection.execute(
      "DELETE FROM grades WHERE course_id = ?",
      [id]
    );

    // Delete related final grades
    await connection.execute(
      "DELETE FROM student_final_grades WHERE course_id = ?",
      [id]
    );

    // Delete the course
    await connection.execute(
      "DELETE FROM courses WHERE course_id = ?",
      [id]
    );

    await connection.commit();

    // Log the deletion
    await SystemLogger.logDelete(
      req.user,
      "course",
      id,
      course[0],
      req.ip,
      req.get("User-Agent")
    );

    res.json({
      success: true,
      message: `Course "${course[0].course_name}" deleted successfully`,
    });
  } catch (error) {
    await connection.rollback();
    console.error("Delete course error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to delete course",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Get course statistics
 * GET /api/courses/stats/summary
 */
const getCourseStats = async (req, res) => {
  try {
    const [summary] = await dbConnection.execute(`
      SELECT 
        COUNT(*) as total_courses,
        SUM(CASE WHEN is_active = TRUE THEN 1 ELSE 0 END) as active_courses,
        SUM(CASE WHEN is_active = FALSE THEN 1 ELSE 0 END) as inactive_courses,
        COUNT(DISTINCT department) as total_departments,
        COUNT(DISTINCT program) as total_programs,
        COUNT(DISTINCT classification) as total_classifications,
        ROUND(AVG(credits), 2) as average_credits,
        MIN(credits) as min_credits,
        MAX(credits) as max_credits
      FROM courses
    `);

    const [deptStats] = await dbConnection.execute(`
      SELECT 
        department,
        COUNT(*) as total_courses,
        SUM(CASE WHEN is_active = TRUE THEN 1 ELSE 0 END) as active_courses,
        ROUND(AVG(credits), 2) as average_credits
      FROM courses 
      GROUP BY department 
      ORDER BY total_courses DESC
    `);

    const [programStats] = await dbConnection.execute(`
      SELECT 
        program,
        COUNT(*) as course_count,
        COUNT(DISTINCT department) as department_count
      FROM courses 
      WHERE is_active = TRUE
      GROUP BY program 
      ORDER BY course_count DESC
    `);

    const [academicYearStats] = await dbConnection.execute(`
      SELECT 
        academic_year,
        semester,
        COUNT(*) as course_count
      FROM courses
      WHERE is_active = TRUE AND academic_year >= YEAR(CURDATE()) - 1
      GROUP BY academic_year, semester
      ORDER BY academic_year DESC, semester
    `);

    res.json({
      success: true,
      data: {
        summary: summary[0],
        by_department: deptStats,
        by_program: programStats,
        by_academic_year: academicYearStats,
      },
    });
  } catch (error) {
    console.error("Get course stats error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch course statistics",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Bulk create courses
 * POST /api/courses/bulk-create
 */
const bulkCreateCourses = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { courses } = req.body;

    if (!Array.isArray(courses) || courses.length === 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Courses array is required",
      });
    }

    const createdCourses = [];
    const errors = [];

    for (const courseData of courses) {
      try {
        const {
          course_code, course_name, credits, department,
          program, classification, academic_year, year_of_study, semester
        } = courseData;

        // Check for duplicate
        const [existing] = await connection.execute(
          "SELECT course_id FROM courses WHERE course_code = ?",
          [course_code]
        );

        if (existing.length > 0) {
          errors.push({ course_code, error: "Already exists" });
          continue;
        }

        const [result] = await connection.execute(
          `INSERT INTO courses 
           (course_code, course_name, credits, department, program, 
            classification, academic_year, year_of_study, semester) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [course_code, course_name, credits, department, program,
           classification, academic_year, year_of_study, semester]
        );

        createdCourses.push({ course_code, id: result.insertId });
      } catch (err) {
        errors.push({ course_code: courseData.course_code, error: err.message });
      }
    }

    await connection.commit();

    res.status(201).json({
      success: true,
      message: `Created ${createdCourses.length} course(s)`,
      data: {
        created: createdCourses,
        errors: errors,
        total_submitted: courses.length,
        total_created: createdCourses.length,
      },
    });
  } catch (error) {
    await connection.rollback();
    console.error("Bulk create courses error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to create courses",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Bulk update course status
 * PATCH /api/courses/bulk-update-status
 */
const bulkUpdateStatus = async (req, res) => {
  try {
    const { course_ids, is_active } = req.body;

    if (!Array.isArray(course_ids) || course_ids.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Course IDs array is required",
      });
    }

    const placeholders = course_ids.map(() => "?").join(",");
    const [result] = await dbConnection.execute(
      `UPDATE courses SET is_active = ? WHERE course_id IN (${placeholders})`,
      [is_active, ...course_ids]
    );

    res.json({
      success: true,
      message: `${result.affectedRows} course(s) ${is_active ? "activated" : "deactivated"}`,
      data: { affected_rows: result.affectedRows },
    });
  } catch (error) {
    console.error("Bulk update status error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to update courses",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

module.exports = {
  getAllCourses,
  getCourseById,
  getCoursesByDepartment,
  getActiveCourses,
  createCourse,
  updateCourse,
  toggleCourseStatus,
  deleteCourse,
  getCourseStats,
  bulkCreateCourses,
  bulkUpdateStatus,
};