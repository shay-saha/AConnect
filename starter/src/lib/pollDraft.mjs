export const POLL_OPTION_MAX_LENGTH = 240;
export const POLL_OPTION_LENGTH_ERROR_MESSAGE = "Option must be less than 240 characters.";

export function normalizePollOptions(options) {
  if (!Array.isArray(options)) return [];
  return options
    .map((entry) => String(entry ?? "").trim())
    .filter((entry) => entry.length > 0);
}

/**
 * Validates and normalizes a post draft, enforcing the required fields for
 * either a regular post or a poll, and returns either an error or cleaned draft data.
 */

export function validatePostDraft({
  isPollMode,
  title,
  content,
  pollOptions,
}) {
  const normalizedTitle = typeof title === "string" ? title.trim() : "";
  if (!normalizedTitle) {
    return {
      ok: false,
      error: "Post title is required.",
    };
  }

  if (isPollMode) {
    const normalizedPollOptions = normalizePollOptions(pollOptions);
    if (normalizedPollOptions.length < 2) {
      return {
        ok: false,
        error: "Poll requires at least 2 non-empty options.",
      };
    }

    const hasOverLengthOption = normalizedPollOptions.some(
      (option) => option.length > POLL_OPTION_MAX_LENGTH
    );
    if (hasOverLengthOption) {
      return {
        ok: false,
        error: POLL_OPTION_LENGTH_ERROR_MESSAGE,
      };
    }

    return {
      ok: true,
      title: normalizedTitle,
      content: "",
      pollOptions: normalizedPollOptions,
    };
  }

  const normalizedContent = typeof content === "string" ? content.trim() : "";
  if (!normalizedContent) {
    return {
      ok: false,
      error: "Post content is required.",
    };
  }

  return {
    ok: true,
    title: normalizedTitle,
    content: normalizedContent,
    pollOptions: [],
  };
}
