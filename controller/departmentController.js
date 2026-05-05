const dbConnection = require("../db/dbConfig");
const SystemLogger = require("../utils/logger");

/**
 * Create new department
 * POST /api/departments
 */
const createDepartment = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { dept_code, dept_name, building_location, dept_head_id } = req.body;

    if (!dept_code || !dept_name) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Department code and name are required",
      });
    }

    // Check duplicates
    const [existingCode] = await connection.execute(
      "SELECT dept_id FROM departments WHERE dept_code = ?",
      [dept_code]
    );
    if (existingCode.length > 0) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: "Department code already exists",
      });
    }

    const [existingName] = await connection.execute(
      "SELECT dept_id FROM departments WHERE dept_name = ?",
      [dept_name]
    );
    if (existingName.length > 0) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: "Department name already exists",
      });
    }

    // Verify department head if provided
    if (dept_head_id) {
      const [teacher] = await connection.execute(
        "SELECT teacher_id FROM teachers WHERE teacher_id = ? AND is_active = true",
        [dept_head_id]
      );
      if (teacher.length === 0) {
        await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "Invalid department head",
        });
      }
    }

    const [result] = await connection.execute(
      "INSERT INTO departments (dept_code, dept_name, building_location, dept_head_id) VALUES (?, ?, ?, ?)",
      [dept_code, dept_name, building_location || null, dept_head_id || null]
    );

    await connection.commit();

    const [newDept] = await dbConnection.execute(
      `SELECT d.*, CONCAT(t.first_name, ' ', t.last_name) as head_name
       FROM departments d LEFT JOIN teachers t ON d.dept_head_id = t.teacher_id
       WHERE d.dept_id = ?`,
      [result.insertId]
    );

    await SystemLogger.logCreate(req.user, "department", result.insertId, newDept[0], req.ip, req.get("User-Agent"));

    res.status(201).json({
      success: true,
      message: "Department created successfully",
      data: newDept[0],
    });
  } catch (error) {
    await connection.rollback();
    console.error("Create department error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to create department",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Get all departments
 * GET /api/departments
 */
const getAllDepartments = async (req, res) => {
  try {
    const { search, page = 1, limit = 10 } = req.query;

    let query = `
      SELECT d.*, 
        CONCAT(t.first_name, ' ', t.last_name) as head_name,
        t.email as head_email,
        (SELECT COUNT(*) FROM teachers WHERE department = d.dept_name) as teacher_count,
        (SELECT COUNT(*) FROM students WHERE department = d.dept_name) as student_count,
        (SELECT COUNT(*) FROM courses WHERE department = d.dept_name) as course_count
      FROM departments d
      LEFT JOIN teachers t ON d.dept_head_id = t.teacher_id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      query += " AND (d.dept_name LIKE ? OR d.dept_code LIKE ?)";
      params.push(`%${search}%`, `%${search}%`);
    }

    const [countResult] = await dbConnection.execute(
      `SELECT COUNT(*) as total FROM (${query}) as f`,
      params
    );

    const offset = (parseInt(page) - 1) * parseInt(limit);
    query += " ORDER BY d.dept_name LIMIT ? OFFSET ?";
    params.push(parseInt(limit), offset);

    const [departments] = await dbConnection.execute(query, params);

    res.json({
      success: true,
      data: departments,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: countResult[0].total,
        pages: Math.ceil(countResult[0].total / parseInt(limit)),
      },
    });
  } catch (error) {
    console.error("Get departments error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch departments",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get department by ID
 * GET /api/departments/:id
 */
const getDepartmentById = async (req, res) => {
  try {
    const { id } = req.params;

    const [departments] = await dbConnection.execute(
      `SELECT d.*, 
        CONCAT(t.first_name, ' ', t.last_name) as head_name,
        t.email as head_email, t.phone_number as head_phone,
        t.academic_rank as head_rank
       FROM departments d
       LEFT JOIN teachers t ON d.dept_head_id = t.teacher_id
       WHERE d.dept_id = ?`,
      [id]
    );

    if (departments.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Department not found",
      });
    }

    const [counts] = await dbConnection.execute(`
      SELECT 
        (SELECT COUNT(*) FROM teachers WHERE department = ?) as teacher_count,
        (SELECT COUNT(*) FROM students WHERE department = ?) as student_count,
        (SELECT COUNT(*) FROM courses WHERE department = ?) as course_count
    `, [departments[0].dept_name, departments[0].dept_name, departments[0].dept_name]);

    res.json({
      success: true,
      data: { ...departments[0], counts: counts[0] },
    });
  } catch (error) {
    console.error("Get department error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch department",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get department by code
 * GET /api/departments/code/:code
 */
const getDepartmentByCode = async (req, res) => {
  try {
    const { code } = req.params;

    const [departments] = await dbConnection.execute(
      `SELECT d.*, CONCAT(t.first_name, ' ', t.last_name) as head_name
       FROM departments d LEFT JOIN teachers t ON d.dept_head_id = t.teacher_id
       WHERE d.dept_code = ?`,
      [code]
    );

    if (departments.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Department not found",
      });
    }

    res.json({ success: true, data: departments[0] });
  } catch (error) {
    console.error("Get department by code error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch department",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Update department
 * PUT /api/departments/:id
 */
const updateDepartment = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { id } = req.params;
    const { dept_code, dept_name, building_location, dept_head_id } = req.body;

    const [existing] = await connection.execute(
      "SELECT * FROM departments WHERE dept_id = ?",
      [id]
    );

    if (existing.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Department not found",
      });
    }

    // Check duplicates
    if (dept_code && dept_code !== existing[0].dept_code) {
      const [dup] = await connection.execute(
        "SELECT dept_id FROM departments WHERE dept_code = ? AND dept_id != ?",
        [dept_code, id]
      );
      if (dup.length > 0) {
        await connection.rollback();
        return res.status(409).json({ success: false, message: "Department code already exists" });
      }
    }

    if (dept_name && dept_name !== existing[0].dept_name) {
      const [dup] = await connection.execute(
        "SELECT dept_id FROM departments WHERE dept_name = ? AND dept_id != ?",
        [dept_name, id]
      );
      if (dup.length > 0) {
        await connection.rollback();
        return res.status(409).json({ success: false, message: "Department name already exists" });
      }
    }

    const fields = [];
    const values = [];

    if (dept_code !== undefined) { fields.push("dept_code = ?"); values.push(dept_code); }
    if (dept_name !== undefined) { fields.push("dept_name = ?"); values.push(dept_name); }
    if (building_location !== undefined) { fields.push("building_location = ?"); values.push(building_location); }
    if (dept_head_id !== undefined) { fields.push("dept_head_id = ?"); values.push(dept_head_id); }

    if (fields.length === 0) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "No fields to update" });
    }

    values.push(id);
    await connection.execute(`UPDATE departments SET ${fields.join(", ")} WHERE dept_id = ?`, values);
    await connection.commit();

    const [updated] = await dbConnection.execute(
      `SELECT d.*, CONCAT(t.first_name, ' ', t.last_name) as head_name
       FROM departments d LEFT JOIN teachers t ON d.dept_head_id = t.teacher_id
       WHERE d.dept_id = ?`,
      [id]
    );

    await SystemLogger.logUpdate(req.user, "department", id, existing[0], updated[0], req.ip, req.get("User-Agent"));

    res.json({ success: true, message: "Department updated", data: updated[0] });
  } catch (error) {
    await connection.rollback();
    console.error("Update department error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to update department",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Assign department head
 * PATCH /api/departments/:id/assign-head
 */
const assignDepartmentHead = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { id } = req.params;
    const { dept_head_id } = req.body;

    const [dept] = await connection.execute(
      "SELECT * FROM departments WHERE dept_id = ?",
      [id]
    );

    if (dept.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Department not found" });
    }

    const [teacher] = await connection.execute(
      "SELECT teacher_id, first_name, last_name FROM teachers WHERE teacher_id = ? AND is_active = true",
      [dept_head_id]
    );

    if (teacher.length === 0) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "Teacher not found or inactive" });
    }

    // Reset previous head
    if (dept[0].dept_head_id) {
      await connection.execute(
        "UPDATE teachers SET is_dept_head = FALSE WHERE teacher_id = ?",
        [dept[0].dept_head_id]
      );
    }

    await connection.execute(
      "UPDATE departments SET dept_head_id = ? WHERE dept_id = ?",
      [dept_head_id, id]
    );

    await connection.execute(
      "UPDATE teachers SET is_dept_head = TRUE WHERE teacher_id = ?",
      [dept_head_id]
    );

    await connection.commit();

    res.json({
      success: true,
      message: `Department head assigned: ${teacher[0].first_name} ${teacher[0].last_name}`,
    });
  } catch (error) {
    await connection.rollback();
    console.error("Assign head error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to assign department head",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Remove department head
 * PATCH /api/departments/:id/remove-head
 */
const removeDepartmentHead = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { id } = req.params;

    const [dept] = await connection.execute(
      "SELECT dept_head_id FROM departments WHERE dept_id = ?",
      [id]
    );

    if (dept.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Department not found" });
    }

    if (!dept[0].dept_head_id) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "No department head assigned" });
    }

    await connection.execute(
      "UPDATE teachers SET is_dept_head = FALSE WHERE teacher_id = ?",
      [dept[0].dept_head_id]
    );

    await connection.execute(
      "UPDATE departments SET dept_head_id = NULL WHERE dept_id = ?",
      [id]
    );

    await connection.commit();

    res.json({ success: true, message: "Department head removed" });
  } catch (error) {
    await connection.rollback();
    console.error("Remove head error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to remove department head",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Delete department
 * DELETE /api/departments/:id
 */
const deleteDepartment = async (req, res) => {
  const connection = await dbConnection.getConnection();

  try {
    await connection.beginTransaction();

    const { id } = req.params;

    const [dept] = await connection.execute(
      "SELECT * FROM departments WHERE dept_id = ?",
      [id]
    );

    if (dept.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Department not found" });
    }

    const deptName = dept[0].dept_name;

    // Check dependencies
    const [teachers] = await connection.execute(
      "SELECT COUNT(*) as count FROM teachers WHERE department = ?",
      [deptName]
    );
    const [students] = await connection.execute(
      "SELECT COUNT(*) as count FROM students WHERE department = ?",
      [deptName]
    );
    const [courses] = await connection.execute(
      "SELECT COUNT(*) as count FROM courses WHERE department = ?",
      [deptName]
    );

    if (teachers[0].count > 0 || students[0].count > 0 || courses[0].count > 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Cannot delete department with ${teachers[0].count} teachers, ${students[0].count} students, and ${courses[0].count} courses`,
      });
    }

    await connection.execute("DELETE FROM departments WHERE dept_id = ?", [id]);
    await connection.commit();

    await SystemLogger.logDelete(req.user, "department", id, dept[0], req.ip, req.get("User-Agent"));

    res.json({ success: true, message: "Department deleted" });
  } catch (error) {
    await connection.rollback();
    console.error("Delete department error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to delete department",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  } finally {
    connection.release();
  }
};

