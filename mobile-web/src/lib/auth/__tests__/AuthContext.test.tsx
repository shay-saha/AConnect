import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AuthProvider, useAuth } from "@/lib/auth/AuthContext";
import { PASSWORD_REQUIREMENTS_MESSAGE } from "@/app/(auth)/signupValidation";

jest.mock("@/lib/appwrite", () => ({
  ADMIN_TEAM_ID: "admins-team",
  COMPLETE_SIGNUP_FUNCTION_ID: "complete_signup",
  account: {
    get: jest.fn(),
    createEmailPasswordSession: jest.fn(),
    createEmailToken: jest.fn(),
    create: jest.fn(),
    deleteSession: jest.fn(),
  },
  functions: {
    createExecution: jest.fn(),
  },
  teams: {
    listMemberships: jest.fn(),
  },
  databases: {
    getDocument: jest.fn(),
    listDocuments: jest.fn(),
    createDocument: jest.fn(),
  },
  ID: {
    unique: jest.fn(() => "generated-id"),
  },
  Query: {
    equal: jest.fn((field: string, value: string) => ({ field, value })),
    limit: jest.fn((value: number) => ({ limit: value })),
  },
  MISSING_REQUIRED_PUBLIC_ENV_KEYS: [],
  DATABASE_ID: "database",
  COMMUNITIES_COLLECTION_ID: "communities",
  PROFILES_COLLECTION_ID: "profiles",
  MEMBERSHIPS_COLLECTION_ID: "memberships",
  POSTS_COLLECTION_ID: "posts",
  MESSAGES_COLLECTION_ID: "messages",
  SHUFFLE_GROUPS_COLLECTION_ID: "shuffle_groups",
  FRIENDSHIPS_COLLECTION_ID: "friendships",
  ONBOARDING_FLOWS_COLLECTION_ID: "onboarding_flows",
  REPORTS_COLLECTION_ID: "reports",
  FEED_BUCKET_ID: "feed_bucket",
  CHAT_BUCKET_ID: "chat_bucket",
  THUMBNAILS_BUCKET_ID: "thumb_bucket",
}));

const {
  account: mockAccount,
  databases: mockDatabases,
  functions: mockFunctions,
  teams: mockTeams,
} = jest.requireMock("@/lib/appwrite");

let lastSignupChallenge:
  | { userId: string; email: string; expire: string; phrase: string }
  | null = null;
let lastActionError = "";

function Probe() {
  const { loading, user, membership, login, logout, signup, verifySignupOtp } = useAuth();
  return (
    <div>
      <p data-testid="loading">{loading ? "true" : "false"}</p>
      <p data-testid="user">{user?.$id || ""}</p>
      <p data-testid="membership">{membership?.$id || ""}</p>
      <button
        onClick={() => {
          void login(" user@uni.edu ", " password123 ").catch(() => undefined);
        }}
      >
        login
      </button>
      <button
        onClick={() => {
          void signup(" user@uni.edu ", " Password!123 ", "New User")
            .then((challenge) => {
              lastSignupChallenge = challenge;
              lastActionError = "";
            })
            .catch((error) => {
              lastActionError = (error as Error).message;
            });
        }}
      >
        signup
      </button>
      <button
        onClick={() => {
          void signup("user@uni.edu", "password123", "Test User")
            .then(() => {
              lastActionError = "";
            })
            .catch((error) => {
              lastActionError = (error as Error).message;
            });
        }}
      >
        signup-weak
      </button>
      <button
        onClick={() => {
          if (!lastSignupChallenge) return;
          void verifySignupOtp({
            userId: lastSignupChallenge.userId,
            email: lastSignupChallenge.email,
            otp: "123456",
            password: " Password!123 ",
            displayName: "New User",
          })
            .then(() => {
              lastActionError = "";
            })
            .catch((error) => {
              lastActionError = (error as Error).message;
            });
        }}
      >
        verify
      </button>
      <button onClick={() => void logout()}>logout</button>
    </div>
  );
}

