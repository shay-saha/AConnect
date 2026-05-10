import {
  createWebTextMessagePayload,
  WEB_OWN_MEDIA_PLACEHOLDER_TEXT,
  WEB_MEDIA_FALLBACK_TEXT,
  RICH_MEDIA_COMPOSE_ENABLED_ON_WEB,
  getRenderableMessageText,
  isMediaMessage,
  shouldRenderMediaFallback,
} from "@/lib/chat/messagePolicy";

describe("messagePolicy", () => {
  it("keeps rich media compose disabled for web chat", () => {
    expect(RICH_MEDIA_COMPOSE_ENABLED_ON_WEB).toBe(false);
  });

  it("detects explicit media types", () => {
    expect(isMediaMessage({ type: "image" })).toBe(true);
    expect(isMediaMessage({ type: "video" })).toBe(true);
    expect(isMediaMessage({ type: "audio" })).toBe(true);
    expect(isMediaMessage({ type: "file" })).toBe(true);
  });

  it("detects media from attachment fields even when type is text", () => {
    expect(
      isMediaMessage({
        type: "text",
        fileId: "abc123",
      })
    ).toBe(true);
  });

  it("detects legacy attachments array as media", () => {
    expect(
      isMediaMessage({
        type: "text",
        attachments: ["legacy-file-id"],
      })
    ).toBe(true);
  });

  it("returns false for pure text messages", () => {
    expect(isMediaMessage({ type: "text", body: "hello" })).toBe(false);
  });

  it("renders fallback for incoming media messages", () => {
    const message = {
      senderId: "user-b",
      type: "image",
      body: "",
    };

    expect(shouldRenderMediaFallback(message, "user-a")).toBe(true);
    expect(getRenderableMessageText(message, "user-a")).toBe(
      WEB_MEDIA_FALLBACK_TEXT
    );
  });

  it("does not render fallback for current user's own media message", () => {
    const message = {
      senderId: "user-a",
      type: "video",
      body: "my upload",
    };

    expect(shouldRenderMediaFallback(message, "user-a")).toBe(false);
    expect(getRenderableMessageText(message, "user-a")).toBe("my upload");
  });

  it("uses own-media placeholder when own media message has empty body", () => {
    const message = {
      senderId: "user-a",
      type: "video",
      body: "",
    };

    expect(getRenderableMessageText(message, "user-a")).toBe(
      WEB_OWN_MEDIA_PLACEHOLDER_TEXT
    );
  });

  it("keeps normal text body for non-media incoming message", () => {
    const message = {
      senderId: "user-b",
      type: "text",
      body: "hello from server",
    };

    expect(shouldRenderMediaFallback(message, "user-a")).toBe(false);
    expect(getRenderableMessageText(message, "user-a")).toBe(
      "hello from server"
    );
  });

  it("builds text-only payload for outgoing web messages", () => {
    const payload = createWebTextMessagePayload({
      conversationId: "conv-1",
      senderId: "user-a",
      body: "  hello  ",
      communityId: "community-1",
    });

    expect(payload).toEqual({
      conversationId: "conv-1",
      senderId: "user-a",
      body: "hello",
      type: "text",
      communityId: "community-1",
    });
  });

  it("rejects empty message body for outgoing web messages", () => {
    expect(() =>
      createWebTextMessagePayload({
        conversationId: "conv-1",
        senderId: "user-a",
        body: "   ",
      })
    ).toThrow("Message body is required.");
  });
});
