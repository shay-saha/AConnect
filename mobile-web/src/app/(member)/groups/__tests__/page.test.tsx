import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import GroupsPage from "@/app/(member)/groups/page";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

jest.mock("@/components/chat/ChatScreen", () => ({
  __esModule: true,
  default: ({ conversationId }: { conversationId: string }) => (
    <div data-testid="chat-screen">chat:{conversationId}</div>
  ),
}));

jest.mock("next/navigation", () => ({
  useRouter: jest.fn(),
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/lib/appwrite", () => ({
  databases: {
    listDocuments: jest.fn(),
    getDocument: jest.fn(),
    createDocument: jest.fn(),
  },
  ID: {
    unique: jest.fn(() => "friendship-new"),
  },
  Query: {
    equal: jest.fn((field: string, value: string | boolean) => ({ field, value })),
    contains: jest.fn((field: string, value: string) => ({ field, value })),
    orderDesc: jest.fn((field: string) => ({ orderDesc: field })),
    limit: jest.fn((value: number) => ({ limit: value })),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  FRIENDSHIPS_COLLECTION_ID: "friendships",
  PROFILES_COLLECTION_ID: "profiles",
  SHUFFLE_GROUPS_COLLECTION_ID: "shuffle_groups",
}));

const { useAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};
const { useRouter } = jest.requireMock("next/navigation") as {
  useRouter: jest.Mock;
};
const { databases } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    listDocuments: jest.Mock;
    getDocument: jest.Mock;
    createDocument: jest.Mock;
  };
};

describe("GroupsPage", () => {
  let pushSpy: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    pushSpy = jest.fn();
    useRouter.mockReturnValue({ push: pushSpy });

    useAuth.mockReturnValue({
      user: { $id: "u1" },
      membership: { communityId: "community-1" },
    });

    databases.listDocuments
      .mockResolvedValueOnce({
        documents: [
          {
            $id: "group-36",
            roundNumber: 36,
            members: ["u1", "u2"],
            active: true,
          },
        ],
      })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({
        documents: [
          { $id: "fr-1", userA: "u1", userB: "u2", status: "accepted" },
        ],
      })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] });

    databases.getDocument
      .mockResolvedValueOnce({ $id: "u1", displayName: "Pedro" })
      .mockResolvedValueOnce({ $id: "u2", displayName: "Alice" });
    databases.createDocument.mockResolvedValue({});
  });

  it("loads group data and opens member list view", async () => {
    render(<GroupsPage />);

    await waitFor(() => {
      expect(screen.getByText("Shuffle Group #36")).toBeInTheDocument();
    });

    expect(screen.getByTestId("chat-screen")).toHaveTextContent("chat:group-36");

    fireEvent.click(screen.getByRole("button", { name: /Members/i }));

    await waitFor(() => {
      expect(screen.getByText("Group Members")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Pedro/i }));
    expect(pushSpy).toHaveBeenCalledWith("/profile?userId=u1&from=groups");

    fireEvent.click(screen.getByRole("button", { name: /DM Alice/i }));
    expect(pushSpy).toHaveBeenCalledWith("/chat/dm_u1_u2");
  });

  it("shows Add Friend button for non-friends and sends pending request", async () => {
    databases.listDocuments.mockReset();
    databases.getDocument.mockReset();
    databases.listDocuments.mockResolvedValue({ documents: [] });
    databases.listDocuments
      .mockResolvedValueOnce({
        documents: [
          {
            $id: "group-36",
            roundNumber: 36,
            members: ["u1", "u2"],
            active: true,
          },
        ],
      })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] });
    databases.getDocument
      .mockResolvedValueOnce({ $id: "u1", displayName: "Pedro" })
      .mockResolvedValueOnce({ $id: "u2", displayName: "Alice" });

    render(<GroupsPage />);

    await waitFor(() => {
      expect(screen.getByText("Shuffle Group #36")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Members/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Add friend request for Alice/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Add friend request for Alice/i }));
    await waitFor(() => {
      expect(databases.createDocument).toHaveBeenCalledWith(
        "db",
        "friendships",
        expect.stringMatching(/^fr_/),
        expect.objectContaining({
          userA: "u1",
          userB: "u2",
          status: "pending",
        })
      );
    });
  });

  it("renders empty-state when user has no active or past groups", async () => {
    databases.listDocuments.mockReset();
    databases.getDocument.mockReset();
    databases.listDocuments
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] });

    render(<GroupsPage />);

    await waitFor(() => {
      expect(
        screen.getByText("No group available yet. Check again after the next shuffle.")
      ).toBeInTheDocument();
    });
  });
});
