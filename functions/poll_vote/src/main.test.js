import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  recountPollVotesForPost,
  submitVoteAction,
} from "./main.js";

const baseConfig = {
  databaseId: "db",
  postsCollectionId: "posts",
  pollsCollectionId: "polls",
  pollVotesCollectionId: "poll_votes",
  adminTeamId: "admins_team",
};

const createNotFoundError = () => {
  const err = new Error("Document not found");
  err.code = 404;
  return err;
};

const createConflictError = () => {
  const err = new Error("Document with the requested ID already exists");
  err.code = 409;
  return err;
};

const parseQueryValues = (queries = []) => {
  let limit = 100;
  let cursorAfter = "";
  const equals = {};

  for (const query of queries) {
    const text = String(query || "").trim();
    if (!text) continue;

    try {
      const parsed = JSON.parse(text);
      if (parsed?.method === "limit") {
        const value = Number(parsed?.values?.[0]);
        if (Number.isFinite(value) && value > 0) {
          limit = Math.floor(value);
        }
      }

      if (parsed?.method === "cursorAfter") {
        cursorAfter = String(parsed?.values?.[0] || "");
      }

      if (parsed?.method === "equal" && parsed?.attribute === "postId") {
        const values = Array.isArray(parsed.values) ? parsed.values : [];
        equals.postId = values.map((value) => String(value));
      }

      if (parsed?.method === "equal" && parsed?.attribute === "userId") {
        const values = Array.isArray(parsed.values) ? parsed.values : [];
        equals.userId = values.map((value) => String(value));
      }
    } catch {
      // ignore unknown query encoding
    }
  }

  return { limit, cursorAfter, equals };
};

const createInMemoryDatabases = ({ posts = [], polls = [], votes = [] }) => {
  const postMap = new Map(posts.map((doc) => [doc.$id, { ...doc }]));
  const pollMap = new Map(polls.map((doc) => [doc.$id, { ...doc }]));
  const voteMap = new Map(votes.map((doc) => [doc.$id, { ...doc }]));
  let uniqueCounter = 0;

  const getCollectionMap = (collectionId) => {
    if (collectionId === "posts") return postMap;
    if (collectionId === "polls") return pollMap;
    if (collectionId === "poll_votes") return voteMap;
    throw new Error(`Unsupported collection: ${collectionId}`);
  };

  return {
    state: { postMap, pollMap, voteMap },
    api: {
      async getDocument(_dbId, collectionId, documentId) {
        const collection = getCollectionMap(collectionId);
        const doc = collection.get(documentId);
        if (!doc) throw createNotFoundError();
        return { ...doc };
      },

      async createDocument(_dbId, collectionId, documentId, data, permissions = []) {
        const collection = getCollectionMap(collectionId);
        let nextDocumentId = String(documentId || "").trim();
        if (!nextDocumentId || nextDocumentId === "unique()") {
          uniqueCounter += 1;
          nextDocumentId = `generated_${uniqueCounter}`;
        }

        if (collection.has(nextDocumentId)) {
          throw createConflictError();
        }

        const next = {
          $id: nextDocumentId,
          ...data,
        };

        if (permissions.length > 0) {
          next.$permissions = [...permissions];
        }

        collection.set(documentId, next);
        return { ...next };
      },

      async updateDocument(_dbId, collectionId, documentId, data) {
        const collection = getCollectionMap(collectionId);
        const existing = collection.get(documentId);
        if (!existing) throw createNotFoundError();

        const next = {
          ...existing,
          ...data,
        };

        collection.set(documentId, next);
        return { ...next };
      },

      async deleteDocument(_dbId, collectionId, documentId) {
        const collection = getCollectionMap(collectionId);
        if (!collection.has(documentId)) throw createNotFoundError();
        collection.delete(documentId);
      },

      async listDocuments(_dbId, collectionId, queries = []) {
        const collection = getCollectionMap(collectionId);
        const { limit, cursorAfter, equals } = parseQueryValues(queries);

        const docs = Array.from(collection.values())
          .filter((doc) => {
            const attributes = Object.keys(equals);
            if (attributes.length === 0) return true;
            return attributes.every((attribute) => {
              const values = equals[attribute];
              if (!Array.isArray(values) || values.length === 0) return true;
              return values.includes(String(doc[attribute] || ""));
            });
          })
          .sort((a, b) => String(a.$id).localeCompare(String(b.$id)));
        const startIndex = cursorAfter
          ? Math.max(0, docs.findIndex((doc) => String(doc.$id) === cursorAfter) + 1)
          : 0;

        const pageDocs = docs.slice(startIndex, startIndex + limit).map((doc) => ({ ...doc }));
        return {
          total: docs.length,
          documents: pageDocs,
        };
      },
    },
  };
};

