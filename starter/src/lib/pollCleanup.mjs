import { Query } from "appwrite";

const DEFAULT_BATCH_SIZE = 100;

const isNotFound = (err) => {
  const code = Number(err?.code || 0);
  if (code === 404) return true;
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("not found") || msg.includes("could not be found");
};

const requireString = (value, field) => {
  const next = typeof value === "string" ? value.trim() : "";
  if (!next) throw new Error(`Missing ${field}`);
  return next;
};

/**
 * Deletes all poll vote documents associated with a given post ID in batches
 * and returns the total number of votes removed.
 */

export async function deletePollVotesByPostId({
  databases,
  databaseId,
  pollVotesCollectionId,
  postId,
  batchSize = DEFAULT_BATCH_SIZE,
}) {
  if (!databases || typeof databases.listDocuments !== "function") {
    throw new Error("Invalid databases client");
  }

  const dbId = requireString(databaseId, "databaseId");
  const votesId = requireString(pollVotesCollectionId, "pollVotesCollectionId");
  const normalizedPostId = requireString(postId, "postId");
  const size = Math.max(1, Math.min(100, Math.floor(Number(batchSize) || DEFAULT_BATCH_SIZE)));

  let deletedVotes = 0;

  while (true) {
    const response = await databases.listDocuments(dbId, votesId, [
      Query.equal("postId", normalizedPostId),
      Query.limit(size),
    ]);

    const docs = Array.isArray(response?.documents) ? response.documents : [];
    if (docs.length === 0) break;

    await Promise.all(
      docs.map((doc) => databases.deleteDocument(dbId, votesId, doc.$id))
    );

    deletedVotes += docs.length;
  }

  return deletedVotes;
}

/**
 * Removes all poll-related data for a post by deleting its vote records and
 * then deleting the poll document itself, returning a summary of what was removed.
 */

export async function cleanupPollArtifacts({
  databases,
  databaseId,
  pollsCollectionId,
  pollVotesCollectionId,
  postId,
}) {
  const dbId = requireString(databaseId, "databaseId");
  const pollsId = requireString(pollsCollectionId, "pollsCollectionId");
  const votesId = requireString(pollVotesCollectionId, "pollVotesCollectionId");
  const normalizedPostId = requireString(postId, "postId");

  const deletedVotes = await deletePollVotesByPostId({
    databases,
    databaseId: dbId,
    pollVotesCollectionId: votesId,
    postId: normalizedPostId,
  });

  let pollDeleted = false;
  try {
    await databases.deleteDocument(dbId, pollsId, normalizedPostId);
    pollDeleted = true;
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }

  return {
    postId: normalizedPostId,
    deletedVotes,
    pollDeleted,
  };
}
