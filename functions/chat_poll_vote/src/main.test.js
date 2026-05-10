import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { createPollAction, getPollStateAction, submitVoteAction } from "./main.js";

const baseConfig = {
  databaseId: "db",
  messagesCollectionId: "messages",
  shuffleGroupsCollectionId: "shuffle_groups",
  friendshipsCollectionId: "friendships",
  chatPollVotesCollectionId: "chat_poll_votes",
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

const createDeferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, resolve, reject };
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

      if (parsed?.method === "equal") {
        const attribute = String(parsed?.attribute || "");
        const values = Array.isArray(parsed.values) ? parsed.values : [];
        equals[attribute] = values.map((value) => String(value));
      }
    } catch {
      // ignore unknown query encoding
    }
  }

  return { limit, cursorAfter, equals };
};

const createInMemoryDatabases = ({
  messages = [],
  votes = [],
  shuffleGroups = [],
  friendships = [],
}) => {
  let timestampCounter = 0;
  const nextTimestamp = () => {
    timestampCounter += 1;
    return new Date(Date.UTC(2026, 0, 1, 0, 0, 0, timestampCounter)).toISOString();
  };
  const seedDocument = (doc) => {
    const createdAt = doc.$createdAt || nextTimestamp();
    const updatedAt = doc.$updatedAt || createdAt;
    return {
      $createdAt: createdAt,
      $updatedAt: updatedAt,
      ...doc,
    };
  };
  const messageMap = new Map(messages.map((doc) => [doc.$id, seedDocument(doc)]));
  const voteMap = new Map(votes.map((doc) => [doc.$id, seedDocument(doc)]));
  const shuffleGroupMap = new Map(shuffleGroups.map((doc) => [doc.$id, seedDocument(doc)]));
  const friendshipMap = new Map(friendships.map((doc) => [doc.$id, seedDocument(doc)]));
  let uniqueCounter = 0;

  const getCollectionMap = (collectionId) => {
    if (collectionId === "messages") return messageMap;
    if (collectionId === "chat_poll_votes") return voteMap;
    if (collectionId === "shuffle_groups") return shuffleGroupMap;
    if (collectionId === "friendships") return friendshipMap;
    throw new Error(`Unsupported collection: ${collectionId}`);
  };

  return {
    state: { messageMap, voteMap, shuffleGroupMap, friendshipMap },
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

        const timestamp = nextTimestamp();
        const next = {
          $id: nextDocumentId,
          $createdAt: timestamp,
          $updatedAt: timestamp,
          ...data,
        };

        if (permissions.length > 0) {
          next.$permissions = [...permissions];
        }

        collection.set(nextDocumentId, next);
        return { ...next };
      },

      async updateDocument(_dbId, collectionId, documentId, data) {
        const collection = getCollectionMap(collectionId);
        const existing = collection.get(documentId);
        if (!existing) throw createNotFoundError();

        const next = {
          ...existing,
          ...data,
          $updatedAt: nextTimestamp(),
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
              return values.includes(String(doc[attribute] ?? ""));
            });
          })
          .sort((a, b) => String(a.$id).localeCompare(String(b.$id)));

        const startIndex = cursorAfter
          ? Math.max(0, docs.findIndex((doc) => String(doc.$id) === cursorAfter) + 1)
          : 0;

        const pageDocs = docs.slice(startIndex, startIndex + limit).map((doc) => ({ ...doc }));
        return { total: docs.length, documents: pageDocs };
      },
    },
  };
};