describe("poll_vote submitVote", () => {
  it("creates a vote when user has no existing vote", async () => {
    const db = createInMemoryDatabases({
      posts: [{ $id: "post1", type: "Poll", communityId: "communityA" }],
      polls: [{
        $id: "post1",
        communityId: "communityA",
        authorId: "admin1",
        title: "Favorite color?",
        options: ["Red", "Blue", "Green"],
        voteCounts: [0, 0, 0],
        totalVotes: 0,
      }],
    });

    const result = await submitVoteAction({
      databases: db.api,
      config: baseConfig,
      userId: "user1",
      postId: "post1",
      optionIndex: 1,
    });

    assert.deepEqual(result, {
      ok: true,
      postId: "post1",
      selectedOptionIndex: 1,
      voteCounts: [0, 1, 0],
      totalVotes: 1,
    });

    const createdVote = Array.from(db.state.voteMap.values()).find((vote) => vote.userId === "user1");
    assert.equal(createdVote?.optionIndex, 1);
    assert.equal(db.state.pollMap.get("post1")?.totalVotes, 1);
  });

  it("switches vote when selecting a different option", async () => {
    const db = createInMemoryDatabases({
      posts: [{ $id: "post1", type: "Poll", communityId: "communityA" }],
      polls: [{
        $id: "post1",
        communityId: "communityA",
        authorId: "admin1",
        title: "Favorite color?",
        options: ["Red", "Blue"],
        voteCounts: [1, 0],
        totalVotes: 1,
      }],
      votes: [{
        $id: "post1_user1",
        postId: "post1",
        communityId: "communityA",
        userId: "user1",
        optionIndex: 0,
      }],
    });

    const result = await submitVoteAction({
      databases: db.api,
      config: baseConfig,
      userId: "user1",
      postId: "post1",
      optionIndex: 1,
    });

    assert.equal(result.selectedOptionIndex, 1);
    assert.deepEqual(result.voteCounts, [0, 1]);
    assert.equal(result.totalVotes, 1);
    const switchedVote = Array.from(db.state.voteMap.values()).find((vote) => vote.userId === "user1");
    assert.equal(switchedVote?.optionIndex, 1);
  });

  it("unvotes when selecting the same option again", async () => {
    const db = createInMemoryDatabases({
      posts: [{ $id: "post1", type: "Poll", communityId: "communityA" }],
      polls: [{
        $id: "post1",
        communityId: "communityA",
        authorId: "admin1",
        title: "Favorite color?",
        options: ["Red", "Blue"],
        voteCounts: [0, 1],
        totalVotes: 1,
      }],
      votes: [{
        $id: "post1_user1",
        postId: "post1",
        communityId: "communityA",
        userId: "user1",
        optionIndex: 1,
      }],
    });

    const result = await submitVoteAction({
      databases: db.api,
      config: baseConfig,
      userId: "user1",
      postId: "post1",
      optionIndex: 1,
    });

    assert.equal(result.selectedOptionIndex, null);
    assert.deepEqual(result.voteCounts, [0, 0]);
    assert.equal(result.totalVotes, 0);
    const hasVoteAfterUnvote = Array.from(db.state.voteMap.values()).some((vote) => vote.userId === "user1");
    assert.equal(hasVoteAfterUnvote, false);
  });

  it("unvotes when optionIndex is null", async () => {
    const db = createInMemoryDatabases({
      posts: [{ $id: "post1", type: "Poll", communityId: "communityA" }],
      polls: [{
        $id: "post1",
        communityId: "communityA",
        authorId: "admin1",
        title: "Favorite color?",
        options: ["Red", "Blue"],
        voteCounts: [1, 0],
        totalVotes: 1,
      }],
      votes: [{
        $id: "post1_user1",
        postId: "post1",
        communityId: "communityA",
        userId: "user1",
        optionIndex: 0,
      }],
    });

    const result = await submitVoteAction({
      databases: db.api,
      config: baseConfig,
      userId: "user1",
      postId: "post1",
      optionIndex: null,
    });

    assert.equal(result.selectedOptionIndex, null);
    assert.deepEqual(result.voteCounts, [0, 0]);
    assert.equal(result.totalVotes, 0);
    const hasVoteAfterNullUnvote = Array.from(db.state.voteMap.values()).some((vote) => vote.userId === "user1");
    assert.equal(hasVoteAfterNullUnvote, false);
  });

  it("rejects explicit unvote when allowUnvote is false", async () => {
    const db = createInMemoryDatabases({
      posts: [{ $id: "post1", type: "Poll", communityId: "communityA" }],
      polls: [{
        $id: "post1",
        communityId: "communityA",
        authorId: "admin1",
        title: "Favorite color?",
        options: ["Red", "Blue"],
        voteCounts: [1, 0],
        totalVotes: 1,
        allowUnvote: false,
      }],
      votes: [{
        $id: "post1_user1",
        postId: "post1",
        communityId: "communityA",
        userId: "user1",
        optionIndex: 0,
      }],
    });

    await assert.rejects(
      () => submitVoteAction({
        databases: db.api,
        config: baseConfig,
        userId: "user1",
        postId: "post1",
        optionIndex: null,
      }),
      /Unvoting is disabled/
    );

    const preservedVote = Array.from(db.state.voteMap.values()).find((vote) => vote.userId === "user1");
    assert.equal(preservedVote?.optionIndex, 0);
  });

  it("rejects changing an existing vote when allowUnvote is false", async () => {
    const db = createInMemoryDatabases({
      posts: [{ $id: "post1", type: "Poll", communityId: "communityA" }],
      polls: [{
        $id: "post1",
        communityId: "communityA",
        authorId: "admin1",
        title: "Favorite color?",
        options: ["Red", "Blue"],
        voteCounts: [1, 0],
        totalVotes: 1,
        allowUnvote: false,
      }],
      votes: [{
        $id: "post1_user1",
        postId: "post1",
        communityId: "communityA",
        userId: "user1",
        optionIndex: 0,
      }],
    });

    await assert.rejects(
      () => submitVoteAction({
        databases: db.api,
        config: baseConfig,
        userId: "user1",
        postId: "post1",
        optionIndex: 1,
      }),
      /Vote changes are disabled/
    );

    const preservedVote = Array.from(db.state.voteMap.values()).find((vote) => vote.userId === "user1");
    assert.equal(preservedVote?.optionIndex, 0);
  });

  it("rejects invalid option index", async () => {
    const db = createInMemoryDatabases({
      posts: [{ $id: "post1", type: "Poll", communityId: "communityA" }],
      polls: [{
        $id: "post1",
        communityId: "communityA",
        authorId: "admin1",
        title: "Favorite color?",
        options: ["Red", "Blue"],
        voteCounts: [0, 0],
        totalVotes: 0,
      }],
    });

    await assert.rejects(
      () => submitVoteAction({
        databases: db.api,
        config: baseConfig,
        userId: "user1",
        postId: "post1",
        optionIndex: 5,
      }),
      /out of bounds/
    );
  });

  it("rejects non-poll posts and missing poll docs", async () => {
    const nonPollDb = createInMemoryDatabases({
      posts: [{ $id: "post1", type: "Article", communityId: "communityA" }],
    });

    await assert.rejects(
      () => submitVoteAction({
        databases: nonPollDb.api,
        config: baseConfig,
        userId: "user1",
        postId: "post1",
        optionIndex: 0,
      }),
      /not a poll/
    );

    const missingPollDb = createInMemoryDatabases({
      posts: [{ $id: "post2", type: "Poll", communityId: "communityA" }],
    });

    await assert.rejects(
      () => submitVoteAction({
        databases: missingPollDb.api,
        config: baseConfig,
        userId: "user1",
        postId: "post2",
        optionIndex: 0,
      }),
      /Poll not found/
    );
  });

  it("rejects vote mutation when poll is closed", async () => {
    const db = createInMemoryDatabases({
      posts: [{ $id: "post1", type: "Poll", communityId: "communityA" }],
      polls: [{
        $id: "post1",
        communityId: "communityA",
        authorId: "admin1",
        title: "Favorite color?",
        options: ["Red", "Blue"],
        voteCounts: [1, 0],
        totalVotes: 1,
        closesAt: "2000-01-01T00:00:00.000Z",
      }],
      votes: [{
        $id: "vote_1",
        postId: "post1",
        communityId: "communityA",
        userId: "user1",
        optionIndex: 0,
      }],
    });

    await assert.rejects(
      () => submitVoteAction({
        databases: db.api,
        config: baseConfig,
        userId: "user1",
        postId: "post1",
        optionIndex: 1,
      }),
      /Poll is closed/
    );

    const unchangedVote = Array.from(db.state.voteMap.values()).find((vote) => vote.userId === "user1");
    assert.equal(unchangedVote?.optionIndex, 0);
  });

  it("recounts votes correctly with pagination over 100 docs", async () => {
    const voteDocs = Array.from({ length: 205 }, (_, idx) => ({
      $id: `vote_${String(idx + 1).padStart(3, "0")}`,
      postId: "post1",
      communityId: "communityA",
      userId: `user${idx + 1}`,
      optionIndex: idx % 3,
    }));

    const db = createInMemoryDatabases({ votes: voteDocs });

    const snapshot = await recountPollVotesForPost({
      databases: db.api,
      databaseId: baseConfig.databaseId,
      pollVotesCollectionId: baseConfig.pollVotesCollectionId,
      postId: "post1",
      optionCount: 3,
    });

    assert.equal(snapshot.totalVotes, 205);
    assert.deepEqual(snapshot.voteCounts, [69, 68, 68]);
  });
});
