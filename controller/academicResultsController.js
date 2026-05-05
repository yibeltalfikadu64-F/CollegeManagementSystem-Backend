const dbConnection = require("../db/dbConfig");
const { calculateGPA, getGradePoint } = require("../utils/gradeCalculations");

/**
 * Get student academic results with optional filtering
 * GET /api/academic-results/students/:student_id/results
 */
const getStudentAcademicResults = async (req, res) => {
  try {
    const { student_id } = req.params;
    const { academic_year, semester } = req.query;

    // Validate student exists
    const [students] = await dbConnection.execute(
      "SELECT student_id, first_name, middle_name, last_name, department, current_year, program FROM students WHERE student_id = ?",
      [student_id]
    );

    if (students.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Student not found",
      });
    }

    const student = students[0];

    let results;
    if (academic_year && semester) {
      results = await getSemesterResults(student_id, academic_year, semester);
    } else if (academic_year) {
      results = await getYearlyResults(student_id, academic_year);
    } else {
      results = await getAllAcademicResults(student_id);
    }

    res.json({
      success: true,
      data: {
        student: {
          student_id: student.student_id,
          name: `${student.first_name} ${student.middle_name} ${student.last_name}`,
          department: student.department,
          program: student.program,
          current_year: student.current_year,
        },
        ...results,
      },
    });
  } catch (error) {
    console.error("Get academic results error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch academic results",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get results for a specific semester
 */
const getSemesterResults = async (student_id, academic_year, semester) => {
  const connection = await dbConnection.getConnection();

  try {
    const [semesterGrades] = await connection.execute(
      `SELECT 
        c.course_id,
        c.course_code,
        c.course_name,
        CAST(c.credits AS DECIMAL(10,2)) as credits,
        c.academic_year,
        c.semester,
        c.year_of_study,
        sfg.final_grade_letter,
        sfg.calculated_grade as percentage,
        sfg.mid_exam_grade,
        sfg.assignment_grade,
        sfg.final_exam_grade,
        sfg.is_complete,
        sfg.status
       FROM student_final_grades sfg
       JOIN courses c ON sfg.course_id = c.course_id
       WHERE sfg.student_id = ? 
         AND c.academic_year = ? 
         AND c.semester = ?
       ORDER BY c.year_of_study, c.course_code`,
      [student_id, academic_year, semester]
    );

    // Calculate semester GPA
    const semesterGPA = calculateGPA(semesterGrades);

    return {
      academic_year: parseInt(academic_year),
      semester: parseInt(semester),
      courses: semesterGrades,
      semester_gpa: semesterGPA,
      total_credits: semesterGrades.reduce((sum, course) => {
        const credits = parseFloat(course.credits);
        return isNaN(credits) ? sum : sum + credits;
      }, 0),
      completed_courses: semesterGrades.filter((course) => course.is_complete).length,
      total_courses: semesterGrades.length,
      year_of_study: semesterGrades.length > 0 ? semesterGrades[0].year_of_study : null,
    };
  } finally {
    connection.release();
  }
};

/**
 * Get results for an entire academic year
 */
const getYearlyResults = async (student_id, academic_year) => {
  const connection = await dbConnection.getConnection();

  try {
    const [semesters] = await connection.execute(
      `SELECT DISTINCT semester, year_of_study
       FROM courses 
       WHERE academic_year = ? 
       ORDER BY year_of_study, semester`,
      [academic_year]
    );

    const semesterResults = [];
    let yearlyTotalCredits = 0;
    let yearlyTotalGradePoints = 0;

    for (const semester of semesters) {
      const semesterResult = await getSemesterResults(
        student_id,
        academic_year,
        semester.semester
      );
      semesterResults.push(semesterResult);

      if (semesterResult.semester_gpa !== null) {
        const semesterCredits = semesterResult.courses.reduce((sum, course) => {
          const credits = parseFloat(course.credits);
          return isNaN(credits) ? sum : sum + credits;
        }, 0);
        yearlyTotalGradePoints += semesterResult.semester_gpa * semesterCredits;
        yearlyTotalCredits += semesterCredits;
      }
    }

    const yearlyGPA = yearlyTotalCredits > 0 ? yearlyTotalGradePoints / yearlyTotalCredits : null;

    return {
      academic_year: parseInt(academic_year),
      semesters: semesterResults,
      yearly_gpa: yearlyGPA ? parseFloat(yearlyGPA.toFixed(2)) : null,
      total_credits: yearlyTotalCredits,
      year_of_study: semesterResults.length > 0 ? semesterResults[0].year_of_study : null,
      summary: {
        total_courses: semesterResults.reduce((sum, sem) => sum + sem.total_courses, 0),
        completed_courses: semesterResults.reduce((sum, sem) => sum + sem.completed_courses, 0),
      },
    };
  } finally {
    connection.release();
  }
};

/**
 * Get all academic results (complete academic history)
 */
const getAllAcademicResults = async (student_id) => {
  const connection = await dbConnection.getConnection();

  try {
    const [academicYears] = await connection.execute(
      `SELECT DISTINCT c.academic_year, c.year_of_study
       FROM student_final_grades sfg
       JOIN courses c ON sfg.course_id = c.course_id
       WHERE sfg.student_id = ?
       ORDER BY c.academic_year DESC, c.year_of_study DESC`,
      [student_id]
    );

    const yearlyResults = [];
    const cumulativeGrades = [];

    for (const year of academicYears) {
      const yearResult = await getYearlyResults(student_id, year.academic_year);
      yearlyResults.push(yearResult);

      yearResult.semesters.forEach((semester) => {
        semester.courses.forEach((course) => {
          if (course.final_grade_letter && course.credits) {
            cumulativeGrades.push(course);
          }
        });
      });
    }

    const cgpa = calculateGPA(cumulativeGrades);
    const totalCredits = cumulativeGrades.reduce((sum, course) => {
      const credits = parseFloat(course.credits);
      return isNaN(credits) ? sum : sum + credits;
    }, 0);

    return {
      student_id,
      academic_history: yearlyResults,
      cumulative: {
        cgpa: cgpa ? parseFloat(cgpa.toFixed(2)) : null,
        total_credits: totalCredits,
        total_courses: cumulativeGrades.length,
        completed_courses: cumulativeGrades.filter((course) => course.is_complete).length,
      },
      transcript: cumulativeGrades.sort((a, b) => 
        b.academic_year - a.academic_year || 
        b.year_of_study - a.year_of_study || 
        b.semester - a.semester
      ),
    };
  } finally {
    connection.release();
  }
};

/**
 * Get student's academic summary
 * GET /api/academic-results/students/:student_id/summary
 */
const getStudentAcademicSummary = async (req, res) => {
  try {
    const { student_id } = req.params;

    const [students] = await dbConnection.execute(
      "SELECT student_id, first_name, middle_name, last_name, current_year, department, program FROM students WHERE student_id = ?",
      [student_id]
    );

    if (students.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Student not found",
      });
    }

    const student = students[0];
    const connection = await dbConnection.getConnection();

    try {
      // Get current academic status
      const [currentStatus] = await connection.execute(
        `SELECT 
          COUNT(*) as total_courses,
          SUM(CASE WHEN sfg.is_complete THEN 1 ELSE 0 END) as completed_courses,
          AVG(CASE WHEN sfg.is_complete THEN sfg.calculated_grade ELSE NULL END) as avg_percentage,
          c.year_of_study
         FROM student_final_grades sfg
         JOIN courses c ON sfg.course_id = c.course_id
         WHERE sfg.student_id = ? AND c.is_active = 1
         GROUP BY c.year_of_study`,
        [student_id]
      );

      // Get all courses for CGPA calculation
      const [allCourses] = await connection.execute(
        `SELECT 
          CAST(c.credits AS DECIMAL(10,2)) as credits,
          c.year_of_study,
          sfg.final_grade_letter,
          sfg.is_complete
         FROM student_final_grades sfg
         JOIN courses c ON sfg.course_id = c.course_id
         WHERE sfg.student_id = ?`,
        [student_id]
      );

      const cgpa = calculateGPA(allCourses);
      const totalCredits = allCourses.reduce((sum, course) => {
        const credits = parseFloat(course.credits);
        return isNaN(credits) ? sum : sum + credits;
      }, 0);

      // Group by year of study
      const creditsByYear = allCourses.reduce((acc, course) => {
        const year = course.year_of_study;
        const credits = parseFloat(course.credits);
        if (!acc[year]) acc[year] = { total: 0, earned: 0 };
        acc[year].total += isNaN(credits) ? 0 : credits;
        if (course.is_complete) acc[year].earned += isNaN(credits) ? 0 : credits;
        return acc;
      }, {});

      res.json({
        success: true,
        data: {
          student: {
            student_id: student.student_id,
            name: `${student.first_name} ${student.middle_name} ${student.last_name}`,
            department: student.department,
            program: student.program,
            current_year: student.current_year,
          },
          academic_summary: {
            cgpa: cgpa ? parseFloat(cgpa.toFixed(2)) : null,
            total_credits_earned: totalCredits,
            credits_by_year: creditsByYear,
            current_semester: currentStatus[0] || {
              total_courses: 0,
              completed_courses: 0,
              avg_percentage: null,
              year_of_study: null,
            },
          },
        },
      });
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Get academic summary error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch academic summary",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get student's transcript
 * GET /api/academic-results/students/:student_id/transcript
 */
const getStudentTranscript = async (req, res) => {
  try {
    const { student_id } = req.params;

    // Verify student exists
    const [studentCheck] = await dbConnection.execute(
      "SELECT student_id, first_name, middle_name, last_name FROM students WHERE student_id = ?",
      [student_id]
    );

    if (studentCheck.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Student not found",
      });
    }

    const allResults = await getAllAcademicResults(student_id);

    res.json({
      success: true,
      data: {
        student_info: {
          student_id: studentCheck[0].student_id,
          name: `${studentCheck[0].first_name} ${studentCheck[0].middle_name} ${studentCheck[0].last_name}`,
        },
        transcript: allResults.transcript,
        cumulative: allResults.cumulative,
        academic_history: allResults.academic_history,
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("Get transcript error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to generate transcript",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get student's performance trend
 * GET /api/academic-results/students/:student_id/performance-trend
 */
const getStudentPerformanceTrend = async (req, res) => {
  try {
    const { student_id } = req.params;

    const [studentCheck] = await dbConnection.execute(
      "SELECT student_id FROM students WHERE student_id = ?",
      [student_id]
    );

    if (studentCheck.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Student not found",
      });
    }

    const connection = await dbConnection.getConnection();

    try {
      const [trendData] = await connection.execute(
        `SELECT 
          c.academic_year,
          c.semester,
          c.year_of_study,
          AVG(sfg.calculated_grade) as avg_percentage,
          COUNT(*) as courses_completed,
          SUM(CASE WHEN sfg.final_grade_letter IN ('F', 'D') THEN 1 ELSE 0 END) as failed_courses
         FROM student_final_grades sfg
         JOIN courses c ON sfg.course_id = c.course_id
         WHERE sfg.student_id = ? AND sfg.is_complete = TRUE
         GROUP BY c.academic_year, c.semester, c.year_of_study
         ORDER BY c.academic_year, c.year_of_study, c.semester`,
        [student_id]
      );

      // Calculate GPA for each semester in the trend
      const trendWithGPA = await Promise.all(
        trendData.map(async (semester) => {
          const semesterCourses = await getSemesterResults(
            student_id,
            semester.academic_year,
            semester.semester
          );
          return {
            ...semester,
            gpa: semesterCourses.semester_gpa,
            trend: calculateTrend(semester, trendData),
          };
        })
      );

      res.json({
        success: true,
        data: {
          student_id,
          performance_trend: trendWithGPA,
          analysis: analyzePerformanceTrend(trendWithGPA),
        },
      });
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Get performance trend error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch performance trend",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Get academic progress by year of study
 * GET /api/academic-results/students/:student_id/progress/:year
 */
const getAcademicProgressByYear = async (req, res) => {
  try {
    const { student_id, year } = req.params;

    const [studentCheck] = await dbConnection.execute(
      "SELECT student_id, current_year FROM students WHERE student_id = ?",
      [student_id]
    );

    if (studentCheck.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Student not found",
      });
    }

    const connection = await dbConnection.getConnection();

    try {
      // Get progress for specific academic year
      const [yearlyProgress] = await connection.execute(
        `SELECT 
          c.academic_year,
          c.semester,
          c.year_of_study,
          c.course_code,
          c.course_name,
          CAST(c.credits AS DECIMAL(10,2)) as credits,
          sfg.final_grade_letter,
          sfg.calculated_grade,
          sfg.is_complete,
          sfg.status
         FROM student_final_grades sfg
         JOIN courses c ON sfg.course_id = c.course_id
         WHERE sfg.student_id = ? AND c.academic_year = ?
         ORDER BY c.semester, c.course_code`,
        [student_id, year]
      );

      // Group by semester
      const semesters = {};
      yearlyProgress.forEach(course => {
        const key = `Semester ${course.semester}`;
        if (!semesters[key]) {
          semesters[key] = {
            semester: course.semester,
            year_of_study: course.year_of_study,
            courses: [],
            total_credits: 0,
            completed_courses: 0,
          };
        }
        semesters[key].courses.push(course);
        semesters[key].total_credits += parseFloat(course.credits) || 0;
        if (course.is_complete) semesters[key].completed_courses++;
      });

      res.json({
        success: true,
        data: {
          student_id,
          current_year: studentCheck[0].current_year,
          academic_year: parseInt(year),
          semesters: Object.values(semesters),
          total_credits: yearlyProgress.reduce((sum, c) => sum + (parseFloat(c.credits) || 0), 0),
          total_courses: yearlyProgress.length,
        },
      });
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Get academic progress error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch academic progress",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};

/**
 * Calculate trend direction
 */
function calculateTrend(currentSemester, allSemesters) {
  const currentIndex = allSemesters.indexOf(currentSemester);
  if (currentIndex === 0) return 'start';
  
  const previousSemester = allSemesters[currentIndex - 1];
  const currentAvg = parseFloat(currentSemester.avg_percentage);
  const previousAvg = parseFloat(previousSemester.avg_percentage);
  
  if (currentAvg > previousAvg) return 'up';
  if (currentAvg < previousAvg) return 'down';
  return 'stable';
}

/**
 * Analyze overall performance trend
 */
function analyzePerformanceTrend(trendData) {
  if (trendData.length < 2) {
    return {
      status: "Insufficient data",
      recommendation: "Complete more semesters for trend analysis",
    };
  }

  const recentTrends = trendData.slice(-3).map(t => t.trend);
  const improving = recentTrends.filter(t => t === 'up').length;
  const declining = recentTrends.filter(t => t === 'down').length;

  if (improving >= 3) {
    return { status: "Excellent improvement", recommendation: "Keep up the great work!" };
  } else if (declining >= 3) {
    return { status: "Concerning decline", recommendation: "Consider academic counseling and tutoring" };
  } else if (improving > declining) {
    return { status: "Positive trend", recommendation: "Continue current study habits" };
  } else if (declining > improving) {
    return { status: "Needs attention", recommendation: "Review study strategies and seek help" };
  } else {
    return { status: "Stable", recommendation: "Set higher goals to improve performance" };
  }
}

/**
 * Calculate student CGPA
 */
const calculateStudentCGPA = async (studentId) => {
  try {
    const [gradeData] = await dbConnection.execute(
      `SELECT 
        c.credits,
        sfg.final_grade_letter,
        sfg.calculated_grade
       FROM student_final_grades sfg
       JOIN courses c ON sfg.course_id = c.course_id
       WHERE sfg.student_id = ? AND sfg.is_complete = 1
       ORDER BY c.academic_year DESC, c.semester DESC`,
      [studentId]
    );

    if (gradeData.length === 0) {
      return { cgpa: 0, totalCredits: 0, completedCourses: 0 };
    }

    let totalGradePoints = 0;
    let totalCredits = 0;
    let completedCourses = 0;

    gradeData.forEach(course => {
      const credits = parseFloat(course.credits) || 0;
      const gradePoint = getGradePoint(course.final_grade_letter);
      
      if (gradePoint !== null) {
        totalGradePoints += (gradePoint * credits);
        totalCredits += credits;
        completedCourses++;
      }
    });

    const cgpa = totalCredits > 0 ? (totalGradePoints / totalCredits) : 0;

    return {
      cgpa: parseFloat(cgpa.toFixed(2)),
      totalCredits: parseFloat(totalCredits.toFixed(1)),
      completedCourses,
      totalCourses: gradeData.length,
    };
  } catch (error) {
    console.error("Calculate CGPA error:", error);
    throw error;
  }
};

module.exports = {
  getStudentAcademicResults,
  getStudentAcademicSummary,
  getStudentTranscript,
  getStudentPerformanceTrend,
  getAcademicProgressByYear,
  calculateStudentCGPA,
};