import { Client, Databases, ID, Permission, Query, Role, Teams } from "node-appwrite";
import fs from "node:fs";

const json = (res, status, payload) => res.json(payload, status);
const VOTE_PAGE_SIZE = 100;
const LOCK_USER_ID_PREFIX = "__chat_poll_vote_lock__:";
const DEFAULT_LOCK_TTL_MS = 15000;
const DEFAULT_LOCK_MAX_ATTEMPTS = 40;
const DEFAULT_LOCK_RETRY_DELAY_MS = 25;
const CHAT_POLL_QUESTION_MAX_LENGTH = 280;
const CHAT_POLL_OPTION_MAX_LENGTH = 240;
const CHAT_POLL_MIN_OPTIONS = 2;
const CHAT_POLL_MAX_OPTIONS = 6;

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

const toBoundedInteger = (value, fallback, min = 0) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.floor(numeric));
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

const requireMessageId = (body) => {
  const messageId = typeof body?.messageId === "string" ? body.messageId.trim() : "";
  if (!messageId) {
    throw new HttpError(400, "Missing messageId");
  }
  return messageId;
};

const requireConversationId = (body) => {
  const conversationId =
    typeof body?.conversationId === "string" ? body.conversationId.trim() : "";
  if (!conversationId) {
    throw new HttpError(400, "Missing conversationId");
  }
  return conversationId;
};

const parseAdminOverride = (body) => body?.adminOverride === true;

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

const normalizePollQuestion = (body) => {
  const raw =
    typeof body?.question === "string"
      ? body.question
      : typeof body?.body === "string"
        ? body.body
        : "";
  return raw.trim();
};

