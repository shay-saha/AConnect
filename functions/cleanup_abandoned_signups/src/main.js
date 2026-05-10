import { Client, Databases, Query, Users } from "node-appwrite";
import fs from "node:fs";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = Number(status) || 500;
  }
}

const DEFAULT_MIN_AGE_MINUTES = 60;
const DEFAULT_SCAN_LIMIT = 200;
const DEFAULT_PAGE_SIZE = 100;

const json = (res, status, payload) => res.json(payload, status);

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

const normalizeText = (value) => String(value || "").trim();

const parsePositiveInteger = (value, fallback) => {
  const parsed = Number.parseInt(String(value || "").trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
};

const parseBoolean = (value, fallback = false) => {
  if (typeof value === "boolean") return value;
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) return fallback;
  if (["1", "true", "yes", "y", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "n", "off"].includes(normalized)) return false;
  return fallback;
};

const isNotFoundError = (error) => {
  const code = Number(error?.code);
  const message = String(error?.message || "").toLowerCase();
  return code === 404 || message.includes("not found");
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
      if (cols[1] === "00000000") {
        return hexLittleEndianToIpv4(cols[2]);
      }
    }
  } catch {
    // ignore
  }
  return null;
};

const normalizeEndpointForDocker = (endpoint) => {
  let nextEndpoint = normalizeText(endpoint);
  if (!nextEndpoint || !isRunningInDocker()) return nextEndpoint;

  const dockerHostOverride = normalizeText(
    process.env.APPWRITE_FUNCTION_DOCKER_HOST || process.env.APPWRITE_DOCKER_HOST || ""
  );
  const dockerGateway = getDefaultGatewayIpv4();
  const dockerHost = dockerHostOverride || dockerGateway || "host.docker.internal";

  try {
    const url = new URL(nextEndpoint);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      url.hostname = dockerHost;
      nextEndpoint = url.toString();
    }
  } catch {
    if (nextEndpoint.includes("localhost") || nextEndpoint.includes("127.0.0.1")) {
      nextEndpoint = nextEndpoint
        .replace("://localhost", `://${dockerHost}`)
        .replace("://127.0.0.1", `://${dockerHost}`)
        .replace(/^localhost/, dockerHost)
        .replace(/^127\\.0\\.0\\.1/, dockerHost);
    }
  }

  return nextEndpoint;
};

const buildClient = (req) => {
  const endpoint = normalizeEndpointForDocker(
    process.env.APPWRITE_FUNCTION_API_ENDPOINT || process.env.APPWRITE_ENDPOINT || ""
  );
  const projectId = normalizeText(
    process.env.APPWRITE_FUNCTION_PROJECT_ID || process.env.APPWRITE_PROJECT_ID || ""
  );
  const apiKey = normalizeText(
    process.env.APPWRITE_API_KEY ||
      process.env.APPWRITE_FUNCTION_API_KEY ||
      readHeader(req, "x-appwrite-key") ||
      ""
  );

  if (!endpoint) throw new Error("Missing APPWRITE_FUNCTION_API_ENDPOINT");
  if (!projectId) throw new Error("Missing APPWRITE_FUNCTION_PROJECT_ID");
  if (!apiKey) throw new Error("Missing APPWRITE_API_KEY");

  const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
  client.setSelfSigned(true);
  return client;
};

const getConfig = () => ({
  databaseId: normalizeText(process.env.APPWRITE_DATABASE_ID || process.env.DATABASE_ID || ""),
  profilesCollectionId: normalizeText(process.env.PROFILES_COLLECTION_ID || "profiles"),
  membershipsCollectionId: normalizeText(process.env.MEMBERSHIPS_COLLECTION_ID || "memberships"),
  minAgeMinutes: parsePositiveInteger(
    process.env.SIGNUP_CLEANUP_MIN_AGE_MINUTES,
    DEFAULT_MIN_AGE_MINUTES
  ),
  scanLimit: parsePositiveInteger(process.env.SIGNUP_CLEANUP_SCAN_LIMIT, DEFAULT_SCAN_LIMIT),
});

const getRuntimeOptions = (body, config) => ({
  dryRun: parseBoolean(body?.dryRun, false),
  minAgeMinutes: parsePositiveInteger(body?.minAgeMinutes, config.minAgeMinutes),
  scanLimit: parsePositiveInteger(body?.scanLimit, config.scanLimit),
});

const ensureConfig = (config) => {
  if (!config.databaseId) {
    throw new Error("Missing APPWRITE_DATABASE_ID");
  }
};

const hasProfile = async ({ databases, config, userId }) => {
  try {
    await databases.getDocument({
      databaseId: config.databaseId,
      collectionId: config.profilesCollectionId,
      documentId: userId,
    });
    return true;
  } catch (error) {
    if (isNotFoundError(error)) return false;
    throw error;
  }
};

const hasMembership = async ({ databases, config, userId }) => {
  const response = await databases.listDocuments({
    databaseId: config.databaseId,
    collectionId: config.membershipsCollectionId,
    queries: [Query.equal("userId", userId), Query.limit(1)],
  });
  return Array.isArray(response?.documents) && response.documents.length > 0;
};

