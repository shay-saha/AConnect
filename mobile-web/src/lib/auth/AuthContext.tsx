"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  ADMIN_TEAM_ID,
  account,
  COMPLETE_SIGNUP_FUNCTION_ID,
  databases,
  functions,
  ID,
  MISSING_REQUIRED_PUBLIC_ENV_KEYS,
  Query,
  teams,
} from "@/lib/appwrite";
import {
  COMMUNITIES_COLLECTION_ID,
  DATABASE_ID,
  MEMBERSHIPS_COLLECTION_ID,
  PROFILES_COLLECTION_ID,
} from "@/lib/collections";
import {
  isStrongPassword,
  PASSWORD_REQUIREMENTS_MESSAGE,
} from "@/app/(auth)/signupValidation";
import type {
  AuthContextValue,
  AuthUser,
  Membership,
  Profile,
} from "@/lib/auth/authTypes";

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const ADMIN_ACCESS_BLOCKED_MESSAGE =
  "Admin accounts are not allowed in mobile web. Please use the desktop admin portal.";

const isNotFoundError = (error: unknown): boolean => {
  const err = error as { code?: number; message?: string };
  if (err?.code === 404) return true;
  return String(err?.message || "")
    .toLowerCase()
    .includes("not found");
};

const isSessionMissingError = (error: unknown): boolean => {
  const err = error as { code?: number; message?: string };
  if (err?.code === 401 || err?.code === 403) return true;
  return String(err?.message || "")
    .toLowerCase()
    .includes("missing scopes");
};

const isSessionAlreadyActiveError = (error: unknown): boolean => {
  const message = String((error as { message?: string })?.message || "").toLowerCase();
  return message.includes("session") && message.includes("active");
};

const isPermissionError = (error: unknown): boolean => {
  const err = error as { code?: number; message?: string };
  if (err?.code === 401 || err?.code === 403) return true;
  return String(err?.message || "")
    .toLowerCase()
    .includes("not authorized");
};

const getMissingPublicEnvMessage = (): string => {
  if (MISSING_REQUIRED_PUBLIC_ENV_KEYS.length === 0) return "";
  return `App configuration missing: ${MISSING_REQUIRED_PUBLIC_ENV_KEYS.join(
    ", "
  )}.`;
};

type FinalizeSignupResponse = {
  ok?: boolean;
  error?: string;
};

