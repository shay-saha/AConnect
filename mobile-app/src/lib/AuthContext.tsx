import React, { createContext, useContext, useState, useEffect, ReactNode } from "react";
import {
  ADMIN_TEAM_ID,
  account,
  COMPLETE_SIGNUP_FUNCTION_ID,
  databases,
  functions,
  teams,
  COMMUNITIES_COLLECTION_ID,
  DATABASE_ID,
  PROFILES_COLLECTION_ID,
  MEMBERSHIPS_COLLECTION_ID,
} from "./appwrite";
import { ID, Query, Models } from "react-native-appwrite";
import { clearVault } from "../../lib/db";
import {
  isStrongPassword,
  PASSWORD_REQUIREMENTS_MESSAGE,
} from "../screens/utils/signupValidation";

interface User extends Models.User<Models.Preferences> {}

interface Profile {
  $id: string;
  displayName: string;
  bio?: string;
  avatarUrl?: string;
  status?: string;
  tags?: string[];
  memberType?: string | null;
  onboardingStatus?: "done" | "not_answered" | "needs_update";
  onboardingVersion?: number;
  onboardingAnswers?: string;
  availableToWork?: boolean
  topSkills?: string[]
}

interface Membership {
  $id: string;
  userId: string;
  communityId: string;
  role: string;
}

