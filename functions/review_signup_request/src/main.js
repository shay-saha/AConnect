import { Client, Databases, ID, Messaging, Query, Teams, Users } from "node-appwrite";
import fs from "node:fs";
import {
  buildApprovalEmailContent,
  createCachedFactory,
  generateTemporaryPassword,
  getSafeFunctionErrorMessage,
  isConflictError,
  isNotFoundError,
  normalizeEmail,
  normalizeText,
  parseInput,
} from "./helpers.js";

const STATUS_PENDING = "pending";
const STATUS_APPROVED = "approved";
const STATUS_REJECTED = "rejected";
const DEFAULT_APPWRITE_ENDPOINT = "https://fra.cloud.appwrite.io/v1";
const DEFAULT_APPWRITE_PROJECT_ID = "6946004d003785727a5c";
const DEFAULT_DATABASE_ID = "69443cdc0025709cffb9";
const DEFAULT_OPERATOR_TEAM_ID = "operator";
const DEFAULT_APPROVAL_LOGIN_URL = "https://alumniconnect-mobile-web.appwrite.network/login";
const DEFAULT_APPROVAL_RECOVERY_URL =
  "https://personal-projects-alumniconnect.appwrite.network/account/recover";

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
    process.env.APPWRITE_FUNCTION_API_ENDPOINT ||
      process.env.APPWRITE_ENDPOINT ||
      DEFAULT_APPWRITE_ENDPOINT
  );
  const projectId = normalizeText(
    process.env.APPWRITE_FUNCTION_PROJECT_ID ||
      process.env.APPWRITE_PROJECT_ID ||
      DEFAULT_APPWRITE_PROJECT_ID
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
  const databaseId = normalizeText(
    process.env.APPWRITE_DATABASE_ID || process.env.DATABASE_ID || DEFAULT_DATABASE_ID
  );
  const requestsCollectionId = normalizeText(
    process.env.MANUAL_SIGNUP_REQUESTS_COLLECTION_ID || "manual_signup_requests"
  );
  const profilesCollectionId = normalizeText(process.env.PROFILES_COLLECTION_ID || "profiles");
  const operatorTeamId = normalizeText(process.env.OPERATOR_TEAM_ID || DEFAULT_OPERATOR_TEAM_ID);

  if (!databaseId) {
    throw new Error("Missing APPWRITE_DATABASE_ID");
  }
  if (!operatorTeamId) {
    throw new Error("Missing OPERATOR_TEAM_ID");
  }

  return {
    databaseId,
    requestsCollectionId,
    profilesCollectionId,
    operatorTeamId,
    appIconUrl: normalizeText(process.env.APP_ICON_URL || ""),
    approvalLoginUrl: normalizeText(process.env.APPROVAL_LOGIN_URL || DEFAULT_APPROVAL_LOGIN_URL),
    approvalRecoveryUrl: normalizeText(
      process.env.APPROVAL_RECOVERY_URL || DEFAULT_APPROVAL_RECOVERY_URL
    ),
  };
};

const requireReviewerUserId = (req) => {
  const reviewerUserId = readHeader(req, "x-appwrite-user-id");
  if (!reviewerUserId) {
    throw new HttpError(401, "Missing requester user id");
  }
  return reviewerUserId;
};

const buildEmailMessageId = (requestId) => {
  const normalized = String(requestId || "")
    .replace(/[^A-Za-z0-9._-]/g, "")
    .slice(-28);
  return `signupapr_${normalized || Date.now().toString(36)}`;
};

const getRequestDocument = async ({ databases, config, requestId }) =>
  databases.getDocument({
    databaseId: config.databaseId,
    collectionId: config.requestsCollectionId,
    documentId: requestId,
  });

const isRequestReviewed = (request) => {
  const normalizedStatus = normalizeText(request?.status).toLowerCase();
  return (
    normalizedStatus === STATUS_APPROVED ||
    normalizedStatus === STATUS_REJECTED ||
    Boolean(normalizeText(request?.approvedUserId))
  );
};

