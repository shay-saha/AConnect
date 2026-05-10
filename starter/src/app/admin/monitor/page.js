"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { account, databases, client, functions } from "@/lib/appwrite";
import { Query } from "appwrite";
import { notify } from "@/lib/notify";
import { useSearchParams } from "next/navigation";

const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "alumniconnect_db";
const COMMUNITIES_COLLECTION_ID = process.env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID || "communities";
const PROFILES_COLLECTION_ID = process.env.NEXT_PUBLIC_PROFILES_COLLECTION_ID || "profiles";
const MESSAGES_COLLECTION_ID = process.env.NEXT_PUBLIC_MESSAGES_COLLECTION_ID || "messages";
const SHUFFLE_GROUPS_COLLECTION_ID = process.env.NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID || "shuffle_groups";
const REPORTS_COLLECTION_ID = process.env.NEXT_PUBLIC_REPORTS_COLLECTION_ID || "reports";
const CHAT_POLL_VOTE_FUNCTION_ID = process.env.NEXT_PUBLIC_CHAT_POLL_VOTE_FUNCTION_ID || "chat_poll_vote";
const MONITOR_LIST_COLLAPSE_BREAKPOINT = 1350;

const BLOCKED_MESSAGE_TEXT = "This message has been blocked after a further review of its content, as it may violate our community safety guidelines.";
const SHARE_CARD_PLACEHOLDER_TEXT = "share cards are not visible in monitoring view";

/**
 * Parse JSON safely and return null for invalid payloads.
 */
const parseJsonSafely = (value) => {
  const text = String(value || "").trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/**
 * Detect whether a message should be treated as a shared-post placeholder.
 */
const isShareMessage = (message) => {
  const messageType = String(message?.type || "").trim().toLowerCase();
  if (messageType === "post_share" || messageType === "share") {
    return true;
  }

  const body = String(message?.body || "").trim();
  if (!body) return false;

  const loweredBody = body.toLowerCase();
  if (loweredBody.startsWith("postid")) {
    return true;
  }

  const parsedBody = parseJsonSafely(body);
  if (!parsedBody || typeof parsedBody !== "object") {
    return false;
  }

  const payloadType = String(parsedBody.type || parsedBody.messageType || "").trim().toLowerCase();
  if (payloadType === "post_share" || payloadType === "share") {
    return true;
  }

  const payloadPostId = String(parsedBody.postId || "").trim();
  return Boolean(payloadPostId);
};

/**
 * Resolve the text body shown in the monitoring UI for a message.
 */
const getMonitoringMessageBody = (message) => {
  if (isShareMessage(message)) {
    return SHARE_CARD_PLACEHOLDER_TEXT;
  }
  const text = String(message?.body || "").trim();
  return text || "(empty message)";
};

/**
 * Render lightweight bold formatting for monitored message text.
 */
const renderFormattedMessage = (text) => {
  const normalized = String(text || "").replace(/\r\n/g, "\n");
  const parts = normalized.split(/(\*\*.*?\*\*)/g);

  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    return <span key={index}>{part}</span>;
  });
};

/**
 * Detect whether a chat message contains an embedded poll.
 */
const isPollMessage = (message) =>
  String(message?.type || "").trim().toLowerCase() === "poll";

/**
 * Convert a value into a non-negative integer fallback-safe count.
 */
const toSafeInteger = (value, fallback = 0) => {
  const numberValue = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numberValue)) return fallback;
  return Math.max(0, Math.floor(numberValue));
};

/**
 * Parse a function execution response body as JSON.
 */
const parseFunctionJson = (value) => {
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/**
 * Normalize vote-count arrays into safe integer values.
 */
const toSafeVoteCounts = (value) => {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => toSafeInteger(entry, 0));
};

/**
 * Convert poll visibility settings into an admin-facing label.
 */
const getPollVisibilityLabel = (value) => {
  if (value === "always") return "Visibility: Always Visible";
  if (value === "after_close") return "Visibility: After Close";
  return "Visibility: After Vote";
};

/**
 * Convert the poll unvote setting into an admin-facing label.
 */
