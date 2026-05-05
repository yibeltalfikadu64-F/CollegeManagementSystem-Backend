/**
 * Comprehensive validation middleware for the college management system
 */

// =============================================
// COMMON VALIDATION FUNCTIONS
// =============================================

/**
 * Check if a value is empty or only whitespace
 */
const isEmpty = (value) => {
  return !value || (typeof value === 'string' && value.trim().length === 0);
};

/**
 * Validate email format
 */
const isValidEmail = (email) => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

/**
 * Validate password strength
 */
const isStrongPassword = (password) => {
  const minLength = 8;
  const hasUpperCase = /[A-Z]/.test(password);
  const hasLowerCase = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>]/.test(password);
  
  return password.length >= minLength && hasUpperCase && hasLowerCase && hasNumber && hasSpecialChar;
};

// =============================================
// COURSE VALIDATION
// =============================================

const validateCourse = (req, res, next) => {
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

  const errors = [];

  // Course code validation
  if (isEmpty(course_code)) {
    errors.push("Course code is required");
  } else if (course_code.trim().length < 3 || course_code.trim().length > 10) {
    errors.push("Course code must be between 3 and 10 characters");
  } else if (!/^[A-Za-z]{2,4}\d{3,4}$/.test(course_code.trim())) {
    errors.push("Invalid course code format (e.g., CS101, MATH201)");
  }

  // Course name validation
  if (isEmpty(course_name)) {
    errors.push("Course name is required");
  } else if (course_name.trim().length < 3 || course_name.trim().length > 255) {
    errors.push("Course name must be between 3 and 255 characters");
  }

  // Credits validation
  if (credits === undefined || credits === null) {
    errors.push("Credits are required");
  } else {
    const creditsNum = parseFloat(credits);
    if (isNaN(creditsNum) || creditsNum < 0.5 || creditsNum > 10) {
      errors.push("Credits must be between 0.5 and 10");
    }
  }

  // Department validation
  if (isEmpty(department)) {
    errors.push("Department is required");
  }

  // Program validation
  const validPrograms = ["Undergraduate", "Diploma", "Postgraduate"];
  if (isEmpty(program)) {
    errors.push("Program is required");
  } else if (!validPrograms.includes(program)) {
    errors.push(`Program must be one of: ${validPrograms.join(", ")}`);
  }

  // Classification validation
  const validClassifications = ["Distance", "Extension", "Regular"];
  if (isEmpty(classification)) {
    errors.push("Classification is required");
  } else if (!validClassifications.includes(classification)) {
    errors.push(`Classification must be one of: ${validClassifications.join(", ")}`);
  }

  // Academic year validation
  if (academic_year === undefined || academic_year === null) {
    errors.push("Academic year is required");
  } else {
    const year = parseInt(academic_year);
    const currentYear = new Date().getFullYear();
    if (isNaN(year) || year < 2000 || year > currentYear + 1) {
      errors.push(`Academic year must be between 2000 and ${currentYear + 1}`);
    }
  }

  // Year of study validation
  if (year_of_study !== undefined && year_of_study !== null) {
    const yos = parseInt(year_of_study);
    if (isNaN(yos) || yos < 1 || yos > 7) {
      errors.push("Year of study must be between 1 and 7");
    }
  }

  // Semester validation
  const validSemesters = ["1", "2"];
  if (isEmpty(semester)) {
    errors.push("Semester is required");
  } else if (!validSemesters.includes(semester.toString())) {
    errors.push("Semester must be '1' or '2'");
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors,
    });
  }

  next();
};