const isApprovedRequestForUser = (request, approvedUserId) =>
  normalizeText(request?.status).toLowerCase() === STATUS_APPROVED &&
  normalizeText(request?.approvedUserId) === normalizeText(approvedUserId);

const markRequestApproved = async ({
  databases,
  config,
  requestId,
  reviewNote,
  reviewedAt,
  reviewerUserId,
  approvedUserId,
}) =>
  databases.updateDocument({
    databaseId: config.databaseId,
    collectionId: config.requestsCollectionId,
    documentId: requestId,
    data: {
      status: STATUS_APPROVED,
      reviewNote,
      reviewedAt,
      reviewedByUserId: reviewerUserId,
      approvedUserId,
    },
  });

const ensureReviewerIsOperator = async ({ teams, operatorTeamId, reviewerUserId }) => {
  const membershipsResponse = await teams.listMemberships(operatorTeamId, [
    Query.equal("userId", reviewerUserId),
    Query.limit(1),
  ]);
  const memberships = membershipsResponse?.memberships || [];
  if (!memberships.some((entry) => entry.userId === reviewerUserId)) {
    throw new HttpError(403, "Reviewer is not in the operator team");
  }
};

const findUserByEmail = async ({ users, email }) => {
  const response = await users.list({
    queries: [Query.equal("email", email), Query.limit(1)],
    total: false,
  });
  const matches = Array.isArray(response?.users) ? response.users : [];
  return matches[0] || null;
};

export const createOrGetEmailTarget = async ({ users, userId, applicantEmail, applicantName }) => {
  const normalizedUserId = normalizeText(userId);
  const normalizedEmail = normalizeEmail(applicantEmail);
  const normalizedName = normalizeText(applicantName);

  if (!normalizedUserId || !normalizedEmail) {
    throw new Error("Missing data required to create an email target.");
  }

  try {
    const target = await users.createTarget({
      userId: normalizedUserId,
      targetId: ID.unique(),
      providerType: "email",
      identifier: normalizedEmail,
      ...(normalizedName ? { name: normalizedName } : {}),
    });

    return normalizeText(target?.$id || target?.targetId);
  } catch (createError) {
    if (!isConflictError(createError)) {
      throw createError;
    }

    const response = await users.listTargets({
      userId: normalizedUserId,
      queries: [
        Query.equal("providerType", "email"),
        Query.equal("identifier", normalizedEmail),
        Query.limit(1),
      ],
      total: false,
    });
    const targets = Array.isArray(response?.targets) ? response.targets : [];
    return normalizeText(targets[0]?.$id || targets[0]?.targetId);
  }
};

const sendApprovalEmail = async ({
  messaging,
  requestId,
  recipientTargetId,
  applicantName,
  loginUrl,
  recoveryUrl,
  temporaryPassword,
  appIconUrl,
}) => {
  try {
    const emailContent = buildApprovalEmailContent({
      applicantName,
      loginUrl,
      recoveryUrl,
      temporaryPassword,
      appIconUrl,
    });
    await messaging.createEmail({
      messageId: buildEmailMessageId(requestId),
      subject: emailContent.subject || "[AlumniConnect] Your account is ready",
      content: emailContent.html,
      topics: [],
      users: [],
      targets: [recipientTargetId],
      cc: [],
      bcc: [],
      attachments: [],
      draft: false,
      html: true,
    });
  } catch (error) {
    if (isConflictError(error)) {
      return;
    }
    throw error;
  }
};

