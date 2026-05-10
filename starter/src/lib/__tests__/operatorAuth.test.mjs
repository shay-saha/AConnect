import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  NON_OPERATOR_BLOCK_MESSAGE,
  checkOperator,
  loginOperator,
} from "../operatorAuth.js";

describe("operatorAuth", () => {
  it("returns unauthenticated for 401 account errors", async () => {
    const result = await checkOperator({
      operatorTeamId: "operator",
      account: {
        async get() {
          const error = new Error("Unauthorized");
          error.code = 401;
          throw error;
        },
      },
      teams: {},
    });

    assert.deepEqual(result, {
      isAuthenticated: false,
      isOperator: false,
      user: null,
      error: "",
    });
  });

  it("returns operator access when the membership exists", async () => {
    const user = { $id: "user_123", email: "operator@example.com" };
    const result = await checkOperator({
      operatorTeamId: "operator",
      account: {
        async get() {
          return user;
        },
      },
      teams: {
        async listMemberships() {
          return {
            memberships: [{ userId: user.$id }],
          };
        },
      },
    });

    assert.equal(result.isAuthenticated, true);
    assert.equal(result.isOperator, true);
    assert.equal(result.user, user);
    assert.equal(result.error, "");
  });

  it("returns a safe message when operator membership cannot be verified", async () => {
    const user = { $id: "user_456" };
    const result = await checkOperator({
      operatorTeamId: "operator",
      account: {
        async get() {
          return user;
        },
      },
      teams: {
        async listMemberships() {
          const error = new Error("Missing scopes: teams.read");
          error.code = 403;
          throw error;
        },
      },
    });

    assert.equal(result.isAuthenticated, true);
    assert.equal(result.isOperator, false);
    assert.equal(
      result.error,
      "Unable to verify operator access right now. Please contact support."
    );
  });

  it("removes the new session when a non-operator signs in", async () => {
    let deletedSession = false;

    await assert.rejects(
      () =>
        loginOperator("member@example.com", "Secret123!", {
          account: {
            async createEmailPasswordSession() {
              return { $id: "session_123" };
            },
            async deleteSession() {
              deletedSession = true;
            },
          },
          checkOperator: async () => ({
            isAuthenticated: true,
            isOperator: false,
            error: NON_OPERATOR_BLOCK_MESSAGE,
          }),
        }),
      /operator team/i
    );

    assert.equal(deletedSession, true);
  });

  it("returns the session for operator accounts", async () => {
    const session = await loginOperator("operator@example.com", "Secret123!", {
      account: {
        async createEmailPasswordSession() {
          return { $id: "session_456" };
        },
      },
      checkOperator: async () => ({
        isAuthenticated: true,
        isOperator: true,
        error: "",
      }),
      logoutOperator: async () => {
        throw new Error("should not be called");
      },
    });

    assert.deepEqual(session, { $id: "session_456" });
  });
});
