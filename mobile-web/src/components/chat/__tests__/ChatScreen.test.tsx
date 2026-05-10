import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ChatScreen from "@/components/chat/ChatScreen";

jest.mock("@/lib/auth/AuthContext", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/lib/chat/chatService", () => ({
  fetchConversationMessages: jest.fn(),
  sendTextMessage: jest.fn(),
  submitMessageReport: jest.fn(),
  subscribeToConversationMessages: jest.fn(),
}));

jest.mock("@/lib/appwrite", () => ({
  databases: {
    getDocument: jest.fn(),
    updateDocument: jest.fn(),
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
const {
  fetchConversationMessages,
  sendTextMessage,
  submitMessageReport,
  subscribeToConversationMessages,
} = jest.requireMock("@/lib/chat/chatService") as {
  fetchConversationMessages: jest.Mock;
  sendTextMessage: jest.Mock;
  submitMessageReport: jest.Mock;
  subscribeToConversationMessages: jest.Mock;
};
const { databases } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    getDocument: jest.Mock;
    updateDocument: jest.Mock;
  };
};

describe("ChatScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuth.mockReturnValue({
      user: { $id: "u1" },
    });
    fetchConversationMessages.mockResolvedValue([
      {
        $id: "m1",
        $createdAt: "2026-02-14T12:00:00.000Z",
        conversationId: "conv-1",
        senderId: "u2",
        body: "Hello",
      },
    ]);
    subscribeToConversationMessages.mockReturnValue(jest.fn());
    sendTextMessage.mockResolvedValue("m2");
    submitMessageReport.mockResolvedValue(undefined);
    databases.getDocument.mockResolvedValue({ displayName: "Member", avatarUrl: null });
    databases.updateDocument.mockResolvedValue({});
    jest.spyOn(window, "alert").mockImplementation(() => undefined);
    jest.spyOn(window, "prompt").mockImplementation(() => "Spam");
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("loads messages and sends text messages", async () => {
    render(
      <ChatScreen
        conversationId="conv-1"
        communityId="community-1"
        title="Group Chat"
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Hello")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText("Type a message..."), {
      target: { value: "Hi there" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(sendTextMessage).toHaveBeenCalledWith({
        conversationId: "conv-1",
        communityId: "community-1",
        senderId: "u1",
        body: "Hi there",
      });
    });
  });

  it("submits message reports from incoming message bubble", async () => {
    fetchConversationMessages.mockResolvedValueOnce([
      {
        $id: "m-bot",
        $createdAt: "2026-02-14T12:00:00.000Z",
        conversationId: "conv-1",
        senderId: "icebreaker-bot",
        body: "Bot reminder",
      },
    ]);

    render(
      <ChatScreen
        conversationId="conv-1"
        communityId="community-1"
        title="Group Chat"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Report" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Report" }));

    await waitFor(() => {
      expect(submitMessageReport).toHaveBeenCalledWith({
        messageId: "m-bot",
        conversationId: "conv-1",
        reporterId: "u1",
        reason: "Spam",
        communityId: "community-1",
      });
    });
  });

  it("does not show report button for non-bot messages", async () => {
    render(
      <ChatScreen
        conversationId="conv-1"
        communityId="community-1"
        title="Group Chat"
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Hello")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: "Report" })).not.toBeInTheDocument();
  });

  it("updates friendship interaction timestamp after sending in DM context", async () => {
    render(
      <ChatScreen
        conversationId="conv-1"
        communityId="community-1"
        title="Direct Message"
        friendshipId="fr-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Hello")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText("Type a message..."), {
      target: { value: "Hi there" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(databases.updateDocument).toHaveBeenCalledWith(
        "db",
        "friendships",
        "fr-1",
        expect.objectContaining({ lastInteractionAt: expect.any(String) })
      );
    });
  });

  it("renders centered date marker for older message periods", async () => {
    fetchConversationMessages.mockResolvedValueOnce([
      {
        $id: "m-old",
        $createdAt: "2026-02-10T12:00:00.000Z",
        conversationId: "conv-1",
        senderId: "u2",
        body: "Old one",
      },
      {
        $id: "m-new",
        $createdAt: "2026-02-20T11:30:00.000Z",
        conversationId: "conv-1",
        senderId: "u2",
        body: "Recent",
      },
    ]);

    const nowSpy = jest
      .spyOn(Date, "now")
      .mockReturnValue(new Date("2026-02-20T12:00:00.000Z").getTime());

    render(
      <ChatScreen
        conversationId="conv-1"
        communityId="community-1"
        title="Group Chat"
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Feb 10")).toBeInTheDocument();
    });

    nowSpy.mockRestore();
  });

  it("renders Today marker when chat transitions from older day to today", async () => {
    fetchConversationMessages.mockResolvedValueOnce([
      {
        $id: "m-monday",
        $createdAt: "2026-02-16T23:07:00.000Z",
        conversationId: "conv-1",
        senderId: "u2",
        body: "hello",
      },
      {
        $id: "m-today",
        $createdAt: "2026-02-17T15:34:00.000Z",
        conversationId: "conv-1",
        senderId: "u1",
        body: "Hello today",
      },
    ]);

    const nowSpy = jest
      .spyOn(Date, "now")
      .mockReturnValue(new Date("2026-02-17T16:00:00.000Z").getTime());

    render(
      <ChatScreen
        conversationId="conv-1"
        communityId="community-1"
        title="Group Chat"
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Today")).toBeInTheDocument();
    });

    nowSpy.mockRestore();
  });
});
