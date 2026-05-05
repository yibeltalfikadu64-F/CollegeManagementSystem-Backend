// Comprehensive grade point system
const GRADE_POINTS = {
  "A+": 4.0,
  "A": 4.0,
  "A-": 3.7,
  "B+": 3.3,
  "B": 3.0,
  "B-": 2.7,
  "C+": 2.3,
  "C": 2.0,
  "C-": 1.7,
  "D+": 1.3,
  "D": 1.0,
  "F": 0.0,
};

// Grade classifications with descriptions
const GRADE_CLASSIFICATIONS = {
  FIRST_CLASS: { min: 3.7, max: 4.0, label: "First Class Honors", description: "Outstanding performance" },
  SECOND_CLASS_UPPER: { min: 3.3, max: 3.69, label: "Second Class Upper", description: "Very good performance" },
  SECOND_CLASS_LOWER: { min: 3.0, max: 3.29, label: "Second Class Lower", description: "Good performance" },
  THIRD_CLASS: { min: 2.0, max: 2.99, label: "Pass", description: "Satisfactory performance" },
  FAIL: { min: 0.0, max: 1.99, label: "Fail", description: "Unsatisfactory performance" }
};

// Grade letter ranges based on percentage
const GRADE_PERCENTAGE_RANGES = {
  "A+": { min: 90, max: 100 },
  "A": { min: 85, max: 89 },
  "A-": { min: 80, max: 84 },
  "B+": { min: 75, max: 79 },
  "B": { min: 70, max: 74 },
  "B-": { min: 65, max: 69 },
  "C+": { min: 60, max: 64 },
  "C": { min: 55, max: 59 },
  "C-": { min: 50, max: 54 },
  "D+": { min: 45, max: 49 },
  "D": { min: 40, max: 44 },
  "F": { min: 0, max: 39 }
};

/**
 * Calculate GPA for a set of courses
 * @param {Array} courses - Array of course objects with final_grade_letter, credits, and is_complete
 * @returns {Object} GPA calculation result
 */
const calculateGPA = (courses) => {
  if (!Array.isArray(courses) || courses.length === 0) {
    return {
      gpa: null,
      totalCredits: 0,
      totalGradePoints: 0,
      coursesCount: 0,
      error: "No valid courses provided"
    };
  }

  const validCourses = courses.filter(
    (course) =>
      course.final_grade_letter &&
      course.credits &&
      course.is_complete &&
      GRADE_POINTS.hasOwnProperty(course.final_grade_letter)
  );

  if (validCourses.length === 0) {
    return {
      gpa: null,
      totalCredits: 0,
      totalGradePoints: 0,
      coursesCount: 0,
      error: "No valid completed courses with grades"
    };
  }

  const totalGradePoints = validCourses.reduce((sum, course) => {
    const gradePoint = GRADE_POINTS[course.final_grade_letter];
    return sum + (gradePoint * parseFloat(course.credits));
  }, 0);

  const totalCredits = validCourses.reduce(
    (sum, course) => sum + parseFloat(course.credits),
    0
  );

  const gpa = totalCredits > 0 ? totalGradePoints / totalCredits : 0;

  return {
    gpa: parseFloat(gpa.toFixed(2)),
    totalCredits: parseFloat(totalCredits.toFixed(2)),
    totalGradePoints: parseFloat(totalGradePoints.toFixed(2)),
    coursesCount: validCourses.length,
    classification: getGradeClassification(gpa),
    gradeDistribution: getGradeDistribution(validCourses)
  };
};

/**
 * Calculate CGPA from all completed courses
 * @param {Array} allCourses - Array of all completed courses
 * @returns {Object} CGPA calculation result
 */
const calculateCGPA = (allCourses) => {
  const result = calculateGPA(allCourses);
  return {
    ...result,
    cgpa: result.gpa,
    type: "cumulative"
  };
};

/**
 * Calculate semester GPA
 * @param {Array} semesterCourses - Courses for a specific semester
 * @returns {Object} Semester GPA result
 */
const calculateSemesterGPA = (semesterCourses) => {
  const result = calculateGPA(semesterCourses);
  return {
    ...result,
    sgpa: result.gpa,
    type: "semester"
  };
};

/**
 * Get grade classification based on GPA
 * @param {Number} gpa - GPA value
 * @returns {Object} Classification details
 */
