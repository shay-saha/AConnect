import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MANUAL_SIGNUP_EMAIL_COOLDOWN_DAYS,
  MANUAL_SIGNUP_IP_MAX_ATTEMPTS,
  MANUAL_SIGNUP_IP_WINDOW_HOURS,
  buildEvidenceUploadFileName,
  buildManualSignupCooldownMessage,
  buildManualSignupIpThrottleMessage,
  clearManualSignupIpThrottleState,
  formatUtcDateTime,
  getClientIpFromHeaders,
  getManualSignupRetryAt,
  isManualSignupEmailRateLimited,
  reserveManualSignupIpAttempt,
} from "../manualSignupServer.js";

describe("manualSignupServer helpers", () => {
  it("limits repeated submissions from the same IP within the rolling window", () => {
    clearManualSignupIpThrottleState();

    const ip = "203.0.113.9";
    const first = reserveManualSignupIpAttempt({
      clientIp: ip,
      now: Date.parse("2026-03-11T10:00:00.000Z"),
    });
    const second = reserveManualSignupIpAttempt({
      clientIp: ip,
      now: Date.parse("2026-03-11T10:10:00.000Z"),
    });
    const third = reserveManualSignupIpAttempt({
      clientIp: ip,
      now: Date.parse("2026-03-11T10:20:00.000Z"),
    });
    const fourth = reserveManualSignupIpAttempt({
      clientIp: ip,
      now: Date.parse("2026-03-11T10:30:00.000Z"),
    });

    assert.equal(first.allowed, true);
    assert.equal(second.allowed, true);
    assert.equal(third.allowed, true);
    assert.equal(fourth.allowed, false);
    assert.equal(MANUAL_SIGNUP_IP_MAX_ATTEMPTS, 3);
    assert.equal(MANUAL_SIGNUP_IP_WINDOW_HOURS, 24);
    assert.equal(
      buildManualSignupIpThrottleMessage({ retryAt: fourth.retryAt }),
      "Too many signup requests came from your network recently. Try again after 2026-03-12 10:00 UTC."
    );
  });

  it("releases the reserved IP slot when a submission is rolled back", () => {
    clearManualSignupIpThrottleState();

    const first = reserveManualSignupIpAttempt({
      clientIp: "198.51.100.17",
      now: Date.parse("2026-03-11T10:00:00.000Z"),
    });
    const second = reserveManualSignupIpAttempt({
      clientIp: "198.51.100.17",
      now: Date.parse("2026-03-11T10:01:00.000Z"),
    });
    const third = reserveManualSignupIpAttempt({
      clientIp: "198.51.100.17",
      now: Date.parse("2026-03-11T10:02:00.000Z"),
    });

    second.release();

    const fourth = reserveManualSignupIpAttempt({
      clientIp: "198.51.100.17",
      now: Date.parse("2026-03-11T10:03:00.000Z"),
    });

    assert.equal(first.allowed, true);
    assert.equal(second.allowed, true);
    assert.equal(third.allowed, true);
    assert.equal(fourth.allowed, true);
  });

  it("builds deterministic upload file names", () => {
    assert.equal(
      buildEvidenceUploadFileName({
        originalFileName: "Student Card Proof.zip",
        applicantEmail: "Ada@Example.com",
        now: 1234567890,
      }),
      "ada-example.com__kf12oi__student-card-proof.zip"
    );
  });

  it("calculates the retry time after the email cooldown window", () => {
    assert.equal(
      getManualSignupRetryAt("2026-03-11T10:00:00.000Z"),
      "2026-03-18T10:00:00.000Z"
    );
    assert.equal(MANUAL_SIGNUP_EMAIL_COOLDOWN_DAYS, 7);
  });

  it("detects whether an email is still within cooldown", () => {
    assert.equal(
      isManualSignupEmailRateLimited({
        latestCreatedAt: "2026-03-11T10:00:00.000Z",
        now: Date.parse("2026-03-17T09:59:59.000Z"),
      }),
      true
    );
    assert.equal(
      isManualSignupEmailRateLimited({
        latestCreatedAt: "2026-03-11T10:00:00.000Z",
        now: Date.parse("2026-03-18T10:00:00.000Z"),
      }),
      false
    );
  });

  it("builds a user-facing cooldown message with an exact UTC timestamp", () => {
    assert.equal(
      buildManualSignupCooldownMessage({
        latestCreatedAt: "2026-03-11T10:00:00.000Z",
        now: Date.parse("2026-03-12T10:00:00.000Z"),
      }),
      "A request for this email was submitted recently. Try again after 2026-03-18 10:00 UTC."
    );
    assert.equal(formatUtcDateTime("2026-03-18T10:00:00.000Z"), "2026-03-18 10:00 UTC");
  });

  it("extracts the client IP from forwarded headers", () => {
    clearManualSignupIpThrottleState();

    assert.equal(
      getClientIpFromHeaders({
        "x-forwarded-for": "203.0.113.9, 70.41.3.18",
      }),
      "203.0.113.9"
    );
    assert.equal(
      getClientIpFromHeaders({
        "cf-connecting-ip": "198.51.100.17",
      }),
      "198.51.100.17"
    );
  });
});