const validateCourseUpdate = (req, res, next) => {
  const updateFields = req.body;
  const allowedFields = [
    "course_code",
    "course_name",
    "credits",
    "department",
    "program",
    "classification",
    "academic_year",
    "year_of_study",
    "semester",
    "is_active",
  ];

  const errors = [];

  // Check if body is empty
  if (!updateFields || Object.keys(updateFields).length === 0) {
    return res.status(400).json({
      success: false,
      message: "No fields provided for update",
    });
  }

  // Check for disallowed fields
  const invalidFields = Object.keys(updateFields).filter(
    (field) => !allowedFields.includes(field)
  );
  if (invalidFields.length > 0) {
    errors.push(`Invalid fields: ${invalidFields.join(", ")}`);
  }

  // Validate credits
  if (updateFields.credits !== undefined) {
    const credits = parseFloat(updateFields.credits);
    if (isNaN(credits) || credits < 0.5 || credits > 10) {
      errors.push("Credits must be between 0.5 and 10");
    }
  }

  // Validate academic year
  if (updateFields.academic_year !== undefined) {
    const year = parseInt(updateFields.academic_year);
    const currentYear = new Date().getFullYear();
    if (isNaN(year) || year < 2000 || year > currentYear + 1) {
      errors.push(`Academic year must be between 2000 and ${currentYear + 1}`);
    }
  }

  // Validate program
  if (updateFields.program !== undefined) {
    const validPrograms = ["Undergraduate", "Diploma", "Postgraduate"];
    if (!validPrograms.includes(updateFields.program)) {
      errors.push(`Program must be one of: ${validPrograms.join(", ")}`);
    }
  }

  // Validate classification
  if (updateFields.classification !== undefined) {
    const validClassifications = ["Distance", "Extension", "Regular"];
    if (!validClassifications.includes(updateFields.classification)) {
      errors.push(`Classification must be one of: ${validClassifications.join(", ")}`);
    }
  }

  // Validate semester
  if (updateFields.semester !== undefined) {
    if (!["1", "2"].includes(updateFields.semester.toString())) {
      errors.push("Semester must be '1' or '2'");
    }
  }

  // Validate is_active
  if (updateFields.is_active !== undefined && typeof updateFields.is_active !== 'boolean') {
    errors.push("is_active must be a boolean value");
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors,
    });
  }

  next();
};

// =============================================
// STUDENT VALIDATION
// =============================================

const validateStudent = (req, res, next) => {
  const {
    first_name,
    middle_name,
    last_name,
    age,
    sex,
    department,
    program,
    classification,
    academic_year,
    current_year,
    semester,
    register_date,
    username,
    email,
    password,
    section,
  } = req.body;

  const errors = [];

  // Name validations
  if (isEmpty(first_name)) {
    errors.push("First name is required");
  } else if (first_name.trim().length < 2 || first_name.trim().length > 50) {
    errors.push("First name must be between 2 and 50 characters");
  } else if (!/^[a-zA-Z\s'-]+$/.test(first_name.trim())) {
    errors.push("First name contains invalid characters");
  }

  if (isEmpty(middle_name)) {
    errors.push("Middle name is required");
  } else if (middle_name.trim().length < 2 || middle_name.trim().length > 50) {
    errors.push("Middle name must be between 2 and 50 characters");
  }

  if (isEmpty(last_name)) {
    errors.push("Last name is required");
  } else if (last_name.trim().length < 2 || last_name.trim().length > 50) {
    errors.push("Last name must be between 2 and 50 characters");
  }

  // Age validation
  if (age === undefined || age === null) {
    errors.push("Age is required");
  } else {
    const ageNum = parseInt(age);
    if (isNaN(ageNum)) {
      errors.push("Age must be a valid number");
    } else if (ageNum < 15 || ageNum > 60) {
      errors.push("Age must be between 15 and 60");
    }
  }

  // Sex validation
  if (isEmpty(sex)) {
    errors.push("Sex is required");
  } else if (!["Male", "Female"].includes(sex)) {
    errors.push("Sex must be 'Male' or 'Female'");
  }

  // Department validation
  if (isEmpty(department)) {
    errors.push("Department is required");
  }

  // Program validation
  const validPrograms = ["Undergraduate", "Diploma", "Postgraduate"];
  if (isEmpty(program)) {
    errors.push("Program is required");
  } else if (!validPrograms.includes(program)) {
    errors.push(`Program must be one of: ${validPrograms.join(", ")}`);
  }

  // Classification validation
  const validClassifications = ["Distance", "Extension", "Regular"];
  if (isEmpty(classification)) {
    errors.push("Classification is required");
  } else if (!validClassifications.includes(classification)) {
    errors.push(`Classification must be one of: ${validClassifications.join(", ")}`);
  }

  // Academic year validation
  if (academic_year === undefined || academic_year === null) {
    errors.push("Academic year is required");
  } else {
    const year = parseInt(academic_year);
    const currentYear = new Date().getFullYear();
    if (isNaN(year) || year < 2000 || year > currentYear + 1) {
      errors.push(`Academic year must be between 2000 and ${currentYear + 1}`);
    }
  }

  // Current year validation
  if (current_year === undefined || current_year === null) {
    errors.push("Current year is required");
  } else {
    const year = parseInt(current_year);
    if (isNaN(year) || year < 1 || year > 6) {
      errors.push("Current year must be between 1 and 6");
    }
  }

  // Semester validation
  if (isEmpty(semester)) {
    errors.push("Semester is required");
  } else if (!["1", "2"].includes(semester.toString())) {
    errors.push("Semester must be '1' or '2'");
  }

  // Register date validation
  if (isEmpty(register_date)) {
    errors.push("Register date is required");
  } else {
    const date = new Date(register_date);
    if (isNaN(date.getTime())) {
      errors.push("Invalid register date format");
    }
  }

  // Section validation
  if (isEmpty(section)) {
    errors.push("Section is required");
  }

  // Username validation
  if (isEmpty(username)) {
    errors.push("Username is required");
  } else if (username.trim().length < 3 || username.trim().length > 50) {
    errors.push("Username must be between 3 and 50 characters");
  } else if (!/^[a-zA-Z0-9._-]+$/.test(username.trim())) {
    errors.push("Username can only contain letters, numbers, dots, underscores, and hyphens");
  }

  // Email validation
  if (isEmpty(email)) {
    errors.push("Email is required");
  } else if (!isValidEmail(email)) {
    errors.push("Invalid email format");
  }

  // Password validation
  if (isEmpty(password)) {
    errors.push("Password is required");
  } else if (password.length < 8) {
    errors.push("Password must be at least 8 characters long");
  } else if (!isStrongPassword(password)) {
    errors.push("Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character");
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors,
    });
  }

  next();
};