const hasActiveSessions = async ({ users, userId }) => {
  const response = await users.listSessions({
    userId,
  });
  return Array.isArray(response?.sessions) && response.sessions.length > 0;
};

const getUserRegistrationMs = (user) => {
  const candidates = [user?.registration, user?.$createdAt];
  for (const candidate of candidates) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      return candidate > 1e12 ? candidate : candidate * 1000;
    }
    const parsed = Date.parse(String(candidate || ""));
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return NaN;
};

const listCandidateUsers = async ({ users, cutoffIso, scanLimit }) => {
  const allUsers = [];
  let offset = 0;

  while (allUsers.length < scanLimit) {
    const pageSize = Math.min(DEFAULT_PAGE_SIZE, scanLimit - allUsers.length);
    const response = await users.list({
      queries: [
        Query.equal("emailVerification", false),
        Query.lessThan("registration", cutoffIso),
        Query.limit(pageSize),
        Query.offset(offset),
      ],
      total: false,
    });
    const page = Array.isArray(response?.users) ? response.users : [];
    if (!page.length) break;

    allUsers.push(...page);
    if (page.length < pageSize) break;
    offset += page.length;
  }

  return allUsers;
};

const isBlankName = (user) => !normalizeText(user?.name);

const classifyUser = async ({ user, databases, users, config, nowMs, minAgeMinutes }) => {
  const userId = normalizeText(user?.$id);
  if (!userId) {
    return { deletable: false, reason: "missing_user_id" };
  }

  const registrationMs = getUserRegistrationMs(user);
  if (!Number.isFinite(registrationMs)) {
    return { deletable: false, reason: "unknown_registration" };
  }

  const ageMinutes = (nowMs - registrationMs) / (60 * 1000);
  if (ageMinutes < minAgeMinutes) {
    return { deletable: false, reason: "too_recent" };
  }

  if (Boolean(user?.emailVerification)) {
    return { deletable: false, reason: "email_verified" };
  }

  if (!isBlankName(user)) {
    return { deletable: false, reason: "has_name" };
  }

  const [profileExists, membershipExists, sessionExists] = await Promise.all([
    hasProfile({ databases, config, userId }),
    hasMembership({ databases, config, userId }),
    hasActiveSessions({ users, userId }),
  ]);

  if (profileExists) {
    return { deletable: false, reason: "has_profile" };
  }
  if (membershipExists) {
    return { deletable: false, reason: "has_membership" };
  }
  if (sessionExists) {
    return { deletable: false, reason: "has_session" };
  }

  return {
    deletable: true,
    reason: "abandoned_signup",
    userId,
    email: normalizeText(user?.email).toLowerCase(),
    ageMinutes: Math.floor(ageMinutes),
  };
};

export default async ({ req, res, log, error }) => {
  try {
    const body = parseBody(req);
    if (body === null) {
      throw new HttpError(400, "Invalid JSON body");
    }

    const client = buildClient(req);
    const config = getConfig();
    ensureConfig(config);
    const options = getRuntimeOptions(body, config);
    const users = new Users(client);
    const databases = new Databases(client);
    const cutoffDate = new Date(Date.now() - options.minAgeMinutes * 60 * 1000);
    const cutoffIso = cutoffDate.toISOString();

    log?.(
      `[cleanup_abandoned_signups] scanning users older than ${cutoffIso} dryRun=${options.dryRun} scanLimit=${options.scanLimit}`
    );

    const candidates = await listCandidateUsers({
      users,
      cutoffIso,
      scanLimit: options.scanLimit,
    });

    const deletable = [];
    const skipped = [];
    const nowMs = Date.now();

    for (const user of candidates) {
      const outcome = await classifyUser({
        user,
        databases,
        users,
        config,
        nowMs,
        minAgeMinutes: options.minAgeMinutes,
      });
      if (outcome.deletable) {
        deletable.push(outcome);
      } else {
        skipped.push({
          userId: normalizeText(user?.$id),
          email: normalizeText(user?.email).toLowerCase(),
          reason: outcome.reason,
        });
      }
    }

    if (!options.dryRun) {
      for (const entry of deletable) {
        await users.delete({ userId: entry.userId });
        log?.(
          `[cleanup_abandoned_signups] deleted provisional signup user ${entry.userId} (${entry.email})`
        );
      }
    }

    return json(res, 200, {
      ok: true,
      dryRun: options.dryRun,
      cutoff: cutoffIso,
      scanned: candidates.length,
      deleted: deletable.length,
      skipped: skipped.length,
      deletedUsers: deletable.map(({ userId, email, ageMinutes }) => ({
        userId,
        email,
        ageMinutes,
      })),
      skippedUsers: skipped,
    });
  } catch (err) {
    const status = Number(err?.status) || 500;
    const message = String(err?.message || "Failed to clean abandoned signup users.");
    error?.(`[cleanup_abandoned_signups] ${message}`);
    return json(res, status, {
      ok: false,
      error: message,
    });
  }
};