const getPollUnvoteLabel = (value) => {
  if (value === false || value === 0 || value === "0") return "Unvote: Disabled";
  if (typeof value === "string" && value.trim().toLowerCase() === "false") return "Unvote: Disabled";
  return "Unvote: Allowed";
};

/**
 * Format a poll date for display inside the moderation panel.
 */
const formatPollDate = (date) =>
  `${String(date.getDate()).padStart(2, "0")} ${date.toLocaleString("en-US", { month: "short" })} ${date.getFullYear()}`;

/**
 * Format a poll close timestamp into a readable admin label.
 */
const formatPollCloseDateTime = (value) => {
  const timestamp = new Date(value || "").getTime();
  if (!Number.isFinite(timestamp)) return null;

  const date = new Date(timestamp);
  const dateLabel = formatPollDate(date);
  const timeLabel = date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  return `Closes on ${dateLabel} at ${timeLabel}`;
};

/**
 * Render the moderation dashboard for active shuffle-group chats and
 * reported messages, including realtime message monitoring.
 */
export default function MonitorPage() {
  const searchParams = useSearchParams();
  const requestedReportId = searchParams.get("reportId");
  const [currentUser, setCurrentUser] = useState(null);
  const [community, setCommunity] = useState(null);
  const [groups, setGroups] = useState([]);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [messages, setMessages] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [error, setError] = useState("");

  const [reports, setReports] = useState([]);
  const [showReports, setShowReports] = useState(false);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState(null);
  const [selectedReport, setSelectedReport] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [isNarrowLayout, setIsNarrowLayout] = useState(false);
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [pollStatesByMessageId, setPollStatesByMessageId] = useState({});

  const messagesEndRef = useRef(null);
  const highlightedMessageRef = useRef(null);
  const unsubscribeRef = useRef(null);
  const pollRef = useRef(null);
  const hasHandledRequestedReportRef = useRef(false);
  const profilesRef = useRef({});

  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);

  /**
   * Load the latest poll state for a monitored poll message.
   */
  const fetchAdminPollState = useCallback(async (messageId) => {
    const normalizedMessageId = String(messageId || "").trim();
    if (!normalizedMessageId || !CHAT_POLL_VOTE_FUNCTION_ID) {
      return;
    }

    try {
      const execution = await functions.createExecution(
        CHAT_POLL_VOTE_FUNCTION_ID,
        JSON.stringify({
          action: "getPollState",
          messageId: normalizedMessageId,
          adminOverride: true,
        }),
        false
      );
      const parsed = parseFunctionJson(execution?.responseBody);
      if (parsed?.ok === false) {
        throw new Error(parsed.error || "Failed to load poll state");
      }

      const voteCounts = toSafeVoteCounts(parsed?.voteCounts);
      const totalVotes = toSafeInteger(
        parsed?.totalVotes,
        voteCounts.reduce((sum, count) => sum + count, 0)
      );

      setPollStatesByMessageId((prev) => {
        const current = prev[normalizedMessageId];
        const unchanged =
          current &&
          current.totalVotes === totalVotes &&
          Array.isArray(current.voteCounts) &&
          current.voteCounts.length === voteCounts.length &&
          current.voteCounts.every((count, index) => count === voteCounts[index]);

        if (unchanged) return prev;

        return {
          ...prev,
          [normalizedMessageId]: {
            voteCounts,
            totalVotes,
          },
        };
      });
    } catch (err) {
      console.warn("Failed to load admin poll state:", err);
    }
  }, []);

  /**
   * Refresh cached poll state for the currently loaded message list.
   */
  const refreshAdminPollStates = useCallback(async (nextMessages) => {
    const pollMessages = Array.isArray(nextMessages) ? nextMessages.filter((message) => isPollMessage(message)) : [];
    const nextPollIds = new Set(pollMessages.map((message) => String(message.$id || "").trim()).filter(Boolean));

    setPollStatesByMessageId((prev) => {
      const filteredEntries = Object.entries(prev).filter(([messageId]) => nextPollIds.has(messageId));
      if (filteredEntries.length === Object.keys(prev).length) {
        return prev;
      }
      return Object.fromEntries(filteredEntries);
    });

    if (!CHAT_POLL_VOTE_FUNCTION_ID || pollMessages.length === 0) {
      return;
    }

    await Promise.allSettled(
      pollMessages.map((message) => fetchAdminPollState(message.$id))
    );
  }, [fetchAdminPollState]);

  /**
   * Ensure profile data is loaded for the provided user IDs.
   */
  const ensureProfilesLoaded = useCallback(async (userIds) => {
    const uniqueUserIds = Array.from(
      new Set((userIds || []).map((userId) => String(userId || "").trim()).filter(Boolean))
    );
    const missingUserIds = uniqueUserIds.filter((userId) => !profilesRef.current[userId]);
    if (missingUserIds.length === 0) {
      return;
    }

    const profileEntries = await Promise.all(
      missingUserIds.map(async (userId) => {
        try {
          const profile = await databases.getDocument(
            DATABASE_ID,
            PROFILES_COLLECTION_ID,
            userId
          );
          return [userId, profile];
        } catch {
          return [userId, { displayName: "Unknown User", avatarUrl: "" }];
        }
      })
    );

    setProfiles((prev) => {
      const next = { ...prev };
      for (const [userId, profile] of profileEntries) {
        if (!next[userId]) {
          next[userId] = profile;
        }
      }
      return next;
    });
  }, []);

  /**
   * Keep the latest monitored messages visible in the viewport.
   */
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  /**
   * Scroll the selected reported message into view.
   */
  const scrollToHighlightedMessage = () => {
    if (highlightedMessageRef.current) {
      highlightedMessageRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  useEffect(() => {
    if (!highlightedMessageId) {
      scrollToBottom();
    }
  }, [messages, highlightedMessageId]);

  useEffect(() => {
    if (highlightedMessageId) {
      setTimeout(scrollToHighlightedMessage, 100);
    }
  }, [highlightedMessageId, messages]);

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(max-width: ${MONITOR_LIST_COLLAPSE_BREAKPOINT}px)`);

    const syncLayoutMode = (isNarrow) => {
      setIsNarrowLayout(isNarrow);
      setLeftPanelOpen(!isNarrow);
    };

    syncLayoutMode(mediaQuery.matches);

    const handleMediaChange = (event) => {
      syncLayoutMode(event.matches);
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener("change", handleMediaChange);
    } else {
      mediaQuery.addListener(handleMediaChange);
    }

    return () => {
      if (mediaQuery.removeEventListener) {
        mediaQuery.removeEventListener("change", handleMediaChange);
      } else {
        mediaQuery.removeListener(handleMediaChange);
      }
    };
  }, []);

  /**
   * Load pending moderation reports for the current community.
   */
  const fetchReports = async (communityId) => {
    if (!communityId) return;
    setReportsLoading(true);
    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        REPORTS_COLLECTION_ID,
        [
          Query.equal("communityId", communityId),
          Query.equal("status", "pending"),
          Query.orderDesc("$createdAt"),
          Query.limit(50),
        ]
      );
      setReports(response.documents);
      const reporterIds = response.documents.map((report) => report.reporterId);
      await ensureProfilesLoaded(reporterIds);
    } catch (err) {
      console.error("Failed to fetch reports:", err);
      setReports([]);
    } finally {
      setReportsLoading(false);
    }
  };

  useEffect(() => {
    /**
     * Load the current admin's community, active shuffle groups,
     * and initial moderation reports.
     */
    async function init() {
      try {
        const user = await account.get();
        setCurrentUser(user);

        const commResponse = await databases.listDocuments(
          DATABASE_ID,
          COMMUNITIES_COLLECTION_ID,
          [Query.equal("adminUserId", user.$id)]
        );

        if (commResponse.documents.length === 0) {
          setError("No community found. Please create a community first.");
          notify.error("No community found", {
            description: "Please create a community first.",
          });
          setLoading(false);
          return;
        }

        const comm = commResponse.documents[0];
        setCommunity(comm);

        const groupsResponse = await databases.listDocuments(
          DATABASE_ID,
          SHUFFLE_GROUPS_COLLECTION_ID,
          [
            Query.equal("communityId", comm.$id),
            Query.equal("active", true),
            Query.orderDesc("roundNumber"),
            Query.limit(50),
          ]
        );

        setGroups(groupsResponse.documents);

        fetchReports(comm.$id);
      } catch (err) {
        console.error("Init failed:", err);
        setError("Failed to load monitoring data.");
        notify.error("Failed to load monitoring data.");
      } finally {
        setLoading(false);
      }
    }
    init();
  }, []);

  useEffect(() => {
    if (!selectedGroup) return;

    ensureProfilesLoaded(selectedGroup.members || []);
  }, [selectedGroup, ensureProfilesLoaded]);

  useEffect(() => {
    /**
     * Load messages for the selected group and keep them updated via
     * realtime events plus polling fallback.
     */
    if (!selectedGroup) return;

    const conversationId = selectedGroup.$id;
    setPollStatesByMessageId({});

    async function fetchMessages() {
      setMessagesLoading(true);
      try {
        const response = await databases.listDocuments(
          DATABASE_ID,
          MESSAGES_COLLECTION_ID,
          [
            Query.equal("conversationId", conversationId),
            Query.orderAsc("$createdAt"),
            Query.limit(200),
          ]
        );
        setMessages(response.documents);
        await refreshAdminPollStates(response.documents);
      } catch (err) {
        console.error("Failed to fetch messages:", err);
        setMessages([]);
        setPollStatesByMessageId({});
      } finally {
        setMessagesLoading(false);
      }
    }

    fetchMessages();

    if (unsubscribeRef.current) {
      unsubscribeRef.current();
    }
    if (pollRef.current) {
      clearInterval(pollRef.current);
    }

    const channel = `databases.${DATABASE_ID}.collections.${MESSAGES_COLLECTION_ID}.documents`;
    unsubscribeRef.current = client.subscribe(channel, (response) => {
      const payload = response.payload;
      if (payload.conversationId === conversationId) {
        if (
          response.events.includes(
            `databases.${DATABASE_ID}.collections.${MESSAGES_COLLECTION_ID}.documents.*.create`
          )
        ) {
          setMessages((prev) => {
            if (prev.find((m) => m.$id === payload.$id)) return prev;
            return [...prev, payload];
          });
          if (isPollMessage(payload)) {
            void fetchAdminPollState(payload.$id);
          }
        } else if (
          response.events.includes(
            `databases.${DATABASE_ID}.collections.${MESSAGES_COLLECTION_ID}.documents.*.update`
          )
        ) {
          setMessages((prev) =>
            prev.map((m) => (m.$id === payload.$id ? payload : m))
          );
          if (isPollMessage(payload)) {
            void fetchAdminPollState(payload.$id);
          }
        }
      }
    });

    pollRef.current = setInterval(fetchMessages, 10000);

    return () => {
      if (unsubscribeRef.current) {
        unsubscribeRef.current();
      }
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [fetchAdminPollState, refreshAdminPollStates, selectedGroup]);

  /**
   * Open the reported conversation and highlight the reported message.
   */
  const handleReportClick = useCallback(async (report) => {
    setSelectedReport(report);
    setHighlightedMessageId(report.messageId);
    if (isNarrowLayout) {
      setLeftPanelOpen(false);
    }

    try {
      const groupsResponse = await databases.listDocuments(
        DATABASE_ID,
        SHUFFLE_GROUPS_COLLECTION_ID,
        [Query.equal("$id", report.conversationId)]
      );

      if (groupsResponse.documents.length > 0) {
        setSelectedGroup(groupsResponse.documents[0]);
      } else {
        setSelectedGroup({ $id: report.conversationId, members: [], roundNumber: "?" });
      }
    } catch (err) {
      console.error("Failed to load group for report:", err);
      setSelectedGroup({ $id: report.conversationId, members: [], roundNumber: "?" });
    }
  }, [isNarrowLayout]);

  useEffect(() => {
    hasHandledRequestedReportRef.current = false;
  }, [requestedReportId]);

  useEffect(() => {
    if (!requestedReportId || reportsLoading || loading) return;
    if (hasHandledRequestedReportRef.current) return;

    setShowReports(true);
    hasHandledRequestedReportRef.current = true;

    const targetReport = reports.find((report) => report.$id === requestedReportId);
    if (targetReport) {
      handleReportClick(targetReport);
    }
  }, [requestedReportId, reports, reportsLoading, loading, handleReportClick]);

  /**
   * Replace the reported message body with the blocked notice and resolve the report.
   */
  const handleBlockMessage = async () => {
    if (!selectedReport || !highlightedMessageId) return;
    setActionLoading(true);

    const blockPromise = (async () => {
      await databases.updateDocument(
        DATABASE_ID,
        MESSAGES_COLLECTION_ID,
        highlightedMessageId,
        {
          body: BLOCKED_MESSAGE_TEXT,
          attachments: [],
        }
      );

      await databases.updateDocument(
        DATABASE_ID,
        REPORTS_COLLECTION_ID,
        selectedReport.$id,
        { status: "resolved" }
      );

      if (community) {
        fetchReports(community.$id);
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.$id === highlightedMessageId
            ? { ...m, body: BLOCKED_MESSAGE_TEXT, attachments: [] }
            : m
        )
      );

      setHighlightedMessageId(null);
      setSelectedReport(null);
    })();

    notify.promise(blockPromise, {
      loading: "Blocking content...",
      success: "Content blocked and report resolved.",
      error: "Failed to block message. Please try again.",
    });

    try {
      await blockPromise;
    } catch (err) {
      console.error("Failed to block message:", err);
    } finally {
      setActionLoading(false);
    }
  };

  /**
   * Dismiss the selected report without altering the message content.
   */
  const handleDismissReport = async () => {
    if (!selectedReport) return;
    setActionLoading(true);

    const dismissPromise = (async () => {
      await databases.updateDocument(
        DATABASE_ID,
        REPORTS_COLLECTION_ID,
        selectedReport.$id,
        { status: "dismissed" }
      );

      if (community) {
        fetchReports(community.$id);
      }

      setHighlightedMessageId(null);
      setSelectedReport(null);
    })();

    notify.promise(dismissPromise, {
      loading: "Dismissing report...",
      success: "Report dismissed.",
      error: "Failed to dismiss report. Please try again.",
    });

    try {
      await dismissPromise;
    } catch (err) {
      console.error("Failed to dismiss report:", err);
    } finally {
      setActionLoading(false);
    }
  };

  const BOT_ID = "icebreaker-bot";

  /**
   * Resolve display names for monitored message senders, including the bot.
   */
  const getDisplayName = (userId) => {
    if (userId === BOT_ID) {
      return "AlumniConnect AI";
    }
    return profiles[userId]?.displayName || "Unknown";
  };

  /**
   * Format message timestamps for the moderation timeline.
   */
  const formatTime = (timestamp) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  /**
   * Format relative times for the pending-reports list.
   */
  const formatRelativeTime = (timestamp) => {
    const now = new Date();
    const date = new Date(timestamp);
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    return `${diffDays}d ago`;
  };

  if (loading) {
    return (
      <div className="flex h-screen bg-[#000814] items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-[#5eb3f8] border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-slate-400 text-sm">Loading monitoring data...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-screen bg-[#000814] items-center justify-center">
        <div className="text-center space-y-2">
          <p className="text-red-400">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-screen bg-[#000814] overflow-hidden">
      {isNarrowLayout && !leftPanelOpen && (
        <button
          onClick={() => setLeftPanelOpen(true)}
          className="absolute left-4 top-4 z-20 rounded-lg border border-[#5eb3f8]/40 bg-[#01294D]/95 px-3 py-2 text-xs font-medium text-[#5eb3f8] shadow-lg shadow-[#01294D]/30 transition-colors hover:bg-[#023e73]"
        >
          Open Groups / Reports
        </button>
      )}

      {isNarrowLayout && leftPanelOpen && (
        <button
          aria-label="Close groups and reports panel"
          onClick={() => setLeftPanelOpen(false)}
          className="absolute inset-0 z-20 bg-black/45"
        />
      )}

      <aside
        className={`${isNarrowLayout
            ? "absolute inset-y-0 left-0 z-30 w-80 max-w-[85vw] transform transition-transform duration-300"
            : "w-80"
          } ${isNarrowLayout && !leftPanelOpen ? "-translate-x-full pointer-events-none" : "translate-x-0"
          } border-r border-white/10 flex flex-col bg-[#000814]`}
      >
        <div className="p-4 border-b border-white/10">
          <div className="flex gap-2">
            <button
              onClick={() => {
                setShowReports(false);
                setHighlightedMessageId(null);
                setSelectedReport(null);
              }}
              className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-colors ${!showReports
                ? "bg-[#01294D] text-[#5eb3f8] border border-[#5eb3f8]/30"
                : "bg-white/5 text-slate-400 hover:bg-white/10"
                }`}
            >
              Groups
            </button>
            <button
              onClick={() => {
                setShowReports(true);
                if (community) fetchReports(community.$id);
              }}
              className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-colors relative ${showReports
                ? "bg-[#01294D] text-[#5eb3f8] border border-[#5eb3f8]/30"
                : "bg-white/5 text-slate-400 hover:bg-white/10"
                }`}
            >
              Reports
              {reports.length > 0 && (
                <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center">
                  {reports.length}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="p-4 border-b border-white/10">
          <h2 className="text-white font-bold text-lg">
            {showReports ? "Pending Reports" : "Active Shuffle Groups"}
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            {showReports
              ? `${reports.length} report${reports.length !== 1 ? "s" : ""} pending`
              : `${groups.length} group${groups.length !== 1 ? "s" : ""} active`}
          </p>
        </div>

        <div className="flex-1 overflow-y-auto panel-scrollbar">
          {showReports ? (
            reportsLoading ? (
              <div className="flex items-center justify-center p-8">
                <div className="w-6 h-6 border-2 border-[#5eb3f8] border-t-transparent rounded-full animate-spin"></div>
              </div>
            ) : reports.length === 0 ? (
              <div className="p-4 text-center">
                <p className="text-slate-500 text-sm">No pending reports</p>
                <p className="text-slate-600 text-xs mt-1">
                  All reports have been reviewed
                </p>
              </div>
            ) : (
              <div className="p-2 space-y-2">
                {reports.map((report) => (
                  <button
                    key={report.$id}
                    onClick={() => handleReportClick(report)}
                    className={`w-full text-left p-3 rounded-lg transition-colors ${selectedReport?.$id === report.$id
                      ? "bg-red-900/30 border border-red-500/30"
                      : "bg-white/5 hover:bg-white/10 border border-transparent"
                      }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-red-400 text-xs font-medium">
                        ⚠️ Report
                      </span>
                      <span className="text-xs text-slate-500">
                        {formatRelativeTime(report.$createdAt)}
                      </span>
                    </div>
                    <p className="text-white text-sm line-clamp-2">
                      {report.reason}
                    </p>
                    <p className="text-slate-400 text-xs mt-1">
                      Reported by: {getDisplayName(report.reporterId)}
                    </p>
                    <p className="text-slate-500 text-xs mt-1">
                      Message ID: {report.messageId?.substring(0, 8)}...
                    </p>
                  </button>
                ))}
              </div>
            )
          ) : (
            groups.length === 0 ? (
              <div className="p-4 text-center">
                <p className="text-slate-500 text-sm">No active groups</p>
                <p className="text-slate-600 text-xs mt-1">
                  Run a shuffle to create groups
                </p>
              </div>
            ) : (
              <div className="p-2 space-y-1">
                {groups.map((group) => (
                  <button
                    key={group.$id}
                    onClick={() => {
                      setSelectedGroup(group);
                      setMessages([]);
                      setHighlightedMessageId(null);
                      setSelectedReport(null);
                      if (isNarrowLayout) {
                        setLeftPanelOpen(false);
                      }
                    }}
                    className={`w-full text-left p-3 rounded-lg transition-colors ${selectedGroup?.$id === group.$id
                      ? "bg-[#01294D] border border-[#5eb3f8]/30"
                      : "bg-white/5 hover:bg-white/10 border border-transparent"
                      }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-white font-medium">
                        Round {group.roundNumber} ({group.$id.substring(0, 4)})
                      </span>
                      <span className="text-xs text-slate-400">
                        {group.members?.length || 0} members
                      </span>
                    </div>
                    <p className="text-slate-500 text-xs mt-1">
                      Group ID: {group.$id.substring(0, 8)}
                    </p>
                  </button>
                ))}
              </div>
            )
          )}
        </div>
      </aside>

      <main className="min-w-0 flex-1 flex flex-col">
        {!selectedGroup ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <svg
                className="w-16 h-16 mx-auto text-slate-600 mb-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                />
              </svg>
              <h3 className="text-white font-semibold text-lg">
                {showReports
                  ? "Select a report to review"
                  : "Select a group to monitor"}
              </h3>
              <p className="text-slate-400 text-sm mt-1">
                {showReports
                  ? "Click on a pending report to view the conversation"
                  : "Choose an active shuffle group from the left panel"}
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="p-4 border-b border-white/10 bg-[#0a1628]">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-white font-bold">
                    Monitoring: Round {selectedGroup.roundNumber} (
                    {selectedGroup.$id.substring(0, 4)})
                  </h3>
                  <p className="text-slate-400 text-sm mt-0.5">
                    {selectedGroup.members?.length || 0} members • Round{" "}
                    {selectedGroup.roundNumber}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
                  Live
                </div>
              </div>

              {selectedGroup.members && selectedGroup.members.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-3">
                  {selectedGroup.members.map((memberId) => (
                    <span
                      key={memberId}
                      className="px-2 py-1 bg-white/5 rounded-full text-xs text-slate-300"
                    >
                      {getDisplayName(memberId)}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto panel-scrollbar p-4 space-y-4">
              {messagesLoading && messages.length === 0 ? (
                <div className="flex items-center justify-center h-full">
                  <div className="w-6 h-6 border-2 border-[#5eb3f8] border-t-transparent rounded-full animate-spin"></div>
                </div>
              ) : messages.length === 0 ? (
                <div className="flex items-center justify-center h-full">
                  <p className="text-slate-500 text-sm">
                    No messages yet in this group
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isHighlighted = msg.$id === highlightedMessageId;
                  const isBlocked = msg.body === BLOCKED_MESSAGE_TEXT;
                  const displayBody = getMonitoringMessageBody(msg);
                  const isSharePlaceholder = displayBody === SHARE_CARD_PLACEHOLDER_TEXT;
                  const showPollCard = !isBlocked && isPollMessage(msg);
                  const adminPollState = pollStatesByMessageId[msg.$id];
                  const pollOptions = Array.isArray(msg.pollOptions) ? msg.pollOptions : [];
                  const pollVoteCounts = adminPollState?.voteCounts || (Array.isArray(msg.pollVoteCounts) ? msg.pollVoteCounts : []);
                  const pollTotalVotes =
                    typeof adminPollState?.totalVotes === "number" && Number.isFinite(adminPollState.totalVotes)
                      ? Math.max(0, Math.floor(adminPollState.totalVotes))
                      : typeof msg.pollTotalVotes === "number" && Number.isFinite(msg.pollTotalVotes)
                        ? Math.max(0, Math.floor(msg.pollTotalVotes))
                      : pollVoteCounts.reduce((sum, count) => sum + toSafeInteger(count, 0), 0);
                  const pollClosed = (() => {
                    const timestamp = new Date(msg.pollClosesAt || "").getTime();
                    return Number.isFinite(timestamp) ? timestamp <= Date.now() : false;
                  })();
                  const pollCloseDateTime = formatPollCloseDateTime(msg.pollClosesAt);

                  return (
                    <div
                      key={msg.$id}
                      ref={isHighlighted ? highlightedMessageRef : null}
                      className={`flex flex-col items-start transition-all duration-300 ${isHighlighted
                        ? "bg-red-900/20 -mx-2 px-2 py-2 rounded-lg border border-red-500/30"
                        : ""
                        }`}
                    >
                      <span className="text-xs text-[#5eb3f8] mb-1 ml-1">
                        {getDisplayName(msg.senderId)}
                      </span>
                      <div
                        className={`rounded-2xl rounded-tl-sm px-4 py-2 max-w-[70%] ${isBlocked
                          ? "bg-red-900/30 border border-red-500/20"
                          : "bg-white/10"
                          }`}
                      >
                        {showPollCard ? (
                          <div className="w-full min-w-[18rem]">
                            <div className="mb-2 flex items-center gap-2">
                              <span className="rounded-full border border-red-500/20 bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold text-red-400">
                                Poll
                              </span>
                              {pollClosed ? (
                                <span className="rounded-full border border-slate-500/20 bg-slate-500/10 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                                  Closed
                                </span>
                              ) : null}
                            </div>

                            <p className="mb-3 text-sm font-semibold text-white whitespace-pre-wrap break-words">
                              {renderFormattedMessage(String(msg.body || "").trim() || "Poll")}
                            </p>

                            <div className="space-y-2">
                              {pollOptions.map((option, index) => {
                                const votes = toSafeInteger(pollVoteCounts[index], 0);
                                const pct = pollTotalVotes > 0 ? Math.round((votes / pollTotalVotes) * 100) : 0;

                                return (
                                  <div
                                    key={`${msg.$id}_poll_option_${index}`}
                                    className="overflow-hidden rounded-lg border border-white/10 bg-black/10"
                                  >
                                    <div className="p-2.5">
                                      <div className="mb-1 flex items-start justify-between gap-3">
                                        <p className="flex-1 text-[13px] text-slate-100">{String(option || "").trim() || "Option"}</p>
                                        <p className="text-[11px] text-slate-300">
                                          {votes} ({pct}%)
                                        </p>
                                      </div>
                                      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                                        <div
                                          className="h-full rounded-full bg-[#5eb3f8]"
                                          style={{ width: `${pct}%` }}
                                        />
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            <div className="mt-3 flex flex-wrap gap-2">
                              <span className="rounded-full border border-slate-500/20 bg-slate-500/10 px-2.5 py-1 text-[11px] font-medium text-slate-300">
                                {getPollVisibilityLabel(String(msg.pollResultsVisibility || "").trim().toLowerCase())}
                              </span>
                              <span className="rounded-full border border-slate-500/20 bg-slate-500/10 px-2.5 py-1 text-[11px] font-medium text-slate-300">
                                {getPollUnvoteLabel(msg.pollAllowUnvote)}
                              </span>
                              {pollCloseDateTime ? (
                                <span className="rounded-full border border-slate-500/20 bg-slate-500/10 px-2.5 py-1 text-[11px] font-medium text-slate-300">
                                  {pollCloseDateTime}
                                </span>
                              ) : null}
                            </div>

                            <p className="mt-3 text-xs text-slate-400">
                              {pollTotalVotes} vote{pollTotalVotes === 1 ? "" : "s"}
                            </p>
                          </div>
                        ) : (
                          <p
                            className={`text-sm whitespace-pre-wrap break-words ${isBlocked
                              ? "text-red-300 italic"
                              : isSharePlaceholder
                                ? "text-slate-300 italic"
                                : "text-white"
                              }`}
                          >
                            {renderFormattedMessage(displayBody)}
                          </p>
                        )}
                      </div>
                      <span className="text-xs text-slate-500 mt-1 ml-1">
                        {formatTime(msg.$createdAt)}
                      </span>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="p-4 border-t border-white/10 bg-[#0a1628]">
              {selectedReport && highlightedMessageId ? (
                <div className="space-y-3">
                  <div className="bg-red-900/20 border border-red-500/20 rounded-lg p-3">
                    <p className="text-red-300 text-xs font-medium mb-1">
                      Report Reason:
                    </p>
                    <p className="text-white text-sm">{selectedReport.reason}</p>
                  </div>
                  <div className="flex gap-3">
                    <button
                      onClick={handleBlockMessage}
                      disabled={actionLoading}
                      className="flex-1 py-2.5 px-4 bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
                    >
                      {actionLoading ? (
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      ) : (
                        <>
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                          </svg>
                          Block Content
                        </>
                      )}
                    </button>
                    <button
                      onClick={handleDismissReport}
                      disabled={actionLoading}
                      className="flex-1 py-2.5 px-4 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
                    >
                      {actionLoading ? (
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      ) : (
                        <>
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                          Dismiss
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-center gap-2 text-slate-500 text-sm">
                  <svg
                    className="w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                    />
                  </svg>
                  <span>Supervision mode — Read-only</span>
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
