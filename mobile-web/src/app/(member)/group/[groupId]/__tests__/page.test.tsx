import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import GroupChatPage from "@/app/(member)/group/[groupId]/page";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

jest.mock("next/navigation", () => ({
  useParams: jest.fn(() => ({ groupId: "group-36" })),
}));

jest.mock("@/components/chat/ChatScreen", () => ({
  __esModule: true,
  default: ({ conversationId }: { conversationId: string }) => (
    <div data-testid="chat-screen">group-chat:{conversationId}</div>
  ),
}));

jest.mock("@/components/profile/ProfileHeader", () => ({
  __esModule: true,
  default: () => <div data-testid="profile-header" />,
}));

jest.mock("@/lib/appwrite", () => ({
  databases: {
    getDocument: jest.fn(),
  },
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  useAuth: jest.fn(() => ({ membership: { communityId: "community-1" } })),
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  SHUFFLE_GROUPS_COLLECTION_ID: "shuffle_groups",
}));

const { databases } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    getDocument: jest.Mock;
  };
};

describe("GroupChatPage", () => {
  it("loads group and renders chat screen", async () => {
    databases.getDocument.mockResolvedValue({
      $id: "group-36",
      roundNumber: 36,
      members: ["u1", "u2"],
    });

    render(<GroupChatPage />);

    await waitFor(() => {
      expect(screen.getByText(/Group Chat #36/i)).toBeInTheDocument();
    });

    expect(screen.getByTestId("chat-screen")).toHaveTextContent("group-chat:group-36");
  });

  it("renders error message when group fetch fails", async () => {
    databases.getDocument.mockRejectedValueOnce(new Error("Group unavailable"));

    render(<GroupChatPage />);

    await waitFor(() => {
      expect(screen.getByText("Group unavailable")).toBeInTheDocument();
    });
  });
});
