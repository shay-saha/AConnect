import { normalizeEmail, normalizeText } from "./manualSignup.js";

export const MANUAL_SIGNUP_EMAIL_COOLDOWN_DAYS = 7;
export const MANUAL_SIGNUP_EMAIL_COOLDOWN_MS =
  MANUAL_SIGNUP_EMAIL_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
export const MANUAL_SIGNUP_IP_WINDOW_HOURS = 24;
export const MANUAL_SIGNUP_IP_WINDOW_MS =
  MANUAL_SIGNUP_IP_WINDOW_HOURS * 60 * 60 * 1000;
export const MANUAL_SIGNUP_IP_MAX_ATTEMPTS = 3;

const manualSignupIpAttemptLog = new Map();

const readHeader = (headersLike, key) => {
  if (!headersLike) return "";

  if (typeof headersLike.get === "function") {
    return normalizeText(headersLike.get(key));
  }

  return normalizeText(headersLike[key] || headersLike[key.toLowerCase()]);
};

const sanitizeFileNamePart = (value, fallback) =>
  normalizeText(value)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || fallback;

export const buildEvidenceUploadFileName = ({ originalFileName, applicantEmail, now = Date.now() }) => {
  const originalName = sanitizeFileNamePart(originalFileName, "evidence.zip");
  const emailPart = sanitizeFileNamePart(normalizeEmail(applicantEmail), "manual-review");
  const timestampPart = Math.max(0, Number(now) || 0).toString(36);
  return `${emailPart}__${timestampPart}__${originalName}`;
};

export const getManualSignupRetryAt = (latestCreatedAt) => {
  const createdAt = Date.parse(String(latestCreatedAt || ""));
  if (!Number.isFinite(createdAt)) {
    return "";
  }
  return new Date(createdAt + MANUAL_SIGNUP_EMAIL_COOLDOWN_MS).toISOString();
};

export const isManualSignupEmailRateLimited = ({ latestCreatedAt, now = Date.now() }) => {
  const retryAt = Date.parse(getManualSignupRetryAt(latestCreatedAt));
  return Number.isFinite(retryAt) && retryAt > Number(now);
};

export const formatUtcDateTime = (value) => {
  const parsed = Date.parse(String(value || ""));
  if (!Number.isFinite(parsed)) {
    return "";
  }

  const date = new Date(parsed);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hours}:${minutes} UTC`;
};

export const buildManualSignupCooldownMessage = ({ latestCreatedAt, now = Date.now() }) => {
  const retryAt = getManualSignupRetryAt(latestCreatedAt);
  if (!retryAt || !isManualSignupEmailRateLimited({ latestCreatedAt, now })) {
    return "A request for this email was submitted recently. Please try again later.";
  }

  return `A request for this email was submitted recently. Try again after ${formatUtcDateTime(
    retryAt
  )}.`;
};

const pruneManualSignupIpAttempts = (clientIp, now = Date.now()) => {
  const ip = normalizeText(clientIp);
  if (!ip) {
    return [];
  }

  const cutoff = Number(now) - MANUAL_SIGNUP_IP_WINDOW_MS;
  const current = manualSignupIpAttemptLog.get(ip) || [];
  const next = current.filter((timestamp) => Number(timestamp) > cutoff);

  if (next.length > 0) {
    manualSignupIpAttemptLog.set(ip, next);
  } else {
    manualSignupIpAttemptLog.delete(ip);
  }

  return next;
};

const buildManualSignupIpRetryAt = (attemptTimestamps, now = Date.now()) => {
  const timestamps = Array.isArray(attemptTimestamps) ? attemptTimestamps : [];
  if (timestamps.length < MANUAL_SIGNUP_IP_MAX_ATTEMPTS) {
    return "";
  }

  const oldestTrackedAttempt = Math.min(...timestamps.map((value) => Number(value) || 0));
  if (!Number.isFinite(oldestTrackedAttempt) || oldestTrackedAttempt <= 0) {
    return "";
  }

  return new Date(oldestTrackedAttempt + MANUAL_SIGNUP_IP_WINDOW_MS).toISOString();
};

export const buildManualSignupIpThrottleMessage = ({ retryAt }) => {
  const normalizedRetryAt = normalizeText(retryAt);
  if (!normalizedRetryAt) {
    return "Too many signup requests came from your network recently. Please try again later.";
  }

  return `Too many signup requests came from your network recently. Try again after ${formatUtcDateTime(
    normalizedRetryAt
  )}.`;
};

export const reserveManualSignupIpAttempt = ({ clientIp, now = Date.now() }) => {
  const ip = normalizeText(clientIp);
  if (!ip) {
    return {
      allowed: true,
      retryAt: "",
      release() {},
    };
  }

  const activeAttempts = pruneManualSignupIpAttempts(ip, now);
  if (activeAttempts.length >= MANUAL_SIGNUP_IP_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAt: buildManualSignupIpRetryAt(activeAttempts, now),
      release() {},
    };
  }

  const timestamp = Number(now);
  const nextAttempts = [...activeAttempts, timestamp];
  manualSignupIpAttemptLog.set(ip, nextAttempts);

  let released = false;
  return {
    allowed: true,
    retryAt: "",
    release() {
      if (released) {
        return;
      }
      released = true;

      const currentAttempts = manualSignupIpAttemptLog.get(ip) || [];
      const attemptIndex = currentAttempts.indexOf(timestamp);
      if (attemptIndex === -1) {
        pruneManualSignupIpAttempts(ip, Date.now());
        return;
      }

      const next = [...currentAttempts];
      next.splice(attemptIndex, 1);
      if (next.length > 0) {
        manualSignupIpAttemptLog.set(ip, next);
      } else {
        manualSignupIpAttemptLog.delete(ip);
      }
    },
  };
};

export const clearManualSignupIpThrottleState = () => {
  manualSignupIpAttemptLog.clear();
};

export const getClientIpFromHeaders = (headersLike) => {
  const direct = [
    readHeader(headersLike, "cf-connecting-ip"),
    readHeader(headersLike, "x-real-ip"),
  ].find(Boolean);

  if (direct) {
    return direct;
  }

  const forwarded = [
    readHeader(headersLike, "x-forwarded-for"),
    readHeader(headersLike, "x-vercel-forwarded-for"),
  ].find(Boolean);

  if (!forwarded) {
    return "";
  }

  return normalizeText(forwarded.split(",")[0]);
};
