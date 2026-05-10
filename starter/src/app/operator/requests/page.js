"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Query } from "appwrite";
import { account, databases, functions, storage } from "@/lib/appwrite";
import { getPublicErrorMessage } from "@/lib/publicErrorMessage";
import { notify } from "@/lib/notify";
import { checkOperator, logoutOperator } from "@/lib/operatorAuth";
import {
  MANUAL_SIGNUP_APPROVED_STATUS,
  formatFileSize,
  MANUAL_SIGNUP_PENDING_STATUS,
  MANUAL_SIGNUP_REJECTED_STATUS,
  sortManualSignupRequests,
} from "@/lib/manualSignup";

const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "alumniconnect_db";
const REQUESTS_COLLECTION_ID =
  process.env.NEXT_PUBLIC_MANUAL_SIGNUP_REQUESTS_COLLECTION_ID || "manual_signup_requests";
const EVIDENCE_BUCKET_ID =
  process.env.NEXT_PUBLIC_MANUAL_SIGNUP_EVIDENCE_BUCKET_ID || "manual_signup_evidence";
const REVIEW_FUNCTION_ID =
  process.env.NEXT_PUBLIC_OPERATOR_REVIEW_FUNCTION_ID || "review_signup_request";
const REQUESTS_PAGE_SIZE = 50;
const MAX_PREFERRED_REQUEST_LOOKUP_PAGES = 10;

/**
 * Parse JSON defensively when reading function execution payloads.
 */
