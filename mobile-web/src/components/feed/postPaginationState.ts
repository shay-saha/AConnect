export const POSTS_PER_PAGE = 20;

export type PostLike = {
  $id: string;
};

export const deriveHasMore = (
  fetchedCount: number,
  pageSize: number = POSTS_PER_PAGE
): boolean => {
  return fetchedCount >= pageSize;
};

export const mergePaginatedPosts = <T extends PostLike>(
  existing: T[],
  incoming: T[]
): T[] => {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((post) => post.$id));
  const merged = [...existing];

  for (const post of incoming) {
    if (seen.has(post.$id)) continue;
    seen.add(post.$id);
    merged.push(post);
  }

  return merged;
};

export const canLoadMorePosts = (input: {
  loadingMore: boolean;
  hasMore: boolean;
  postsCount: number;
  hasMembership: boolean;
}): boolean => {
  if (input.loadingMore) return false;
  if (!input.hasMore) return false;
  if (input.postsCount <= 0) return false;
  if (!input.hasMembership) return false;
  return true;
};