describe("AuthContext", () => {
  const setListDocumentsByCollection = (
    options: { membershipDocs?: unknown[]; communityDocs?: unknown[] } = {}
  ) => {
    const membershipDocs = options.membershipDocs ?? [];
    const communityDocs = options.communityDocs ?? [];
    mockDatabases.listDocuments.mockImplementation(
      async (_databaseId: string, collectionId: string) => {
        if (collectionId === "communities") {
          return { documents: communityDocs };
        }
        if (collectionId === "memberships") {
          return { documents: membershipDocs };
        }
        return { documents: [] };
      }
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    lastSignupChallenge = null;
    lastActionError = "";
    mockTeams.listMemberships.mockResolvedValue({ memberships: [] });
    setListDocumentsByCollection();
  });

  it("loads existing session, profile and membership on mount", async () => {
    mockAccount.get.mockResolvedValueOnce({ $id: "user-1", name: "User One" });
    mockDatabases.getDocument.mockResolvedValueOnce({
      $id: "user-1",
      displayName: "User One",
    });
    setListDocumentsByCollection({
      membershipDocs: [
        {
          $id: "membership-1",
          userId: "user-1",
          communityId: "community-1",
          role: "member",
        },
      ],
    });

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    expect(screen.getByTestId("user")).toHaveTextContent("user-1");
    expect(screen.getByTestId("membership")).toHaveTextContent("membership-1");
  });

  it("self-heals missing profile on login by creating one", async () => {
    mockAccount.get.mockRejectedValueOnce({
      code: 401,
      message: "missing scopes",
    });
    mockAccount.createEmailPasswordSession.mockResolvedValueOnce({});
    mockAccount.get.mockResolvedValueOnce({ $id: "user-2", name: "New User" });
    mockDatabases.getDocument.mockRejectedValueOnce({
      code: 404,
      message: "not found",
    });
    mockDatabases.createDocument.mockResolvedValueOnce({
      $id: "user-2",
      displayName: "New User",
    });
    setListDocumentsByCollection();

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    fireEvent.click(screen.getByText("login"));

    await waitFor(() => {
      expect(mockDatabases.createDocument).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("user")).toHaveTextContent("user-2");
    });
    expect(mockAccount.createEmailPasswordSession).toHaveBeenCalledWith(
      "user@uni.edu",
      "password123"
    );
    expect(mockDatabases.createDocument).toHaveBeenCalledWith(
      "database",
      "profiles",
      "user-2",
      {
        displayName: "New User",
        bio: "New member",
        avatarUrl: null,
        status: "online",
      }
    );
  });

  it("clears auth state on logout", async () => {
    mockAccount.get.mockResolvedValueOnce({ $id: "user-3", name: "User Three" });
    mockDatabases.getDocument.mockResolvedValueOnce({
      $id: "user-3",
      displayName: "User Three",
    });
    setListDocumentsByCollection({
      membershipDocs: [
        {
          $id: "membership-3",
          userId: "user-3",
          communityId: "community-3",
          role: "member",
        },
      ],
    });
    mockAccount.deleteSession.mockResolvedValueOnce({});

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("user")).toHaveTextContent("user-3");
    });

    fireEvent.click(screen.getByText("logout"));

    await waitFor(() => {
      expect(screen.getByTestId("user")).toHaveTextContent("");
      expect(screen.getByTestId("membership")).toHaveTextContent("");
    });
  });

  it("handles active-session login error by using current session", async () => {
    mockAccount.get
      .mockRejectedValueOnce({ code: 401, message: "missing scopes" })
      .mockResolvedValueOnce({ $id: "user-active", name: "Active User" });
    mockAccount.createEmailPasswordSession.mockRejectedValueOnce(
      new Error("appwrite creation of a session is prohibited when a session is active")
    );
    mockDatabases.getDocument.mockResolvedValueOnce({
      $id: "user-active",
      displayName: "Active User",
    });
    setListDocumentsByCollection();

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    fireEvent.click(screen.getByText("login"));

    await waitFor(() => {
      expect(screen.getByTestId("user")).toHaveTextContent("user-active");
    });
    expect(mockAccount.deleteSession).not.toHaveBeenCalled();
  });

  it("replaces invalid active session and retries login", async () => {
    mockAccount.get
      .mockRejectedValueOnce({ code: 401, message: "missing scopes" })
      .mockRejectedValueOnce({ code: 401, message: "missing scopes" })
      .mockResolvedValueOnce({ $id: "user-retry", name: "Retry User" });

    mockAccount.createEmailPasswordSession
      .mockRejectedValueOnce(
        new Error("appwrite creation of a session is prohibited when a session is active")
      )
      .mockResolvedValueOnce({});
    mockAccount.deleteSession.mockResolvedValueOnce({});

    mockDatabases.getDocument.mockResolvedValueOnce({
      $id: "user-retry",
      displayName: "Retry User",
    });
    setListDocumentsByCollection();

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    fireEvent.click(screen.getByText("login"));

    await waitFor(() => {
      expect(screen.getByTestId("user")).toHaveTextContent("user-retry");
    });

    expect(mockAccount.deleteSession).toHaveBeenCalledWith("current");
    expect(mockAccount.createEmailPasswordSession).toHaveBeenCalledTimes(2);
  });

  it("blocks admin accounts from logging in", async () => {
    mockAccount.get.mockRejectedValueOnce({
      code: 401,
      message: "missing scopes",
    });
    mockAccount.createEmailPasswordSession.mockResolvedValueOnce({});
    mockAccount.get.mockResolvedValueOnce({ $id: "admin-1", name: "Admin User" });
    mockTeams.listMemberships.mockResolvedValueOnce({
      memberships: [{ userId: "admin-1" }],
    });
    mockAccount.deleteSession.mockResolvedValueOnce({});

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    fireEvent.click(screen.getByText("login"));

    await waitFor(() => {
      expect(mockAccount.deleteSession).toHaveBeenCalledWith("current");
    });

    await waitFor(() => {
      expect(screen.getByTestId("user")).toHaveTextContent("");
    });
  });

  it("requires OTP verification before signup completes", async () => {
    mockAccount.get
      .mockRejectedValueOnce({ code: 401, message: "missing scopes" })
      .mockResolvedValueOnce({ $id: "otp-user-1", name: "New User", email: "user@uni.edu" });
    mockFunctions.createExecution
      .mockResolvedValueOnce({
        responseBody: JSON.stringify({ ok: true }),
      })
      .mockResolvedValueOnce({
        responseBody: JSON.stringify({ ok: true }),
      });
    mockAccount.createEmailToken.mockResolvedValueOnce({
      userId: "otp-user-1",
      expire: "2026-03-08T12:00:00.000Z",
      phrase: "quiet river",
    });
    mockAccount.createEmailPasswordSession.mockResolvedValueOnce({});
    mockDatabases.getDocument.mockRejectedValueOnce({
      code: 404,
      message: "not found",
    });
    mockDatabases.createDocument.mockResolvedValueOnce({
      $id: "otp-user-1",
      displayName: "New User",
    });
    setListDocumentsByCollection();

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    fireEvent.click(screen.getByText("signup"));

    await waitFor(() => {
      expect(lastSignupChallenge?.userId).toBe("otp-user-1");
    });
    expect(mockFunctions.createExecution).toHaveBeenNthCalledWith(
      1,
      "complete_signup",
      JSON.stringify({
        action: "precheck",
        email: "user@uni.edu",
      }),
      false
    );
    expect(mockAccount.createEmailToken).toHaveBeenCalledWith(
      "generated-id",
      "user@uni.edu",
      true
    );
    expect(screen.getByTestId("user")).toHaveTextContent("");

    fireEvent.click(screen.getByText("verify"));

    await waitFor(() => {
      expect(screen.getByTestId("user")).toHaveTextContent("otp-user-1");
    });
    expect(mockFunctions.createExecution).toHaveBeenNthCalledWith(
      2,
      "complete_signup",
      JSON.stringify({
        userId: "otp-user-1",
        email: "user@uni.edu",
        otp: "123456",
        password: "Password!123",
        displayName: "New User",
      }),
      false
    );
    expect(mockAccount.createEmailPasswordSession).toHaveBeenCalledWith(
      "user@uni.edu",
      "Password!123"
    );
  });

  it("warns about duplicate completed email before sending OTP", async () => {
    mockAccount.get.mockRejectedValueOnce({
      code: 401,
      message: "missing scopes",
    });
    mockFunctions.createExecution.mockResolvedValueOnce({
      responseBody: JSON.stringify({
        ok: false,
        error: "An account for this email already exists. Please sign in instead.",
      }),
    });

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    fireEvent.click(screen.getByText("signup"));

    await waitFor(() => {
      expect(lastActionError).toBe(
        "An account for this email already exists. Please sign in instead."
      );
    });
    expect(mockAccount.createEmailToken).not.toHaveBeenCalled();
  });

  it("shows a friendly message for an invalid or expired OTP code", async () => {
    mockAccount.get.mockRejectedValueOnce({
      code: 401,
      message: "missing scopes",
    });
    mockFunctions.createExecution
      .mockResolvedValueOnce({
        responseBody: JSON.stringify({ ok: true }),
      })
      .mockResolvedValueOnce({
        responseBody: JSON.stringify({
          ok: false,
          error: "Invalid token passed in the request.",
        }),
      });
    mockAccount.createEmailToken.mockResolvedValueOnce({
      userId: "otp-user-2",
      expire: "2026-03-08T12:00:00.000Z",
      phrase: "quiet river",
    });
    mockAccount.deleteSession.mockRejectedValue({ code: 401, message: "missing scopes" });

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    fireEvent.click(screen.getByText("signup"));

    await waitFor(() => {
      expect(lastSignupChallenge?.userId).toBe("otp-user-2");
    });

    fireEvent.click(screen.getByText("verify"));

    await waitFor(() => {
      expect(lastActionError).toBe(
        "The verification code is incorrect or expired. Please try again."
      );
    });
    expect(mockAccount.createEmailPasswordSession).not.toHaveBeenCalled();
  });

  it("rejects weak passwords before sending OTP", async () => {
    mockAccount.get.mockRejectedValueOnce({
      code: 401,
      message: "missing scopes",
    });

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    fireEvent.click(screen.getByText("signup-weak"));

    await waitFor(() => {
      expect(lastActionError).toBe(PASSWORD_REQUIREMENTS_MESSAGE);
    });
    expect(mockFunctions.createExecution).not.toHaveBeenCalled();
    expect(mockAccount.createEmailToken).not.toHaveBeenCalled();
    expect(mockAccount.createEmailPasswordSession).not.toHaveBeenCalled();
  });
});
