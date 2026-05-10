import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanupPostArtifacts, parseCountUpdateExecution } from "../postCleanup.mjs";

describe("postCleanup", () => {
  it("parses execution response JSON", () => {
    const parsed = parseCountUpdateExecution({
      responseBody: JSON.stringify({ ok: true, deleted: { likes: 1 } }),
    });

    assert.deepEqual(parsed, { ok: true, deleted: { likes: 1 } });
  });

  it("calls count_update cleanup action", async () => {
    let capturedArgs = null;
    const functions = {
      createExecution: async (...args) => {
        capturedArgs = args;
        return {
          responseStatusCode: 200,
          responseBody: JSON.stringify({ ok: true, deleted: { likes: 2, comments: 3, externalShares: 1 } }),
        };
      },
    };

    const result = await cleanupPostArtifacts({
      functions,
      postId: "post_123",
      functionId: "func_abc",
    });

    assert.equal(capturedArgs[0], "func_abc");
    assert.equal(
      capturedArgs[1],
      JSON.stringify({ action: "cleanupPostArtifacts", postId: "post_123" })
    );
    assert.equal(capturedArgs[2], false);
    assert.equal(result.ok, true);
    assert.equal(result.deleted.comments, 3);
  });

  it("throws when function response reports failure", async () => {
    const functions = {
      createExecution: async () => ({
        responseStatusCode: 200,
        responseBody: JSON.stringify({ ok: false, error: "not allowed" }),
      }),
    };

    await assert.rejects(
      () => cleanupPostArtifacts({ functions, postId: "post_123", functionId: "func_abc" }),
      /not allowed/
    );
  });

  it("throws when postId is missing", async () => {
    const functions = { createExecution: async () => ({}) };

    await assert.rejects(
      () => cleanupPostArtifacts({ functions, postId: "   ", functionId: "func_abc" }),
      /Missing postId/
    );
  });
});
