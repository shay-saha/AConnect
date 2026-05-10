import { fireEvent, render, screen } from "@testing-library/react";
import MessageBubble from "@/components/chat/MessageBubble";
import { WEB_MEDIA_FALLBACK_TEXT } from "@/lib/chat/messagePolicy";

describe("MessageBubble", () => {
  it("renders incoming media fallback text for other users", () => {
    render(
      <MessageBubble
        message={{
          $id: "m1",
          $createdAt: "2026-02-14T12:00:00.000Z",
          conversationId: "conv-1",
          senderId: "user-b",
          body: "",
          type: "image",
        }}
        currentUserId="user-a"
      />
    );

    expect(screen.getByText(WEB_MEDIA_FALLBACK_TEXT)).toBeInTheDocument();
  });

  it("renders normal text for plain text messages", () => {
    render(
      <MessageBubble
        message={{
          $id: "m2",
          $createdAt: "2026-02-14T12:00:00.000Z",
          conversationId: "conv-1",
          senderId: "user-b",
          body: "hello there",
          type: "text",
        }}
        currentUserId="user-a"
      />
    );

    expect(screen.getByText("hello there")).toBeInTheDocument();
  });

  it("triggers report callback for icebreaker bot messages", () => {
    const onReport = jest.fn();
    const message = {
      $id: "m3",
      $createdAt: "2026-02-14T12:00:00.000Z",
      conversationId: "conv-1",
      senderId: "icebreaker-bot",
      body: "bad message",
      type: "text",
    };

    render(
      <MessageBubble message={message} currentUserId="user-a" onReport={onReport} />
    );

    fireEvent.click(screen.getByText("Report"));
    expect(onReport).toHaveBeenCalledTimes(1);
    expect(onReport).toHaveBeenCalledWith(message);
  });

  it("does not show report action for regular member messages", () => {
    render(
      <MessageBubble
        message={{
          $id: "m5",
          $createdAt: "2026-02-14T12:00:00.000Z",
          conversationId: "conv-1",
          senderId: "user-b",
          body: "hello there",
          type: "text",
        }}
        currentUserId="user-a"
        onReport={jest.fn()}
      />
    );

    expect(screen.queryByRole("button", { name: "Report" })).not.toBeInTheDocument();
  });

  it("renders sender name and avatar for incoming messages when enabled", () => {
    render(
      <MessageBubble
        message={{
          $id: "m4",
          $createdAt: "2026-02-14T12:00:00.000Z",
          conversationId: "conv-1",
          senderId: "user-b",
          body: "group message",
          type: "text",
        }}
        currentUserId="user-a"
        showSenderMeta
        senderName="Alice"
        senderAvatarUrl="https://files.example/alice.jpg"
      />
    );

    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByAltText("Alice avatar")).toBeInTheDocument();
  });
});
