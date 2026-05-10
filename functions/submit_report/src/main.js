import { Client, Databases, ID, Permission, Query, Role } from "node-appwrite";
import fs from "node:fs";

const ACTIVE_REVIEW_REPORT_MESSAGE =
  "This message is under review. Please refrain from reporting.";
const BLOCKED_MESSAGE_REPORT_MESSAGE =
  "Report not allowed. This message has already been blocked.";
const FINAL_DECISION_REPORT_MESSAGE =
  "The decision on this message is final. No more reports will be reviewed.";
const DUPLICATE_REPORT_MESSAGE =
  "You can't report this message again.";
const DEFAULT_ADMIN_TEAM_ID = "694453210038d44b8541";
const REPORT_PAGE_LIMIT = 100;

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
const normalizeStatus = (value) => normalizeText(value).toLowerCase();

const requireRequesterUserId = (req) => {
  const userId = readHeader(req, "x-appwrite-user-id");
  if (!userId) {
    throw new HttpError(401, "Missing requester user id");
  }
  return userId;
};

const parseReportInput = (body) => {
  const messageId = normalizeText(body?.messageId);
  if (!messageId) {
    throw new HttpError(400, "Missing messageId");
  }

  const conversationId = normalizeText(body?.conversationId);
  if (!conversationId) {
    throw new HttpError(400, "Missing conversationId");
  }

  const communityId = normalizeText(body?.communityId);
  if (!communityId) {
    throw new HttpError(400, "Missing communityId");
  }

  const reason = normalizeText(body?.reason);
  if (!reason) {
    throw new HttpError(400, "Report reason is required.");
  }

  return { messageId, conversationId, communityId, reason };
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
      const originalEndpoint = nextEndpoint;
      url.hostname = dockerHost;
      nextEndpoint = url.toString();
      log?.(`[submit_report] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
    }
  } catch {
    if (nextEndpoint.includes("localhost") || nextEndpoint.includes("127.0.0.1")) {
      const originalEndpoint = nextEndpoint;
      nextEndpoint = nextEndpoint
        .replace("://localhost", `://${dockerHost}`)
        .replace("://127.0.0.1", `://${dockerHost}`)
        .replace(/^localhost/, dockerHost)
        .replace(/^127\\.0\\.0\\.1/, dockerHost);
      log?.(`[submit_report] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
    }
  }

  return nextEndpoint;
};

const buildClient = ({ req, log }) => {
  const rawEndpoint = normalizeText(
    process.env.APPWRITE_FUNCTION_API_ENDPOINT || process.env.APPWRITE_ENDPOINT || ""
  );
  const endpoint = normalizeEndpointForDocker({ endpoint: rawEndpoint, log });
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
  if (!databaseId) throw new Error("Missing APPWRITE_DATABASE_ID");

  return {
    databaseId,
    reportsCollectionId: normalizeText(process.env.REPORTS_COLLECTION_ID || "reports"),
    adminTeamId: normalizeText(process.env.APPWRITE_ADMIN_TEAM_ID || DEFAULT_ADMIN_TEAM_ID),
  };
};

const fetchExistingMessageReports = async ({
  databases,
  config,
  messageId,
  conversationId,
}) => {
  let cursorAfter = null;
  const reports = [];

  while (true) {
    const queries = [
      Query.equal("messageId", messageId),
      Query.equal("conversationId", conversationId),
      Query.limit(REPORT_PAGE_LIMIT),
    ];
    if (cursorAfter) {
      queries.push(Query.cursorAfter(cursorAfter));
    }

    const page = await databases.listDocuments({
      databaseId: config.databaseId,
      collectionId: config.reportsCollectionId,
      queries,
    });
    const docs = Array.isArray(page?.documents) ? page.documents : [];
    reports.push(...docs);

    if (docs.length < REPORT_PAGE_LIMIT) {
      break;
    }

    cursorAfter = docs[docs.length - 1]?.$id;
    if (!cursorAfter || reports.length >= 500) {
      break;
    }
  }

  return reports;
};

const enforceReportPolicy = ({ existingReports, requesterUserId }) => {
  const hasPending = existingReports.some(
    (report) => normalizeStatus(report?.status) === "pending"
  );
  if (hasPending) {
    throw new HttpError(409, ACTIVE_REVIEW_REPORT_MESSAGE);
  }

  const hasResolved = existingReports.some(
    (report) => normalizeStatus(report?.status) === "resolved"
  );
  if (hasResolved) {
    throw new HttpError(409, BLOCKED_MESSAGE_REPORT_MESSAGE);
  }

  const uniqueReporterIds = new Set(
    existingReports.map((report) => normalizeText(report?.reporterId)).filter(Boolean)
  );

  if (uniqueReporterIds.has(requesterUserId)) {
    throw new HttpError(409, DUPLICATE_REPORT_MESSAGE);
  }

  if (uniqueReporterIds.size >= 3) {
    throw new HttpError(409, FINAL_DECISION_REPORT_MESSAGE);
  }
};

const submitReport = async ({ databases, config, payload, requesterUserId }) => {
  const existingReports = await fetchExistingMessageReports({
    databases,
    config,
    messageId: payload.messageId,
    conversationId: payload.conversationId,
  });
  enforceReportPolicy({ existingReports, requesterUserId });

  const report = await databases.createDocument({
    databaseId: config.databaseId,
    collectionId: config.reportsCollectionId,
    documentId: ID.unique(),
    data: {
      messageId: payload.messageId,
      conversationId: payload.conversationId,
      reporterId: requesterUserId,
      reason: payload.reason,
      status: "pending",
      communityId: payload.communityId,
    },
    permissions: [
      Permission.read(Role.team(config.adminTeamId)),
      Permission.update(Role.team(config.adminTeamId)),
      Permission.delete(Role.team(config.adminTeamId)),
      Permission.read(Role.user(requesterUserId)),
    ],
  });

  return report;
};

export default async function main({ req, res, log, error }) {
  try {
    const body = parseBody(req);
    if (body === null) {
      return json(res, 400, { ok: false, error: "Invalid JSON body." });
    }

    const requesterUserId = requireRequesterUserId(req);
    const payload = parseReportInput(body);

    const config = getConfig();
    const client = buildClient({ req, log });
    const databases = new Databases(client);

    const report = await submitReport({
      databases,
      config,
      payload,
      requesterUserId,
    });

    return json(res, 200, {
      ok: true,
      reportId: report?.$id || null,
      status: "pending",
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return json(res, err.status, { ok: false, error: err.message });
    }

    const message = err?.message || String(err);
    error?.(`[submit_report] ${message}`);
    return json(res, 500, { ok: false, error: message });
  }
}
