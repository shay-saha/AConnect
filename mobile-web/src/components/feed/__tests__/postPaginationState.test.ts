import {
  canLoadMorePosts,
  deriveHasMore,
  mergePaginatedPosts,
  POSTS_PER_PAGE,
} from "@/components/feed/postPaginationState";

describe("postPaginationState", () => {
  it("derives hasMore from fetched count", () => {
    expect(deriveHasMore(POSTS_PER_PAGE)).toBe(true);
    expect(deriveHasMore(POSTS_PER_PAGE + 5)).toBe(true);
    expect(deriveHasMore(POSTS_PER_PAGE - 1)).toBe(false);
  });

  it("merges paginated posts without duplicates", () => {
    const existing = [
      { $id: "1", title: "A" },
      { $id: "2", title: "B" },
    ];
    const incoming = [
      { $id: "2", title: "B duplicate" },
      { $id: "3", title: "C" },
    ];

    const merged = mergePaginatedPosts(existing, incoming);
    expect(merged.map((item) => item.$id)).toEqual(["1", "2", "3"]);
  });

  it("allows loading more only when all constraints are satisfied", () => {
    expect(
      canLoadMorePosts({
        loadingMore: false,
        hasMore: true,
        postsCount: 10,
        hasMembership: true,
      })
    ).toBe(true);

    expect(
      canLoadMorePosts({
        loadingMore: true,
        hasMore: true,
        postsCount: 10,
        hasMembership: true,
      })
    ).toBe(false);

    expect(
      canLoadMorePosts({
        loadingMore: false,
        hasMore: false,
        postsCount: 10,
        hasMembership: true,
      })
    ).toBe(false);

    expect(
      canLoadMorePosts({
        loadingMore: false,
        hasMore: true,
        postsCount: 0,
        hasMembership: true,
      })
    ).toBe(false);

    expect(
      canLoadMorePosts({
        loadingMore: false,
        hasMore: true,
        postsCount: 10,
        hasMembership: false,
      })
    ).toBe(false);
  });
});
