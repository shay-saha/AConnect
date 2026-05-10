import { functions, COUNT_UPDATE_FUNCTION_ID } from "../lib/appwrite";

type CounterPayload =
  | { action: "syncLikeCount"; postId: string }
  | { action: "syncCommentCount"; postId: string }
  | { action: "bumpShareCount"; postId: string; by?: number }
  | { action: "deleteCommentCascade"; postId: string; commentId: string }
  | { action: "syncKudosCount"; profileId: string };

type CounterResponse = {
  ok?: boolean;
  error?: string;
  postId?: string;
  likeCount?: number;
  commentCount?: number;
  shareCount?: number;
  kudosCount?: number;
  commentId?: string;
  deletedCount?: number;
  deletedCommentIds?: string[];
};

/**
 * Parse a counter-update response without throwing on invalid JSON.
 */
const safeJsonParse = (raw: unknown): CounterResponse | null => {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as CounterResponse;
  } catch {
    return null;
  }
};

/**
 * Execute the counter-update function and normalize any reported error.
 */
const runCounterUpdate = async (payload: CounterPayload): Promise<CounterResponse> => {
  if (!COUNT_UPDATE_FUNCTION_ID) {
    throw new Error("Missing EXPO_PUBLIC_COUNT_UPDATE_FUNCTION_ID");
  }

  let execution: any;
  try {
    execution = await functions.createExecution({
      functionId: COUNT_UPDATE_FUNCTION_ID,
      body: JSON.stringify(payload),
      async: false,
    });
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (msg.toLowerCase().includes("function with the requested id could not be found")) {
      const endpoint = process.env.EXPO_PUBLIC_APPWRITE_ENDPOINT || "(missing)";
      const projectId = process.env.EXPO_PUBLIC_APPWRITE_PROJECT_ID || "(missing)";
      throw new Error(
        `Count update function not found (or execute permission missing).\n` +
        `Endpoint: ${endpoint}\n` +
        `Project: ${projectId}\n` +
        `FunctionId: ${COUNT_UPDATE_FUNCTION_ID}`
      );
    }
    throw err;
  }

  const parsed = safeJsonParse(execution?.responseBody);
  if (parsed?.ok === false) {
    throw new Error(parsed.error || "Counter update failed");
  }

  return parsed || {};
};

/**
 * Recalculate and persist the like count for a post.
 */
export const syncPostLikeCount = async (postId: string) => {
  return runCounterUpdate({ action: "syncLikeCount", postId });
};

/**
 * Recalculate and persist the comment count for a post.
 */
export const syncPostCommentCount = async (postId: string) => {
  return runCounterUpdate({ action: "syncCommentCount", postId });
};

/**
 * Increase the recorded external share count for a post.
 */
export const bumpPostShareCount = async (postId: string, by = 1) => {
  return runCounterUpdate({ action: "bumpShareCount", postId, by });
};

/**
 * Delete a comment and any related descendants through the backend function.
 */
export const deletePostCommentCascade = async (postId: string, commentId: string) => {
  return runCounterUpdate({ action: "deleteCommentCascade", postId, commentId });
};

/**
 * Recalculate and persist the kudos count for a profile.
 */
export const syncProfileKudosCount = async (profileId: string) => {
  return runCounterUpdate({ action: "syncKudosCount", profileId });
};
