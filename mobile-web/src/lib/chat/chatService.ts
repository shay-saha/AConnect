import type { RealtimeResponseEvent } from "appwrite";
import {
  client,
  databases,
  functions,
  ID,
  Query,
  SUBMIT_REPORT_FUNCTION_ID,
} from "@/lib/appwrite";
import {
  DATABASE_ID,
  MESSAGES_COLLECTION_ID,
} from "@/lib/collections";
import { createWebTextMessagePayload } from "@/lib/chat/messagePolicy";

export type ChatMessage = {
  $id: string;
  $createdAt: string;
  conversationId: string;
  senderId: string;
  body: string;
  type?: string | null;
  bucketId?: string | null;
  fileId?: string | null;
  mimeType?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  attachments?: unknown;
};

type SubmitReportResponse = {
  ok?: boolean;
  error?: string;
  reportId?: string | null;
};

const isUnknownAttributeError = (error: unknown, attribute: string): boolean => {
  const message = String((error as { message?: string })?.message || "");
  return (
    message.includes(`Unknown attribute: "${attribute}"`) ||
    message.includes(`Unknown attribute: '${attribute}'`)
  );
};

const safeJsonParse = (raw: unknown): SubmitReportResponse | null => {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as SubmitReportResponse;
  } catch {
    return null;
  }
};

export const fetchConversationMessages = async (
  conversationId: string,
  limit: number = 100
): Promise<ChatMessage[]> => {
  const response = await databases.listDocuments(
    DATABASE_ID,
    MESSAGES_COLLECTION_ID,
    [
      Query.equal("conversationId", conversationId),
      Query.orderAsc("$createdAt"),
      Query.limit(limit),
    ]
  );

  return response.documents as unknown as ChatMessage[];
};

export const sendTextMessage = async (input: {
  conversationId: string;
  communityId?: string | null;
  senderId: string;
  body: string;
}): Promise<string> => {
  const payload = createWebTextMessagePayload({
    conversationId: input.conversationId,
    communityId: input.communityId,
    senderId: input.senderId,
    body: input.body,
  });

  const messageId = ID.unique();
  try {
    await databases.createDocument(
      DATABASE_ID,
      MESSAGES_COLLECTION_ID,
      messageId,
      payload
    );
  } catch (error) {
    // Backward compatibility for schemas without `type` field.
    if (isUnknownAttributeError(error, "type")) {
      await databases.createDocument(
        DATABASE_ID,
        MESSAGES_COLLECTION_ID,
        messageId,
        {
          conversationId: payload.conversationId,
          communityId: payload.communityId,
          senderId: payload.senderId,
          body: payload.body,
        }
      );
    } else {
      throw error;
    }
  }
  return messageId;
};

export const subscribeToConversationMessages = (
  conversationId: string,
  onEvent: (event: RealtimeResponseEvent<unknown>) => void
): (() => void) => {
  const channel = `databases.${DATABASE_ID}.collections.${MESSAGES_COLLECTION_ID}.documents`;
  const unsubscribe = client.subscribe(channel, (event) => {
    const payload = event.payload as { conversationId?: string };
    if (payload?.conversationId !== conversationId) return;
    onEvent(event);
  });
  return () => {
    try {
      unsubscribe();
    } catch {
      // no-op
    }
  };
};

export const submitMessageReport = async (input: {
  messageId: string;
  conversationId: string;
  reporterId: string;
  reason: string;
  communityId?: string | null;
}): Promise<void> => {
  const reason = String(input.reason || "").trim();
  if (!reason) {
    throw new Error("Report reason is required.");
  }

  if (!SUBMIT_REPORT_FUNCTION_ID) {
    throw new Error("Missing NEXT_PUBLIC_SUBMIT_REPORT_FUNCTION_ID");
  }

  let execution: { responseBody?: string; stderr?: string } | null = null;
  try {
    execution = (await functions.createExecution(
      SUBMIT_REPORT_FUNCTION_ID,
      JSON.stringify({
        messageId: input.messageId,
        conversationId: input.conversationId,
        communityId: input.communityId || null,
        reason,
      }),
      false
    )) as { responseBody?: string; stderr?: string };
  } catch (error) {
    const message = String((error as { message?: string })?.message || error || "");
    if (message.toLowerCase().includes("function with the requested id could not be found")) {
      const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT || "(missing)";
      const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID || "(missing)";
      throw new Error(
        `Report submit function not found (or execute permission missing).\n` +
          `Endpoint: ${endpoint}\n` +
          `Project: ${projectId}\n` +
          `FunctionId: ${SUBMIT_REPORT_FUNCTION_ID}`
      );
    }
    throw error;
  }

  const parsed = safeJsonParse(execution?.responseBody);
  if (parsed?.ok === false) {
    throw new Error(parsed.error || "Failed to submit report.");
  }

  if (parsed?.ok !== true) {
    const stderr = String(execution?.stderr || "").trim();
    if (stderr) {
      throw new Error(stderr);
    }
    throw new Error("Failed to submit report.");
  }
};
