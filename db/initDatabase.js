const dbConnection = require("./dbConfig");

async function initializeDatabase() {
  try {
    console.log("🔄 Creating database tables...");

    const tables = [
      {
        name: "users",
        query: `CREATE TABLE IF NOT EXISTS users (
          id INT AUTO_INCREMENT PRIMARY KEY,
          username VARCHAR(50) UNIQUE NOT NULL,
          firstname VARCHAR(50) NOT NULL,
          lastname VARCHAR(50) NOT NULL,
          email VARCHAR(100) UNIQUE NOT NULL,
          password VARCHAR(255) NOT NULL,
          role ENUM('admin','student','department_head','dean','register','teacher','hr') NOT NULL,
          status ENUM('active','inactive') DEFAULT 'active',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          failed_attempts INT DEFAULT 0,
          account_locked BOOLEAN DEFAULT FALSE,
          locked_until DATETIME NULL,
          last_failed_attempt DATETIME NULL,
          first_login BOOLEAN DEFAULT TRUE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "academic_terms",
        query: `CREATE TABLE IF NOT EXISTS academic_terms (
          term_id INT AUTO_INCREMENT PRIMARY KEY,
          academic_year YEAR NOT NULL,
          semester ENUM('1','2','Summer') NOT NULL,
          term_name VARCHAR(100) NOT NULL,
          start_date DATE NOT NULL,
          end_date DATE NOT NULL,
          registration_start DATE NOT NULL,
          registration_end DATE NOT NULL,
          is_current BOOLEAN DEFAULT FALSE,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY unique_term (academic_year, semester)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "teachers",
        query: `CREATE TABLE IF NOT EXISTS teachers (
          teacher_id INT AUTO_INCREMENT PRIMARY KEY,
          first_name VARCHAR(100) NOT NULL,
          middle_name VARCHAR(100) NOT NULL,
          last_name VARCHAR(100) NOT NULL,
          email VARCHAR(255) UNIQUE NOT NULL,
          phone_number VARCHAR(20),
          department VARCHAR(100) NOT NULL,
          hire_date DATE NOT NULL,
          academic_rank ENUM('Assistant Professor','Associate Professor','Professor','Lecturer') NOT NULL,
          qualification ENUM('MSc','PhD','MPhil','BSc') NOT NULL,
          is_active BOOLEAN DEFAULT TRUE,
          password VARCHAR(255) NOT NULL,
          user_id INT,
          is_dept_head BOOLEAN DEFAULT FALSE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "departments",
        query: `CREATE TABLE IF NOT EXISTS departments (
          dept_id INT AUTO_INCREMENT PRIMARY KEY,
          dept_code VARCHAR(10) UNIQUE NOT NULL,
          dept_name VARCHAR(150) UNIQUE NOT NULL,
          building_location VARCHAR(100),
          dept_head_id INT,
          FOREIGN KEY (dept_head_id) REFERENCES teachers(teacher_id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "courses",
        query: `CREATE TABLE IF NOT EXISTS courses (
          course_id INT AUTO_INCREMENT PRIMARY KEY,
          course_code VARCHAR(10) UNIQUE NOT NULL,
          course_name VARCHAR(255) NOT NULL,
          credits DECIMAL(3,2) NOT NULL,
          department VARCHAR(100) NOT NULL,
          program ENUM('Undergraduate','Diploma','Postgraduate') NOT NULL,
          classification ENUM('Distance','Extension','Regular') NOT NULL,
          academic_year YEAR NOT NULL,
          year_of_study INT NOT NULL,
          semester ENUM('1','2') NOT NULL,
          is_active BOOLEAN DEFAULT TRUE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "students",
        query: `CREATE TABLE IF NOT EXISTS students (
          id INT AUTO_INCREMENT PRIMARY KEY,
          student_id VARCHAR(30) NOT NULL UNIQUE,
          first_name VARCHAR(100) NOT NULL,
          middle_name VARCHAR(100) NOT NULL,
          last_name VARCHAR(100) NOT NULL,
          age INT,
          sex ENUM('Male','Female') NOT NULL,
          department VARCHAR(100) NOT NULL,
          program ENUM('Undergraduate','Diploma','Postgraduate') NOT NULL,
          classification ENUM('Distance','Extension','Regular') NOT NULL,
          academic_year YEAR NOT NULL,
          section VARCHAR(20) NOT NULL,
          current_year INT NOT NULL,
          semester ENUM('1','2') NOT NULL,
          register_date DATE NOT NULL,
          username VARCHAR(50) NOT NULL,
          email VARCHAR(100) UNIQUE NOT NULL,
          password VARCHAR(255) NOT NULL,
          user_id INT NOT NULL,
          status ENUM('active','inactive','graduated','suspended','withdrawn') DEFAULT 'active',
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "course_assignments",
        query: `CREATE TABLE IF NOT EXISTS course_assignments (
          assignment_id INT AUTO_INCREMENT PRIMARY KEY,
          course_id INT NOT NULL,
          teacher_id INT NOT NULL,
          section VARCHAR(20) NOT NULL,
          date_assigned DATE NOT NULL,
          FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE,
          FOREIGN KEY (teacher_id) REFERENCES teachers(teacher_id) ON DELETE CASCADE,
          UNIQUE KEY unique_course_teacher (course_id, teacher_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "student_courses",
        query: `CREATE TABLE IF NOT EXISTS student_courses (
          enrollment_id INT AUTO_INCREMENT PRIMARY KEY,
          student_id VARCHAR(30) NOT NULL,
          course_id INT NOT NULL,
          enrollment_date DATE NOT NULL,
          FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE,
          FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE,
          UNIQUE KEY unique_student_course (student_id, course_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "student_enrollments",
        query: `CREATE TABLE IF NOT EXISTS student_enrollments (
          enrollment_id INT AUTO_INCREMENT PRIMARY KEY,
          student_id VARCHAR(30) NOT NULL,
          course_id INT NOT NULL,
          term_id INT NOT NULL,
          enrollment_date DATE NOT NULL,
          enrollment_status ENUM('enrolled','dropped','completed','withdrawn') DEFAULT 'enrolled',
          grade_status ENUM('pending','incomplete','completed') DEFAULT 'pending',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE,
          FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE,
          FOREIGN KEY (term_id) REFERENCES academic_terms(term_id) ON DELETE CASCADE,
          UNIQUE KEY unique_enrollment (student_id, course_id, term_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "grades",
        query: `CREATE TABLE IF NOT EXISTS grades (
          grade_id INT AUTO_INCREMENT PRIMARY KEY,
          student_id VARCHAR(30) NOT NULL,
          course_id INT NOT NULL,
          assignment_id INT,
          assessment_type ENUM('mid_exam','assignment','final_exam') NOT NULL,
          score_received DECIMAL(5,2) NOT NULL,
          max_score DECIMAL(5,2) NOT NULL,
          grade_letter CHAR(2),
          date_recorded DATE NOT NULL,
          FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE,
          FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE,
          FOREIGN KEY (assignment_id) REFERENCES course_assignments(assignment_id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "student_final_grades",
        query: `CREATE TABLE IF NOT EXISTS student_final_grades (
          id INT PRIMARY KEY AUTO_INCREMENT,
          student_id VARCHAR(30) NOT NULL,
          course_id INT NOT NULL,
          mid_exam_grade DECIMAL(5,2),
          assignment_grade DECIMAL(5,2),
          final_exam_grade DECIMAL(5,2),
          calculated_grade DECIMAL(5,2),
          final_grade_letter VARCHAR(2),
          is_complete BOOLEAN DEFAULT FALSE,
          status ENUM('pending','approved','rejected','returned') DEFAULT 'pending',
          submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (student_id) REFERENCES students(student_id),
          FOREIGN KEY (course_id) REFERENCES courses(course_id),
          UNIQUE KEY unique_student_course (student_id, course_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "grade_approval_workflow",
        query: `CREATE TABLE IF NOT EXISTS grade_approval_workflow (
          workflow_id INT AUTO_INCREMENT PRIMARY KEY,
          final_grade_id INT NOT NULL,
          approver_id INT NOT NULL,
          approval_level INT NOT NULL,
          status ENUM('pending','approved','rejected','returned') DEFAULT 'pending',
          remarks TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (final_grade_id) REFERENCES student_final_grades(id) ON DELETE CASCADE,
          FOREIGN KEY (approver_id) REFERENCES users(id) ON DELETE CASCADE,
          UNIQUE KEY unique_approval_level (final_grade_id, approval_level)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "grade_approval_logs",
        query: `CREATE TABLE IF NOT EXISTS grade_approval_logs (
          id INT PRIMARY KEY AUTO_INCREMENT,
          grade_id INT,
          grade_ids JSON,
          action ENUM('approve','reject','return','approved','rejected','returned') NOT NULL,
          remarks TEXT,
          action_by INT NOT NULL,
          action_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (grade_id) REFERENCES student_final_grades(id),
          FOREIGN KEY (action_by) REFERENCES teachers(teacher_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "grade_approval_history",
        query: `CREATE TABLE IF NOT EXISTS grade_approval_history (
          history_id INT AUTO_INCREMENT PRIMARY KEY,
          final_grade_id INT NOT NULL,
          action VARCHAR(50) NOT NULL,
          previous_status VARCHAR(50),
          new_status VARCHAR(50),
          action_by INT NOT NULL,
          remarks TEXT,
          action_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (final_grade_id) REFERENCES student_final_grades(id) ON DELETE CASCADE,
          FOREIGN KEY (action_by) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "student_academic_history",
        query: `CREATE TABLE IF NOT EXISTS student_academic_history (
          history_id INT AUTO_INCREMENT PRIMARY KEY,
          student_id VARCHAR(255) NOT NULL,
          academic_year INT NOT NULL,
          year_of_study INT NOT NULL,
          semester INT NOT NULL,
          department VARCHAR(255),
          program VARCHAR(255),
          classification VARCHAR(255),
          registration_date DATE NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (student_id) REFERENCES students(student_id),
          UNIQUE KEY unique_student_academic (student_id, academic_year, year_of_study, semester)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "reports",
        query: `CREATE TABLE IF NOT EXISTS reports (
          report_id INT AUTO_INCREMENT PRIMARY KEY,
          report_type ENUM('grade_report','enrollment_report','academic_report','department_report','faculty_report','statistical_report','custom_report') NOT NULL,
          report_name VARCHAR(255) NOT NULL,
          description TEXT,
          generated_by INT NOT NULL,
          parameters JSON,
          file_path VARCHAR(500),
          file_format ENUM('PDF','Excel','CSV','HTML') DEFAULT 'PDF',
          report_data JSON,
          is_scheduled BOOLEAN DEFAULT FALSE,
          schedule_frequency ENUM('daily','weekly','monthly','quarterly','yearly'),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (generated_by) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "system_logs",
        query: `CREATE TABLE IF NOT EXISTS system_logs (
          log_id INT AUTO_INCREMENT PRIMARY KEY,
          user_id INT,
          username VARCHAR(100),
          email VARCHAR(255),
          action VARCHAR(100) NOT NULL,
          resource VARCHAR(100) NOT NULL,
          resource_id VARCHAR(50),
          description TEXT,
          ip_address VARCHAR(45),
          user_agent TEXT,
          request_method VARCHAR(10),
          request_url VARCHAR(500),
          status_code INT,
          response_time INT,
          old_values JSON,
          new_values JSON,
          severity ENUM('INFO','WARN','ERROR','DEBUG') DEFAULT 'INFO',
          timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      },
      {
        name: "dashboard_maintenance",
        query: `CREATE TABLE IF NOT EXISTS dashboard_maintenance (
          id INT PRIMARY KEY AUTO_INCREMENT,
          dashboard_name VARCHAR(100) NOT NULL UNIQUE,
          under_maintenance TINYINT(1) DEFAULT 0,
          maintenance_message TEXT,
          start_time DATETIME NULL,
          end_time DATETIME NULL,
          updated_by INT NULL,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      }
    ];

    for (const table of tables) {
      try {
        await dbConnection.execute(table.query);
        console.log(`  ✅ ${table.name}`);
      } catch (err) {
        console.log(`  ❌ ${table.name}: ${err.message}`);
      }
    }

    // Create default admin user
    const [admins] = await dbConnection.execute("SELECT id FROM users WHERE username = 'admin'");
    if (admins.length === 0) {
      const bcrypt = require("bcrypt");
      const hash = await bcrypt.hash("admin123", 10);
      await dbConnection.execute(
        "INSERT INTO users (username, firstname, lastname, email, password, role, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
        ["admin", "System", "Admin", "admin@college.edu", hash, "admin", "active"]
      );
      console.log("  ✅ Default admin created (admin / admin123)");
    }

    console.log("✅ All tables initialized!");
  } catch (error) {
    console.error("❌ Database initialization failed:", error.message);
    throw error;
  }
}

module.exports = { initializeDatabase };