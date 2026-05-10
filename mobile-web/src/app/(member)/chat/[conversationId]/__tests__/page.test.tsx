import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import ConversationPage from "@/app/(member)/chat/[conversationId]/page";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const mockUseParams = jest.fn(() => ({ conversationId: "conv-1" }));

jest.mock("next/navigation", () => ({
  useParams: () => mockUseParams(),
}));

jest.mock("@/components/chat/ChatScreen", () => ({
  __esModule: true,
  default: ({
    conversationId,
    friendshipId,
  }: {
    conversationId: string;
    friendshipId?: string | null;
  }) => (
    <div data-testid="chat-screen" data-friendship-id={friendshipId || ""}>
      chat:{conversationId}
    </div>
  ),
}));

jest.mock("@/components/profile/ProfileHeader", () => ({
  __esModule: true,
  default: () => <div data-testid="profile-header" />,
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  useAuth: jest.fn(() => ({
    user: { $id: "u1" },
    membership: { communityId: "community-1" },
  })),
}));

jest.mock("@/lib/appwrite", () => ({
  databases: {
    listDocuments: jest.fn(() => Promise.resolve({ documents: [] })),
  },
  Query: {
    equal: jest.fn((field: string, value: string) => ({ field, value })),
    limit: jest.fn((value: number) => ({ limit: value })),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  FRIENDSHIPS_COLLECTION_ID: "friendships",
}));

describe("ConversationPage", () => {
  it("renders direct chat shell for conversation id", () => {
    render(<ConversationPage />);

    expect(screen.getByText("Direct Chat")).toBeInTheDocument();
    expect(screen.queryByText(/Conversation ID:/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("chat-screen")).toHaveTextContent("chat:conv-1");
    expect(screen.getByRole("link", { name: "Back to Feed" })).toHaveAttribute("href", "/feed");
  });

  it("passes matched friendship id for DM conversation ids", async () => {
    mockUseParams.mockReturnValueOnce({ conversationId: "dm_u1_u2" });
    const { databases } = jest.requireMock("@/lib/appwrite") as {
      databases: {
        listDocuments: jest.Mock;
      };
    };
    databases.listDocuments
      .mockResolvedValueOnce({
        documents: [{ $id: "fr-1", userA: "u1", userB: "u2", status: "accepted" }],
      })
      .mockResolvedValueOnce({ documents: [] });

    render(<ConversationPage />);

    await waitFor(() => {
      expect(screen.getByTestId("chat-screen")).toHaveAttribute("data-friendship-id", "fr-1");
    });
  });
});