const getGradeClassification = (gpa) => {
  if (gpa === null || gpa === undefined || isNaN(gpa)) {
    return { label: "N/A", description: "Not available", level: "unknown" };
  }

  if (gpa >= 3.7) return { ...GRADE_CLASSIFICATIONS.FIRST_CLASS, level: "first_class" };
  if (gpa >= 3.3) return { ...GRADE_CLASSIFICATIONS.SECOND_CLASS_UPPER, level: "second_class_upper" };
  if (gpa >= 3.0) return { ...GRADE_CLASSIFICATIONS.SECOND_CLASS_LOWER, level: "second_class_lower" };
  if (gpa >= 2.0) return { ...GRADE_CLASSIFICATIONS.THIRD_CLASS, level: "pass" };
  return { ...GRADE_CLASSIFICATIONS.FAIL, level: "fail" };
};

/**
 * Calculate completion percentage
 * @param {Number} completed - Number of completed courses
 * @param {Number} total - Total number of courses
 * @returns {Object} Completion percentage details
 */
const calculateCompletionPercentage = (completed, total) => {
  const percentage = total > 0 ? (completed / total) * 100 : 0;
  
  return {
    percentage: parseFloat(percentage.toFixed(2)),
    completed: completed || 0,
    total: total || 0,
    remaining: (total || 0) - (completed || 0),
    isComplete: percentage === 100,
    progressBar: getProgressBar(percentage)
  };
};

/**
 * Calculate grade from percentage
 * @param {Number} percentage - Score percentage
 * @returns {String} Grade letter
 */
const calculateGradeFromPercentage = (percentage) => {
  if (percentage === null || percentage === undefined || isNaN(percentage)) {
    return null;
  }

  for (const [grade, range] of Object.entries(GRADE_PERCENTAGE_RANGES)) {
    if (percentage >= range.min && percentage <= range.max) {
      return grade;
    }
  }
  
  return "F";
};

/**
 * Calculate percentage from score
 * @param {Number} score - Score received
 * @param {Number} maxScore - Maximum possible score
 * @returns {Number} Percentage
 */
const calculatePercentage = (score, maxScore) => {
  if (!score || !maxScore || maxScore === 0) return 0;
  return parseFloat(((score / maxScore) * 100).toFixed(2));
};

/**
 * Calculate final grade from assessments
 * @param {Object} assessments - Assessment scores
 * @param {Number} assessments.midExam - Mid exam score
 * @param {Number} assessments.assignment - Assignment score
 * @param {Number} assessments.finalExam - Final exam score
 * @param {Object} weights - Assessment weights
 * @returns {Object} Final grade calculation
 */
const calculateFinalGrade = (assessments, weights = { midExam: 0.3, assignment: 0.2, finalExam: 0.5 }) => {
  const { midExam, assignment, finalExam } = assessments;
  
  if (!midExam || !assignment || !finalExam) {
    return {
      calculatedGrade: null,
      gradeLetter: null,
      error: "All assessment scores are required"
    };
  }

  const weightedGrade = 
    (parseFloat(midExam) * weights.midExam) +
    (parseFloat(assignment) * weights.assignment) +
    (parseFloat(finalExam) * weights.finalExam);

  const gradeLetter = calculateGradeFromPercentage(weightedGrade);

  return {
    calculatedGrade: parseFloat(weightedGrade.toFixed(2)),
    gradeLetter: gradeLetter,
    gradePoint: GRADE_POINTS[gradeLetter] || 0,
    breakdown: {
      midExam: { score: parseFloat(midExam), weight: weights.midExam, weighted: parseFloat((midExam * weights.midExam).toFixed(2)) },
      assignment: { score: parseFloat(assignment), weight: weights.assignment, weighted: parseFloat((assignment * weights.assignment).toFixed(2)) },
      finalExam: { score: parseFloat(finalExam), weight: weights.finalExam, weighted: parseFloat((finalExam * weights.finalExam).toFixed(2)) }
    }
  };
};

/**
 * Get grade distribution statistics
 * @param {Array} courses - Array of course objects
 * @returns {Object} Grade distribution
 */
const getGradeDistribution = (courses) => {
  const distribution = {
    "A+": 0, "A": 0, "A-": 0,
    "B+": 0, "B": 0, "B-": 0,
    "C+": 0, "C": 0, "C-": 0,
    "D+": 0, "D": 0, "F": 0
  };

  courses.forEach(course => {
    if (course.final_grade_letter && distribution.hasOwnProperty(course.final_grade_letter)) {
      distribution[course.final_grade_letter]++;
    }
  });

  const total = Object.values(distribution).reduce((sum, count) => sum + count, 0);

  return {
    distribution,
    total,
    percentages: Object.entries(distribution).reduce((acc, [grade, count]) => {
      acc[grade] = total > 0 ? parseFloat(((count / total) * 100).toFixed(2)) : 0;
      return acc;
    }, {})
  };
};

