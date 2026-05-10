export interface PostSharePayload {
  postId: string;
  title: string;
  communityId?: string | null;
  preview?: string;
  sharedAt: string;
}

interface BuildPostSharePayloadInput {
  postId: string;
  title: string;
  content?: string | null;
  communityId?: string | null;
  sharedAt?: string;
}

const PREVIEW_MAX = 180;

/**
 * Build the share payload used when sending posts outside the app.
 */
export const buildPostSharePayload = (
  input: BuildPostSharePayloadInput
): PostSharePayload => {
  const preview = (input.content || "").trim();
  return {
    postId: input.postId,
    title: input.title,
    communityId: input.communityId ?? null,
    preview: preview.length > PREVIEW_MAX ? `${preview.slice(0, PREVIEW_MAX)}...` : preview,
    sharedAt: input.sharedAt || new Date().toISOString(),
  };
};

/**
 * Serialize a post share payload for transport or storage.
 */
export const serializePostSharePayload = (payload: PostSharePayload): string => {
  return JSON.stringify(payload);
};

/**
 * Parse and validate a serialized post share payload.
 */
export const parsePostSharePayload = (raw: string): PostSharePayload | null => {
  if (!raw || typeof raw !== "string") return null;

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;

    const postId = typeof parsed.postId === "string" ? parsed.postId.trim() : "";
    const title = typeof parsed.title === "string" ? parsed.title.trim() : "";

    if (!postId || !title) {
      return null;
    }

    const sharedAt =
      typeof parsed.sharedAt === "string" && !Number.isNaN(Date.parse(parsed.sharedAt))
        ? parsed.sharedAt
        : new Date().toISOString();

    return {
      postId,
      title,
      communityId: typeof parsed.communityId === "string" ? parsed.communityId : null,
      preview: typeof parsed.preview === "string" ? parsed.preview : "",
      sharedAt,
    };
  } catch {
    return null;
  }
};
