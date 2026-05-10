import { Client, Databases, ID, Permission, Query, Role } from "node-appwrite";
import fs from "node:fs";

const json = (res, status, payload) => res.json(payload, status);
const VOTE_PAGE_SIZE = 100;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = Number(status) || 500;
  }
}

const toSafeInteger = (value, fallback = 0) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
};

const parseBody = (req) => {
  if (!req?.body) return {};
  if (typeof req.body === "object") return req.body;
  if (typeof req.body !== "string") return {};

  try {
    return JSON.parse(req.body);
  } catch {
    return null;
  }
};

const readHeader = (req, key) => {
  const direct = req?.headers?.[key];
  const lower = req?.headers?.[key.toLowerCase()];
  const value = direct ?? lower;
  if (Array.isArray(value)) return String(value[0] || "").trim();
  return String(value || "").trim();
};

const requireRequesterUserId = (req) => {
  const userId = readHeader(req, "x-appwrite-user-id");
  if (!userId) {
    throw new HttpError(401, "Missing requester user id");
  }
  return userId;
};

const requirePostId = (body) => {
  const postId = typeof body?.postId === "string" ? body.postId.trim() : "";
  if (!postId) {
    throw new HttpError(400, "Missing postId");
  }
  return postId;
};

const parseOptionIndex = (body) => {
  const raw = body?.optionIndex;
  if (raw === null || raw === undefined) return null;

  if (typeof raw !== "number" || !Number.isFinite(raw) || !Number.isInteger(raw)) {
    throw new HttpError(400, "optionIndex must be an integer or null");
  }

  if (raw < 0) {
    throw new HttpError(400, "optionIndex must be >= 0");
  }

  return raw;
};

const isRunningInDocker = () => {
  if (process.env.APPWRITE_FUNCTION_RUNTIME_NAME || process.env.APPWRITE_FUNCTION_RUNTIME_VERSION) {
    return true;
  }

  try {
    if (fs.existsSync("/.dockerenv")) return true;
  } catch {
    // ignore
  }

  try {
    const cgroup = fs.readFileSync("/proc/1/cgroup", "utf8");
    return cgroup.includes("docker") || cgroup.includes("containerd");
  } catch {
    return false;
  }
};

const hexLittleEndianToIpv4 = (hex) => {
  if (typeof hex !== "string" || !/^[0-9A-Fa-f]{8}$/.test(hex)) return null;
  const b1 = parseInt(hex.slice(6, 8), 16);
  const b2 = parseInt(hex.slice(4, 6), 16);
  const b3 = parseInt(hex.slice(2, 4), 16);
  const b4 = parseInt(hex.slice(0, 2), 16);
  return [b1, b2, b3, b4].join(".");
};

const getDefaultGatewayIpv4 = () => {
  try {
    const content = fs.readFileSync("/proc/net/route", "utf8");
    const lines = content.split("\n").slice(1);
    for (const line of lines) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 3) continue;
      const destination = cols[1];
      const gateway = cols[2];
      if (destination === "00000000") {
        return hexLittleEndianToIpv4(gateway);
      }
    }
  } catch {
    // ignore
  }
  return null;
};