/**
 * Calculate required grades for target GPA
 * @param {Number} currentGPA - Current GPA
 * @param {Number} currentCredits - Total credits completed
 * @param {Number} targetGPA - Desired GPA
 * @param {Number} remainingCredits - Credits remaining
 * @returns {Number} Required average grade point for remaining courses
 */
const calculateRequiredGradeForTarget = (currentGPA, currentCredits, targetGPA, remainingCredits) => {
  if (remainingCredits === 0) return currentGPA;
  
  const totalGradePointsNeeded = targetGPA * (currentCredits + remainingCredits);
  const currentGradePoints = currentGPA * currentCredits;
  const requiredGradePoints = totalGradePointsNeeded - currentGradePoints;
  
  return parseFloat((requiredGradePoints / remainingCredits).toFixed(2));
};

/**
 * Check if student is eligible for honors
 * @param {Number} gpa - Student's GPA
 * @param {Number} totalCredits - Total credits completed
 * @param {Number} minCreditsForHonors - Minimum credits required for honors
 * @returns {Object} Honors eligibility
 */
const checkHonorsEligibility = (gpa, totalCredits, minCreditsForHonors = 120) => {
  const classification = getGradeClassification(gpa);
  const hasEnoughCredits = totalCredits >= minCreditsForHonors;
  
  return {
    isEligible: gpa >= 3.0 && hasEnoughCredits,
    classification: classification.label,
    gpa: gpa,
    totalCredits: totalCredits,
    minCreditsRequired: minCreditsForHonors,
    creditsDeficit: Math.max(0, minCreditsForHonors - totalCredits),
    message: !hasEnoughCredits 
      ? `Need ${minCreditsForHonors - totalCredits} more credits for honors eligibility`
      : gpa < 3.0 
        ? "GPA below honors threshold (3.0)"
        : `Eligible for ${classification.label}`
  };
};

/**
 * Calculate academic standing
 * @param {Number} gpa - Student's GPA
 * @param {Number} failedCourses - Number of failed courses
 * @returns {Object} Academic standing
 */
const getAcademicStanding = (gpa, failedCourses = 0) => {
  if (gpa === null || gpa === undefined) {
    return { standing: "Unknown", status: "inactive", color: "gray" };
  }

  if (gpa >= 3.5 && failedCourses === 0) {
    return { standing: "Excellent", status: "good_standing", color: "green" };
  } else if (gpa >= 3.0) {
    return { standing: "Good", status: "good_standing", color: "blue" };
  } else if (gpa >= 2.0 && failedCourses <= 2) {
    return { standing: "Satisfactory", status: "warning", color: "yellow" };
  } else if (gpa >= 1.0 && failedCourses <= 4) {
    return { standing: "Probation", status: "probation", color: "orange" };
  } else {
    return { standing: "Dismissed", status: "dismissed", color: "red" };
  }
};

/**
 * Generate progress bar string
 * @param {Number} percentage - Progress percentage
 * @returns {String} Progress bar visualization
 */
const getProgressBar = (percentage) => {
  const filled = Math.round(percentage / 10);
  const empty = 10 - filled;
  return "█".repeat(filled) + "░".repeat(empty) + ` ${percentage.toFixed(1)}%`;
};

/**
 * Format GPA for display
 * @param {Number} gpa - GPA value
 * @param {Number} decimals - Number of decimal places
 * @returns {String} Formatted GPA
 */
const formatGPA = (gpa, decimals = 2) => {
  if (gpa === null || gpa === undefined) return "N/A";
  return parseFloat(gpa).toFixed(decimals);
};

module.exports = {
  GRADE_POINTS,
  GRADE_CLASSIFICATIONS,
  GRADE_PERCENTAGE_RANGES,
  calculateGPA,
  calculateCGPA,
  calculateSemesterGPA,
  getGradeClassification,
  calculateCompletionPercentage,
  calculateGradeFromPercentage,
  calculatePercentage,
  calculateFinalGrade,
  getGradeDistribution,
  calculateRequiredGradeForTarget,
  checkHonorsEligibility,
  getAcademicStanding,
  formatGPA,
  getProgressBar
};