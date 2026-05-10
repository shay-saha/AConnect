import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MANUAL_SIGNUP_MAX_FILE_BYTES,
  MANUAL_SIGNUP_PENDING_STATUS,
  MANUAL_SIGNUP_REJECTED_STATUS,
  formatFileSize,
  isStrongPassword,
  isValidEmailFormat,
  isZipFile,
  normalizeEmail,
  sortManualSignupRequests,
  validateManualSignupDraft,
} from "../manualSignup.js";

describe("manualSignup helpers", () => {
  it("normalizes emails to lowercase", () => {
    assert.equal(normalizeEmail("  ALUMNI@Example.COM "), "alumni@example.com");
  });

  it("validates email formats", () => {
    assert.equal(isValidEmailFormat(" alumni@example.com "), true);
    assert.equal(isValidEmailFormat("not-an-email"), false);
  });

  it("checks password strength requirements", () => {
    assert.equal(isStrongPassword("Short1!"), false);
    assert.equal(isStrongPassword("lowercaseonly!"), false);
    assert.equal(isStrongPassword("StrongPass!"), true);
  });

  it("accepts zip files by extension and rejects mismatches", () => {
    assert.equal(
      isZipFile({
        name: "records.zip",
        type: "application/pdf",
      }),
      true
    );
    assert.equal(
      isZipFile({
        name: "malware.exe",
        type: "application/zip",
      }),
      false
    );
    assert.equal(
      isZipFile({
        name: "",
        type: "application/zip",
      }),
      true
    );
  });

  it("validates required fields and zip uploads", () => {
    assert.equal(
      validateManualSignupDraft({
        fullName: "Ada",
        email: "ada@example.com",
        explanation: "Alumni proof attached",
        file: {
          name: "evidence.zip",
          type: "application/zip",
          size: 1024,
        },
      }),
      null
    );

    assert.match(
      validateManualSignupDraft({
        fullName: "Ada",
        email: "ada@example.com",
        explanation: "Alumni proof attached",
        file: {
          name: "evidence.pdf",
          type: "application/pdf",
          size: 1024,
        },
      }),
      /\.zip/i
    );

    assert.match(
      validateManualSignupDraft({
        fullName: "Ada",
        email: "ada@example.com",
        explanation: "Alumni proof attached",
        file: {
          name: "evidence",
          type: "application/octet-stream",
          size: 1024,
        },
      }),
      /\.zip/i
    );
  });

  it("rejects oversize evidence files", () => {
    assert.match(
      validateManualSignupDraft({
        fullName: "Ada",
        email: "ada@example.com",
        explanation: "Alumni proof attached",
        file: {
          name: "evidence.zip",
          type: "application/zip",
          size: MANUAL_SIGNUP_MAX_FILE_BYTES + 1,
        },
      }),
      /30 MB/i
    );
  });

  it("sorts pending requests before reviewed ones", () => {
    const sorted = sortManualSignupRequests([
      {
        $id: "rejected-new",
        status: MANUAL_SIGNUP_REJECTED_STATUS,
        $createdAt: "2026-03-11T09:00:00.000Z",
      },
      {
        $id: "pending-old",
        status: MANUAL_SIGNUP_PENDING_STATUS,
        $createdAt: "2026-03-10T09:00:00.000Z",
      },
      {
        $id: "pending-new",
        status: MANUAL_SIGNUP_PENDING_STATUS,
        $createdAt: "2026-03-11T12:00:00.000Z",
      },
    ]);

    assert.deepEqual(sorted.map((entry) => entry.$id), [
      "pending-new",
      "pending-old",
      "rejected-new",
    ]);
  });

  it("formats file sizes in megabytes", () => {
    assert.equal(formatFileSize(MANUAL_SIGNUP_MAX_FILE_BYTES), "30 MB");
  });
});