describe("chat_poll_vote submitVote", () => {
  it("returns voter-scoped counts while keeping shared after-vote results hidden", async () => {
    const db = createInMemoryDatabases({
      messages: [{
        $id: "msg1",
        type: "poll",
        conversationId: "group1",
        communityId: "communityA",
        pollOptions: ["Tea", "Coffee"],
        pollVoteCounts: [0, 0],
        pollTotalVotes: 0,
      }],
      shuffleGroups: [{
        $id: "group1",
        active: true,
        members: ["user1", "user2"],
      }],
    });

    const result = await submitVoteAction({
      databases: db.api,
      config: baseConfig,
      userId: "user1",
      messageId: "msg1",
      optionIndex: 1,
    });

    assert.deepEqual(result, {
      ok: true,
      messageId: "msg1",
      selectedOptionIndex: 1,
      resultsVisible: true,
      voteCounts: [0, 1],
      totalVotes: 1,
    });

    assert.equal(Array.from(db.state.voteMap.values()).length, 1);
    assert.deepEqual(db.state.messageMap.get("msg1")?.pollVoteCounts, [0, 0]);
    assert.equal(db.state.messageMap.get("msg1")?.pollTotalVotes, 0);
  });

  it("rejects explicit unvote when allowUnvote is false", async () => {
    const db = createInMemoryDatabases({
      messages: [{
        $id: "msg1",
        type: "poll",
        conversationId: "group1",
        communityId: "communityA",
        pollOptions: ["Tea", "Coffee"],
        pollAllowUnvote: false,
      }],
      votes: [{
        $id: "vote1",
        messageId: "msg1",
        conversationId: "group1",
        communityId: "communityA",
        userId: "user1",
        optionIndex: 0,
      }],
      shuffleGroups: [{
        $id: "group1",
        active: true,
        members: ["user1", "user2"],
      }],
    });

    await assert.rejects(
      () => submitVoteAction({
        databases: db.api,
        config: baseConfig,
        userId: "user1",
        messageId: "msg1",
        optionIndex: null,
      }),
      (err) => {
        assert.equal(err?.status, 409);
        return true;
      }
    );
  });

  it("rejects changing an existing vote when allowUnvote is false", async () => {
    const db = createInMemoryDatabases({
      messages: [{
        $id: "msg1",
        type: "poll",
        conversationId: "group1",
        communityId: "communityA",
        pollOptions: ["Tea", "Coffee"],
        pollAllowUnvote: false,
      }],
      votes: [{
        $id: "vote1",
        messageId: "msg1",
        conversationId: "group1",
        communityId: "communityA",
        userId: "user1",
        optionIndex: 0,
      }],
      shuffleGroups: [{
        $id: "group1",
        active: true,
        members: ["user1", "user2"],
      }],
    });

    await assert.rejects(
      () => submitVoteAction({
        databases: db.api,
        config: baseConfig,
        userId: "user1",
        messageId: "msg1",
        optionIndex: 1,
      }),
      (err) => {
        assert.equal(err?.status, 409);
        return true;
      }
    );

    assert.equal(db.state.voteMap.get("vote1")?.optionIndex, 0);
  });

  it("rejects votes from non-members", async () => {
    const db = createInMemoryDatabases({
      messages: [{
        $id: "msg1",
        type: "poll",
        conversationId: "group1",
        pollOptions: ["A", "B"],
      }],
      shuffleGroups: [{
        $id: "group1",
        active: true,
        members: ["user2"],
      }],
    });

    await assert.rejects(
      () => submitVoteAction({
        databases: db.api,
        config: baseConfig,
        userId: "user1",
        messageId: "msg1",
        optionIndex: 0,
      }),
      (err) => {
        assert.equal(err?.status, 403);
        return true;
      }
    );
  });

  it("serializes concurrent vote submissions so shared totals stay current", async () => {
    const db = createInMemoryDatabases({
      messages: [{
        $id: "msg1",
        type: "poll",
        conversationId: "group1",
        communityId: "communityA",
        pollOptions: ["Tea", "Coffee"],
        pollResultsVisibility: "always",
        pollVoteCounts: [0, 0],
        pollTotalVotes: 0,
      }],
      shuffleGroups: [{
        $id: "group1",
        active: true,
        members: ["user1", "user2"],
      }],
    });
    const lockConfig = {
      ...baseConfig,
      chatPollVoteLockRetryDelayMs: 1,
      chatPollVoteLockMaxAttempts: 500,
    };
    const firstMessageUpdateStarted = createDeferred();
    const releaseFirstMessageUpdate = createDeferred();
    const secondVoteWriteStarted = createDeferred();
    const originalCreateDocument = db.api.createDocument.bind(db.api);
    const originalUpdateDocument = db.api.updateDocument.bind(db.api);
    let messageUpdateCount = 0;

    db.api.createDocument = async (databaseId, collectionId, documentId, data, permissions = []) => {
      if (
        collectionId === lockConfig.chatPollVotesCollectionId &&
        data?.messageId === "msg1" &&
        data?.userId === "user2"
      ) {
        secondVoteWriteStarted.resolve();
      }

      return originalCreateDocument(databaseId, collectionId, documentId, data, permissions);
    };

    db.api.updateDocument = async (databaseId, collectionId, documentId, data) => {
      if (collectionId === lockConfig.messagesCollectionId && documentId === "msg1") {
        messageUpdateCount += 1;
        if (messageUpdateCount === 1) {
          firstMessageUpdateStarted.resolve();
          await releaseFirstMessageUpdate.promise;
        }
      }

      return originalUpdateDocument(databaseId, collectionId, documentId, data);
    };

    const firstVotePromise = submitVoteAction({
      databases: db.api,
      config: lockConfig,
      userId: "user1",
      messageId: "msg1",
      optionIndex: 0,
    });

    await Promise.race([
      firstMessageUpdateStarted.promise,
      firstVotePromise.then(
        () => {
          throw new Error("First vote completed before the message update gate was reached");
        },
        (err) => {
          throw err;
        }
      ),
    ]);

    const secondVotePromise = submitVoteAction({
      databases: db.api,
      config: lockConfig,
      userId: "user2",
      messageId: "msg1",
      optionIndex: 1,
    });

    const secondVoteStartedWhileLocked = await Promise.race([
      secondVoteWriteStarted.promise.then(() => true),
      delay(25).then(() => false),
    ]);

    assert.equal(secondVoteStartedWhileLocked, false);

    releaseFirstMessageUpdate.resolve();

    const [firstResult, secondResult] = await Promise.all([firstVotePromise, secondVotePromise]);

    assert.deepEqual(firstResult, {
      ok: true,
      messageId: "msg1",
      selectedOptionIndex: 0,
      resultsVisible: true,
      voteCounts: [1, 0],
      totalVotes: 1,
    });
    assert.deepEqual(secondResult, {
      ok: true,
      messageId: "msg1",
      selectedOptionIndex: 1,
      resultsVisible: true,
      voteCounts: [1, 1],
      totalVotes: 2,
    });
    assert.deepEqual(db.state.messageMap.get("msg1")?.pollVoteCounts, [1, 1]);
    assert.equal(db.state.messageMap.get("msg1")?.pollTotalVotes, 2);
    assert.equal(
      Array.from(db.state.voteMap.values()).filter((doc) =>
        !String(doc.userId || "").startsWith("__chat_poll_vote_lock__:")
      ).length,
      2
    );
    assert.equal(db.state.voteMap.has("lock_msg1"), false);
  });
});

