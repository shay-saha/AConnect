import {
  isAllowedUniversityEmail,
  isStrongPassword,
  PASSWORD_REQUIREMENTS_MESSAGE,
  isValidEmailFormat,
  sanitizeSignupPayload,
  validateSignupFields,
} from "@/app/(auth)/signupValidation";

describe("signupValidation", () => {
  it("validates email format correctly", () => {
    expect(isValidEmailFormat("student@uni.edu")).toBe(true);
    expect(isValidEmailFormat("bad-email")).toBe(false);
  });

  it("allows only configured university email domains", () => {
    expect(isAllowedUniversityEmail("student@glasgow.ac.uk")).toBe(true);
    expect(isAllowedUniversityEmail("student@anywhere.edu")).toBe(true);
    expect(isAllowedUniversityEmail("user@gmail.com")).toBe(false);
  });

  it("returns required-field error for missing values", () => {
    const error = validateSignupFields({
      displayName: "",
      email: "",
      password: "",
      confirmPassword: "",
    });
    expect(error).toBe("Please fill in all fields");
  });

  it("returns invalid-email error when email format is wrong", () => {
    const error = validateSignupFields({
      displayName: "Alice",
      email: "alice_at_uni.edu",
      password: "Password!123",
      confirmPassword: "Password!123",
    });
    expect(error).toBe("Please enter a valid email address");
  });

  it("returns invalid-domain error for non-university emails", () => {
    const error = validateSignupFields({
      displayName: "Alice",
      email: "alice@gmail.com",
      password: "Password!123",
      confirmPassword: "Password!123",
    });
    expect(error).toBe("Please enter a valid university email address domain");
  });

  it("returns mismatch error when passwords differ", () => {
    const error = validateSignupFields({
      displayName: "Alice",
      email: "alice@uni.edu",
      password: "Password!123",
      confirmPassword: "Password!999",
    });
    expect(error).toBe("Passwords do not match");
  });

  it("requires a strong password", () => {
    const error = validateSignupFields({
      displayName: "Alice",
      email: "alice@uni.edu",
      password: "password123",
      confirmPassword: "password123",
    });
    expect(error).toBe(PASSWORD_REQUIREMENTS_MESSAGE);
  });

  it("accepts passwords with uppercase, lowercase, and special characters", () => {
    expect(isStrongPassword("Password!123")).toBe(true);
    expect(isStrongPassword("password123")).toBe(false);
    expect(isStrongPassword("PASSWORD!123")).toBe(false);
    expect(isStrongPassword("Password123")).toBe(false);
    expect(isStrongPassword("Short!1")).toBe(false);
  });

  it("sanitizes payload by trimming email and displayName", () => {
    const payload = sanitizeSignupPayload({
      displayName: "  Alice  ",
      email: "  alice@uni.edu ",
      password: "Password!123",
    });
    expect(payload).toEqual({
      displayName: "Alice",
      email: "alice@uni.edu",
      password: "Password!123",
    });
  });

  it("compares and validates passwords after trimming whitespace", () => {
    const error = validateSignupFields({
      displayName: "Alice",
      email: "alice@uni.edu",
      password: "  Password!123  ",
      confirmPassword: "Password!123",
    });
    expect(error).toBeNull();
  });
});
