export const WEB_MEDIA_FALLBACK_TEXT =
  "Sorry you can't view this message in web, please use your mobile app instead.";
export const WEB_OWN_MEDIA_PLACEHOLDER_TEXT =
  "Media messages are viewable only in the mobile app.";

export const RICH_MEDIA_COMPOSE_ENABLED_ON_WEB = false;

type Primitive = string | number | boolean | null | undefined;
type UnknownRecord = Record<string, Primitive | Primitive[] | unknown>;

export type ChatMessageLike = {
  senderId?: string | null;
  type?: string | null;
  body?: string | null;
  bucketId?: string | null;
  fileId?: string | null;
  mimeType?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  attachments?: unknown;
} & UnknownRecord;

const MEDIA_TYPES = new Set(["image", "video", "audio", "file"]);

const hasLegacyAttachments = (value: unknown): boolean => {
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  return false;
};

const hasAttachmentFields = (message: ChatMessageLike): boolean =>
  Boolean(
    message.bucketId ||
      message.fileId ||
      message.mimeType ||
      message.fileName ||
      (typeof message.fileSize === "number" && message.fileSize > 0)
  );

export const isMediaMessage = (message: ChatMessageLike): boolean => {
  const normalizedType = String(message.type || "").toLowerCase();
  return (
    MEDIA_TYPES.has(normalizedType) ||
    hasAttachmentFields(message) ||
    hasLegacyAttachments(message.attachments)
  );
};

export const shouldRenderMediaFallback = (
  message: ChatMessageLike,
  currentUserId: string
): boolean => {
  if (!currentUserId) return false;
  if (!isMediaMessage(message)) return false;
  return message.senderId !== currentUserId;
};

export const getRenderableMessageText = (
  message: ChatMessageLike,
  currentUserId: string
): string => {
  if (shouldRenderMediaFallback(message, currentUserId)) {
    return WEB_MEDIA_FALLBACK_TEXT;
  }
  if (isMediaMessage(message) && message.senderId === currentUserId) {
    const ownBody = String(message.body || "").trim();
    if (!ownBody) {
      return WEB_OWN_MEDIA_PLACEHOLDER_TEXT;
    }
    return ownBody;
  }
  return String(message.body || "");
};

export type OutgoingWebMessageInput = {
  conversationId: string;
  senderId: string;
  body: string;
  communityId?: string | null;
};

export type OutgoingWebTextMessagePayload = {
  conversationId: string;
  senderId: string;
  body: string;
  type: "text";
  communityId: string | null;
};

export const createWebTextMessagePayload = (
  input: OutgoingWebMessageInput
): OutgoingWebTextMessagePayload => {
  if (!input.conversationId?.trim()) {
    throw new Error("conversationId is required.");
  }
  if (!input.senderId?.trim()) {
    throw new Error("senderId is required.");
  }
  const body = String(input.body || "").trim();
  if (!body) {
    throw new Error("Message body is required.");
  }

  return {
    conversationId: input.conversationId.trim(),
    senderId: input.senderId.trim(),
    body,
    type: "text",
    communityId: input.communityId ? String(input.communityId) : null,
  };
};
