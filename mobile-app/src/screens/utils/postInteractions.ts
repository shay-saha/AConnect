export interface PostLikeCommentCounters {
  likeCount?: number | null;
  commentCount?: number | null;
  shareCount?: number | null;
}

export interface PostInteractionState {
  likeCount: number;
  commentCount: number;
  shareCount: number;
  likedByMe: boolean;
}

export interface FeedComment {
  $id: string;
  $createdAt: string;
  userId?: string;
  parentCommentId?: string | null;
  rootCommentId?: string | null;
  content?: string;
  authorName?: string;
}

export interface FeedCommentNode extends FeedComment {
  replies: FeedCommentNode[];
}

/**
 * Normalize nullable interaction counts into non-negative integers.
 */
const toSafeCount = (value: number | null | undefined): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
};

/**
 * Derive like, comment, and share state from a post document.
 */
export const deriveInteractionFromPost = (
  post: PostLikeCommentCounters,
  likedByMe = false
): PostInteractionState => {
  return {
    likeCount: toSafeCount(post.likeCount),
    commentCount: toSafeCount(post.commentCount),
    shareCount: toSafeCount(post.shareCount),
    likedByMe,
  };
};

/**
 * Apply an optimistic like toggle to the current interaction state.
 */
export const applyLikeToggle = (
  current: PostInteractionState,
  nextLikedByMe: boolean
): PostInteractionState => {
  const delta = nextLikedByMe ? 1 : -1;
  return {
    ...current,
    likedByMe: nextLikedByMe,
    likeCount: Math.max(0, current.likeCount + delta),
  };
};

/**
 * Apply an optimistic profile-kudos toggle.
 */
export const applyKudosToggle = (
  current: { givenByMe: boolean; count: number },
  nextGivenByMe: boolean
): { givenByMe: boolean; count: number } => {
  const delta = nextGivenByMe ? 1 : -1;
  return {
    ...current,
    givenByMe: nextGivenByMe,
    count: Math.max(0, current.count + delta),
  };
};

/**
 * Increment the visible comment count after creating a comment.
 */
export const applyCommentIncrement = (
  current: PostInteractionState
): PostInteractionState => {
  return {
    ...current,
    commentCount: current.commentCount + 1,
  };
};

/**
 * Decrement the visible comment count after deleting comments.
 */
export const applyCommentDecrement = (
  current: PostInteractionState,
  by = 1
): PostInteractionState => {
  const safeBy = Math.max(0, Math.floor(by));
  return {
    ...current,
    commentCount: Math.max(0, current.commentCount - safeBy),
  };
};

/**
 * Increment the visible external share count.
 */
export const applyShareIncrement = (
  current: PostInteractionState
): PostInteractionState => {
  return {
    ...current,
    shareCount: current.shareCount + 1,
  };
};

/**
 * Sort comments by creation time with a stable id fallback.
 */
const sortByCreatedAtAsc = <T extends { $createdAt: string; $id: string }>(items: T[]): T[] => {
  return [...items].sort((a, b) => {
    const aTime = Date.parse(a.$createdAt);
    const bTime = Date.parse(b.$createdAt);
    if (Number.isNaN(aTime) || Number.isNaN(bTime) || aTime === bTime) {
      return a.$id.localeCompare(b.$id);
    }
    return aTime - bTime;
  });
};

/**
 * Build a nested reply tree from a flat comment list.
 */
export const buildCommentTree = (comments: FeedComment[]): FeedCommentNode[] => {
  if (!comments.length) return [];

  const sorted = sortByCreatedAtAsc(comments);
  const nodes = new Map<string, FeedCommentNode>();

  for (const comment of sorted) {
    nodes.set(comment.$id, {
      ...comment,
      replies: [],
    });
  }

  const roots: FeedCommentNode[] = [];

  for (const comment of sorted) {
    const node = nodes.get(comment.$id);
    if (!node) continue;

    const parentId = comment.parentCommentId || null;
    if (parentId && nodes.has(parentId)) {
      nodes.get(parentId)?.replies.push(node);
      continue;
    }

    roots.push(node);
  }

  return roots;
};

/**
 * Collect all descendant comment ids for a cascade delete operation.
 */
export const collectCascadeCommentIds = (
  comments: FeedComment[],
  parentCommentId: string
): string[] => {
  const rootId = typeof parentCommentId === "string" ? parentCommentId.trim() : "";
  if (!rootId) return [];

  const childrenByParentId = new Map<string, string[]>();
  for (const comment of comments) {
    const parentId = typeof comment.parentCommentId === "string"
      ? comment.parentCommentId.trim()
      : "";
    if (!parentId) continue;

    const siblings = childrenByParentId.get(parentId) || [];
    siblings.push(comment.$id);
    childrenByParentId.set(parentId, siblings);
  }

  const visited = new Set<string>();
  const stack = [rootId];

  while (stack.length > 0) {
    const currentId = stack.pop();
    if (!currentId || visited.has(currentId)) continue;
    visited.add(currentId);

    const children = childrenByParentId.get(currentId) || [];
    for (const childId of children) {
      if (!visited.has(childId)) {
        stack.push(childId);
      }
    }
  }

  return Array.from(visited);
};