const normalizePollOptions = (body) => {
  const rawOptions = Array.isArray(body?.options)
    ? body.options
    : Array.isArray(body?.pollOptions)
      ? body.pollOptions
      : [];

  return rawOptions
    .map((entry) => String(entry ?? "").trim())
    .filter((entry) => entry.length > 0)
    .slice(0, CHAT_POLL_MAX_OPTIONS);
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
      log?.(`[chat_poll_vote] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
    }
  } catch {
    if (nextEndpoint.includes("localhost") || nextEndpoint.includes("127.0.0.1")) {
      const originalEndpoint = nextEndpoint;
      nextEndpoint = nextEndpoint
        .replace("://localhost", `://${dockerHost}`)
        .replace("://127.0.0.1", `://${dockerHost}`)
        .replace(/^localhost/, dockerHost)
        .replace(/^127\\.0\\.0\\.1/, dockerHost);
      log?.(`[chat_poll_vote] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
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
    messagesCollectionId: (process.env.MESSAGES_COLLECTION_ID || "messages").trim(),
    shuffleGroupsCollectionId: (process.env.SHUFFLE_GROUPS_COLLECTION_ID || "shuffle_groups").trim(),
    friendshipsCollectionId: (process.env.FRIENDSHIPS_COLLECTION_ID || "friendships").trim(),
    chatPollVotesCollectionId: (process.env.CHAT_POLL_VOTES_COLLECTION_ID || "chat_poll_votes").trim(),
    adminTeamId: (process.env.APPWRITE_ADMIN_TEAM_ID || "694453210038d44b8541").trim(),
    chatPollVoteLockTtlMs: toBoundedInteger(
      process.env.CHAT_POLL_VOTE_LOCK_TTL_MS,
      DEFAULT_LOCK_TTL_MS,
      1
    ),
    chatPollVoteLockMaxAttempts: toBoundedInteger(
      process.env.CHAT_POLL_VOTE_LOCK_MAX_ATTEMPTS,
      DEFAULT_LOCK_MAX_ATTEMPTS,
      1
    ),
    chatPollVoteLockRetryDelayMs: toBoundedInteger(
      process.env.CHAT_POLL_VOTE_LOCK_RETRY_DELAY_MS,
      DEFAULT_LOCK_RETRY_DELAY_MS,
      0
    ),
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

const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, toBoundedInteger(ms, 0, 0)));
  });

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
  if (value instanceof Date) {
    const timestamp = value.getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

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

const isPollClosed = (message, now = Date.now()) => {
  const closeTime = toDateTimeMillis(message?.pollClosesAt);
  if (closeTime === null) return false;
  return closeTime <= now;
};

const normalizeResultsVisibility = (value) => {
  const normalized = String(value || "after_vote").trim().toLowerCase();
  if (normalized === "always" || normalized === "after_close" || normalized === "after_vote") {
    return normalized;
  }
  return "after_vote";
};

const parsePollResultsVisibility = (body) => {
  const raw =
    body?.resultsVisibility ??
    body?.pollResultsVisibility ??
    "after_vote";
  const normalized = String(raw || "after_vote").trim().toLowerCase();

  if (normalized === "always" || normalized === "after_close" || normalized === "after_vote") {
    return normalized;
  }

  throw new HttpError(400, "Invalid poll results visibility");
};

const parsePollAllowUnvote = (body) =>
  !isExplicitFalse(body?.allowUnvote ?? body?.pollAllowUnvote);

const parsePollClosesAt = (body) => {
  const raw = body?.closesAt ?? body?.pollClosesAt;
  if (raw === null || raw === undefined) return null;

  if (raw instanceof Date) {
    const timestamp = raw.getTime();
    if (!Number.isFinite(timestamp)) {
      throw new HttpError(400, "Invalid poll close time");
    }
    if (timestamp <= Date.now()) {
      throw new HttpError(400, "Close time has already passed. Please pick a future time.");
    }
    return new Date(timestamp).toISOString();
  }

  if (typeof raw !== "string") {
    throw new HttpError(400, "Invalid poll close time");
  }

  const normalized = raw.trim();
  if (!normalized) return null;

  const timestamp = toDateTimeMillis(normalized);
  if (timestamp === null) {
    throw new HttpError(400, "Invalid poll close time");
  }
  if (timestamp <= Date.now()) {
    throw new HttpError(400, "Close time has already passed. Please pick a future time.");
  }

  return new Date(timestamp).toISOString();
};

const validateCreatePollPayload = (body) => {
  const question = normalizePollQuestion(body);
  if (!question) {
    throw new HttpError(400, "Poll question is required.");
  }
  if (question.length > CHAT_POLL_QUESTION_MAX_LENGTH) {
    throw new HttpError(400, "Poll question must be 280 characters or fewer.");
  }

  const options = normalizePollOptions(body);
  if (options.length < CHAT_POLL_MIN_OPTIONS) {
    throw new HttpError(400, "Poll must have at least 2 options.");
  }
  const hasOverLengthOption = options.some((option) => option.length > CHAT_POLL_OPTION_MAX_LENGTH);
  if (hasOverLengthOption) {
    throw new HttpError(400, "Each poll option must be 240 characters or fewer.");
  }

  const resultsVisibility = parsePollResultsVisibility(body);
  const closesAt = parsePollClosesAt(body);
  if (resultsVisibility === "after_close" && !closesAt) {
    throw new HttpError(400, "Set a close time when results visibility is 'After close'.");
  }

  return {
    question,
    options,
    allowUnvote: parsePollAllowUnvote(body),
    resultsVisibility,
    closesAt,
  };
};

const getSelectedOptionIndex = (voteDoc) => {
  if (!voteDoc || !Number.isInteger(voteDoc.optionIndex)) return null;
  return voteDoc.optionIndex;
};

const buildHiddenVoteSnapshot = (optionCount) => ({
  voteCounts: Array.from({ length: Math.max(0, toSafeInteger(optionCount, 0)) }, () => 0),
  totalVotes: 0,
});

const canViewerSeeResults = ({
  resultsVisibility,
  pollClosed,
  selectedOptionIndex,
}) => {
  if (resultsVisibility === "always") return true;
  if (resultsVisibility === "after_close") return pollClosed;
  return selectedOptionIndex !== null;
};

const buildViewerVoteSnapshot = ({
  resultsVisibility,
  pollClosed,
  selectedOptionIndex,
  snapshot,
  optionCount,
}) =>
  canViewerSeeResults({ resultsVisibility, pollClosed, selectedOptionIndex })
    ? snapshot
    : buildHiddenVoteSnapshot(optionCount);

const buildPublicVoteSnapshot = ({
  resultsVisibility,
  pollClosed,
  snapshot,
  optionCount,
}) =>
  resultsVisibility === "always" || (resultsVisibility === "after_close" && pollClosed)
    ? snapshot
    : buildHiddenVoteSnapshot(optionCount);

const snapshotsEqual = (left, right) => {
  const leftCounts = Array.isArray(left?.voteCounts) ? left.voteCounts : [];
  const rightCounts = Array.isArray(right?.voteCounts) ? right.voteCounts : [];
  if (toSafeInteger(left?.totalVotes, 0) !== toSafeInteger(right?.totalVotes, 0)) return false;
  if (leftCounts.length !== rightCounts.length) return false;
  for (let idx = 0; idx < leftCounts.length; idx += 1) {
    if (toSafeInteger(leftCounts[idx], 0) !== toSafeInteger(rightCounts[idx], 0)) return false;
  }
  return true;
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

const getVoteLockDocumentId = (messageId) => `lock_${String(messageId || "").trim()}`;

const getVoteLockUserId = (messageId) => `${LOCK_USER_ID_PREFIX}${String(messageId || "").trim()}`;

const isVoteLockDoc = (voteDoc) =>
  String(voteDoc?.userId || "").startsWith(LOCK_USER_ID_PREFIX);

const getStoredPublicVoteSnapshot = ({
  message,
  optionCount,
}) => {
  const hiddenSnapshot = buildHiddenVoteSnapshot(optionCount);

  return {
    voteCounts: Array.isArray(message?.pollVoteCounts)
      ? hiddenSnapshot.voteCounts.map((_count, idx) => toSafeInteger(message.pollVoteCounts[idx], 0))
      : hiddenSnapshot.voteCounts,
    totalVotes: toSafeInteger(message?.pollTotalVotes, 0),
  };
};

const deleteDocumentQuiet = async ({
  databases,
  databaseId,
  collectionId,
  documentId,
}) => {
  try {
    await databases.deleteDocument(databaseId, collectionId, documentId);
  } catch (err) {
    if (!isNotFoundError(err)) throw err;
  }
};

const getVoteLockTimestampMs = (lockDoc) =>
  toDateTimeMillis(lockDoc?.$updatedAt) ?? toDateTimeMillis(lockDoc?.$createdAt);

const withMessageVoteLock = async ({
  databases,
  config,
  message,
  action,
}) => {
  const lockDocumentId = getVoteLockDocumentId(message?.$id);
  const lockUserId = getVoteLockUserId(message?.$id);
  const maxAttempts = toBoundedInteger(
    config?.chatPollVoteLockMaxAttempts,
    DEFAULT_LOCK_MAX_ATTEMPTS,
    1
  );
  const retryDelayMs = toBoundedInteger(
    config?.chatPollVoteLockRetryDelayMs,
    DEFAULT_LOCK_RETRY_DELAY_MS,
    0
  );
  const lockTtlMs = toBoundedInteger(
    config?.chatPollVoteLockTtlMs,
    DEFAULT_LOCK_TTL_MS,
    1
  );
  let lockAcquired = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await databases.createDocument(
        config.databaseId,
        config.chatPollVotesCollectionId,
        lockDocumentId,
        {
          messageId: String(message?.$id || ""),
          conversationId: String(message?.conversationId || ""),
          communityId: message?.communityId ?? null,
          userId: lockUserId,
          optionIndex: 0,
        }
      );
      lockAcquired = true;
      break;
    } catch (err) {
      if (!isConflictError(err)) throw err;

      const existingLock = await getDocumentOrNull({
        databases,
        databaseId: config.databaseId,
        collectionId: config.chatPollVotesCollectionId,
        documentId: lockDocumentId,
      });
      const lockTimestampMs = getVoteLockTimestampMs(existingLock);
      const lockExpired =
        lockTimestampMs !== null && Date.now() - lockTimestampMs >= lockTtlMs;

      if (lockExpired) {
        await deleteDocumentQuiet({
          databases,
          databaseId: config.databaseId,
          collectionId: config.chatPollVotesCollectionId,
          documentId: lockDocumentId,
        });
        continue;
      }

      if (attempt >= maxAttempts) {
        throw new HttpError(409, "Poll vote is busy. Please retry.");
      }

      await sleep(retryDelayMs);
    }
  }

  if (!lockAcquired) {
    throw new HttpError(409, "Poll vote is busy. Please retry.");
  }

  try {
    return await action();
  } finally {
    await deleteDocumentQuiet({
      databases,
      databaseId: config.databaseId,
      collectionId: config.chatPollVotesCollectionId,
      documentId: lockDocumentId,
    });
  }
};

const isUserInAdminTeam = async ({ teams, adminTeamId, userId }) => {
  const normalizedTeamId = String(adminTeamId || "").trim();
  const normalizedUserId = String(userId || "").trim();

  if (!teams || !normalizedTeamId || !normalizedUserId) {
    return false;
  }

  try {
    const response = await teams.listMemberships(normalizedTeamId, [
      Query.equal("userId", normalizedUserId),
      Query.limit(1),
    ]);
    const memberships = Array.isArray(response?.memberships) ? response.memberships : [];
    return memberships.some((membership) => {
      const membershipUserId = String(
        membership?.userId ||
          membership?.user?.$id ||
          membership?.user?.id ||
          ""
      ).trim();
      return membershipUserId === normalizedUserId;
    });
  } catch {
    return false;
  }
};

const getConversationContextForUser = async ({ databases, config, conversationId, userId }) => {
  const group = await getDocumentOrNull({
    databases,
    databaseId: config.databaseId,
    collectionId: config.shuffleGroupsCollectionId,
    documentId: conversationId,
  });

  if (group) {
    const isActive = group.active !== false;
    const members = Array.isArray(group.members) ? group.members.map((m) => String(m)) : [];
    if (!isActive || !members.includes(userId)) {
      throw new HttpError(403, "Not allowed to vote in this conversation");
    }
    return {
      kind: "group",
      communityId: group.communityId ?? null,
    };
  }

  const friendship = await getDocumentOrNull({
    databases,
    databaseId: config.databaseId,
    collectionId: config.friendshipsCollectionId,
    documentId: conversationId,
  });

  if (friendship) {
    const status = String(friendship.status || "").toLowerCase();
    const userA = String(friendship.userA || "");
    const userB = String(friendship.userB || "");
    if (status !== "accepted" || (userA !== userId && userB !== userId)) {
      throw new HttpError(403, "Not allowed to vote in this conversation");
    }
    return {
      kind: "friendship",
      communityId: null,
    };
  }

  throw new HttpError(404, "Conversation not found");
};

const requireConversationMembership = async ({ databases, config, conversationId, userId }) => {
  await getConversationContextForUser({
    databases,
    config,
    conversationId,
    userId,
  });
};

export const listVotesByMessageId = async ({
  databases,
  config,
  messageId,
}) => {
  const allVotes = [];
  let cursorAfter = "";

  while (true) {
    const response = await databases.listDocuments(config.databaseId, config.chatPollVotesCollectionId, [
      Query.equal("messageId", messageId),
      Query.limit(VOTE_PAGE_SIZE),
      ...(cursorAfter ? [Query.cursorAfter(cursorAfter)] : []),
    ]);

    const docs = Array.isArray(response?.documents) ? response.documents : [];
    if (docs.length === 0) break;

    allVotes.push(...docs.filter((doc) => !isVoteLockDoc(doc)));

    if (docs.length < VOTE_PAGE_SIZE) break;

    cursorAfter = String(docs[docs.length - 1]?.$id || "").trim();
    if (!cursorAfter) break;
  }

  return allVotes;
};

export const recountVotesForMessage = async ({
  databases,
  config,
  messageId,
  optionCount,
}) => {
  const size = Math.max(0, toSafeInteger(optionCount, 0));
  const voteCounts = Array.from({ length: size }, () => 0);

  const voteDocs = await listVotesByMessageId({ databases, config, messageId });

  for (const voteDoc of voteDocs) {
    const idx = Number.isInteger(voteDoc?.optionIndex) ? voteDoc.optionIndex : -1;
    if (idx >= 0 && idx < voteCounts.length) {
      voteCounts[idx] += 1;
    }
  }

  const totalVotes = voteCounts.reduce((sum, count) => sum + count, 0);
  return { voteCounts, totalVotes };
};

const getExistingVote = async ({
  databases,
  config,
  messageId,
  userId,
}) => {
  const response = await databases.listDocuments(config.databaseId, config.chatPollVotesCollectionId, [
    Query.equal("messageId", messageId),
    Query.equal("userId", userId),
    Query.limit(1),
  ]);
  const docs = Array.isArray(response?.documents) ? response.documents : [];
  return docs[0] || null;
};

export const applyVoteMutation = async ({
  databases,
  config,
  message,
  userId,
  optionIndex,
}) => {
  let existingVote = await getExistingVote({
    databases,
    config,
    messageId: message.$id,
    userId,
  });
  const allowUnvote = !isExplicitFalse(message.pollAllowUnvote);

  if (optionIndex === null) {
    if (!allowUnvote) {
      throw new HttpError(409, "Unvoting is disabled");
    }
    if (existingVote) {
      await databases.deleteDocument(config.databaseId, config.chatPollVotesCollectionId, existingVote.$id);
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
    await databases.deleteDocument(config.databaseId, config.chatPollVotesCollectionId, existingVote.$id);
    return null;
  }

  if (existingVote) {
    await databases.updateDocument(config.databaseId, config.chatPollVotesCollectionId, existingVote.$id, {
      optionIndex,
    });
    return optionIndex;
  }

  try {
    await databases.createDocument(
      config.databaseId,
      config.chatPollVotesCollectionId,
      ID.unique(),
      {
        messageId: message.$id,
        conversationId: String(message.conversationId || ""),
        communityId: message.communityId ?? null,
        userId,
        optionIndex,
      },
      buildVoteDocPermissions({ userId, adminTeamId: config.adminTeamId })
    );
    return optionIndex;
  } catch (err) {
    if (!isConflictError(err)) throw err;

    existingVote = await getExistingVote({
      databases,
      config,
      messageId: message.$id,
      userId,
    });
    if (!existingVote) throw err;

    const retryOptionIndex =
      Number.isInteger(existingVote.optionIndex) ? existingVote.optionIndex : null;

    if (!allowUnvote && existingVote) {
      throw new HttpError(409, "Vote changes are disabled");
    }

    if (allowUnvote && retryOptionIndex === optionIndex) {
      await databases.deleteDocument(config.databaseId, config.chatPollVotesCollectionId, existingVote.$id);
      return null;
    }

    await databases.updateDocument(config.databaseId, config.chatPollVotesCollectionId, existingVote.$id, {
      optionIndex,
    });

    return optionIndex;
  }
};

export const submitVoteAction = async ({
  databases,
  config,
  userId,
  messageId,
  optionIndex,
}) => {
  const { message: initialMessage } = await getPollMessageForUser({
    databases,
    config,
    userId,
    messageId,
  });

  return withMessageVoteLock({
    databases,
    config,
    message: initialMessage,
    action: async () => {
      const { message } = await getPollMessageForUser({
        databases,
        config,
        userId,
        messageId,
      });
      const options = toOptionStrings(message.pollOptions);

      if (optionIndex !== null && optionIndex >= options.length) {
        throw new HttpError(400, "optionIndex out of bounds");
      }

      if (isPollClosed(message)) {
        throw new HttpError(409, "Poll is closed");
      }

      const selectedOptionIndex = await applyVoteMutation({
        databases,
        config,
        message,
        userId,
        optionIndex,
      });

      const actualSnapshot = await recountVotesForMessage({
        databases,
        config,
        messageId: message.$id,
        optionCount: options.length,
      });
      const resultsVisibility = normalizeResultsVisibility(message.pollResultsVisibility);
      const pollClosed = isPollClosed(message, Date.now());
      const publicSnapshot = buildPublicVoteSnapshot({
        resultsVisibility,
        pollClosed,
        snapshot: actualSnapshot,
        optionCount: options.length,
      });
      const currentPublicSnapshot = getStoredPublicVoteSnapshot({
        message,
        optionCount: options.length,
      });

      if (!snapshotsEqual(currentPublicSnapshot, publicSnapshot)) {
        await databases.updateDocument(config.databaseId, config.messagesCollectionId, message.$id, {
          pollVoteCounts: publicSnapshot.voteCounts,
          pollTotalVotes: publicSnapshot.totalVotes,
        });
      }

      const viewerSnapshot = buildViewerVoteSnapshot({
        resultsVisibility,
        pollClosed,
        selectedOptionIndex,
        snapshot: actualSnapshot,
        optionCount: options.length,
      });

      return {
        ok: true,
        messageId: message.$id,
        selectedOptionIndex,
        resultsVisible: canViewerSeeResults({ resultsVisibility, pollClosed, selectedOptionIndex }),
        voteCounts: viewerSnapshot.voteCounts,
        totalVotes: viewerSnapshot.totalVotes,
      };
    },
  });
};

export const createPollAction = async ({
  databases,
  config,
  userId,
  body,
}) => {
  const conversationId = requireConversationId(body);
  const pollPayload = validateCreatePollPayload(body);
  const conversation = await getConversationContextForUser({
    databases,
    config,
    conversationId,
    userId,
  });

  const message = await databases.createDocument(
    config.databaseId,
    config.messagesCollectionId,
    ID.unique(),
    {
      conversationId,
      communityId: conversation.communityId,
      senderId: userId,
      body: pollPayload.question,
      type: "poll",
      pollOptions: pollPayload.options,
      pollVoteCounts: pollPayload.options.map(() => 0),
      pollTotalVotes: 0,
      pollResultsVisibility: pollPayload.resultsVisibility,
      pollAllowUnvote: pollPayload.allowUnvote,
      pollClosesAt: pollPayload.closesAt,
    }
  );

  return {
    ok: true,
    messageId: message.$id,
    conversationId,
    communityId: conversation.communityId,
    pollOptions: pollPayload.options,
    pollResultsVisibility: pollPayload.resultsVisibility,
    pollAllowUnvote: pollPayload.allowUnvote,
    pollClosesAt: pollPayload.closesAt,
  };
};

const getPollMessageForUser = async ({
  databases,
  teams,
  config,
  userId,
  messageId,
  allowAdminOverride = false,
}) => {
  const message = await getDocumentOrNull({
    databases,
    databaseId: config.databaseId,
    collectionId: config.messagesCollectionId,
    documentId: messageId,
  });

  if (!message) {
    throw new HttpError(404, "Message not found");
  }

  const messageType = String(message.type || "").toLowerCase();
  if (messageType !== "poll") {
    throw new HttpError(400, "Message is not a poll");
  }

  const conversationId = String(message.conversationId || "").trim();
  if (!conversationId) {
    throw new HttpError(500, "Poll message is missing conversationId");
  }

  const adminOverrideApplied =
    allowAdminOverride &&
    (await isUserInAdminTeam({
      teams,
      adminTeamId: config.adminTeamId,
      userId,
    }));

  if (!adminOverrideApplied) {
    await requireConversationMembership({
      databases,
      config,
      conversationId,
      userId,
    });
  }

  const options = toOptionStrings(message.pollOptions);
  if (options.length < 2) {
    throw new HttpError(500, "Poll options are invalid");
  }

  return {
    message,
    adminOverrideApplied,
  };
};

export const getPollStateAction = async ({
  databases,
  teams,
  config,
  userId,
  messageId,
  allowAdminOverride = false,
}) => {
  const { message, adminOverrideApplied } = await getPollMessageForUser({
    databases,
    teams,
    config,
    userId,
    messageId,
    allowAdminOverride,
  });

  const options = toOptionStrings(message.pollOptions);
  const resultsVisibility = normalizeResultsVisibility(message.pollResultsVisibility);
  const pollClosed = isPollClosed(message, Date.now());
  const existingVote = await getExistingVote({
    databases,
    config,
    messageId: message.$id,
    userId,
  });
  const selectedOptionIndex = getSelectedOptionIndex(existingVote);
  const resultsVisible =
    adminOverrideApplied ||
    canViewerSeeResults({
      resultsVisibility,
      pollClosed,
      selectedOptionIndex,
    });
  const publicResultsVisible =
    resultsVisibility === "always" || (resultsVisibility === "after_close" && pollClosed);

  const hiddenSnapshot = buildHiddenVoteSnapshot(options.length);
  let snapshot = hiddenSnapshot;

  if (publicResultsVisible) {
    const actualSnapshot = await recountVotesForMessage({
      databases,
      config,
      messageId: message.$id,
      optionCount: options.length,
    });
    const nextPublicSnapshot = buildPublicVoteSnapshot({
      resultsVisibility,
      pollClosed,
      snapshot: actualSnapshot,
      optionCount: options.length,
    });
    const currentPublicSnapshot = getStoredPublicVoteSnapshot({
      message,
      optionCount: options.length,
    });

    if (snapshotsEqual(currentPublicSnapshot, nextPublicSnapshot)) {
      return {
        ok: true,
        messageId: message.$id,
        selectedOptionIndex,
        resultsVisible,
        voteCounts: actualSnapshot.voteCounts,
        totalVotes: actualSnapshot.totalVotes,
      };
    }

    return withMessageVoteLock({
      databases,
      config,
      message,
      action: async () => {
        const { message: lockedMessage, adminOverrideApplied: lockedAdminOverrideApplied } =
          await getPollMessageForUser({
            databases,
            teams,
            config,
            userId,
            messageId,
            allowAdminOverride,
          });
        const lockedOptions = toOptionStrings(lockedMessage.pollOptions);
        const lockedResultsVisibility = normalizeResultsVisibility(lockedMessage.pollResultsVisibility);
        const lockedPollClosed = isPollClosed(lockedMessage, Date.now());
        const lockedExistingVote = await getExistingVote({
          databases,
          config,
          messageId: lockedMessage.$id,
          userId,
        });
        const lockedSelectedOptionIndex = getSelectedOptionIndex(lockedExistingVote);
        const lockedActualSnapshot = await recountVotesForMessage({
          databases,
          config,
          messageId: lockedMessage.$id,
          optionCount: lockedOptions.length,
        });
        const lockedPublicSnapshot = buildPublicVoteSnapshot({
          resultsVisibility: lockedResultsVisibility,
          pollClosed: lockedPollClosed,
          snapshot: lockedActualSnapshot,
          optionCount: lockedOptions.length,
        });
        const currentPublicSnapshot = getStoredPublicVoteSnapshot({
          message: lockedMessage,
          optionCount: lockedOptions.length,
        });

        if (!snapshotsEqual(currentPublicSnapshot, lockedPublicSnapshot)) {
          await databases.updateDocument(config.databaseId, config.messagesCollectionId, lockedMessage.$id, {
            pollVoteCounts: lockedPublicSnapshot.voteCounts,
            pollTotalVotes: lockedPublicSnapshot.totalVotes,
          });
        }

        const lockedResultsVisible =
          lockedAdminOverrideApplied ||
          canViewerSeeResults({
            resultsVisibility: lockedResultsVisibility,
            pollClosed: lockedPollClosed,
            selectedOptionIndex: lockedSelectedOptionIndex,
          });
        const nextSnapshot = lockedAdminOverrideApplied
          ? lockedActualSnapshot
          : buildViewerVoteSnapshot({
              resultsVisibility: lockedResultsVisibility,
              pollClosed: lockedPollClosed,
              selectedOptionIndex: lockedSelectedOptionIndex,
              snapshot: lockedActualSnapshot,
              optionCount: lockedOptions.length,
            });

        return {
          ok: true,
          messageId: lockedMessage.$id,
          selectedOptionIndex: lockedSelectedOptionIndex,
          resultsVisible: lockedResultsVisible,
          voteCounts: nextSnapshot.voteCounts,
          totalVotes: nextSnapshot.totalVotes,
        };
      },
    });
  }

  if (resultsVisible) {
    const actualSnapshot = await recountVotesForMessage({
      databases,
      config,
      messageId: message.$id,
      optionCount: options.length,
    });

    snapshot = adminOverrideApplied
      ? actualSnapshot
      : buildViewerVoteSnapshot({
          resultsVisibility,
          pollClosed,
          selectedOptionIndex,
          snapshot: actualSnapshot,
          optionCount: options.length,
        });
  }

  return {
    ok: true,
    messageId: message.$id,
    selectedOptionIndex,
    resultsVisible,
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

    if (action !== "submitVote" && action !== "getPollState" && action !== "createPoll") {
      return json(res, 400, { ok: false, error: "Unsupported action" });
    }

    const userId = requireRequesterUserId(req);
    const config = getConfig();
    const client = buildClient({ req, log });
    const databases = new Databases(client);
    const teams = new Teams(client);
    const result =
      action === "submitVote"
        ? await submitVoteAction({
            databases,
            config,
            userId,
            messageId: requireMessageId(body),
            optionIndex: parseOptionIndex(body),
          })
        : action === "getPollState"
          ? await getPollStateAction({
              databases,
              teams,
              config,
              userId,
              messageId: requireMessageId(body),
              allowAdminOverride: parseAdminOverride(body),
            })
          : await createPollAction({
              databases,
              config,
              userId,
              body,
            });

    return json(res, 200, result);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message = String(err?.message || "Unexpected error");

    if (status >= 500) {
      error?.(`[chat_poll_vote] ${message}`);
    } else {
      log?.(`[chat_poll_vote] ${message}`);
    }

    return json(res, status, {
      ok: false,
      error: message,
    });
  }
};
