"use client";

import { account, teams } from "./appwrite";
import { Query } from "appwrite";
/**


 * Prefer env-based team id, but fall back to the known admins team id from your Appwrite setup if the env var is missing in dev.
 */

const ENV_ADMIN_TEAM_ID = process.env.NEXT_PUBLIC_ADMIN_TEAM_ID;
const FALLBACK_ADMIN_TEAM_ID = "694453210038d44b8541";
const ADMIN_TEAM_ID = ENV_ADMIN_TEAM_ID || FALLBACK_ADMIN_TEAM_ID;

export async function getCurrentUser() {
  try {
    const user = await account.get();
    return user;
  } catch (err) {
    return null;
  }
}

/**
 * Checks the current Appwrite session and determines whether the logged-in user
 * belongs to the admin team. Returns authentication status, admin status, and
 * the user object, or a guest fallback when no valid session exists.
 * If the user is not logged in (guest), Appwrite throws a 401 or "missing scopes" error.
 * This is expected behavior for guests, so we suppress the error log.
 */

export async function checkAdmin() {
  try {
    console.log("[checkAdmin] ENV_ADMIN_TEAM_ID", ENV_ADMIN_TEAM_ID);
    console.log("[checkAdmin] ADMIN_TEAM_ID (effective)", ADMIN_TEAM_ID);
    const user = await account.get();
    console.log("[checkAdmin] user", user);

    if (!user) {
      return { isAuthenticated: false, isAdmin: false, user: null };
    }

    const membershipsResponse = await teams.listMemberships(ADMIN_TEAM_ID, [
      Query.equal("userId", user.$id),
      Query.limit(1),
    ]);
    const memberships = membershipsResponse?.memberships || [];
    console.log("[checkAdmin] memberships", memberships);

    const isAdmin = memberships.some((membership) => membership.userId === user.$id);
    console.log("[checkAdmin] isAdmin", isAdmin);

    return { isAuthenticated: true, isAdmin, user };
  } catch (err) {
    if (err && (err.code === 401 || (err.message && err.message.includes("missing scopes")))) {
      return { isAuthenticated: false, isAdmin: false, user: null };
    }
    console.error("[checkAdmin] error", err);
    return { isAuthenticated: false, isAdmin: false, user: null };
  }
}