const validateStudentUpdate = (req, res, next) => {
  const updateFields = req.body;
  const allowedFields = [
    "first_name",
    "middle_name",
    "last_name",
    "age",
    "sex",
    "department",
    "program",
    "classification",
    "academic_year",
    "current_year",
    "semester",
    "register_date",
    "section",
    "status",
  ];

  const errors = [];

  // Check if body is empty
  if (!updateFields || Object.keys(updateFields).length === 0) {
    return res.status(400).json({
      success: false,
      message: "No fields provided for update",
    });
  }

  // Check for disallowed fields
  const invalidFields = Object.keys(updateFields).filter(
    (field) => !allowedFields.includes(field)
  );
  if (invalidFields.length > 0) {
    errors.push(`Fields not allowed for update: ${invalidFields.join(", ")}`);
  }

  // Validate first name
  if (updateFields.first_name !== undefined) {
    if (isEmpty(updateFields.first_name)) {
      errors.push("First name cannot be empty");
    } else if (updateFields.first_name.trim().length > 50) {
      errors.push("First name must be less than 50 characters");
    }
  }

  // Validate last name
  if (updateFields.last_name !== undefined) {
    if (isEmpty(updateFields.last_name)) {
      errors.push("Last name cannot be empty");
    } else if (updateFields.last_name.trim().length > 50) {
      errors.push("Last name must be less than 50 characters");
    }
  }

  // Validate age
  if (updateFields.age !== undefined) {
    const age = parseInt(updateFields.age);
    if (isNaN(age)) {
      errors.push("Age must be a valid number");
    } else if (age < 15 || age > 60) {
      errors.push("Age must be between 15 and 60");
    }
  }

  // Validate sex
  if (updateFields.sex !== undefined) {
    if (!["Male", "Female"].includes(updateFields.sex)) {
      errors.push("Sex must be 'Male' or 'Female'");
    }
  }

  // Validate program
  if (updateFields.program !== undefined) {
    const validPrograms = ["Undergraduate", "Diploma", "Postgraduate"];
    if (!validPrograms.includes(updateFields.program)) {
      errors.push(`Program must be one of: ${validPrograms.join(", ")}`);
    }
  }

  // Validate classification
  if (updateFields.classification !== undefined) {
    const validClassifications = ["Distance", "Extension", "Regular"];
    if (!validClassifications.includes(updateFields.classification)) {
      errors.push(`Classification must be one of: ${validClassifications.join(", ")}`);
    }
  }

  // Validate academic year
  if (updateFields.academic_year !== undefined) {
    const year = parseInt(updateFields.academic_year);
    const currentYear = new Date().getFullYear();
    if (isNaN(year) || year < 2000 || year > currentYear + 1) {
      errors.push(`Academic year must be between 2000 and ${currentYear + 1}`);
    }
  }

  // Validate current year
  if (updateFields.current_year !== undefined) {
    const year = parseInt(updateFields.current_year);
    if (isNaN(year) || year < 1 || year > 6) {
      errors.push("Current year must be between 1 and 6");
    }
  }

  // Validate semester
  if (updateFields.semester !== undefined) {
    if (!["1", "2"].includes(updateFields.semester.toString())) {
      errors.push("Semester must be '1' or '2'");
    }
  }

  // Validate register date
  if (updateFields.register_date !== undefined) {
    const date = new Date(updateFields.register_date);
    if (isNaN(date.getTime())) {
      errors.push("Invalid register date format");
    } else if (date > new Date()) {
      errors.push("Register date cannot be in the future");
    }
  }

  // Validate status
  if (updateFields.status !== undefined) {
    const validStatuses = ['active', 'inactive', 'graduated', 'suspended', 'withdrawn'];
    if (!validStatuses.includes(updateFields.status)) {
      errors.push(`Status must be one of: ${validStatuses.join(", ")}`);
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors,
    });
  }

  next();
};

