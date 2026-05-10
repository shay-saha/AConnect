export const MANUAL_SIGNUP_PENDING_STATUS = "pending";
export const MANUAL_SIGNUP_APPROVED_STATUS = "approved";
export const MANUAL_SIGNUP_REJECTED_STATUS = "rejected";
export const MANUAL_SIGNUP_MAX_FILE_BYTES = 30 * 1024 * 1024;
export const PASSWORD_REQUIREMENTS_MESSAGE =
  "Password must be at least 8 characters and include at least one uppercase letter, one lowercase letter, and one special character.";

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const ZIP_MIME_TYPES = new Set([
  "application/zip",
  "application/x-zip-compressed",
  "multipart/x-zip",
]);

export const normalizeText = (value) => String(value || "").trim();

export const normalizeEmail = (value) => normalizeText(value).toLowerCase();

export const isValidEmailFormat = (email) => EMAIL_REGEX.test(normalizeEmail(email));

export const isZipFile = (file) => {
  if (!file) return false;
  const fileName = normalizeText(file.name).toLowerCase();
  const mimeType = normalizeText(file.type).toLowerCase();
  if (fileName) {
    return fileName.endsWith(".zip");
  }
  return ZIP_MIME_TYPES.has(mimeType);
};

export const formatFileSize = (bytes) => {
  const normalizedBytes = Number(bytes);
  if (!Number.isFinite(normalizedBytes) || normalizedBytes <= 0) {
    return "0 MB";
  }

  const megabytes = normalizedBytes / (1024 * 1024);
  if (megabytes >= 10) {
    return `${Math.round(megabytes)} MB`;
  }
  return `${megabytes.toFixed(1)} MB`;
};

export const isStrongPassword = (password) => {
  const value = String(password || "");
  if (value.length < 8) return false;
  return /[A-Z]/.test(value) && /[a-z]/.test(value) && /[^A-Za-z0-9\s]/.test(value);
};

export const validateManualSignupDraft = ({ fullName, email, explanation, file }) => {
  if (!normalizeText(fullName) || !normalizeText(email) || !normalizeText(explanation)) {
    return "Please complete all fields.";
  }

  if (!isValidEmailFormat(email)) {
    return "Please enter a valid email address.";
  }

  if (!file) {
    return "Please upload one zip file with your supporting evidence.";
  }

  if (!isZipFile(file)) {
    return "Please upload a .zip file.";
  }

  if (Number(file.size || 0) > MANUAL_SIGNUP_MAX_FILE_BYTES) {
    return `Evidence zip must be ${formatFileSize(MANUAL_SIGNUP_MAX_FILE_BYTES)} or smaller.`;
  }

  return null;
};

export const getManualSignupStatusRank = (status) => {
  const normalized = normalizeText(status).toLowerCase();
  if (normalized === MANUAL_SIGNUP_PENDING_STATUS) return 0;
  if (normalized === MANUAL_SIGNUP_APPROVED_STATUS) return 1;
  if (normalized === MANUAL_SIGNUP_REJECTED_STATUS) return 2;
  return 3;
};

export const compareManualSignupRequests = (left, right) => {
  const statusDelta =
    getManualSignupStatusRank(left?.status) - getManualSignupStatusRank(right?.status);
  if (statusDelta !== 0) return statusDelta;

  const leftCreatedAt = Date.parse(left?.$createdAt || "") || 0;
  const rightCreatedAt = Date.parse(right?.$createdAt || "") || 0;
  return rightCreatedAt - leftCreatedAt;
};

export const sortManualSignupRequests = (requests) =>
  [...(Array.isArray(requests) ? requests : [])].sort(compareManualSignupRequests);
