import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildApprovalEmailContent,
  createCachedFactory,
  generateTemporaryPassword,
  getSafeFunctionErrorMessage,
  parseInput,
} from "./helpers.js";
import { createOrGetEmailTarget } from "./main.js";

describe("review_signup_request helpers", () => {
  it("parses a valid review payload", () => {
    const parsed = parseInput({
      requestId: "  req_123  ",
      action: " APPROVED ",
      reviewNote: "  alumni docs verified  ",
    });

    assert.deepEqual(parsed, {
      requestId: "req_123",
      action: "approved",
      reviewNote: "alumni docs verified",
    });
  });

  it("rejects invalid actions", () => {
    assert.throws(
      () =>
        parseInput({
          requestId: "req_123",
          action: "delete",
        }),
      /approved or rejected/i
    );
  });

  it("generates a temporary password with mixed character classes", () => {
    const password = generateTemporaryPassword();

    assert.equal(password.length, 14);
    assert.match(password, /[A-Z]/);
    assert.match(password, /[a-z]/);
    assert.match(password, /[0-9]/);
    assert.match(password, /[^A-Za-z0-9]/);
  });

  it("escapes applicant names in approval emails", () => {
    const { html, text } = buildApprovalEmailContent({
      applicantName: "<Ada>",
      loginUrl: "https://example.com/login",
      recoveryUrl: "https://example.com/recover",
      temporaryPassword: "TempPass1!",
      appIconUrl: "https://example.com/icon.png",
    });

    assert.match(text, /Hello <Ada>/);
    assert.match(html, /Hi &lt;Ada&gt;/);
    assert.match(html, /Manual signup approved/);
    assert.match(html, /linear-gradient/);
    assert.match(html, /https:\/\/example\.com\/icon\.png/);
    assert.match(html, /https:\/\/example\.com\/login/);
    assert.match(html, /https:\/\/example\.com\/recover/);
  });

  it("caches expensive helper factories", () => {
    let created = 0;
    const getCached = createCachedFactory(() => {
      created += 1;
      return { value: created };
    });

    assert.deepEqual(getCached(), { value: 1 });
    assert.deepEqual(getCached(), { value: 1 });
    assert.equal(created, 1);
  });

  it("creates a messaging email target for approved users", async () => {
    let receivedPayload;
    const users = {
      createTarget: async (payload) => {
        receivedPayload = payload;
        return { $id: "target_123" };
      },
    };

    const targetId = await createOrGetEmailTarget({
      users,
      userId: "user_123",
      applicantEmail: "Ada@Example.com",
      applicantName: "Ada Lovelace",
    });

    assert.equal(targetId, "target_123");
    assert.deepEqual(receivedPayload, {
      userId: "user_123",
      targetId: receivedPayload.targetId,
      providerType: "email",
      identifier: "ada@example.com",
      name: "Ada Lovelace",
    });
    assert.match(receivedPayload.targetId, /^[A-Za-z0-9._-]+$/);
  });

  it("reuses an existing email target after a conflict", async () => {
    let listTargetsPayload;
    const users = {
      createTarget: async () => {
        const error = new Error("Target already exists");
        error.code = 409;
        throw error;
      },
      listTargets: async (payload) => {
        listTargetsPayload = payload;
        return {
          targets: [{ $id: "target_existing" }],
        };
      },
    };

    const targetId = await createOrGetEmailTarget({
      users,
      userId: "user_123",
      applicantEmail: "Ada@Example.com",
      applicantName: "Ada Lovelace",
    });

    assert.equal(targetId, "target_existing");
    assert.equal(listTargetsPayload.userId, "user_123");
    assert.equal(listTargetsPayload.total, false);
    assert.equal(Array.isArray(listTargetsPayload.queries), true);
    assert.equal(listTargetsPayload.queries.length, 3);
  });

  it("sanitizes infrastructure errors while preserving explicit HttpErrors", () => {
    assert.equal(
      getSafeFunctionErrorMessage(
        {
          name: "HttpError",
          status: 409,
          message: "This request has already been reviewed.",
        },
        "Failed to review signup request."
      ),
      "This request has already been reviewed."
    );

    assert.equal(
      getSafeFunctionErrorMessage(
        {
          code: 500,
          message: "Appwrite database 69443cdc0025709cffb9 is not reachable",
        },
        "Failed to review signup request."
      ),
      "Failed to review signup request."
    );
  });
});
