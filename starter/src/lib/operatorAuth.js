"use client";

import { account, teams } from "./appwrite.js";
import { Query } from "appwrite";

export const OPERATOR_TEAM_ID = (process.env.NEXT_PUBLIC_OPERATOR_TEAM_ID || "").trim();
export const NON_OPERATOR_BLOCK_MESSAGE =
  "This account is not in the operator team. Use the member or admin sign-in instead.";

export const isAuthError = (error) => {
  const code = Number(error?.code);
  return code === 401;
};

export const isPermissionError = (error) => {
  const code = Number(error?.code);
  const message = String(error?.message || "").toLowerCase();
  return (
    code === 403 ||
    message.includes("not authorized") ||
    message.includes("permission") ||
    message.includes("missing scopes")
  );
};

const resolveOperatorTeamId = (overrideTeamId) => String(overrideTeamId || OPERATOR_TEAM_ID).trim();

/**
 * Signs in a user with email and password, then verifies that the account
 * belongs to the operator team. If verification fails, it clears the session
 * and throws an error explaining why access was denied.
 */

export async function loginOperator(email, password, options = {}) {
  const accountApi = options.account || account;
  const verifyOperator = options.checkOperator || checkOperator;
  const clearOperatorSession = options.logoutOperator || logoutOperator;

  if (!email || !password) {
    throw new Error("Email and password are required.");
  }

  const session = await accountApi.createEmailPasswordSession(email, password);
  const access = await verifyOperator(options.checkOperatorOptions);

  if (access?.isAuthenticated && access?.isOperator) {
    return session;
  }

  try {
    await clearOperatorSession({ account: accountApi });
  } catch {
  }

  throw new Error(access?.error || NON_OPERATOR_BLOCK_MESSAGE);
}

export async function logoutOperator(options = {}) {
  const accountApi = options.account || account;
  return accountApi.deleteSession("current");
}

export async function checkOperator(options = {}) {
  const accountApi = options.account || account;
  const teamsApi = options.teams || teams;
  const operatorTeamId = resolveOperatorTeamId(options.operatorTeamId);

  if (!operatorTeamId) {
    return {
      isAuthenticated: false,
      isOperator: false,
      user: null,
      error: "Missing NEXT_PUBLIC_OPERATOR_TEAM_ID.",
    };
  }

  try {
    const user = await accountApi.get();
    try {
      const membershipsResponse = await teamsApi.listMemberships(operatorTeamId, [
        Query.equal("userId", user.$id),
        Query.limit(1),
      ]);
      const memberships = membershipsResponse?.memberships || [];
      const isOperator = memberships.some((membership) => membership.userId === user.$id);

      return {
        isAuthenticated: true,
        isOperator,
        user,
        error: isOperator ? "" : "This account does not belong to the operator team.",
      };
    } catch (error) {
      if (isPermissionError(error)) {
        return {
          isAuthenticated: true,
          isOperator: false,
          user,
          error: "Unable to verify operator access right now. Please contact support.",
        };
      }
      throw error;
    }
  } catch (error) {
    if (isAuthError(error)) {
      return { isAuthenticated: false, isOperator: false, user: null, error: "" };
    }

    return {
      isAuthenticated: false,
      isOperator: false,
      user: null,
      error: String(error?.message || "Failed to verify operator access."),
    };
  }
}
