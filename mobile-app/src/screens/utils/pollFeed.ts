import type { PollData, PollFeedState, PollVoteDoc } from "../../types/polls";

type PollDocShape = {
  $id: string;
  communityId?: string;
  authorId?: string;
  title?: string;
  options?: unknown;
  voteCounts?: unknown;
  totalVotes?: unknown;
  resultsVisibility?: unknown;
  allowUnvote?: unknown;
  closesAt?: unknown;
};

type PostShape = {
  $id: string;
};

/**
 * Normalize numeric inputs into non-negative integers.
 */
const toSafeInteger = (value: unknown, fallback = 0) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
};

/**
 * Normalize a mixed value into a trimmed string array.
 */
const toStringArray = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => String(entry ?? "").trim())
    .filter((entry) => entry.length > 0);
};

/**
 * Normalize the poll results-visibility enum.
 */
const normalizeResultsVisibility = (value: unknown): PollData["resultsVisibility"] => {
  if (value === "always" || value === "after_close" || value === "after_vote") {
    return value;
  }
  return "after_vote";
};

/**
 * Convert a raw poll document into the app's poll data shape.
 */
export const normalizePollDoc = (doc: PollDocShape): PollData => {
  const options = toStringArray(doc.options);
  const rawVoteCounts = Array.isArray(doc.voteCounts) ? doc.voteCounts : [];
  const voteCounts = options.map((_, idx) => toSafeInteger(rawVoteCounts[idx], 0));
  const derivedTotal = voteCounts.reduce((sum, count) => sum + count, 0);

  return {
    postId: doc.$id,
    communityId: String(doc.communityId ?? ""),
    authorId: String(doc.authorId ?? ""),
    title: String(doc.title ?? ""),
    options,
    voteCounts,
    totalVotes: toSafeInteger(doc.totalVotes, derivedTotal),
    resultsVisibility: normalizeResultsVisibility(doc.resultsVisibility),
    allowUnvote: doc.allowUnvote !== false,
    closesAt: typeof doc.closesAt === "string" ? doc.closesAt : null,
  };
};

/**
 * Build poll and vote lookup tables for the current feed posts.
 */
export const buildPollFeedState = ({
  posts,
  pollDocs,
  voteDocs,
}: {
  posts: PostShape[];
  pollDocs: PollDocShape[];
  voteDocs: PollVoteDoc[];
}): PollFeedState => {
  const postIdSet = new Set(posts.map((post) => post.$id));
  const pollsByPostId: PollFeedState["pollsByPostId"] = {};
  const userVotesByPostId: PollFeedState["userVotesByPostId"] = {};

  for (const pollDoc of pollDocs) {
    if (!postIdSet.has(pollDoc.$id)) continue;
    pollsByPostId[pollDoc.$id] = normalizePollDoc(pollDoc);
  }

  for (const voteDoc of voteDocs) {
    if (!postIdSet.has(voteDoc.postId)) continue;
    userVotesByPostId[voteDoc.postId] = toSafeInteger(voteDoc.optionIndex, 0);
  }

  return { pollsByPostId, userVotesByPostId };
};

/**
 * Decide whether poll results should be visible for the current viewer.
 */
export const shouldShowPollResults = (
  poll: PollData,
  selectedOptionIndex: number | null
): boolean => {
  if (poll.resultsVisibility === "always") return true;
  if (poll.resultsVisibility === "after_vote") return selectedOptionIndex !== null;
  if (poll.resultsVisibility === "after_close") {
    return isPollClosed(poll);
  }
  return false;
};

/**
 * Determine whether a poll has passed its close time.
 */
export const isPollClosed = (poll: PollData, now = Date.now()): boolean => {
  if (!poll.closesAt) return false;
  const closeTime = new Date(poll.closesAt).getTime();
  if (!Number.isFinite(closeTime)) return false;
  return closeTime <= now;
};

/**
 * Compute the optimistic next poll state after a user taps an option.
 */
export const computeOptimisticPollVote = ({
  poll,
  currentSelection,
  tappedIndex,
}: {
  poll: PollData;
  currentSelection: number | null;
  tappedIndex: number;
}) => {
  const voteCounts = [...poll.voteCounts];
  const currentTotal = toSafeInteger(poll.totalVotes, voteCounts.reduce((sum, count) => sum + count, 0));
  const inRange = tappedIndex >= 0 && tappedIndex < voteCounts.length;
  if (!inRange) {
    return {
      submitOptionIndex: currentSelection,
      nextSelection: currentSelection,
      nextPoll: poll,
    };
  }

  let nextSelection: number | null;
  if (currentSelection === tappedIndex && poll.allowUnvote) {
    nextSelection = null;
  } else if (currentSelection === tappedIndex) {
    nextSelection = currentSelection;
  } else {
    nextSelection = tappedIndex;
  }

  let totalVotes = currentTotal;
  if (currentSelection !== null && voteCounts[currentSelection] > 0 && currentSelection !== nextSelection) {
    voteCounts[currentSelection] -= 1;
    totalVotes = Math.max(0, totalVotes - 1);
  }
  if (nextSelection !== null && currentSelection !== nextSelection) {
    voteCounts[nextSelection] = (voteCounts[nextSelection] || 0) + 1;
    totalVotes += 1;
  }

  return {
    submitOptionIndex: nextSelection,
    nextSelection,
    nextPoll: {
      ...poll,
      voteCounts,
      totalVotes,
    },
  };
};

/**
 * Apply an authoritative vote snapshot returned from the backend.
 */
export const applyPollVoteSnapshot = ({
  poll,
  selectedOptionIndex,
  voteCounts,
  totalVotes,
}: {
  poll: PollData;
  selectedOptionIndex: number | null;
  voteCounts: number[];
  totalVotes: number;
}) => {
  const normalizedVoteCounts = poll.options.map((_, idx) => toSafeInteger(voteCounts[idx], 0));
  const normalizedTotalVotes = toSafeInteger(totalVotes, normalizedVoteCounts.reduce((sum, count) => sum + count, 0));

  return {
    selectedOptionIndex,
    poll: {
      ...poll,
      voteCounts: normalizedVoteCounts,
      totalVotes: normalizedTotalVotes,
    },
  };
};
