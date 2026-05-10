import { functions, CHAT_POLL_VOTE_FUNCTION_ID } from "../lib/appwrite";

export interface ChatPollVoteSnapshot {
  ok?: boolean;
  error?: string;
  messageId?: string;
  selectedOptionIndex?: number | null;
  resultsVisible?: boolean;
  voteCounts?: number[];
  totalVotes?: number;
}

/**
 * Parse a chat-poll function response without throwing on invalid JSON.
 */
const safeJsonParse = (raw: unknown): ChatPollVoteSnapshot | null => {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as ChatPollVoteSnapshot;
  } catch {
    return null;
  }
};

/**
 * Normalize an option index from the function response.
 */
const toSafeOptionIndex = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) return null;
  if (value < 0) return null;
  return value;
};

/**
 * Normalize vote-count arrays into non-negative integers.
 */
const toSafeVoteCounts = (value: unknown): number[] => {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    if (typeof entry !== "number" || !Number.isFinite(entry)) return 0;
    return Math.max(0, Math.floor(entry));
  });
};

/**
 * Normalize a total-vote count with a fallback value.
 */
const toSafeTotalVotes = (value: unknown, fallback = 0): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
};

/**
 * Convert the function response flag into a boolean visibility value.
 */
const toResultsVisible = (value: unknown): boolean => value === true;

/**
 * Build a detailed error when the deployed chat poll function is missing.
 */
const createMissingFunctionError = (): Error => {
  const endpoint = process.env.EXPO_PUBLIC_APPWRITE_ENDPOINT || "(missing)";
  const projectId = process.env.EXPO_PUBLIC_APPWRITE_PROJECT_ID || "(missing)";
  return new Error(
    `Chat poll function not found (or execute permission missing).\n` +
      `Endpoint: ${endpoint}\n` +
      `Project: ${projectId}\n` +
      `FunctionId: ${CHAT_POLL_VOTE_FUNCTION_ID}`
  );
};

/**
 * Execute the chat poll function with a serialized payload.
 */
const executeChatPollFunction = async (payload: Record<string, unknown>) => {
  if (!CHAT_POLL_VOTE_FUNCTION_ID) {
    throw new Error("Missing EXPO_PUBLIC_CHAT_POLL_VOTE_FUNCTION_ID");
  }

  try {
    return await functions.createExecution({
      functionId: CHAT_POLL_VOTE_FUNCTION_ID,
      body: JSON.stringify(payload),
      async: false,
    });
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (msg.toLowerCase().includes("function with the requested id could not be found")) {
      throw createMissingFunctionError();
    }
    throw err;
  }
};

/**
 * Execute a chat poll action and normalize the returned poll snapshot.
 */
const executeChatPollAction = async (
  payload: Record<string, unknown>,
  fallbackMessageId: string
): Promise<{
  messageId: string;
  selectedOptionIndex: number | null;
  resultsVisible: boolean;
  voteCounts: number[];
  totalVotes: number;
}> => {
  const execution: any = await executeChatPollFunction(payload);

  const parsed = safeJsonParse(execution?.responseBody);
  if (parsed?.ok === false) {
    throw new Error(parsed.error || "Chat poll vote request failed");
  }

  const voteCounts = toSafeVoteCounts(parsed?.voteCounts);
  const fallbackTotal = voteCounts.reduce((sum, count) => sum + count, 0);

  return {
    messageId: String(parsed?.messageId || fallbackMessageId),
    selectedOptionIndex: toSafeOptionIndex(parsed?.selectedOptionIndex),
    resultsVisible: toResultsVisible(parsed?.resultsVisible),
    voteCounts,
    totalVotes: toSafeTotalVotes(parsed?.totalVotes, fallbackTotal),
  };
};

/**
 * Create a new poll message in a chat conversation.
 */
export const createChatPoll = async (input: {
  conversationId: string;
  communityId?: string | null;
  question: string;
  options: string[];
  resultsVisibility?: "after_vote" | "always" | "after_close";
  allowUnvote?: boolean;
  closesAt?: string | null;
}): Promise<{ messageId: string }> => {
  const conversationId = String(input.conversationId || "").trim();
  if (!conversationId) {
    throw new Error("Missing conversationId");
  }

  const execution: any = await executeChatPollFunction({
    action: "createPoll",
    conversationId,
    communityId: input.communityId ?? null,
    question: String(input.question || ""),
    options: Array.isArray(input.options) ? input.options : [],
    resultsVisibility: input.resultsVisibility || "after_vote",
    allowUnvote: input.allowUnvote !== false,
    closesAt: input.closesAt ?? null,
  });

  const parsed = safeJsonParse(execution?.responseBody);
  if (parsed?.ok === false) {
    const message = String(parsed.error || "Failed to create poll.");
    if (message.trim().toLowerCase() === "unsupported action") {
      throw new Error(
        `Chat poll function is outdated. Deploy the latest chat_poll_vote function.\n` +
          `FunctionId: ${CHAT_POLL_VOTE_FUNCTION_ID}`
      );
    }
    throw new Error(message);
  }

  const messageId = String(parsed?.messageId || "").trim();
  if (!messageId) {
    throw new Error("Failed to create poll.");
  }

  return { messageId };
};

/**
 * Submit or remove a vote for an existing chat poll.
 */
export const submitChatPollVote = async (
  messageId: string,
  optionIndex: number | null
): Promise<{
  messageId: string;
  selectedOptionIndex: number | null;
  resultsVisible: boolean;
  voteCounts: number[];
  totalVotes: number;
}> => {
  const normalizedMessageId = String(messageId || "").trim();
  if (!normalizedMessageId) {
    throw new Error("Missing messageId");
  }

  return executeChatPollAction(
    {
      action: "submitVote",
      messageId: normalizedMessageId,
      optionIndex,
    },
    normalizedMessageId
  );
};

/**
 * Fetch the latest state for a chat poll message.
 */
export const getChatPollState = async (
  messageId: string
): Promise<{
  messageId: string;
  selectedOptionIndex: number | null;
  resultsVisible: boolean;
  voteCounts: number[];
  totalVotes: number;
}> => {
  const normalizedMessageId = String(messageId || "").trim();
  if (!normalizedMessageId) {
    throw new Error("Missing messageId");
  }

  return executeChatPollAction(
    {
      action: "getPollState",
      messageId: normalizedMessageId,
    },
    normalizedMessageId
  );
};