const safeJsonParse = (raw: unknown): FinalizeSignupResponse | null => {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as FinalizeSignupResponse;
  } catch {
    return null;
  }
};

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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = useCallback(async (userId: string): Promise<Profile | null> => {
    try {
      const doc = await databases.getDocument(
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        userId
      );
      const next = doc as unknown as Profile;
      setProfile(next);
      return next;
    } catch (error) {
      if (!isNotFoundError(error)) {
        console.warn("[auth] fetchProfile failed:", error);
      }
      setProfile(null);
      return null;
    }
  }, []);

  const fetchMembership = useCallback(async (userId: string): Promise<Membership | null> => {
    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        MEMBERSHIPS_COLLECTION_ID,
        [Query.equal("userId", userId), Query.limit(1)]
      );
      const first = (response.documents?.[0] || null) as unknown as
        | Membership
        | null;
      setMembership(first);
      return first;
    } catch (error) {
      console.warn("[auth] fetchMembership failed:", error);
      setMembership(null);
      return null;
    }
  }, []);

  const ensureProfile = useCallback(
    async (currentUser: AuthUser, fallbackDisplayName: string): Promise<Profile> => {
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
        }
      );
      const profileDoc = created as unknown as Profile;
      setProfile(profileDoc);
      return profileDoc;
    },
    [fetchProfile]
  );

  const resetAuthState = useCallback(() => {
    setUser(null);
    setProfile(null);
    setMembership(null);
  }, []);

  const isAdminAccount = useCallback(async (userId: string): Promise<boolean> => {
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
  }, []);

  const enforceMemberOnlyAccess = useCallback(
    async (
      currentUser: AuthUser,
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

      resetAuthState();
      if (options.throwOnBlocked) {
        throw new Error(ADMIN_ACCESS_BLOCKED_MESSAGE);
      }
      return false;
    },
    [isAdminAccount, resetAuthState]
  );

  const checkSession = useCallback(async () => {
    const missingEnvMessage = getMissingPublicEnvMessage();
    if (missingEnvMessage) {
      console.warn(`[auth] ${missingEnvMessage}`);
      resetAuthState();
      setLoading(false);
      return;
    }

    try {
      const currentUser = (await account.get()) as AuthUser;
      const allowed = await enforceMemberOnlyAccess(currentUser, {
        throwOnBlocked: false,
      });
      if (!allowed) return;

      setUser(currentUser);
      await Promise.all([
        ensureProfile(currentUser, currentUser.name || "User"),
        fetchMembership(currentUser.$id),
      ]);
    } catch (error) {
      if (!isSessionMissingError(error)) {
        console.warn("[auth] checkSession failed:", error);
      }
      resetAuthState();
    } finally {
      setLoading(false);
    }
  }, [enforceMemberOnlyAccess, ensureProfile, fetchMembership, resetAuthState]);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const login = useCallback(
    async (
      email: string,
      password: string,
      profileDisplayNameFallback?: string
    ) => {
      const missingEnvMessage = getMissingPublicEnvMessage();
      if (missingEnvMessage) {
        throw new Error(missingEnvMessage);
      }
      const trimmedEmail = email.trim();
      const normalizedEmail = trimmedEmail.toLowerCase();
      const normalizedPassword = password.trim();

      try {
        await account.createEmailPasswordSession(trimmedEmail, normalizedPassword);
      } catch (error) {
        if (!isSessionAlreadyActiveError(error)) {
          throw error;
        }

        // If a session is already active, refresh with that session first.
        // This prevents hard-failing login on Appwrite's active-session guard.
        let existingUser: AuthUser | null = null;
        try {
          existingUser = (await account.get()) as AuthUser;
        } catch {
          existingUser = null;
        }

        if (existingUser) {
          const existingAllowed = await enforceMemberOnlyAccess(existingUser, {
            throwOnBlocked: false,
          });
          if (existingAllowed) {
            const existingEmail = String(existingUser.email || "")
              .trim()
              .toLowerCase();

            // No email field in payload (rare) or same account:
            // keep existing session and continue.
            if (!existingEmail || existingEmail === normalizedEmail) {
              setUser(existingUser);
              await Promise.all([
                ensureProfile(existingUser, existingUser.name || "User"),
                fetchMembership(existingUser.$id),
              ]);
              return;
            }
          }
        }

        // Existing session belongs a different account (or blocked role).
        // Replace it with provided credentials.
        try {
          await account.deleteSession("current");
        } catch (deleteError) {
          if (!isSessionMissingError(deleteError)) {
            throw deleteError;
          }
        }
        await account.createEmailPasswordSession(trimmedEmail, normalizedPassword);
      }

      const currentUser = (await account.get()) as AuthUser;
      await enforceMemberOnlyAccess(currentUser, { throwOnBlocked: true });
      setUser(currentUser);
      await Promise.all([
        ensureProfile(
          currentUser,
          currentUser.name || profileDisplayNameFallback || "User"
        ),
        fetchMembership(currentUser.$id),
      ]);
    },
    [enforceMemberOnlyAccess, ensureProfile, fetchMembership]
  );

  const runSignupFunction = useCallback(async (input: Record<string, unknown>) => {
    const missingEnvMessage = getMissingPublicEnvMessage();
    if (missingEnvMessage) {
      throw new Error(missingEnvMessage);
    }

    if (!COMPLETE_SIGNUP_FUNCTION_ID) {
      throw new Error("Missing NEXT_PUBLIC_COMPLETE_SIGNUP_FUNCTION_ID");
    }

    let execution: { responseBody?: string; stderr?: string } | null = null;
    try {
      execution = (await functions.createExecution(
        COMPLETE_SIGNUP_FUNCTION_ID,
        JSON.stringify(input),
        false
      )) as { responseBody?: string; stderr?: string };
    } catch (error) {
      const message = String((error as { message?: string })?.message || error || "");
      if (message.toLowerCase().includes("function with the requested id could not be found")) {
        const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT || "(missing)";
        const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID || "(missing)";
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
  }, []);

  const signup = useCallback(
    async (email: string, password: string, _displayName: string) => {
      const missingEnvMessage = getMissingPublicEnvMessage();
      if (missingEnvMessage) {
        throw new Error(missingEnvMessage);
      }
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
    },
    [runSignupFunction]
  );

  const verifySignupOtp = useCallback(
    async (input: {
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
        resetAuthState();
        throw error;
      }
    },
    [login, resetAuthState, runSignupFunction]
  );

  const logout = useCallback(async () => {
    try {
      await account.deleteSession("current");
    } catch (error) {
      if (!isSessionMissingError(error)) {
        throw error;
      }
    } finally {
      resetAuthState();
    }
  }, [resetAuthState]);

  const refreshMembership = useCallback(async () => {
    if (!user) return;
    await fetchMembership(user.$id);
  }, [fetchMembership, user]);

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    await fetchProfile(user.$id);
  }, [fetchProfile, user]);

  const value = useMemo<AuthContextValue>(
    () => ({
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
    }),
    [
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
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return context;
};
