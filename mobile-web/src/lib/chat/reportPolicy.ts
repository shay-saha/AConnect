import type { ChatMessage } from "@/lib/chat/chatService";

export const ICEBREAKER_BOT_ID = "icebreaker-bot";

const normalizeId = (value: string | null | undefined): string =>
  String(value || "").trim().toLowerCase();

export const isIcebreakerBotSender = (senderId: string | null | undefined): boolean =>
  normalizeId(senderId) === ICEBREAKER_BOT_ID;

export const canReportMessage = (
  message: Pick<ChatMessage, "senderId">,
  currentUserId: string | null | undefined
): boolean => {
  const senderId = normalizeId(message.senderId);
  const normalizedCurrentUserId = normalizeId(currentUserId);

  if (!senderId) return false;
  if (normalizedCurrentUserId && senderId === normalizedCurrentUserId) return false;
  return isIcebreakerBotSender(senderId);
};