const safeJsonParse = (raw) => {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/**
 * Wrap a trusted backend error message so the UI can display it directly.
 */
const createSafeFunctionError = (message) => {
  const error = new Error(String(message || "Review action failed."));
  error.isSafeFunctionMessage = true;
  return error;
};

/**
 * Map request statuses to the badge styling used in the queue UI.
 */
const getStatusClassName = (status) => {
  const normalized = String(status || "").toLowerCase();
  if (normalized === MANUAL_SIGNUP_APPROVED_STATUS) {
    return "border-emerald-400/30 bg-emerald-500/10 text-emerald-100";
  }
  if (normalized === MANUAL_SIGNUP_REJECTED_STATUS) {
    return "border-red-400/30 bg-red-500/10 text-red-100";
  }
  return "border-amber-400/30 bg-amber-500/10 text-amber-100";
};

/**
 * Format stored timestamps into a readable local date-time string.
 */
const formatTimestamp = (value) => {
  const timestamp = Date.parse(String(value || ""));
  if (!Number.isFinite(timestamp)) {
    return "Unknown";
  }
  return new Date(timestamp).toLocaleString();
};

/**
 * Merge paginated request results by ID and keep the combined list sorted.
 */
const mergeRequests = (existingRequests, nextRequests) => {
  const deduped = new Map();
  for (const request of existingRequests || []) {
    if (request?.$id) {
      deduped.set(request.$id, request);
    }
  }
  for (const request of nextRequests || []) {
    if (request?.$id) {
      deduped.set(request.$id, request);
    }
  }
  return sortManualSignupRequests(Array.from(deduped.values()));
};

/**
 * Render the operator review queue and coordinate loading, selection,
 * and approval or rejection of manual signup requests.
 */
export default function OperatorRequestsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [authorizing, setAuthorizing] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [requests, setRequests] = useState([]);
  const requestsRef = useRef([]);
  const [queueHasMore, setQueueHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedRequestId, setSelectedRequestId] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [reviewNoteDirty, setReviewNoteDirty] = useState(false);
  const [hydratedRequestId, setHydratedRequestId] = useState("");
  const [actionLoading, setActionLoading] = useState("");
  const [pageError, setPageError] = useState("");

  const selectedRequest = useMemo(
    () => requests.find((request) => request.$id === selectedRequestId) || null,
    [requests, selectedRequestId]
  );

  useEffect(() => {
    requestsRef.current = requests;
  }, [requests]);

  /**
   * Fetch a single page of requests from Appwrite using offset pagination.
   */
  const fetchRequestsPage = useCallback(async (offset) => {
    return databases.listDocuments(DATABASE_ID, REQUESTS_COLLECTION_ID, [
      Query.limit(REQUESTS_PAGE_SIZE),
      Query.offset(offset),
      Query.orderDesc("$createdAt"),
    ]);
  }, []);

  /**
   * Load the review queue, optionally append more results, and try to
   * preserve a preferred request selection across refreshes.
   */
  const loadRequests = useCallback(
    async (preferredRequestId, options = {}) => {
      const append = Boolean(options.append);
      if (append) {
        setLoadingMore(true);
      } else {
        setRefreshing(true);
      }

      try {
        let loadedCount = append ? requestsRef.current.length : 0;
        let combinedRequests = append ? requestsRef.current : [];
        const initialResponse = await fetchRequestsPage(loadedCount);
        let totalCount = Number(initialResponse?.total || 0);
        let pageDocuments = initialResponse?.documents || [];

        if (append) {
          combinedRequests = mergeRequests(requestsRef.current, pageDocuments);
          loadedCount += pageDocuments.length;
        } else {
          combinedRequests = sortManualSignupRequests(pageDocuments);
          loadedCount = pageDocuments.length;
        }
        let fetchedPages = 1;

        while (
          !append &&
          preferredRequestId &&
          !combinedRequests.some((request) => request.$id === preferredRequestId) &&
          loadedCount < totalCount &&
          fetchedPages < MAX_PREFERRED_REQUEST_LOOKUP_PAGES
        ) {
          const nextResponse = await fetchRequestsPage(loadedCount);
          pageDocuments = nextResponse?.documents || [];
          if (pageDocuments.length === 0) {
            break;
          }
          combinedRequests = mergeRequests(combinedRequests, pageDocuments);
          loadedCount += pageDocuments.length;
          totalCount = Number(nextResponse?.total || totalCount);
          fetchedPages += 1;
        }

        setRequests(combinedRequests);
        setQueueHasMore(loadedCount < totalCount);

        setSelectedRequestId((currentSelectedId) => {
          if (preferredRequestId && combinedRequests.some((request) => request.$id === preferredRequestId)) {
            return preferredRequestId;
          }
          if (combinedRequests.some((request) => request.$id === currentSelectedId)) {
            return currentSelectedId;
          }
          return combinedRequests[0]?.$id || "";
        });
        setPageError("");
      } catch (error) {
        setPageError(
          getPublicErrorMessage(error, "Failed to load signup review requests.")
        );
      } finally {
        if (append) {
          setLoadingMore(false);
        } else {
          setRefreshing(false);
          setLoading(false);
        }
      }
    },
    [fetchRequestsPage]
  );

  useEffect(() => {
    let cancelled = false;

    /**
     * Verify operator access, hydrate the current session, and load
     * the initial request queue for authorized users.
     */
    (async () => {
      const access = await checkOperator();
      if (cancelled) return;

      if (!access.isAuthenticated || !access.isOperator) {
        router.replace("/operator/login");
        return;
      }

      setAuthorizing(false);

      try {
        const user = await account.get();
        if (cancelled) return;
        setCurrentUser(user);
      } catch (error) {
        if (!cancelled) {
          setPageError(getPublicErrorMessage(error, "Failed to load operator session."));
        }
      }

      await loadRequests();
    })();

    return () => {
      cancelled = true;
    };
  }, [loadRequests, router]);

  useEffect(() => {
    if (!selectedRequestId) {
      setReviewNote("");
      setReviewNoteDirty(false);
      setHydratedRequestId("");
      return;
    }

    if (selectedRequestId !== hydratedRequestId) {
      setReviewNote(selectedRequest?.reviewNote || "");
      setReviewNoteDirty(false);
      setHydratedRequestId(selectedRequestId);
      return;
    }

    if (!reviewNoteDirty) {
      setReviewNote(selectedRequest?.reviewNote || "");
    }
  }, [hydratedRequestId, reviewNoteDirty, selectedRequest?.reviewNote, selectedRequestId]);

  /**
   * Select a request in the queue and reset note hydration when moving
   * between different records.
   */
  const handleSelectRequest = (requestId) => {
    setSelectedRequestId(requestId);
    if (requestId !== selectedRequestId) {
      setHydratedRequestId("");
    }
  };

  /**
   * Update the in-progress review note and mark it as locally edited.
   */
  const handleReviewNoteChange = (value) => {
    setReviewNote(value);
    if (!reviewNoteDirty) {
      setReviewNoteDirty(true);
    }
  };

  /**
   * End the operator session and return to the login page.
   */
  const handleLogout = async () => {
    try {
      await logoutOperator();
      router.push("/operator/login");
    } catch (error) {
      notify.error("Logout failed", {
        description: getPublicErrorMessage(error, "Failed to clear operator session."),
      });
    }
  };

  /**
   * Approve or reject the selected request, execute the backend review
   * action, and refresh the queue to reflect the latest status.
   */
  const handleReviewAction = async (action) => {
    if (!selectedRequest) return;
    const isApprove = action === MANUAL_SIGNUP_APPROVED_STATUS;
    const confirmed =
      typeof window === "undefined"
        ? true
        : window.confirm(
            isApprove
              ? "Approve this request, create the account, and send the approval email?"
              : "Reject this request? This will mark the application as rejected."
          );
    if (!confirmed) {
      return;
    }

    setActionLoading(action);
    try {
      const execution = await functions.createExecution(
        REVIEW_FUNCTION_ID,
        JSON.stringify({
          requestId: selectedRequest.$id,
          action,
          reviewNote: reviewNote.trim(),
        }),
        false
      );
      const parsed = safeJsonParse(execution?.responseBody);
      if (parsed?.ok !== true) {
        if (parsed?.error) {
          throw createSafeFunctionError(parsed.error);
        }
        throw new Error(execution?.stderr || "Review action failed.");
      }

      notify.success(
        action === MANUAL_SIGNUP_APPROVED_STATUS ? "Request approved" : "Request rejected",
        {
          description:
            action === MANUAL_SIGNUP_APPROVED_STATUS
              ? "The applicant account was created and the approval email was sent."
              : "The request was marked as rejected.",
        }
      );

      await loadRequests(selectedRequest.$id);
      setReviewNoteDirty(false);
      setHydratedRequestId(selectedRequest.$id);
    } catch (error) {
      const rawMessage = String(error?.message || "");
      const message =
        error?.isSafeFunctionMessage && rawMessage
          ? rawMessage
          : getPublicErrorMessage(error, "Failed to update the request.");
      if (/already been reviewed|already processing/i.test(rawMessage)) {
        await loadRequests(selectedRequest.$id);
        setReviewNoteDirty(false);
        setHydratedRequestId(selectedRequest.$id);
      }
      notify.error("Action failed", {
        description: message,
      });
    } finally {
      setActionLoading("");
    }
  };

  if (authorizing || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#000814] text-slate-300">
        <p className="text-sm text-slate-400">Loading operator review queue...</p>
      </div>
    );
  }

  const pendingCount = requests.filter(
    (request) => request.status === MANUAL_SIGNUP_PENDING_STATUS
  ).length;

  return (
    <main className="min-h-screen bg-[#000814] px-4 py-6 text-slate-200 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-[#050C19]/90 p-5 shadow-2xl sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#5eb3f8]">
              Operator Queue
            </p>
            <h1 className="mt-2 text-2xl font-semibold text-white sm:text-3xl">
              Manual signup requests
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              {pendingCount} pending request{pendingCount === 1 ? "" : "s"}.
              {currentUser?.email ? ` Signed in as ${currentUser.email}.` : ""}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void loadRequests(selectedRequestId)}
              disabled={refreshing}
              className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-xl border border-white/10 bg-transparent px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5 hover:text-white"
            >
              Sign out
            </button>
          </div>
        </div>

        {pageError ? (
          <div
            role="alert"
            className="mt-4 rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-100"
          >
            {pageError}
          </div>
        ) : null}

        <div className="mt-6 grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <section className="rounded-3xl border border-white/10 bg-[#050C19]/90 p-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Queue</h2>
              <span className="text-xs text-slate-500">
                Showing {requests.length}
                {queueHasMore ? "+" : ""} request{requests.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="mt-4 grid gap-3">
              {requests.length === 0 ? (
                <p className="rounded-2xl border border-white/10 bg-white/5 px-4 py-5 text-sm text-slate-400">
                  No signup review requests yet.
                </p>
              ) : (
                requests.map((request) => (
                  <button
                    key={request.$id}
                    type="button"
                    onClick={() => handleSelectRequest(request.$id)}
                    className={`rounded-2xl border px-4 py-3 text-left transition-colors ${
                      request.$id === selectedRequestId
                        ? "border-[#5eb3f8]/50 bg-[#0a1628]"
                        : "border-white/10 bg-white/5 hover:bg-white/10"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium text-white">{request.fullName || "Unnamed"}</p>
                        <p className="mt-1 text-xs text-slate-400">{request.email}</p>
                      </div>
                      <span
                        className={`rounded-full border px-2 py-1 text-[11px] font-semibold uppercase tracking-wide ${getStatusClassName(
                          request.status
                        )}`}
                      >
                        {request.status || "unknown"}
                      </span>
                    </div>
                    <p className="mt-3 text-xs text-slate-500">
                      Submitted {formatTimestamp(request.$createdAt)}
                    </p>
                  </button>
                ))
              )}
            </div>

            {queueHasMore ? (
              <button
                type="button"
                onClick={() => void loadRequests(selectedRequestId, { append: true })}
                disabled={loadingMore}
                className="mt-4 w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loadingMore ? "Loading more..." : "Load more requests"}
              </button>
            ) : null}
          </section>

          <section className="rounded-3xl border border-white/10 bg-[#050C19]/90 p-5 shadow-xl">
            {selectedRequest ? (
              <div className="grid gap-6">
                <div className="flex flex-col gap-3 border-b border-white/10 pb-5 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#5eb3f8]">
                      Request Details
                    </p>
                    <h2 className="mt-2 text-2xl font-semibold text-white">
                      {selectedRequest.fullName || "Unnamed"}
                    </h2>
                    <p className="mt-2 text-sm text-slate-400">{selectedRequest.email}</p>
                  </div>
                  <span
                    className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wide ${getStatusClassName(
                      selectedRequest.status
                    )}`}
                  >
                    {selectedRequest.status}
                  </span>
                </div>

                <dl className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-2xl border border-white/10 bg-[#0a1628] p-4">
                    <dt className="text-xs uppercase tracking-wide text-slate-500">Submitted</dt>
                    <dd className="mt-2 text-sm text-slate-200">
                      {formatTimestamp(selectedRequest.$createdAt)}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0a1628] p-4">
                    <dt className="text-xs uppercase tracking-wide text-slate-500">Reviewed</dt>
                    <dd className="mt-2 text-sm text-slate-200">
                      {selectedRequest.reviewedAt
                        ? formatTimestamp(selectedRequest.reviewedAt)
                        : "Not reviewed yet"}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0a1628] p-4">
                    <dt className="text-xs uppercase tracking-wide text-slate-500">Evidence</dt>
                    <dd className="mt-2 text-sm text-slate-200">
                      {selectedRequest.evidenceFileName || "Unknown file"}
                    </dd>
                    <p className="mt-1 text-xs text-slate-500">
                      {formatFileSize(selectedRequest.evidenceFileSize)}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0a1628] p-4">
                    <dt className="text-xs uppercase tracking-wide text-slate-500">Approved User</dt>
                    <dd className="mt-2 text-sm text-slate-200">
                      {selectedRequest.approvedUserId || "No account created"}
                    </dd>
                  </div>
                </dl>

                <div className="rounded-2xl border border-white/10 bg-[#0a1628] p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-semibold text-white">Applicant explanation</h3>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-300">
                        {selectedRequest.explanation || "No explanation provided."}
                      </p>
                    </div>
                    <a
                      href={storage.getFileDownload(
                        selectedRequest.evidenceBucketId || EVIDENCE_BUCKET_ID,
                        selectedRequest.evidenceFileId
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10"
                    >
                      Open zip
                    </a>
                  </div>
                </div>

                <label className="grid gap-2 text-sm">
                  <span className="font-medium text-slate-200">Internal review note</span>
                  <textarea
                    value={reviewNote}
                    onChange={(event) => handleReviewNoteChange(event.target.value)}
                    rows={5}
                    placeholder="Optional note for operator records."
                    className="rounded-2xl border border-white/10 bg-[#0a1628] px-4 py-3 text-white outline-none transition-colors focus:border-[#5eb3f8]"
                  />
                </label>

                <div className="flex flex-col gap-3 border-t border-white/10 pt-5 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => void handleReviewAction(MANUAL_SIGNUP_APPROVED_STATUS)}
                    disabled={
                      selectedRequest.status !== MANUAL_SIGNUP_PENDING_STATUS || Boolean(actionLoading)
                    }
                    className="rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {actionLoading === MANUAL_SIGNUP_APPROVED_STATUS
                      ? "Approving..."
                      : "Approve and create account"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReviewAction(MANUAL_SIGNUP_REJECTED_STATUS)}
                    disabled={
                      selectedRequest.status !== MANUAL_SIGNUP_PENDING_STATUS || Boolean(actionLoading)
                    }
                    className="rounded-xl border border-red-400/30 bg-red-500/10 px-5 py-3 text-sm font-semibold text-red-100 transition-colors hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {actionLoading === MANUAL_SIGNUP_REJECTED_STATUS
                      ? "Rejecting..."
                      : "Reject request"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex min-h-[320px] items-center justify-center rounded-2xl border border-dashed border-white/10 bg-white/5 text-sm text-slate-400">
                Select a request from the queue.
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