interface SignupOtpChallenge {
  userId: string;
  email: string;
  expire: string;
  phrase: string;
}

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  membership: Membership | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, displayName: string) => Promise<SignupOtpChallenge>;
  verifySignupOtp: (input: {
    userId: string;
    email: string;
    otp: string;
    password: string;
    displayName: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshMembership: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const ADMIN_ACCESS_BLOCKED_MESSAGE =
  "Admin accounts are not allowed in the mobile member app. Please use the admin portal.";

/**
 * Detect errors that mean the current session is already missing or expired.
 */
const isSessionMissingError = (error: unknown): boolean => {
  const err = error as { code?: number; message?: string };
  if (err?.code === 401 || err?.code === 403) return true;
  return String(err?.message || "")
    .toLowerCase()
    .includes("missing scopes");
};

/**
 * Detect Appwrite permission failures that should be treated as access-denied.
 */
const isPermissionError = (error: unknown): boolean => {
  const err = error as { code?: number; message?: string };
  if (err?.code === 401 || err?.code === 403) return true;
  return String(err?.message || "")
    .toLowerCase()
    .includes("not authorized");
};

/**
 * Detect lookup failures for resources that do not exist yet.
 */
const isNotFoundError = (error: unknown): boolean => {
  const err = error as { code?: number; message?: string };
  if (err?.code === 404) return true;
  return String(err?.message || "")
    .toLowerCase()
    .includes("not found");
};

type FinalizeSignupResponse = {
  ok?: boolean;
  error?: string;
};

/**
 * Parse a signup function response without throwing on invalid JSON.
 */
const safeJsonParse = (raw: unknown): FinalizeSignupResponse | null => {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as FinalizeSignupResponse;
  } catch {
    return null;
  }
};

/**
 * Convert backend signup errors into member-friendly messages.
 */
const normalizeSignupErrorMessage = (message: unknown): string => {
  const normalized = String(message || "").trim();
  const lowered = normalized.toLowerCase();

  if (
    lowered.includes("invalid token passed in the request") ||
    lowered.includes("token expired")
  ) {
    return "The verification code is incorrect or expired. Please try again.";
  }

  return normalized || "Failed to complete signup.";
};

/**
 * Provide the authenticated user, profile, membership, and auth actions.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkSession();
  }, []);

  /**
   * Clear all cached auth state and wipe the local vault.
   */
  const resetAuthState = async () => {
    setUser(null);
    setProfile(null);
    setMembership(null);
    await clearVault().catch(() => undefined);
  };

  /**
   * Check whether the current user belongs to an admin-only account.
   */
  const isAdminAccount = async (userId: string): Promise<boolean> => {
    try {
      const membershipsResponse = await teams.listMemberships(ADMIN_TEAM_ID, [
        Query.equal("userId", userId),
        Query.limit(1),
      ]);
      const memberships =
        (membershipsResponse as { memberships?: Array<{ userId?: string }> }).memberships || [];
      if (memberships.some((entry) => entry.userId === userId)) {
        return true;
      }
    } catch (error) {
      if (!isPermissionError(error) && !isSessionMissingError(error)) {
        console.warn("[auth] team admin check failed:", error);
      }
    }

    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        COMMUNITIES_COLLECTION_ID,
        [Query.equal("adminUserId", userId), Query.limit(1)]
      );
      return (response.documents?.length || 0) > 0;
    } catch (error) {
      if (!isPermissionError(error)) {
        console.warn("[auth] community admin fallback check failed:", error);
      }
      return false;
    }
  };

  /**
   * Block admin accounts from using the member app and clear their session.
   */
  const enforceMemberOnlyAccess = async (
    currentUser: User,
    options: { throwOnBlocked: boolean }
  ): Promise<boolean> => {
    const adminAccount = await isAdminAccount(currentUser.$id);
    if (!adminAccount) return true;

    try {
      await account.deleteSession("current");
    } catch (error) {
      if (!isSessionMissingError(error)) {
        console.warn("[auth] failed to clear blocked admin session:", error);
      }
    }

    await resetAuthState();
    if (options.throwOnBlocked) {
      throw new Error(ADMIN_ACCESS_BLOCKED_MESSAGE);
    }
    return false;
  };

  /**
   * Restore the active session and hydrate the profile and membership state.
   */
  const checkSession = async () => {
    try {
      const currentUser = await account.get();
      const allowed = await enforceMemberOnlyAccess(currentUser, {
        throwOnBlocked: false,
      });
      if (!allowed) return;

      setUser(currentUser);
      await fetchProfile(currentUser.$id);
      await fetchMembership(currentUser.$id);
    } catch (error) {
      await resetAuthState();
    } finally {
      setLoading(false);
    }
  };

  /**
   * Load the member profile for the given user id.
   */
  const fetchProfile = async (userId: string): Promise<Profile | null> => {
    try {
      const profileDoc = await databases.getDocument(
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        userId
      );
      const next = profileDoc as unknown as Profile;
      setProfile(next);
      return next;
    } catch (error) {
      if (!isNotFoundError(error)) {
        console.warn("[auth] fetchProfile failed:", error);
      }
      setProfile(null);
      return null;
    }
  };

  /**
   * Load the member's current community membership, if one exists.
   */
  const fetchMembership = async (userId: string) => {
    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        MEMBERSHIPS_COLLECTION_ID,
        [Query.equal("userId", userId)]
      );
      if (response.documents.length > 0) {
        setMembership(response.documents[0] as unknown as Membership);
      } else {
        setMembership(null);
      }
    } catch (error) {
      console.log("No membership found");
      setMembership(null);
    }
  };

  /**
   * Ensure every authenticated member has a profile document.
   */
  const ensureProfile = async (currentUser: User, fallbackDisplayName: string): Promise<Profile> => {
    const existing = await fetchProfile(currentUser.$id);
    if (existing) return existing;

    const created = await databases.createDocument(
      DATABASE_ID,
      PROFILES_COLLECTION_ID,
      currentUser.$id,
      {
        displayName: fallbackDisplayName || "User",
        bio: "New member",
        avatarUrl: null,
        status: "online",
        availableToWork: false,
        topSkills: [],
      }
    );
    const next = created as unknown as Profile;
    setProfile(next);
    return next;
  };

  /**
   * Refresh the membership state for the signed-in user.
   */
  const refreshMembership = async () => {
    if (user) {
      await fetchMembership(user.$id);
    }
  };

  /**
   * Refresh the profile state for the signed-in user.
   */
  const refreshProfile = async () => {
    if (user) {
      await fetchProfile(user.$id);
    }
  };

  /**
   * Sign in a member account and hydrate its profile data.
   */
  const login = async (
    email: string,
    password: string,
    profileDisplayNameFallback?: string
  ) => {
    const normalizedEmail = email.trim();
    const normalizedPassword = password.trim();

    await account.createEmailPasswordSession(normalizedEmail, normalizedPassword);
    const currentUser = await account.get();
    await enforceMemberOnlyAccess(currentUser, { throwOnBlocked: true });
    setUser(currentUser);
    await ensureProfile(currentUser, currentUser.name || profileDisplayNameFallback || "User");
    await fetchMembership(currentUser.$id);
  };

  /**
   * Execute the backend signup function and validate its response payload.
   */
  const runSignupFunction = async (input: Record<string, unknown>) => {
    if (!COMPLETE_SIGNUP_FUNCTION_ID) {
      throw new Error("Missing EXPO_PUBLIC_COMPLETE_SIGNUP_FUNCTION_ID");
    }

    let execution: any;
    try {
      execution = await functions.createExecution({
        functionId: COMPLETE_SIGNUP_FUNCTION_ID,
        body: JSON.stringify(input),
        async: false,
      });
    } catch (error: any) {
      const message = String(error?.message || error || "");
      if (message.toLowerCase().includes("function with the requested id could not be found")) {
        const endpoint = process.env.EXPO_PUBLIC_APPWRITE_ENDPOINT || "(missing)";
        const projectId = process.env.EXPO_PUBLIC_APPWRITE_PROJECT_ID || "(missing)";
        throw new Error(
          `Complete signup function not found (or execute permission missing).\n` +
            `Endpoint: ${endpoint}\n` +
            `Project: ${projectId}\n` +
            `FunctionId: ${COMPLETE_SIGNUP_FUNCTION_ID}`
        );
      }
      throw new Error(normalizeSignupErrorMessage(message));
    }

    const parsed = safeJsonParse(execution?.responseBody);
    if (parsed?.ok === false) {
      throw new Error(normalizeSignupErrorMessage(parsed.error));
    }

    if (parsed?.ok !== true) {
      const stderr = String(execution?.stderr || "").trim();
      if (stderr) {
        throw new Error(normalizeSignupErrorMessage(stderr));
      }
      throw new Error(normalizeSignupErrorMessage(""));
    }

    return parsed;
  };

  /**
   * Start signup by validating inputs and requesting an email OTP challenge.
   */
  const signup = async (
    email: string,
    password: string,
    _displayName: string
  ): Promise<SignupOtpChallenge> => {
    const normalizedPassword = password.trim();
    if (!isStrongPassword(normalizedPassword)) {
      throw new Error(PASSWORD_REQUIREMENTS_MESSAGE);
    }

    const normalizedEmail = email.trim();
    await runSignupFunction({
      action: "precheck",
      email: normalizedEmail,
    });
    const token = await account.createEmailToken(ID.unique(), normalizedEmail, true);
    return {
      userId: token.userId,
      email: normalizedEmail,
      expire: token.expire,
      phrase: token.phrase || "",
    };
  };

  /**
   * Complete signup by verifying the OTP and logging the member in.
   */
  const verifySignupOtp = async (input: {
    userId: string;
    email: string;
    otp: string;
    password: string;
    displayName: string;
  }) => {
    const normalizedPassword = input.password.trim();
    const normalizedDisplayName = input.displayName.trim();
    if (!isStrongPassword(normalizedPassword)) {
      throw new Error(PASSWORD_REQUIREMENTS_MESSAGE);
    }

    try {
      await runSignupFunction({
        userId: input.userId,
        email: input.email,
        otp: input.otp.trim(),
        password: normalizedPassword,
        displayName: normalizedDisplayName,
      });
      await login(input.email.trim(), normalizedPassword, normalizedDisplayName);
    } catch (error) {
      try {
        await account.deleteSession("current");
      } catch (deleteError) {
        if (!isSessionMissingError(deleteError)) {
          console.warn("[auth] failed to clear signup session:", deleteError);
        }
      }
      await resetAuthState();
      throw error;
    }
  };

  /**
   * End the current session and clear local auth state.
   */
  const logout = async () => {
    try {
      await account.deleteSession("current");
    } catch (err: any) {
      if (
        isSessionMissingError(err)
      ) {
        console.warn("No active session; treating as logged out.");
      } else {
        throw err;
      }
    } finally {
      await resetAuthState();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        membership,
        loading,
        login,
        signup,
        verifySignupOtp,
        logout,
        refreshMembership,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

/**
 * Read the current auth context inside the provider tree.
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