// =============================================
// TEACHER VALIDATION
// =============================================

const validateTeacher = (req, res, next) => {
  const {
    first_name,
    middle_name,
    last_name,
    email,
    phone_number,
    department,
    hire_date,
    academic_rank,
    qualification,
    password,
  } = req.body;

  const errors = [];

  // First name validation
  if (isEmpty(first_name)) {
    errors.push("First name is required");
  } else if (first_name.trim().length < 2 || first_name.trim().length > 50) {
    errors.push("First name must be between 2 and 50 characters");
  }

  // Middle name validation
  if (isEmpty(middle_name)) {
    errors.push("Middle name is required");
  } else if (middle_name.trim().length < 2 || middle_name.trim().length > 50) {
    errors.push("Middle name must be between 2 and 50 characters");
  }

  // Last name validation
  if (isEmpty(last_name)) {
    errors.push("Last name is required");
  } else if (last_name.trim().length < 2 || last_name.trim().length > 50) {
    errors.push("Last name must be between 2 and 50 characters");
  }

  // Email validation
  if (isEmpty(email)) {
    errors.push("Email is required");
  } else if (!isValidEmail(email)) {
    errors.push("Invalid email format");
  }

  // Phone validation (optional)
  if (phone_number && !/^\+?[\d\s-]{10,15}$/.test(phone_number)) {
    errors.push("Invalid phone number format");
  }

  // Department validation
  if (isEmpty(department)) {
    errors.push("Department is required");
  }

  // Hire date validation
  if (isEmpty(hire_date)) {
    errors.push("Hire date is required");
  } else {
    const date = new Date(hire_date);
    if (isNaN(date.getTime())) {
      errors.push("Invalid hire date format");
    }
  }

  // Academic rank validation
  const validRanks = ["Assistant Professor", "Associate Professor", "Professor", "Lecturer"];
  if (isEmpty(academic_rank)) {
    errors.push("Academic rank is required");
  } else if (!validRanks.includes(academic_rank)) {
    errors.push(`Academic rank must be one of: ${validRanks.join(", ")}`);
  }

  // Qualification validation
  const validQualifications = ["MSc", "PhD", "MPhil", "BSc"];
  if (isEmpty(qualification)) {
    errors.push("Qualification is required");
  } else if (!validQualifications.includes(qualification)) {
    errors.push(`Qualification must be one of: ${validQualifications.join(", ")}`);
  }

  // Password validation
  if (isEmpty(password)) {
    errors.push("Password is required");
  } else if (password.length < 8) {
    errors.push("Password must be at least 8 characters long");
  } else if (!isStrongPassword(password)) {
    errors.push("Password must contain uppercase, lowercase, number, and special character");
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors,
    });
  }

  next();
};

// =============================================
// GRADE VALIDATION
// =============================================

const validateGrade = (req, res, next) => {
  const { student_id, course_id, assessment_type, score_received, max_score } = req.body;
  const errors = [];

  if (isEmpty(student_id)) {
    errors.push("Student ID is required");
  }

  if (!course_id || isNaN(parseInt(course_id))) {
    errors.push("Valid course ID is required");
  }

  const validAssessmentTypes = ['mid_exam', 'assignment', 'final_exam'];
  if (isEmpty(assessment_type)) {
    errors.push("Assessment type is required");
  } else if (!validAssessmentTypes.includes(assessment_type)) {
    errors.push(`Assessment type must be one of: ${validAssessmentTypes.join(", ")}`);
  }

  if (score_received === undefined || score_received === null) {
    errors.push("Score received is required");
  } else {
    const score = parseFloat(score_received);
    if (isNaN(score) || score < 0) {
      errors.push("Score received must be a non-negative number");
    }
  }

  if (max_score === undefined || max_score === null) {
    errors.push("Max score is required");
  } else {
    const max = parseFloat(max_score);
    if (isNaN(max) || max <= 0) {
      errors.push("Max score must be a positive number");
    } else if (parseFloat(score_received) > max) {
      errors.push("Score received cannot exceed max score");
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors,
    });
  }

  next();
};

module.exports = {
  validateStudent,
  validateStudentUpdate,
  validateCourse,
  validateCourseUpdate,
  validateTeacher,
  validateGrade,
  isEmpty,
  isValidEmail,
  isStrongPassword,
};