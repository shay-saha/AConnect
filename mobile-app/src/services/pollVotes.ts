import { functions, POLL_VOTE_FUNCTION_ID } from "../lib/appwrite";

export interface PollVoteSnapshot {
  ok?: boolean;
  error?: string;
  postId?: string;
  selectedOptionIndex?: number | null;
  voteCounts?: number[];
  totalVotes?: number;
}

/**
 * Parse a poll-vote function response without throwing on invalid JSON.
 */
const safeJsonParse = (raw: unknown): PollVoteSnapshot | null => {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as PollVoteSnapshot;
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
 * Submit a poll vote and return the latest vote snapshot for the post.
 */
export const submitPollVote = async (postId: string, optionIndex: number | null): Promise<{
  postId: string;
  selectedOptionIndex: number | null;
  voteCounts: number[];
  totalVotes: number;
}> => {
  const normalizedPostId = String(postId || "").trim();
  if (!normalizedPostId) {
    throw new Error("Missing postId");
  }

  if (!POLL_VOTE_FUNCTION_ID) {
    throw new Error("Missing EXPO_PUBLIC_POLL_VOTE_FUNCTION_ID");
  }

  let execution: any;
  try {
    execution = await functions.createExecution({
      functionId: POLL_VOTE_FUNCTION_ID,
      body: JSON.stringify({
        action: "submitVote",
        postId: normalizedPostId,
        optionIndex,
      }),
      async: false,
    });
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (msg.toLowerCase().includes("function with the requested id could not be found")) {
      const endpoint = process.env.EXPO_PUBLIC_APPWRITE_ENDPOINT || "(missing)";
      const projectId = process.env.EXPO_PUBLIC_APPWRITE_PROJECT_ID || "(missing)";
      throw new Error(
        `Poll vote function not found (or execute permission missing).\n` +
        `Endpoint: ${endpoint}\n` +
        `Project: ${projectId}\n` +
        `FunctionId: ${POLL_VOTE_FUNCTION_ID}`
      );
    }
    throw err;
  }

  const parsed = safeJsonParse(execution?.responseBody);
  if (parsed?.ok === false) {
    throw new Error(parsed.error || "Poll vote request failed");
  }

  const voteCounts = toSafeVoteCounts(parsed?.voteCounts);
  const fallbackTotal = voteCounts.reduce((sum, count) => sum + count, 0);

  return {
    postId: String(parsed?.postId || normalizedPostId),
    selectedOptionIndex: toSafeOptionIndex(parsed?.selectedOptionIndex),
    voteCounts,
    totalVotes: toSafeTotalVotes(parsed?.totalVotes, fallbackTotal),
  };
};
