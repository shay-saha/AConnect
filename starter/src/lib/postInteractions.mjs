export function normalizeCount(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

export function getPostInteractionSummary(post) {
  return {
    likeCount: normalizeCount(post?.likeCount),
    commentCount: normalizeCount(post?.commentCount),
    shareCount: normalizeCount(post?.shareCount),
  };
}

/**
 * Parses an array of serialized top-comment entries into normalized comment
 * objects, discarding any invalid or malformed items.
 */

export function parseTopComments(rawTopComments) {
  if (!Array.isArray(rawTopComments)) return [];

  return rawTopComments
    .map((entry) => {
      if (typeof entry !== "string") return null;
      try {
        const parsed = JSON.parse(entry);
        if (!parsed || typeof parsed !== "object") return null;
        return {
          authorName:
            typeof parsed.authorName === "string" && parsed.authorName.trim()
              ? parsed.authorName.trim()
              : "Member",
          content:
            typeof parsed.content === "string" ? parsed.content : "",
          createdAt:
            typeof parsed.createdAt === "string" ? parsed.createdAt : "",
          parentCommentId:
            typeof parsed.parentCommentId === "string" ? parsed.parentCommentId : null,
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export function buildCommentTree(comments) {
  if (!Array.isArray(comments) || comments.length === 0) return [];

  const sorted = [...comments].sort((a, b) => {
    const aTime = Date.parse(a?.$createdAt || a?.createdAt || "");
    const bTime = Date.parse(b?.$createdAt || b?.createdAt || "");
    if (Number.isNaN(aTime) || Number.isNaN(bTime)) return 0;
    return aTime - bTime;
  });

  const keyedComments = sorted.map((comment, index) => ({
    ...comment,
    __nodeKey: String(comment.$id || comment.id || comment.createdAt || `idx_${index}`),
  }));

  const nodes = new Map();
  for (const comment of keyedComments) {
    nodes.set(comment.__nodeKey, {
      ...comment,
      replies: [],
    });
  }

  const roots = [];
  for (const comment of keyedComments) {
    const nodeKey = comment.__nodeKey;
    const node = nodes.get(nodeKey);
    if (!node) continue;

    const parentId = comment.parentCommentId || null;
    if (parentId && nodes.has(parentId)) {
      nodes.get(parentId).replies.push(node);
      continue;
    }

    roots.push(node);
  }

  return roots;
}