describe("chat_poll_vote createPoll", () => {
  it("creates a poll message with validated payload and derived community id", async () => {
    const closesAt = new Date(Date.now() + 60_000).toISOString();
    const db = createInMemoryDatabases({
      shuffleGroups: [{
        $id: "group1",
        active: true,
        members: ["user1", "user2"],
        communityId: "communityA",
      }],
    });

    const result = await createPollAction({
      databases: db.api,
      config: baseConfig,
      userId: "user1",
      body: {
        conversationId: "group1",
        communityId: "wrong-community",
        question: "  Best drink?  ",
        options: [" Tea ", " ", "Coffee", ""],
        resultsVisibility: "after_close",
        allowUnvote: false,
        closesAt,
      },
    });

    assert.equal(result.ok, true);
    const createdMessage = Array.from(db.state.messageMap.values())[0];
    assert.equal(createdMessage?.conversationId, "group1");
    assert.equal(createdMessage?.communityId, "communityA");
    assert.equal(createdMessage?.senderId, "user1");
    assert.equal(createdMessage?.body, "Best drink?");
    assert.equal(createdMessage?.type, "poll");
    assert.deepEqual(createdMessage?.pollOptions, ["Tea", "Coffee"]);
    assert.deepEqual(createdMessage?.pollVoteCounts, [0, 0]);
    assert.equal(createdMessage?.pollTotalVotes, 0);
    assert.equal(createdMessage?.pollResultsVisibility, "after_close");
    assert.equal(createdMessage?.pollAllowUnvote, false);
    assert.equal(createdMessage?.pollClosesAt, closesAt);
  });

  it("rejects invalid poll payloads server-side", async () => {
    const db = createInMemoryDatabases({
      shuffleGroups: [{
        $id: "group1",
        active: true,
        members: ["user1"],
        communityId: "communityA",
      }],
    });

    await assert.rejects(
      () => createPollAction({
        databases: db.api,
        config: baseConfig,
        userId: "user1",
        body: {
          conversationId: "group1",
          question: "Question",
          options: ["Only one option"],
          resultsVisibility: "after_close",
        },
      }),
      (err) => {
        assert.equal(err?.status, 400);
        assert.match(String(err?.message || ""), /at least 2 options/i);
        return true;
      }
    );
  });

  it("rejects poll creation from users outside the conversation", async () => {
    const db = createInMemoryDatabases({
      shuffleGroups: [{
        $id: "group1",
        active: true,
        members: ["user2"],
        communityId: "communityA",
      }],
    });

    await assert.rejects(
      () => createPollAction({
        databases: db.api,
        config: baseConfig,
        userId: "user1",
        body: {
          conversationId: "group1",
          question: "Question",
          options: ["One", "Two"],
        },
      }),
      (err) => {
        assert.equal(err?.status, 403);
        return true;
      }
    );
  });
});

