import {
  isAllowedUniversityEmail,
  isStrongPassword,
  PASSWORD_REQUIREMENTS_MESSAGE,
  isValidEmailFormat,
  sanitizeSignupPayload,
  validateSignupFields,
} from '../signupValidation';

describe('signupValidation', () => {
  it('validates generic email format', () => {
    expect(isValidEmailFormat('student@mit.edu')).toBe(true);
    expect(isValidEmailFormat('student@school.ac.uk')).toBe(true);
    expect(isValidEmailFormat('invalid-email')).toBe(false);
    expect(isValidEmailFormat('student@school')).toBe(false);
  });

  it('accepts allowed university domains only', () => {
    expect(isAllowedUniversityEmail('student@mit.edu')).toBe(true);
    expect(isAllowedUniversityEmail('student@oxford.ac.uk')).toBe(true);
    expect(isAllowedUniversityEmail('student@gmail.com')).toBe(false);
  });

  it('normalizes whitespace and case during domain checks', () => {
    expect(isAllowedUniversityEmail('  STUDENT@OXFORD.AC.UK  ')).toBe(true);
    expect(isAllowedUniversityEmail('  Student@MIT.EDU  ')).toBe(true);
  });

  it('allows valid personal emails during the temporary signup override', () => {
    expect(
      validateSignupFields({
        displayName: 'Alice',
        email: 'alice@gmail.com',
        password: 'Password!123',
        confirmPassword: 'Password!123',
      })
    ).toBeNull();
  });

  it('returns null for valid signup fields with university email', () => {
    expect(
      validateSignupFields({
        displayName: 'Alice',
        email: 'alice@harvard.edu',
        password: 'Password!123',
        confirmPassword: 'Password!123',
      })
    ).toBeNull();
  });

  it('preserves existing validation order and messages', () => {
    expect(
      validateSignupFields({
        displayName: '',
        email: '',
        password: '',
        confirmPassword: '',
      })
    ).toBe('Please fill in all fields');

    expect(
      validateSignupFields({
        displayName: 'A',
        email: 'invalid',
        password: 'Password!123',
        confirmPassword: 'Password!123',
      })
    ).toBe('Please enter a valid email address');

    expect(
      validateSignupFields({
        displayName: 'A',
        email: 'a@uni.edu',
        password: 'Password!123',
        confirmPassword: 'Different!123',
      })
    ).toBe('Passwords do not match');

    expect(
      validateSignupFields({
        displayName: 'A',
        email: 'a@uni.edu',
        password: 'password123',
        confirmPassword: 'password123',
      })
    ).toBe(PASSWORD_REQUIREMENTS_MESSAGE);
  });

  it('requires uppercase, lowercase, and a special character', () => {
    expect(isStrongPassword('Password!123')).toBe(true);
    expect(isStrongPassword('password123')).toBe(false);
    expect(isStrongPassword('PASSWORD!123')).toBe(false);
    expect(isStrongPassword('Password123')).toBe(false);
    expect(isStrongPassword('Short!1')).toBe(false);
  });

  it('sanitizes display name and email fields', () => {
    expect(
      sanitizeSignupPayload({
        displayName: '  Alice  ',
        email: '  Alice@MIT.EDU  ',
        password: 'Password!123',
      })
    ).toEqual({
      displayName: 'Alice',
      email: 'Alice@MIT.EDU',
      password: 'Password!123',
    });
  });

  it('compares and validates passwords after trimming whitespace', () => {
    expect(
      validateSignupFields({
        displayName: 'Alice',
        email: 'alice@harvard.edu',
        password: '  Password!123  ',
        confirmPassword: 'Password!123',
      })
    ).toBeNull();
  });
});
