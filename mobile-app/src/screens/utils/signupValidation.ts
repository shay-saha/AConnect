const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const allowedDomains = ['.ac.uk', '.edu'];
export const PASSWORD_REQUIREMENTS_MESSAGE =
  'Password must be at least 8 characters and include at least one uppercase letter, one lowercase letter, and one special character.';

/**
 * Normalize signup field text for comparisons and validation.
 */
const normalize = (value: string): string => value.trim().toLowerCase();

/**
 * Validate basic email formatting.
 */
export const isValidEmailFormat = (email: string): boolean => {
  return emailRegex.test(normalize(email));
};

/**
 * Restrict signup emails to approved university domains.
 */
export const isAllowedUniversityEmail = (email: string): boolean => {
  const normalized = normalize(email);
  return allowedDomains.some((domain) => normalized.endsWith(domain));
};

/**
 * Enforce the app's password strength requirements.
 */
export const isStrongPassword = (password: string): boolean => {
  if (password.length < 8) return false;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasSpecialCharacter = /[^A-Za-z0-9\s]/.test(password);

  return hasUppercase && hasLowercase && hasSpecialCharacter;
};

/**
 * Validate the signup form and return the first error message, if any.
 */
export const validateSignupFields = (input: {
  displayName: string;
  email: string;
  password: string;
  confirmPassword: string;
}): string | null => {
  const displayName = input.displayName.trim();
  const email = input.email.trim();
  const password = input.password.trim();

  if (!displayName || !email || !password) {
    return 'Please fill in all fields';
  }

  if (!isValidEmailFormat(email)) {
    return 'Please enter a valid email address';
  }

  if (!isAllowedUniversityEmail(email)) {
    return 'Please enter a valid university email address domain';
  }

  if (password !== input.confirmPassword.trim()) {
    return 'Passwords do not match';
  }

  if (password.length < 8) {
    return PASSWORD_REQUIREMENTS_MESSAGE;
  }

  if (!isStrongPassword(password)) {
    return PASSWORD_REQUIREMENTS_MESSAGE;
  }

  return null;
};

/**
 * Trim signup payload fields before sending them to the backend.
 */
export const sanitizeSignupPayload = (input: {
  displayName: string;
  email: string;
  password: string;
}) => {
  return {
    displayName: input.displayName.trim(),
    email: input.email.trim(),
    password: input.password.trim(),
  };
};