const normalizeEndpointForDocker = ({ endpoint, log }) => {
  let nextEndpoint = String(endpoint || "").trim();
  if (!nextEndpoint) return nextEndpoint;
  if (!isRunningInDocker()) return nextEndpoint;

  const dockerHostOverride = (
    process.env.APPWRITE_FUNCTION_DOCKER_HOST ||
    process.env.APPWRITE_DOCKER_HOST ||
    ""
  ).trim();
  const dockerGateway = getDefaultGatewayIpv4();
  const dockerHost = dockerHostOverride || dockerGateway || "host.docker.internal";

  try {
    const url = new URL(nextEndpoint);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      const originalEndpoint = nextEndpoint;
      url.hostname = dockerHost;
      nextEndpoint = url.toString();
      log?.(`[poll_vote] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
    }
  } catch {
    if (nextEndpoint.includes("localhost") || nextEndpoint.includes("127.0.0.1")) {
      const originalEndpoint = nextEndpoint;
      nextEndpoint = nextEndpoint
        .replace("://localhost", `://${dockerHost}`)
        .replace("://127.0.0.1", `://${dockerHost}`)
        .replace(/^localhost/, dockerHost)
        .replace(/^127\\.0\\.0\\.1/, dockerHost);
      log?.(`[poll_vote] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
    }
  }

  return nextEndpoint;
};

const buildClient = ({ req, log }) => {
  const rawEndpoint = (
    process.env.APPWRITE_FUNCTION_API_ENDPOINT ||
    process.env.APPWRITE_ENDPOINT ||
    ""
  ).trim();
  const endpoint = normalizeEndpointForDocker({ endpoint: rawEndpoint, log });

  const projectId = (
    process.env.APPWRITE_FUNCTION_PROJECT_ID ||
    process.env.APPWRITE_PROJECT_ID ||
    ""
  ).trim();

  const apiKey = (
    process.env.APPWRITE_API_KEY ||
    process.env.APPWRITE_FUNCTION_API_KEY ||
    req?.headers?.["x-appwrite-key"] ||
    ""
  ).trim();

  if (!endpoint) throw new Error("Missing APPWRITE_FUNCTION_API_ENDPOINT");
  if (!projectId) throw new Error("Missing APPWRITE_FUNCTION_PROJECT_ID");
  if (!apiKey) throw new Error("Missing APPWRITE_API_KEY");

  const client = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setKey(apiKey);

  client.setSelfSigned(true);
  return client;
};

const getConfig = () => {
  const databaseId = (process.env.APPWRITE_DATABASE_ID || process.env.DATABASE_ID || "").trim();
  if (!databaseId) throw new Error("Missing APPWRITE_DATABASE_ID");

  return {
    databaseId,
    postsCollectionId: (process.env.POSTS_COLLECTION_ID || "posts").trim(),
    pollsCollectionId: (process.env.POLLS_COLLECTION_ID || "polls").trim(),
    pollVotesCollectionId: (process.env.POLL_VOTES_COLLECTION_ID || "poll_votes").trim(),
    adminTeamId: (process.env.APPWRITE_ADMIN_TEAM_ID || "694453210038d44b8541").trim(),
  };
};

const isNotFoundError = (err) => {
  const code = Number(err?.code || 0);
  if (code === 404) return true;
  const message = String(err?.message || "").toLowerCase();
  return message.includes("not found") || message.includes("could not be found");
};

const isConflictError = (err) => {
  const code = Number(err?.code || 0);
  if (code === 409) return true;
  const message = String(err?.message || "").toLowerCase();
  return message.includes("already exists") || message.includes("requested id");
};

const getDocumentOrNull = async ({ databases, databaseId, collectionId, documentId }) => {
  try {
    return await databases.getDocument(databaseId, collectionId, documentId);
  } catch (err) {
    if (isNotFoundError(err)) return null;
    throw err;
  }
};

const toOptionStrings = (value) => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => String(entry ?? "").trim())
    .filter((entry) => entry.length > 0);
};

const toDateTimeMillis = (value) => {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  if (!normalized) return null;
  const timestamp = new Date(normalized).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

const isExplicitFalse = (value) => {
  if (value === false) return true;
  if (value === 0) return true;
  if (value === "0") return true;
  if (typeof value === "string" && value.trim().toLowerCase() === "false") return true;
  return false;
};

const isPollClosed = (poll, now = Date.now()) => {
  const closeTime = toDateTimeMillis(poll?.closesAt);
  if (closeTime === null) return false;
  return closeTime <= now;
};

const buildVoteDocPermissions = ({ userId, adminTeamId }) => {
  const permissions = [
    Permission.read(Role.user(userId)),
    Permission.update(Role.user(userId)),
    Permission.delete(Role.user(userId)),
  ];

  if (adminTeamId) {
    permissions.push(
      Permission.read(Role.team(adminTeamId)),
      Permission.update(Role.team(adminTeamId)),
      Permission.delete(Role.team(adminTeamId))
    );
  }

  return permissions;
};

export const listPollVotesByPostId = async ({
  databases,
  databaseId,
  pollVotesCollectionId,
  postId,
}) => {
  const allVotes = [];
  let cursorAfter = "";

  while (true) {
    const response = await databases.listDocuments(databaseId, pollVotesCollectionId, [
      Query.equal("postId", postId),
      Query.limit(VOTE_PAGE_SIZE),
      ...(cursorAfter ? [Query.cursorAfter(cursorAfter)] : []),
    ]);

    const docs = Array.isArray(response?.documents) ? response.documents : [];
    if (docs.length === 0) break;

    allVotes.push(...docs);

    if (docs.length < VOTE_PAGE_SIZE) break;

    cursorAfter = String(docs[docs.length - 1]?.$id || "").trim();
    if (!cursorAfter) break;
  }

  return allVotes;
};

export const recountPollVotesForPost = async ({
  databases,
  databaseId,
  pollVotesCollectionId,
  postId,
  optionCount,
}) => {
  const size = Math.max(0, toSafeInteger(optionCount, 0));
  const voteCounts = Array.from({ length: size }, () => 0);

  const voteDocs = await listPollVotesByPostId({
    databases,
    databaseId,
    pollVotesCollectionId,
    postId,
  });

  for (const voteDoc of voteDocs) {
    const idx = Number.isInteger(voteDoc?.optionIndex) ? voteDoc.optionIndex : -1;
    if (idx >= 0 && idx < voteCounts.length) {
      voteCounts[idx] += 1;
    }
  }

  const totalVotes = voteCounts.reduce((sum, count) => sum + count, 0);
  return { voteCounts, totalVotes };
};

export const applyVoteMutation = async ({
  databases,
  databaseId,
  pollVotesCollectionId,
  postId,
  communityId,
  userId,
  optionIndex,
  allowUnvote,
  adminTeamId,
}) => {
  const getExistingVote = async () => {
    const response = await databases.listDocuments(databaseId, pollVotesCollectionId, [
      Query.equal("postId", postId),
      Query.equal("userId", userId),
      Query.limit(1),
    ]);
    const docs = Array.isArray(response?.documents) ? response.documents : [];
    return docs[0] || null;
  };

  let existingVote = await getExistingVote();

  if (optionIndex === null) {
    if (!allowUnvote) {
      throw new HttpError(409, "Unvoting is disabled");
    }
    if (existingVote) {
      await databases.deleteDocument(databaseId, pollVotesCollectionId, existingVote.$id);
    }
    return null;
  }

  const existingOptionIndex =
    existingVote && Number.isInteger(existingVote.optionIndex)
      ? existingVote.optionIndex
      : null;

  if (!allowUnvote && existingVote) {
    throw new HttpError(409, "Vote changes are disabled");
  }

  if (allowUnvote && existingOptionIndex === optionIndex) {
    await databases.deleteDocument(databaseId, pollVotesCollectionId, existingVote.$id);
    return null;
  }

  if (existingVote) {
    await databases.updateDocument(databaseId, pollVotesCollectionId, existingVote.$id, {
      optionIndex,
    });
    return optionIndex;
  }

  try {
    await databases.createDocument(
      databaseId,
      pollVotesCollectionId,
      ID.unique(),
      {
        postId,
        communityId,
        userId,
        optionIndex,
      },
      buildVoteDocPermissions({ userId, adminTeamId })
    );
    return optionIndex;
  } catch (err) {
    if (!isConflictError(err)) throw err;

    existingVote = await getExistingVote();

    if (!existingVote) throw err;

    const retryOptionIndex =
      Number.isInteger(existingVote.optionIndex) ? existingVote.optionIndex : null;

    if (!allowUnvote && existingVote) {
      throw new HttpError(409, "Vote changes are disabled");
    }

    if (allowUnvote && retryOptionIndex === optionIndex) {
      await databases.deleteDocument(databaseId, pollVotesCollectionId, existingVote.$id);
      return null;
    }

    await databases.updateDocument(databaseId, pollVotesCollectionId, existingVote.$id, {
      optionIndex,
    });

    return optionIndex;
  }
};

export const submitVoteAction = async ({
  databases,
  config,
  userId,
  postId,
  optionIndex,
}) => {
  const post = await getDocumentOrNull({
    databases,
    databaseId: config.databaseId,
    collectionId: config.postsCollectionId,
    documentId: postId,
  });

  if (!post) {
    throw new HttpError(404, "Post not found");
  }

  if (String(post.type || "") !== "Poll") {
    throw new HttpError(400, "Post is not a poll");
  }

  const poll = await getDocumentOrNull({
    databases,
    databaseId: config.databaseId,
    collectionId: config.pollsCollectionId,
    documentId: postId,
  });

  if (!poll) {
    throw new HttpError(404, "Poll not found");
  }

  const options = toOptionStrings(poll.options);
  if (options.length < 2) {
    throw new HttpError(500, "Poll options are invalid");
  }

  if (optionIndex !== null && optionIndex >= options.length) {
    throw new HttpError(400, "optionIndex out of bounds");
  }

  if (isPollClosed(poll)) {
    throw new HttpError(409, "Poll is closed");
  }

  const allowUnvote = !isExplicitFalse(poll.allowUnvote);

  const selectedOptionIndex = await applyVoteMutation({
    databases,
    databaseId: config.databaseId,
    pollVotesCollectionId: config.pollVotesCollectionId,
    postId,
    communityId: String(poll.communityId || post.communityId || ""),
    userId,
    optionIndex,
    allowUnvote,
    adminTeamId: config.adminTeamId,
  });

  const snapshot = await recountPollVotesForPost({
    databases,
    databaseId: config.databaseId,
    pollVotesCollectionId: config.pollVotesCollectionId,
    postId,
    optionCount: options.length,
  });

  await databases.updateDocument(config.databaseId, config.pollsCollectionId, postId, {
    voteCounts: snapshot.voteCounts,
    totalVotes: snapshot.totalVotes,
  });

  return {
    ok: true,
    postId,
    selectedOptionIndex,
    voteCounts: snapshot.voteCounts,
    totalVotes: snapshot.totalVotes,
  };
};

export default async ({ req, res, log, error }) => {
  try {
    const body = parseBody(req);
    if (body === null) {
      return json(res, 400, { ok: false, error: "Invalid JSON body" });
    }

    const action = typeof body.action === "string" ? body.action.trim() : "";
    if (!action) {
      return json(res, 400, { ok: false, error: "Missing action" });
    }

    if (action !== "submitVote") {
      return json(res, 400, { ok: false, error: "Unsupported action" });
    }

    const userId = requireRequesterUserId(req);
    const postId = requirePostId(body);
    const optionIndex = parseOptionIndex(body);

    const config = getConfig();
    const client = buildClient({ req, log });
    const databases = new Databases(client);

    const result = await submitVoteAction({
      databases,
      config,
      userId,
      postId,
      optionIndex,
    });

    return json(res, 200, result);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message = String(err?.message || "Unexpected error");

    if (status >= 500) {
      error?.(`[poll_vote] ${message}`);
    } else {
      log?.(`[poll_vote] ${message}`);
    }

    return json(res, status, {
      ok: false,
      error: message,
    });
  }
};