/**
 * Get department statistics
 * GET /api/departments/stats
 */
const getDepartmentStats = async (req, res) => {
  try {
    const [summary] = await dbConnection.execute(`
      SELECT COUNT(*) as total, 
        COUNT(dept_head_id) as with_head,
        COUNT(*) - COUNT(dept_head_id) as without_head
      FROM departments
    `);

    const [details] = await dbConnection.execute(`
      SELECT d.dept_name,
        (SELECT COUNT(*) FROM teachers WHERE department = d.dept_name) as teachers,
        (SELECT COUNT(*) FROM students WHERE department = d.dept_name) as students,
        (SELECT COUNT(*) FROM courses WHERE department = d.dept_name) as courses
      FROM departments d ORDER BY d.dept_name
    `);

    res.json({ success: true, data: { summary: summary[0], details } });
  } catch (error) {
    console.error("Get stats error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch statistics",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get students by department
 * GET /api/departments/students/:department/:teacher_id
 */
const getStudentsByDepartment = async (req, res) => {
  try {
    const { department } = req.params;
    const { page = 1, limit = 20, status = 'active' } = req.query;

    const [students] = await dbConnection.execute(
      `SELECT student_id, first_name, middle_name, last_name, program, current_year, semester, status
       FROM students WHERE department = ? AND status = ?
       ORDER BY first_name LIMIT ? OFFSET ?`,
      [department, status, parseInt(limit), (parseInt(page) - 1) * parseInt(limit)]
    );

    const [count] = await dbConnection.execute(
      "SELECT COUNT(*) as total FROM students WHERE department = ? AND status = ?",
      [department, status]
    );

    res.json({
      success: true,
      data: students,
      pagination: { page: parseInt(page), limit: parseInt(limit), total: count[0].total },
    });
  } catch (error) {
    console.error("Get students by department error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch students",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get teachers by department
 * GET /api/departments/teachers/:department/:teacher_id
 */
const getTeachersByDepartment = async (req, res) => {
  try {
    const { department } = req.params;
    const { is_active = 'true' } = req.query;

    const [teachers] = await dbConnection.execute(
      `SELECT teacher_id, first_name, middle_name, last_name, email, academic_rank, qualification, is_dept_head
       FROM teachers WHERE department = ? AND is_active = ?
       ORDER BY is_dept_head DESC, last_name`,
      [department, is_active === 'true']
    );

    res.json({ success: true, data: teachers, count: teachers.length });
  } catch (error) {
    console.error("Get teachers by department error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch teachers",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get courses by department
 * GET /api/departments/courses/:department/:teacher_id
 */
const getCoursesByDepartment = async (req, res) => {
  try {
    const { department } = req.params;
    const { is_active = 'true' } = req.query;

    const [courses] = await dbConnection.execute(
      `SELECT course_id, course_code, course_name, credits, program, academic_year, semester
       FROM courses WHERE department = ? AND is_active = ?
       ORDER BY academic_year DESC, course_code`,
      [department, is_active === 'true']
    );

    res.json({ success: true, data: courses, count: courses.length });
  } catch (error) {
    console.error("Get courses by department error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch courses",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get department summary
 * GET /api/departments/:department/summary/:teacher_id
 */
const getDepartmentSummary = async (req, res) => {
  try {
    const { department } = req.params;

    const [dept] = await dbConnection.execute(
      `SELECT d.*, CONCAT(t.first_name, ' ', t.last_name) as head_name
       FROM departments d LEFT JOIN teachers t ON d.dept_head_id = t.teacher_id
       WHERE d.dept_name = ?`,
      [department]
    );

    if (dept.length === 0) {
      return res.status(404).json({ success: false, message: "Department not found" });
    }

    const [counts] = await dbConnection.execute(`
      SELECT 
        (SELECT COUNT(*) FROM teachers WHERE department = ?) as teachers,
        (SELECT COUNT(*) FROM students WHERE department = ?) as students,
        (SELECT COUNT(*) FROM courses WHERE department = ?) as courses
    `, [department, department, department]);

    res.json({ success: true, data: { ...dept[0], counts: counts[0] } });
  } catch (error) {
    console.error("Get summary error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch summary",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get my department data
 * GET /api/departments/my-department/:teacher_id
 */
const getMyDepartmentData = async (req, res) => {
  try {
    const teacher_id = req.user?.teacher_id || req.params.teacher_id;

    const [dept] = await dbConnection.execute(
      `SELECT d.* FROM departments d WHERE d.dept_head_id = ?`,
      [teacher_id]
    );

    if (dept.length === 0) {
      return res.status(404).json({ success: false, message: "You are not a department head" });
    }

    const deptName = dept[0].dept_name;

    const [students] = await dbConnection.execute("SELECT COUNT(*) as count FROM students WHERE department = ?", [deptName]);
    const [teachers] = await dbConnection.execute("SELECT COUNT(*) as count FROM teachers WHERE department = ?", [deptName]);
    const [courses] = await dbConnection.execute("SELECT COUNT(*) as count FROM courses WHERE department = ?", [deptName]);

    res.json({
      success: true,
      data: {
        ...dept[0],
        counts: {
          students: students[0].count,
          teachers: teachers[0].count,
          courses: courses[0].count,
        },
      },
    });
  } catch (error) {
    console.error("Get my department error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch department data",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get teacher dashboard
 * GET /api/departments/teacher/dashboard/:teacher_id
 */
const getTeacherDashboard = async (req, res) => {
  try {
    const teacher_id = req.params.teacher_id || req.user?.teacher_id;

    const [teacher] = await dbConnection.execute(
      `SELECT t.*, d.dept_name as head_dept
       FROM teachers t LEFT JOIN departments d ON t.teacher_id = d.dept_head_id
       WHERE t.teacher_id = ?`,
      [teacher_id]
    );

    if (teacher.length === 0) {
      return res.status(404).json({ success: false, message: "Teacher not found" });
    }

    const [courses] = await dbConnection.execute(
      "SELECT COUNT(*) as count FROM course_assignments WHERE teacher_id = ?",
      [teacher_id]
    );

    res.json({
      success: true,
      data: {
        teacher: teacher[0],
        assigned_courses: courses[0].count,
        is_dept_head: teacher[0].is_dept_head,
      },
    });
  } catch (error) {
    console.error("Get dashboard error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch dashboard",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

module.exports = {
  createDepartment,
  getAllDepartments,
  getDepartmentById,
  getDepartmentByCode,
  updateDepartment,
  assignDepartmentHead,
  removeDepartmentHead,
  deleteDepartment,
  getDepartmentStats,
  getStudentsByDepartment,
  getTeachersByDepartment,
  getCoursesByDepartment,
  getDepartmentSummary,
  getMyDepartmentData,
  getTeacherDashboard,
};