import test from "node:test";
import assert from "node:assert/strict";

import {
  buildCommentTree,
  getPostInteractionSummary,
  parseTopComments,
} from "../postInteractions.mjs";

test("getPostInteractionSummary clamps invalid values", () => {
  assert.deepEqual(
    getPostInteractionSummary({ likeCount: 3, commentCount: 2, shareCount: 1 }),
    { likeCount: 3, commentCount: 2, shareCount: 1 }
  );

  assert.deepEqual(
    getPostInteractionSummary({ likeCount: -2, commentCount: null, shareCount: undefined }),
    { likeCount: 0, commentCount: 0, shareCount: 0 }
  );
});

test("parseTopComments parses valid snapshots and drops invalid entries", () => {
  const parsed = parseTopComments([
    JSON.stringify({ authorName: "Alex", content: "Hello", createdAt: "2026-02-10T00:00:00.000Z" }),
    "not-json",
    JSON.stringify({ foo: "bar" }),
  ]);

  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[0], {
    authorName: "Alex",
    content: "Hello",
    createdAt: "2026-02-10T00:00:00.000Z",
    parentCommentId: null,
  });
});

test("buildCommentTree nests replies under parent", () => {
  const tree = buildCommentTree([
    { $id: "root", $createdAt: "2026-02-10T00:00:01.000Z", content: "Root" },
    { $id: "reply", $createdAt: "2026-02-10T00:00:02.000Z", parentCommentId: "root", content: "Reply" },
  ]);

  assert.equal(tree.length, 1);
  assert.equal(tree[0].$id, "root");
  assert.equal(tree[0].replies.length, 1);
  assert.equal(tree[0].replies[0].$id, "reply");
});
