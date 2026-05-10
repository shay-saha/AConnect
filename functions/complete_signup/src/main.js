import { Account, Client, Databases, Query, Users } from "node-appwrite";
import fs from "node:fs";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = Number(status) || 500;
  }
}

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

const parsePrecheckInput = (body) => {
  if (!body || typeof body !== "object") {
    throw new HttpError(400, "Invalid request body");
  }

  const email = normalizeText(body.email).toLowerCase();
  if (!email) {
    throw new HttpError(400, "Email is required");
  }

  return { action: "precheck", email };
};

const parseInput = (body) => {
  if (!body || typeof body !== "object") {
    throw new HttpError(400, "Invalid request body");
  }

  const userId = normalizeText(body.userId);
  if (!userId) {
    throw new HttpError(400, "User id is required");
  }

  const email = normalizeText(body.email).toLowerCase();
  if (!email) {
    throw new HttpError(400, "Email is required");
  }

  const otp = normalizeText(body.otp);
  if (!otp) {
    throw new HttpError(400, "OTP is required");
  }

  const displayName = normalizeText(body.displayName);
  if (!displayName) {
    throw new HttpError(400, "Display name is required");
  }

  const password = normalizeText(body.password);
  if (password.length < 8) {
    throw new HttpError(400, "Password must be at least 8 characters");
  }

  return { userId, email, otp, displayName, password };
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

const getConfig = () => {
  const databaseId = normalizeText(process.env.APPWRITE_DATABASE_ID || process.env.DATABASE_ID || "");
  if (!databaseId) {
    throw new Error("Missing APPWRITE_DATABASE_ID");
  }

  return {
    databaseId,
    profilesCollectionId: normalizeText(process.env.PROFILES_COLLECTION_ID || "profiles"),
    membershipsCollectionId: normalizeText(process.env.MEMBERSHIPS_COLLECTION_ID || "memberships"),
  };
};

const hasExistingProfile = async ({ databases, config, userId }) => {
  try {
    await databases.getDocument({
      databaseId: config.databaseId,
      collectionId: config.profilesCollectionId,
      documentId: userId,
    });
    return true;
  } catch (error) {
    if (isNotFoundError(error)) {
      return false;
    }
    throw error;
  }
};

const hasExistingMembership = async ({ databases, config, userId }) => {
  const response = await databases.listDocuments({
    databaseId: config.databaseId,
    collectionId: config.membershipsCollectionId,
    queries: [Query.equal("userId", userId), Query.limit(1)],
  });
  return Array.isArray(response?.documents) && response.documents.length > 0;
};

const findUserByEmail = async ({ users, email }) => {
  const response = await users.list({
    queries: [Query.equal("email", email), Query.limit(1)],
    total: false,
  });
  const matches = Array.isArray(response?.users) ? response.users : [];
  return matches[0] || null;
};

const precheckSignupEmail = async ({ email, users, databases, config }) => {
  const existingUser = await findUserByEmail({ users, email });
  if (!existingUser) {
    return { ok: true };
  }

  const userId = normalizeText(existingUser?.$id);
  if (!userId) {
    return { ok: true };
  }

  const [profileExists, membershipExists] = await Promise.all([
    hasExistingProfile({ databases, config, userId }),
    hasExistingMembership({ databases, config, userId }),
  ]);

  // Allow abandoned provisional OTP rows to be reused, but block anything that already looks real.
  if (
    profileExists ||
    membershipExists ||
    Boolean(existingUser?.emailVerification) ||
    Boolean(normalizeText(existingUser?.name))
  ) {
    throw new HttpError(409, "An account for this email already exists. Please sign in instead.");
  }

  return { ok: true };
};

const deleteOtpSession = async ({ users, userId, sessionId, log }) => {
  const normalizedSessionId = normalizeText(sessionId);
  if (!users || !userId || !normalizedSessionId) {
    return;
  }

  try {
    await users.deleteSession({
      userId,
      sessionId: normalizedSessionId,
    });
  } catch (sessionError) {
    if (!isNotFoundError(sessionError)) {
      log?.(
        `[complete_signup] failed to delete otp session ${normalizedSessionId} for ${userId}: ${String(
          sessionError?.message || sessionError
        )}`
      );
    }
  }
};

export default async ({ req, res, log, error }) => {
  let otpSession = null;
  let otpSessionUserId = "";
  let users = null;

  try {
    const body = parseBody(req);
    if (body === null) {
      throw new HttpError(400, "Invalid JSON body");
    }

    const client = buildClient(req);
    const config = getConfig();
    const databases = new Databases(client);
    users = new Users(client);

    if (normalizeText(body?.action).toLowerCase() === "precheck") {
      const { email } = parsePrecheckInput(body);
      const result = await precheckSignupEmail({
        email,
        users,
        databases,
        config,
      });
      return json(res, 200, result);
    }

    const { userId, email, otp, displayName, password } = parseInput(body);
    const account = new Account(client);
    otpSessionUserId = userId;
    otpSession = await account.createSession({
      userId,
      secret: otp,
    });

    const currentUser = await users.get({ userId });
    const normalizedCurrentEmail = normalizeText(currentUser?.email).toLowerCase();
    if (normalizedCurrentEmail && normalizedCurrentEmail !== email) {
      throw new HttpError(400, "This verification code belongs to a different email address.");
    }
    const [profileExists, membershipExists] = await Promise.all([
      hasExistingProfile({ databases, config, userId }),
      hasExistingMembership({ databases, config, userId }),
    ]);

    const existingNamedAccount =
      normalizeText(currentUser?.name) &&
      normalizeText(currentUser?.name).toLowerCase() !== displayName.toLowerCase();

    if (profileExists || membershipExists || existingNamedAccount) {
      throw new HttpError(409, "An account for this email already exists. Please sign in instead.");
    }

    await users.updatePassword({
      userId,
      password,
    });
    await users.updateEmailVerification({
      userId,
      emailVerification: true,
    });
    try {
      await users.updateName({
        userId,
        name: displayName,
      });
    } catch (nameError) {
      // Password + email verification already succeeded, so don't strand the user on a name-only failure.
      log?.(
        `[complete_signup] finalized user ${userId} without updating name: ${String(
          nameError?.message || nameError
        )}`
      );
    }

    log?.(
      `[complete_signup] finalized user ${userId} via otp session ${normalizeText(otpSession?.$id)}`
    );
    return json(res, 200, {
      ok: true,
      userId,
      email: normalizedCurrentEmail,
    });
  } catch (err) {
    const status = Number(err?.status) || 500;
    const message = String(err?.message || "Failed to complete signup.");
    error?.(`[complete_signup] ${message}`);
    return json(res, status, {
      ok: false,
      error: message,
    });
  } finally {
    await deleteOtpSession({
      users,
      userId: otpSessionUserId,
      sessionId: otpSession?.$id,
      log,
    }).catch((sessionError) => {
      log?.(
        `[complete_signup] failed to clean up otp session ${normalizeText(
          otpSession?.$id
        )}: ${String(sessionError?.message || sessionError)}`
      );
    });
  }
};