describe("chat_poll_vote getPollState", () => {
  it("hides after-vote results from non-voters but reveals them to voters", async () => {
    const db = createInMemoryDatabases({
      messages: [{
        $id: "msg1",
        type: "poll",
        conversationId: "group1",
        communityId: "communityA",
        pollOptions: ["Tea", "Coffee"],
        pollVoteCounts: [0, 0],
        pollTotalVotes: 0,
        pollResultsVisibility: "after_vote",
      }],
      votes: [{
        $id: "vote1",
        messageId: "msg1",
        conversationId: "group1",
        communityId: "communityA",
        userId: "user1",
        optionIndex: 1,
      }],
      shuffleGroups: [{
        $id: "group1",
        active: true,
        members: ["user1", "user2"],
      }],
    });

    const hiddenState = await getPollStateAction({
      databases: db.api,
      config: baseConfig,
      userId: "user2",
      messageId: "msg1",
    });

    assert.deepEqual(hiddenState, {
      ok: true,
      messageId: "msg1",
      selectedOptionIndex: null,
      resultsVisible: false,
      voteCounts: [0, 0],
      totalVotes: 0,
    });

    const visibleState = await getPollStateAction({
      databases: db.api,
      config: baseConfig,
      userId: "user1",
      messageId: "msg1",
    });

    assert.deepEqual(visibleState, {
      ok: true,
      messageId: "msg1",
      selectedOptionIndex: 1,
      resultsVisible: true,
      voteCounts: [0, 1],
      totalVotes: 1,
    });

    assert.deepEqual(db.state.messageMap.get("msg1")?.pollVoteCounts, [0, 0]);
    assert.equal(db.state.messageMap.get("msg1")?.pollTotalVotes, 0);
  });

  it("allows admin override to see restricted results without making them public", async () => {
    const db = createInMemoryDatabases({
      messages: [{
        $id: "msg1",
        type: "poll",
        conversationId: "group1",
        communityId: "communityA",
        pollOptions: ["Tea", "Coffee"],
        pollVoteCounts: [0, 0],
        pollTotalVotes: 0,
        pollResultsVisibility: "after_vote",
      }],
      votes: [{
        $id: "vote1",
        messageId: "msg1",
        conversationId: "group1",
        communityId: "communityA",
        userId: "user1",
        optionIndex: 0,
      }],
      shuffleGroups: [{
        $id: "group1",
        active: true,
        members: ["user1", "user2"],
      }],
    });

    const teams = {
      async listMemberships(teamId) {
        assert.equal(teamId, baseConfig.adminTeamId);
        return {
          memberships: [{ userId: "admin1" }],
        };
      },
    };

    const result = await getPollStateAction({
      databases: db.api,
      teams,
      config: baseConfig,
      userId: "admin1",
      messageId: "msg1",
      allowAdminOverride: true,
    });

    assert.deepEqual(result, {
      ok: true,
      messageId: "msg1",
      selectedOptionIndex: null,
      resultsVisible: true,
      voteCounts: [1, 0],
      totalVotes: 1,
    });

    assert.deepEqual(db.state.messageMap.get("msg1")?.pollVoteCounts, [0, 0]);
    assert.equal(db.state.messageMap.get("msg1")?.pollTotalVotes, 0);
  });

  it("does not allow non-admin users to bypass visibility with admin override", async () => {
    const db = createInMemoryDatabases({
      messages: [{
        $id: "msg1",
        type: "poll",
        conversationId: "group1",
        communityId: "communityA",
        pollOptions: ["Tea", "Coffee"],
        pollResultsVisibility: "after_vote",
      }],
      votes: [{
        $id: "vote1",
        messageId: "msg1",
        conversationId: "group1",
        communityId: "communityA",
        userId: "user1",
        optionIndex: 0,
      }],
      shuffleGroups: [{
        $id: "group1",
        active: true,
        members: ["user1"],
      }],
    });

    const teams = {
      async listMemberships() {
        return {
          memberships: [{ userId: "admin1" }],
        };
      },
    };

    await assert.rejects(
      () => getPollStateAction({
        databases: db.api,
        teams,
        config: baseConfig,
        userId: "user2",
        messageId: "msg1",
        allowAdminOverride: true,
      }),
      (err) => {
        assert.equal(err?.status, 403);
        return true;
      }
    );
  });
});
