import {
  applyCommentIncrement,
  applyCommentDecrement,
  applyLikeToggle,
  applyShareIncrement,
  buildCommentTree,
  collectCascadeCommentIds,
  deriveInteractionFromPost,
} from "../postInteractions";

describe("postInteractions", () => {
  it("derives counters from post with sane defaults", () => {
    expect(deriveInteractionFromPost({ likeCount: 5, commentCount: 2, shareCount: 1 }, true)).toEqual({
      likeCount: 5,
      commentCount: 2,
      shareCount: 1,
      likedByMe: true,
    });

    expect(deriveInteractionFromPost({ likeCount: -10, commentCount: null, shareCount: undefined }, false)).toEqual({
      likeCount: 0,
      commentCount: 0,
      shareCount: 0,
      likedByMe: false,
    });
  });

  it("applies like toggle without going below zero", () => {
    const base = { likeCount: 1, commentCount: 0, shareCount: 0, likedByMe: false };

    expect(applyLikeToggle(base, true)).toEqual({
      likeCount: 2,
      commentCount: 0,
      shareCount: 0,
      likedByMe: true,
    });

    expect(applyLikeToggle({ ...base, likeCount: 0, likedByMe: true }, false)).toEqual({
      likeCount: 0,
      commentCount: 0,
      shareCount: 0,
      likedByMe: false,
    });
  });

  it("increments comment and share counters", () => {
    const base = { likeCount: 1, commentCount: 2, shareCount: 3, likedByMe: false };

    expect(applyCommentIncrement(base).commentCount).toBe(3);
    expect(applyCommentDecrement(base, 2).commentCount).toBe(0);
    expect(applyCommentDecrement(base, 99).commentCount).toBe(0);
    expect(applyShareIncrement(base).shareCount).toBe(4);
  });

  it("builds a nested tree for replies", () => {
    const tree = buildCommentTree([
      { $id: "c2", $createdAt: "2026-01-01T00:00:02.000Z", parentCommentId: "c1", content: "reply" },
      { $id: "c1", $createdAt: "2026-01-01T00:00:01.000Z", content: "root" },
    ]);

    expect(tree).toHaveLength(1);
    expect(tree[0].$id).toBe("c1");
    expect(tree[0].replies).toHaveLength(1);
    expect(tree[0].replies[0].$id).toBe("c2");
  });

  it("falls back to root when parent is missing", () => {
    const tree = buildCommentTree([
      { $id: "c1", $createdAt: "2026-01-01T00:00:01.000Z", parentCommentId: "unknown", content: "orphan" },
    ]);

    expect(tree).toHaveLength(1);
    expect(tree[0].$id).toBe("c1");
    expect(tree[0].replies).toHaveLength(0);
  });

  it("collects cascade ids for a parent comment branch", () => {
    const ids = collectCascadeCommentIds(
      [
        { $id: "c1", $createdAt: "2026-01-01T00:00:01.000Z" },
        { $id: "c2", $createdAt: "2026-01-01T00:00:02.000Z", parentCommentId: "c1" },
        { $id: "c3", $createdAt: "2026-01-01T00:00:03.000Z", parentCommentId: "c2" },
        { $id: "c4", $createdAt: "2026-01-01T00:00:04.000Z", parentCommentId: "c1" },
        { $id: "c5", $createdAt: "2026-01-01T00:00:05.000Z" },
      ],
      "c1"
    );

    expect(new Set(ids)).toEqual(new Set(["c1", "c2", "c3", "c4"]));
  });
});
