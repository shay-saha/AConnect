const DEFAULT_COUNT_UPDATE_FUNCTION_ID =
  process.env.NEXT_PUBLIC_COUNT_UPDATE_FUNCTION_ID || "699647f6003bffef4120";

export function parseCountUpdateExecution(execution) {
  if (!execution || typeof execution !== "object") return null;
  if (typeof execution.responseBody !== "string") return null;

  try {
    return JSON.parse(execution.responseBody);
  } catch {
    return null;
  }
}

/**
 * Triggers the backend cleanup function for a post, validates the execution
 * result, and returns the parsed cleanup response or a default success payload.
 */


export async function cleanupPostArtifacts({ functions, postId, functionId = DEFAULT_COUNT_UPDATE_FUNCTION_ID }) {
  const trimmedPostId = typeof postId === "string" ? postId.trim() : "";
  if (!trimmedPostId) {
    throw new Error("Missing postId for cleanupPostArtifacts");
  }

  const trimmedFunctionId = typeof functionId === "string" ? functionId.trim() : "";
  if (!trimmedFunctionId) {
    throw new Error("Missing NEXT_PUBLIC_COUNT_UPDATE_FUNCTION_ID");
  }

  if (!functions || typeof functions.createExecution !== "function") {
    throw new Error("Invalid functions client");
  }

  const execution = await functions.createExecution(
    trimmedFunctionId,
    JSON.stringify({
      action: "cleanupPostArtifacts",
      postId: trimmedPostId,
    }),
    false
  );

  const parsed = parseCountUpdateExecution(execution);
  if (parsed?.ok === false) {
    throw new Error(parsed.error || "cleanupPostArtifacts failed");
  }

  const statusCode = Number(execution?.responseStatusCode || 0);
  if (statusCode >= 400) {
    throw new Error(`cleanupPostArtifacts failed with status ${statusCode}`);
  }

  return parsed || { ok: true, postId: trimmedPostId };
}
