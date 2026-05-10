import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanupPollArtifacts, deletePollVotesByPostId } from "../pollCleanup.mjs";

describe("pollCleanup", () => {
  it("deletes poll votes in batches and deletes poll document", async () => {
    let listCall = 0;
    const deleted = [];

    const databases = {
      listDocuments: async () => {
        listCall += 1;
        if (listCall === 1) {
          return { documents: [{ $id: "v1" }, { $id: "v2" }] };
        }
        if (listCall === 2) {
          return { documents: [{ $id: "v3" }] };
        }
        return { documents: [] };
      },
      deleteDocument: async (_db, _collection, docId) => {
        deleted.push(docId);
      },
    };

    const result = await cleanupPollArtifacts({
      databases,
      databaseId: "db",
      pollsCollectionId: "polls",
      pollVotesCollectionId: "poll_votes",
      postId: "post_1",
    });

    assert.equal(result.postId, "post_1");
    assert.equal(result.deletedVotes, 3);
    assert.equal(result.pollDeleted, true);
    assert.deepEqual(deleted, ["v1", "v2", "v3", "post_1"]);
  });

  it("ignores missing poll document and still succeeds", async () => {
    const databases = {
      listDocuments: async () => ({ documents: [] }),
      deleteDocument: async (_db, collection) => {
        if (collection === "polls") {
          const err = new Error("not found");
          err.code = 404;
          throw err;
        }
      },
    };

    const result = await cleanupPollArtifacts({
      databases,
      databaseId: "db",
      pollsCollectionId: "polls",
      pollVotesCollectionId: "poll_votes",
      postId: "post_2",
    });

    assert.equal(result.deletedVotes, 0);
    assert.equal(result.pollDeleted, false);
  });

  it("validates required inputs", async () => {
    await assert.rejects(
      () => deletePollVotesByPostId({
        databases: {},
        databaseId: "db",
        pollVotesCollectionId: "poll_votes",
        postId: "post_1",
      }),
      /Invalid databases client/
    );

    await assert.rejects(
      () => cleanupPollArtifacts({
        databases: { listDocuments: async () => ({ documents: [] }), deleteDocument: async () => {} },
        databaseId: "db",
        pollsCollectionId: "polls",
        pollVotesCollectionId: "poll_votes",
        postId: "  ",
      }),
      /Missing postId/
    );
  });
});
