import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import JoinCommunityPage from "@/app/(member)/join/page";

jest.mock("next/navigation", () => ({
  useRouter: jest.fn(),
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/lib/appwrite", () => ({
  databases: {
    listDocuments: jest.fn(),
    createDocument: jest.fn(),
  },
  Query: {
    equal: jest.fn((field: string, value: string) => ({ field, value })),
    limit: jest.fn((value: number) => ({ limit: value })),
  },
  ID: {
    unique: jest.fn(() => "new-membership-id"),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  COMMUNITIES_COLLECTION_ID: "communities",
  MEMBERSHIPS_COLLECTION_ID: "memberships",
}));

const { useRouter } = jest.requireMock("next/navigation") as {
  useRouter: jest.Mock;
};
const { useAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};
const { databases } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    listDocuments: jest.Mock;
    createDocument: jest.Mock;
  };
};

describe("JoinCommunityPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useRouter.mockReturnValue({ push: jest.fn() });
  });

  it("shows redirecting state when user is missing", () => {
    useAuth.mockReturnValue({
      user: null,
      membership: null,
      refreshMembership: jest.fn(),
      logout: jest.fn(),
    });

    render(<JoinCommunityPage />);

    expect(screen.getByText("Redirecting to login...")).toBeInTheDocument();
  });

  it("validates invite code presence", () => {
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      membership: null,
      refreshMembership: jest.fn(),
      logout: jest.fn(),
    });

    render(<JoinCommunityPage />);
    fireEvent.click(screen.getByRole("button", { name: "Join" }));

    expect(screen.getByText("Please enter an invite code")).toBeInTheDocument();
  });

  it("shows connected state when membership exists", () => {
    const push = jest.fn();
    const logout = jest.fn();
    useRouter.mockReturnValue({ push });
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      membership: { communityId: "community-1" },
      refreshMembership: jest.fn(),
      logout,
    });

    render(<JoinCommunityPage />);

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(push).toHaveBeenCalledWith("/");

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("shows invalid invite code error", async () => {
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      membership: null,
      refreshMembership: jest.fn(),
      logout: jest.fn(),
    });

    databases.listDocuments.mockResolvedValueOnce({ documents: [] });

    render(<JoinCommunityPage />);

    fireEvent.change(screen.getByLabelText("Invite Code"), {
      target: { value: "abc123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));

    await waitFor(() => {
      expect(screen.getByText(/Invalid invite code/i)).toBeInTheDocument();
    });
  });

  it("creates membership when invite code is valid", async () => {
    const refreshMembership = jest.fn().mockResolvedValue(undefined);
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      membership: null,
      refreshMembership,
      logout: jest.fn(),
    });

    databases.listDocuments
      .mockResolvedValueOnce({
        documents: [{ $id: "community-1" }],
      })
      .mockResolvedValueOnce({
        documents: [],
      });
    databases.createDocument.mockResolvedValue({});

    render(<JoinCommunityPage />);

    fireEvent.change(screen.getByLabelText("Invite Code"), {
      target: { value: "abc123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));

    await waitFor(() => {
      expect(databases.createDocument).toHaveBeenCalledWith(
        "db",
        "memberships",
        "new-membership-id",
        {
          userId: "u1",
          communityId: "community-1",
          role: "member",
        }
      );
    });
    expect(refreshMembership).toHaveBeenCalledTimes(1);
  });

  it("shows already-member error when membership exists", async () => {
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      membership: null,
      refreshMembership: jest.fn(),
      logout: jest.fn(),
    });

    databases.listDocuments
      .mockResolvedValueOnce({
        documents: [{ $id: "community-1" }],
      })
      .mockResolvedValueOnce({
        documents: [{ $id: "existing-membership" }],
      });

    render(<JoinCommunityPage />);

    fireEvent.change(screen.getByLabelText("Invite Code"), {
      target: { value: "abc123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));

    await waitFor(() => {
      expect(screen.getByText("You are already a member of this community.")).toBeInTheDocument();
    });
  });

  it("shows fallback error when join request fails", async () => {
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      membership: null,
      refreshMembership: jest.fn(),
      logout: jest.fn(),
    });

    databases.listDocuments.mockRejectedValueOnce(new Error("network down"));

    render(<JoinCommunityPage />);

    fireEvent.change(screen.getByLabelText("Invite Code"), {
      target: { value: "abc123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));

    await waitFor(() => {
      expect(screen.getByText("network down")).toBeInTheDocument();
    });
  });
});
