import { NextResponse } from "next/server";
import { Client, Databases, ID, Query, Storage } from "appwrite";
import {
  MANUAL_SIGNUP_PENDING_STATUS,
  normalizeEmail,
  normalizeText,
  validateManualSignupDraft,
} from "@/lib/manualSignup";
import {
  buildEvidenceUploadFileName,
  buildManualSignupCooldownMessage,
  buildManualSignupIpThrottleMessage,
  getClientIpFromHeaders,
  isManualSignupEmailRateLimited,
  reserveManualSignupIpAttempt,
} from "@/lib/manualSignupServer";

export const runtime = "nodejs";

/**
 * Read and normalize an environment variable value.
 */
const readEnv = (key) => normalizeText(process.env[key]);

/**
 * Resolve the Appwrite configuration required to store manual signup
 * requests and their uploaded evidence.
 */
const getConfig = () => {
  const endpoint = readEnv("APPWRITE_ENDPOINT") || readEnv("NEXT_PUBLIC_APPWRITE_ENDPOINT");
  const projectId =
    readEnv("APPWRITE_PROJECT_ID") || readEnv("NEXT_PUBLIC_APPWRITE_PROJECT_ID");
  const apiKey = readEnv("APPWRITE_API_KEY");
  const databaseId =
    readEnv("APPWRITE_DATABASE_ID") || readEnv("NEXT_PUBLIC_APPWRITE_DATABASE_ID");
  const requestsCollectionId =
    readEnv("MANUAL_SIGNUP_REQUESTS_COLLECTION_ID") ||
    readEnv("NEXT_PUBLIC_MANUAL_SIGNUP_REQUESTS_COLLECTION_ID");
  const evidenceBucketId =
    readEnv("MANUAL_SIGNUP_EVIDENCE_BUCKET_ID") ||
    readEnv("NEXT_PUBLIC_MANUAL_SIGNUP_EVIDENCE_BUCKET_ID");

  if (
    !endpoint ||
    !projectId ||
    !apiKey ||
    !databaseId ||
    !requestsCollectionId ||
    !evidenceBucketId
  ) {
    throw new Error("Manual signup submission is not configured correctly.");
  }

  return {
    endpoint,
    projectId,
    apiKey,
    databaseId,
    requestsCollectionId,
    evidenceBucketId,
  };
};

/**
 * Create the Appwrite database and storage clients used by the route.
 */
const createAppwriteServices = (config) => {
  const client = new Client();
  client.setEndpoint(config.endpoint).setProject(config.projectId);
  client.headers["X-Appwrite-Key"] = config.apiKey;

  return {
    databases: new Databases(client),
    storage: new Storage(client),
  };
};

/**
 * Return a JSON response with the provided status code.
 */
const json = (payload, status = 200) => NextResponse.json(payload, { status });

/**
 * Accept a manual signup submission, enforce validation and rate limits,
 * upload the evidence zip, and create the pending review request.
 */
export async function POST(request) {
  let uploadedFileId = "";
  let storage = null;
  let evidenceBucketId = "";
  let clientIp = "";
  let ipAttemptReservation = null;
  let requestCreated = false;

  try {
    clientIp = getClientIpFromHeaders(request.headers);
    const config = getConfig();
    evidenceBucketId = config.evidenceBucketId;
    const services = createAppwriteServices(config);
    const databases = services.databases;
    storage = services.storage;

    const formData = await request.formData();
    const fullName = normalizeText(formData.get("fullName"));
    const email = normalizeEmail(formData.get("email"));
    const explanation = normalizeText(formData.get("explanation"));
    const fileValue = formData.get("file");
    const file = fileValue && typeof fileValue !== "string" ? fileValue : null;

    const validationError = validateManualSignupDraft({
      fullName,
      email,
      explanation,
      file,
    });
    if (validationError) {
      return json({ ok: false, error: validationError }, 400);
    }

    ipAttemptReservation = reserveManualSignupIpAttempt({ clientIp });
    if (!ipAttemptReservation.allowed) {
      return json(
        {
          ok: false,
          error: buildManualSignupIpThrottleMessage({
            retryAt: ipAttemptReservation.retryAt,
          }),
        },
        429
      );
    }

    const latestRequestResponse = await databases.listDocuments(
      config.databaseId,
      config.requestsCollectionId,
      [Query.equal("email", email), Query.orderDesc("$createdAt"), Query.limit(1)]
    );
    const latestRequest = Array.isArray(latestRequestResponse?.documents)
      ? latestRequestResponse.documents[0]
      : null;

    if (latestRequest && isManualSignupEmailRateLimited({ latestCreatedAt: latestRequest.$createdAt })) {
      ipAttemptReservation?.release?.();
      return json(
        {
          ok: false,
          error: buildManualSignupCooldownMessage({
            latestCreatedAt: latestRequest.$createdAt,
          }),
        },
        429
      );
    }

    uploadedFileId = ID.unique();
    const uploadFile = new File(
      [file],
      buildEvidenceUploadFileName({
        originalFileName: file.name,
        applicantEmail: email,
      }),
      {
        type: file.type || "application/zip",
        lastModified: Number(file.lastModified) || Date.now(),
      }
    );
    await storage.createFile(
      config.evidenceBucketId,
      uploadedFileId,
      uploadFile
    );

    const createdRequest = await databases.createDocument(
      config.databaseId,
      config.requestsCollectionId,
      ID.unique(),
      {
        fullName,
        email,
        explanation,
        status: MANUAL_SIGNUP_PENDING_STATUS,
        evidenceBucketId: config.evidenceBucketId,
        evidenceFileId: uploadedFileId,
        evidenceFileName: normalizeText(file?.name),
        evidenceFileSize: Number(file?.size || 0),
      }
    );
    requestCreated = true;

    return json({
      ok: true,
      email,
      requestId: normalizeText(createdRequest?.$id),
    });
  } catch (error) {
    if (storage && uploadedFileId && evidenceBucketId) {
      try {
        await storage.deleteFile(evidenceBucketId, uploadedFileId);
      } catch (cleanupError) {
        console.warn("[manual-signup] failed to clean up orphaned upload", {
          fileId: uploadedFileId,
          cleanupError,
        });
      }
    }

    if (!requestCreated) {
      ipAttemptReservation?.release?.();
    }

    console.error("[manual-signup] submission failed", {
      message: String(error?.message || error),
      clientIpPresent: Boolean(clientIp),
    });

    return json(
      {
        ok: false,
        error: "Failed to submit your request. Please try again.",
      },
      500
    );
  }
}
