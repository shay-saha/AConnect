import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import FriendsPage from "@/app/(member)/friends/page";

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

jest.mock("@/components/profile/ProfileHeader", () => ({
  __esModule: true,
  default: () => <div data-testid="profile-header" />,
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/lib/appwrite", () => ({
  databases: {
    listDocuments: jest.fn(),
    getDocument: jest.fn(),
    updateDocument: jest.fn(),
    deleteDocument: jest.fn(),
  },
  Query: {
    equal: jest.fn((field: string, value: string) => ({ field, value })),
    limit: jest.fn((value: number) => ({ limit: value })),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  FRIENDSHIPS_COLLECTION_ID: "friendships",
  PROFILES_COLLECTION_ID: "profiles",
}));

const { useAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};

const { databases } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    listDocuments: jest.Mock;
    getDocument: jest.Mock;
    updateDocument: jest.Mock;
    deleteDocument: jest.Mock;
  };
};

const seedLoadResponses = () => {
  databases.listDocuments
    .mockResolvedValueOnce({
      documents: [
        {
          $id: "fr-accepted",
          userA: "u1",
          userB: "u2",
          status: "accepted",
          $createdAt: "2026-02-10T10:00:00.000Z",
        },
      ],
    })
    .mockResolvedValueOnce({ documents: [] })
    .mockResolvedValueOnce({
      documents: [
        {
          $id: "fr-pending",
          userA: "u3",
          userB: "u1",
          status: "pending",
        },
      ],
    });

  databases.getDocument
    .mockResolvedValueOnce({ $id: "u2", displayName: "Alice" })
    .mockResolvedValueOnce({ $id: "u3", displayName: "Bob" });
};

describe("FriendsPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      membership: { communityId: "community-1" },
    });
    databases.updateDocument.mockResolvedValue({});
    databases.deleteDocument.mockResolvedValue({});
  });

  it("opens friend chat inside the friends tab", async () => {
    seedLoadResponses();

    render(<FriendsPage />);

    await waitFor(() => {
      expect(screen.getByText("1 friends")).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole("button", { name: /Alice/i })[0]);

    expect(screen.getByTestId("chat-screen")).toHaveTextContent("chat:dm_u1_u2");
    expect(screen.getByRole("button", { name: "← Back" })).toBeInTheDocument();
  });

  it("auto-heals friendships with missing last interaction timestamps", async () => {
    seedLoadResponses();

    render(<FriendsPage />);

    await waitFor(() => {
      expect(screen.getByText("1 friends")).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(databases.updateDocument).toHaveBeenCalledWith(
        "db",
        "friendships",
        "fr-accepted",
        expect.objectContaining({ lastInteractionAt: "1970-01-01T00:00:00.000Z" })
      );
    });
  });

  it("accepts incoming friend request", async () => {
    seedLoadResponses();
    // Reload after accepting
    databases.listDocuments
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({
        documents: [{ $id: "fr-pending", userA: "u3", userB: "u1", status: "pending" }],
      })
      .mockResolvedValueOnce({
        documents: [
          { $id: "fr-accepted", userA: "u1", userB: "u2", status: "accepted" },
        ],
      })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [] });
    databases.getDocument
      .mockResolvedValueOnce({ $id: "fr-pending", userA: "u3", userB: "u1", status: "pending" })
      .mockResolvedValueOnce({ $id: "u2", displayName: "Alice" });

    render(<FriendsPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Accept" }));

    await waitFor(() => {
      expect(databases.updateDocument).toHaveBeenCalledWith(
        "db",
        "friendships",
        "fr-pending",
        expect.objectContaining({ status: "accepted" })
      );
    });
  });
});