const cleanupApprovedArtifacts = async ({
  databases,
  users,
  config,
  createdUserId,
  createdTargetId,
  log,
}) => {
  if (!createdUserId) return;

  try {
    await databases.deleteDocument({
      databaseId: config.databaseId,
      collectionId: config.profilesCollectionId,
      documentId: createdUserId,
    });
  } catch (error) {
    if (!isNotFoundError(error)) {
      log?.(`[review_signup_request] failed to delete profile ${createdUserId}: ${String(error?.message || error)}`);
    }
  }

  if (createdTargetId) {
    try {
      await users.deleteTarget({
        userId: createdUserId,
        targetId: createdTargetId,
      });
    } catch (error) {
      if (!isNotFoundError(error)) {
        log?.(
          `[review_signup_request] failed to delete target ${createdTargetId} for ${createdUserId}: ${String(
            error?.message || error
          )}`
        );
      }
    }
  }

  try {
    await users.delete({
      userId: createdUserId,
    });
  } catch (error) {
    if (!isNotFoundError(error)) {
      log?.(`[review_signup_request] failed to delete user ${createdUserId}: ${String(error?.message || error)}`);
    }
  }
};

export default async ({ req, res, log, error }) => {
  const body = parseBody(req);
  let createdUserId = "";
  let createdTargetId = "";
  let approvalEmailSent = false;
  let reviewRequestId = "";
  let reviewNote = "";
  let reviewReviewedAt = "";
  let reviewReviewerUserId = "";
  let reviewConfig = null;

  try {
    if (body === null) {
      throw new HttpError(400, "Invalid JSON body");
    }

    const reviewerUserId = requireReviewerUserId(req);
    let parsedInput;
    try {
      parsedInput = parseInput(body);
    } catch (parseError) {
      throw new HttpError(400, parseError?.message || "Invalid request body");
    }
    const { requestId, action } = parsedInput;
    const client = buildClient(req);
    const config = getConfig();
    reviewRequestId = requestId;
    reviewNote = parsedInput.reviewNote;
    reviewReviewerUserId = reviewerUserId;
    reviewConfig = config;
    const databases = new Databases(client);
    const users = new Users(client);
    const teams = new Teams(client);
    const messaging = new Messaging(client);

    await ensureReviewerIsOperator({
      teams,
      operatorTeamId: config.operatorTeamId,
      reviewerUserId,
    });

    const request = await getRequestDocument({
      databases,
      config,
      requestId,
    });

    const normalizedStatus = normalizeText(request?.status).toLowerCase();
    if (normalizedStatus !== STATUS_PENDING || normalizeText(request?.approvedUserId)) {
      throw new HttpError(409, "This request has already been reviewed.");
    }

    const reviewedAt = new Date().toISOString();
    reviewReviewedAt = reviewedAt;

    if (action === STATUS_REJECTED) {
      const updated = await databases.updateDocument({
        databaseId: config.databaseId,
        collectionId: config.requestsCollectionId,
        documentId: requestId,
        data: {
          status: STATUS_REJECTED,
          reviewNote: reviewNote,
          reviewedAt,
          reviewedByUserId: reviewerUserId,
          approvedUserId: null,
        },
      });

      return json(res, 200, { ok: true, request: updated });
    }

    const applicantEmail = normalizeEmail(request?.email);
    const applicantName = normalizeText(request?.fullName) || "Applicant";
    if (!applicantEmail) {
      throw new HttpError(400, "Request is missing an email address.");
    }

    const existingUser = await findUserByEmail({ users, email: applicantEmail });
    if (existingUser) {
      const latestRequest = await getRequestDocument({
        databases,
        config,
        requestId,
      }).catch(() => null);
      if (isRequestReviewed(latestRequest)) {
        throw new HttpError(409, "This request has already been reviewed.");
      }
      throw new HttpError(409, "An Appwrite account already exists for this email.");
    }

    const temporaryPassword = generateTemporaryPassword();
    let createdUser;
    try {
      createdUser = await users.create({
        userId: ID.unique(),
        email: applicantEmail,
        password: temporaryPassword,
        name: applicantName,
      });
    } catch (createError) {
      if (!isConflictError(createError)) {
        throw createError;
      }

      const latestRequest = await getRequestDocument({
        databases,
        config,
        requestId,
      }).catch(() => null);
      if (isRequestReviewed(latestRequest)) {
        throw new HttpError(409, "This request has already been reviewed.");
      }

      throw new HttpError(
        409,
        "Another operator is already processing this request. Refresh and try again."
      );
    }
    createdUserId = normalizeText(createdUser?.$id);
    createdTargetId = await createOrGetEmailTarget({
      users,
      userId: createdUserId,
      applicantEmail,
      applicantName,
    });
    if (!createdTargetId) {
      throw new Error("Failed to create an email delivery target for the approved user.");
    }

    await databases.createDocument({
      databaseId: config.databaseId,
      collectionId: config.profilesCollectionId,
      documentId: createdUserId,
      data: {
        displayName: applicantName,
        bio: "New member",
        avatarUrl: null,
        status: "online",
      },
    });

    await sendApprovalEmail({
      messaging,
      requestId,
      recipientTargetId: createdTargetId,
      applicantName,
      loginUrl: config.approvalLoginUrl,
      recoveryUrl: config.approvalRecoveryUrl,
      temporaryPassword,
      appIconUrl: config.appIconUrl,
    });
    approvalEmailSent = true;

    const updated = await markRequestApproved({
      databases,
      config,
      requestId,
      reviewNote,
      reviewedAt,
      reviewerUserId,
      approvedUserId: createdUserId,
    });

    return json(res, 200, {
      ok: true,
      request: updated,
      approvedUserId: createdUserId,
    });
  } catch (err) {
    const getRecoveryServices = createCachedFactory(() => {
      const client = buildClient(req);
      return {
        databases: new Databases(client),
        users: new Users(client),
      };
    });

    if (
      createdUserId &&
      approvalEmailSent &&
      reviewConfig &&
      reviewRequestId &&
      reviewReviewerUserId &&
      reviewReviewedAt
    ) {
      try {
        const { databases } = getRecoveryServices();
        const reconciled = await markRequestApproved({
          databases,
          config: reviewConfig,
          requestId: reviewRequestId,
          reviewNote,
          reviewedAt: reviewReviewedAt,
          reviewerUserId: reviewReviewerUserId,
          approvedUserId: createdUserId,
        });

        return json(res, 200, {
          ok: true,
          request: reconciled,
          approvedUserId: createdUserId,
        });
      } catch (reconcileError) {
        try {
          const { databases } = getRecoveryServices();
          const latestRequest = await getRequestDocument({
            databases,
            config: reviewConfig,
            requestId: reviewRequestId,
          });
          if (isApprovedRequestForUser(latestRequest, createdUserId)) {
            return json(res, 200, {
              ok: true,
              request: latestRequest,
              approvedUserId: createdUserId,
            });
          }
        } catch {
          // Ignore secondary read errors and fall through to the original failure path.
        }

        log?.(
          `[review_signup_request] failed to reconcile approved request ${reviewRequestId}: ${String(
            reconcileError?.message || reconcileError
          )}`
        );
      }
    }

    if (createdUserId && !approvalEmailSent) {
      try {
        const { databases, users } = getRecoveryServices();
        await cleanupApprovedArtifacts({
          databases,
          users,
          config: reviewConfig || getConfig(),
          createdUserId,
          createdTargetId,
          log,
        });
      } catch (cleanupError) {
        log?.(
          `[review_signup_request] cleanup failed for ${createdUserId}: ${String(
            cleanupError?.message || cleanupError
          )}`
        );
      }
    }

    const status = Number(err?.status) || 500;
    const rawMessage = String(err?.message || "Failed to review signup request.");
    const safeMessage = getSafeFunctionErrorMessage(err, "Failed to review signup request.");
    error?.(`[review_signup_request] ${rawMessage}`);
    return json(res, status, { ok: false, error: safeMessage });
  }
};
