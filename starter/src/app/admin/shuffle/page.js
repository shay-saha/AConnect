"use client";

import { useState, useEffect, useRef } from "react";
import { account, databases, functions } from "@/lib/appwrite";
import { Query } from "appwrite";
import { notify, getErrorMessage } from "@/lib/notify";

const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "alumniconnect_db";
const COMMUNITIES_COLLECTION_ID = process.env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID || "communities";
const SHUFFLE_GROUPS_COLLECTION_ID = process.env.NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID || "shuffle_groups";
const PROFILES_COLLECTION_ID = process.env.NEXT_PUBLIC_PROFILES_COLLECTION_ID || "profiles";
const ONBOARDING_FLOWS_COLLECTION_ID = process.env.NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID || "onboarding_flows";
const SHUFFLE_FUNCTION_ID = process.env.NEXT_PUBLIC_SHUFFLE_FUNCTION_ID;
const SHUFFLE_RUNS_COLLECTION_ID = process.env.NEXT_PUBLIC_SHUFFLE_RUNS_COLLECTION_ID || "shuffle_runs";
const RESERVED_MEMBER_TYPE_TAGS = new Set(["student", "alumni"]);

/** Normalize tag values before filtering, comparing, or saving them. */
const normalizeTagValue = (value) => String(value || "").trim();

/** Check whether a tag is reserved for built-in member type handling. */
const isReservedMemberTypeTag = (value) =>
  RESERVED_MEMBER_TYPE_TAGS.has(normalizeTagValue(value).toLowerCase());

/** Remove empty, duplicate, and reserved tags from a candidate tag list. */
function filterAvailableTags(tags) {
  const filtered = [];
  const seen = new Set();

  for (const value of Array.isArray(tags) ? tags : []) {
    const tag = normalizeTagValue(value);
    if (!tag || isReservedMemberTypeTag(tag)) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    filtered.push(tag);
  }

  return filtered;
}

/** Split an array into fixed-size chunks for batched Appwrite queries. */
function chunkArray(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Fetch profile records in batches and backfill missing users with placeholders. */
async function batchFetchProfilesByIds(userIds, { existing = {}, chunkSize = 100 } = {}) {
  const uniqueIds = Array.from(new Set(userIds)).filter(Boolean);
  if (uniqueIds.length === 0) return existing;

  const profilesMap = { ...existing };
  const missingIds = uniqueIds.filter((id) => !profilesMap[id]);

  for (const batch of chunkArray(missingIds, chunkSize)) {
    try {
      const resp = await databases.listDocuments(
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        [Query.equal("$id", batch), Query.limit(batch.length)]
      );
      resp.documents.forEach((doc) => {
        profilesMap[doc.$id] = doc;
      });
    } catch (err) {
      console.warn("Failed to fetch profile batch:", err);
    }
  }

  missingIds.forEach((id) => {
    if (!profilesMap[id]) {
      profilesMap[id] = { displayName: "Unknown", avatarUrl: "" };
    }
  });

  return profilesMap;
}

const RECIPE_OPTIONS = [
  { value: "random", label: "Pure Random", description: "Completely random group assignments" },
  { value: "mentor", label: "Mentor Mix (Vertical)", description: "Mix different experience levels together" },
  { value: "study", label: "Study Buddy (Horizontal)", description: "Group similar interests/levels together" },
  { value: "revival", label: "Activity Based", description: "Group by activity preferences" },
];

/** Extract non-reserved tag values from a saved onboarding flow structure. */
function extractTagsFromStructure(jsonString) {
  try {
    const structure = JSON.parse(jsonString);
    const tags = new Set();

    if (structure.questions) {
      Object.values(structure.questions).forEach((question) => {
        if (question.options && Array.isArray(question.options)) {
          question.options.forEach((option) => {
            const tag = normalizeTagValue(option.value);
            if (tag && !isReservedMemberTypeTag(tag)) {
              tags.add(tag);
            }
          });
        }
      });
    }

    return Array.from(tags);
  } catch (err) {
    console.error("Failed to parse onboarding structure:", err);
    return [];
  }
}

/** Calculate the remaining time until the next scheduled shuffle run. */
function calculateTimeRemaining(lastShuffleAt, intervalDays) {
  if (!lastShuffleAt || !intervalDays) return null;

  const lastShuffle = new Date(lastShuffleAt);
  const nextShuffle = new Date(lastShuffle.getTime() + intervalDays * 24 * 60 * 60 * 1000);
  const now = new Date();
  const diff = nextShuffle.getTime() - now.getTime();

  if (diff <= 0) return { overdue: true, days: 0, hours: 0, minutes: 0 };

  const days = Math.floor(diff / (24 * 60 * 60 * 1000));
  const hours = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  const minutes = Math.floor((diff % (60 * 60 * 1000)) / (60 * 1000));

  return { overdue: false, days, hours, minutes };
}

/** Render a shuffle group card with preview avatars and member management controls. */
function GroupCard({ group, profiles, onRemoveMember }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="bg-[#0a1628] border border-white/5 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-[#01294D] text-[#5eb3f8]">
            Round {group.roundNumber}
          </span>
          <span className="text-sm text-slate-400">
            {group.members?.length || 0} members
          </span>
        </div>
        <button
          onClick={() => setExpanded(!expanded)}
          className="text-slate-400 hover:text-white transition-colors"
        >
          <svg
            className={`w-5 h-5 transition-transform ${expanded ? "rotate-180" : ""}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      </div>

      <div className="flex -space-x-2">
        {(group.members || []).slice(0, 5).map((userId) => {
          const profile = profiles[userId];
          return profile?.avatarUrl ? (
            <img
              key={userId}
              src={profile.avatarUrl}
              alt={profile.displayName}
              className="w-8 h-8 rounded-full border-2 border-[#0a1628] object-cover"
            />
          ) : (
            <div
              key={userId}
              className="w-8 h-8 rounded-full border-2 border-[#0a1628] bg-[#01294D] flex items-center justify-center text-[#5eb3f8] text-xs font-medium"
            >
              {profile?.displayName?.charAt(0).toUpperCase() || "?"}
            </div>
          );
        })}
        {(group.members?.length || 0) > 5 && (
          <div className="w-8 h-8 rounded-full border-2 border-[#0a1628] bg-[#01294D] flex items-center justify-center text-[#5eb3f8] text-xs font-medium">
            +{group.members.length - 5}
          </div>
        )}
      </div>

      {expanded && (
        <div className="mt-4 pt-4 border-t border-white/5 space-y-2">
          {(group.members || []).map((userId) => {
            const profile = profiles[userId];
            return (
              <div
                key={userId}
                className="flex items-center justify-between p-2 rounded-lg hover:bg-white/5 transition-colors"
              >
                <div className="flex items-center gap-3">
                  {profile?.avatarUrl ? (
                    <img
                      src={profile.avatarUrl}
                      alt={profile.displayName}
                      className="w-8 h-8 rounded-full object-cover"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-[#01294D] flex items-center justify-center text-[#5eb3f8] text-xs font-medium">
                      {profile?.displayName?.charAt(0).toUpperCase() || "?"}
                    </div>
                  )}
                  <span className="text-sm text-slate-300">
                    {profile?.displayName || userId.slice(0, 8)}
                  </span>
                </div>
                <button
                  onClick={() => onRemoveMember(group.$id, userId, group.members)}
                  className="text-red-400 hover:text-red-300 transition-colors p-1"
                  title="Remove from group"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Manage shuffle settings, manual runs, priority tags, and active groups for a community. */
export default function ShufflePage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [shuffling, setShuffling] = useState(false);
  const [error, setError] = useState("");

  const [community, setCommunity] = useState(null);
  const [groups, setGroups] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [shuffleEnabled, setShuffleEnabled] = useState(false);
  const [shuffleIntervalDays, setShuffleIntervalDays] = useState(7);
  const [minGroupSize, setMinGroupSize] = useState(3);
  const [maxGroupSize, setMaxGroupSize] = useState(5);
  const [activeRecipe, setActiveRecipe] = useState("random");
  const [strictness, setStrictness] = useState(50);
  const [priorityTags, setPriorityTags] = useState([]);
  const [targetGroupSize, setTargetGroupSize] = useState(5);
  const [availableTags, setAvailableTags] = useState([]);
  const [customStrictnessEnabled, setCustomStrictnessEnabled] = useState(false);
  const [timeRemaining, setTimeRemaining] = useState(null);
  const [runId, setRunId] = useState(null);
  const [runStatus, setRunStatus] = useState(null);
  const [runProgress, setRunProgress] = useState(0);
  const [runPhase, setRunPhase] = useState('');
  const [runLogs, setRunLogs] = useState([]);
  const refreshTimeoutRef = useRef(null);
  const pollForRunRef = useRef(null);

  /** Load the admin's community, existing groups, profiles, and tag configuration. */
  useEffect(() => {
    async function init() {
      try {
        const user = await account.get();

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

        setShuffleEnabled(comm.shuffleEnabled || false);
        setShuffleIntervalDays(comm.shuffleIntervalDays || 7);
        setMinGroupSize(comm.minGroupSize || 3);
        setMaxGroupSize(comm.maxGroupSize || 5);

        setActiveRecipe(comm.activeRecipe || "random");
        setStrictness(comm.strictness ?? 50);
        setPriorityTags(filterAvailableTags(comm.priorityTags || []));
        setTargetGroupSize(comm.targetGroupSize || 5);
        setCustomStrictnessEnabled(comm.customStrictnessEnabled || false);

        try {
          const flowResponse = await databases.listDocuments(
            DATABASE_ID,
            ONBOARDING_FLOWS_COLLECTION_ID,
            [
              Query.equal("communityId", comm.$id),
              Query.orderDesc("version"),
              Query.limit(1),
            ]
          );

          if (flowResponse.documents.length > 0) {
            const flow = flowResponse.documents[0];
            console.log("Onboarding flow found:", flow.$id, "structure:", flow.structure);
            const tags = extractTagsFromStructure(flow.structure);
            console.log("Extracted tags:", tags);
            setAvailableTags(tags);
          } else {
            console.log("No onboarding flow found for community:", comm.$id);
          }
        } catch (flowErr) {
          console.warn("Failed to fetch onboarding flow:", flowErr);
        }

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

        const allUserIds = new Set();
        groupsResponse.documents.forEach((g) => {
          (g.members || []).forEach((id) => allUserIds.add(id));
        });

        const profilesMap = await batchFetchProfilesByIds(Array.from(allUserIds));
        setProfiles(profilesMap);
      } catch (err) {
        console.error("Init failed:", err);
        setError("Failed to load shuffle data.");
        notify.error("Failed to load shuffle data.");
      } finally {
        setLoading(false);
      }
    }
    init();
  }, []);

  /** Recalculate the next scheduled shuffle countdown while the page stays open. */
  useEffect(() => {
    if (!community?.lastShuffleAt || !shuffleIntervalDays) {
      setTimeRemaining(null);
      return;
    }

    const updateTimer = () => {
      const remaining = calculateTimeRemaining(community.lastShuffleAt, shuffleIntervalDays);
      setTimeRemaining(remaining);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 60000);
    return () => clearInterval(interval);
  }, [community?.lastShuffleAt, shuffleIntervalDays]);

  /** Track an active shuffle run and refresh groups once the run reaches a terminal state. */
  useEffect(() => {
    if (!runId || !shuffling) return;

    if (refreshTimeoutRef.current) {
      clearTimeout(refreshTimeoutRef.current);
      refreshTimeoutRef.current = null;
    }

    const pollInterval = setInterval(async () => {
      try {
        const run = await databases.getDocument(
          DATABASE_ID,
          SHUFFLE_RUNS_COLLECTION_ID,
          runId
        );
        
        setRunStatus(run.status);
        setRunProgress(run.progress || 0);
        setRunPhase(run.phase || '');
        if (run.logs) {
          setRunLogs(run.logs.slice(-50));
        }
        
        if (run.status === 'completed') {
          notify.success("Shuffle completed successfully", {
            description: "Refreshing groups...",
          });
          clearInterval(pollInterval);
          
          refreshTimeoutRef.current = setTimeout(async () => {
            try {
              const groupsResponse = await databases.listDocuments(
                DATABASE_ID,
                SHUFFLE_GROUPS_COLLECTION_ID,
                [
                  Query.equal("communityId", community.$id),
                  Query.equal("active", true),
                  Query.orderDesc("roundNumber"),
                  Query.limit(50),
                ]
              );
              setGroups(groupsResponse.documents);

              const updatedComm = await databases.getDocument(
                DATABASE_ID,
                COMMUNITIES_COLLECTION_ID,
                community.$id
              );
              setCommunity(updatedComm);
              
              const allUserIds = new Set();
              groupsResponse.documents.forEach((g) => {
                (g.members || []).forEach((id) => allUserIds.add(id));
              });
              
              const profilesMap = await batchFetchProfilesByIds(Array.from(allUserIds), {
                existing: profiles,
              });
              setProfiles(profilesMap);
              
            } catch (refreshErr) {
              console.error("Refresh error:", refreshErr);
            }

            setShuffling(false);
            setRunId(null);
            setRunProgress(0);
            setRunPhase('');
            setRunLogs([]);
            refreshTimeoutRef.current = null;
          }, 2000);
        } else if (run.status === 'failed') {
          notify.error("Shuffle failed", {
            description: run.error || "Unknown error",
          });
          clearInterval(pollInterval);
          setShuffling(false);
          setRunId(null);
          setRunProgress(0);
          setRunPhase('');
          setRunLogs([]);
        } else if (run.status === 'skipped') {
          const skipReason = run.result ? JSON.parse(run.result)?.reason || 'Shuffle was skipped' : 'Shuffle was skipped';
          notify.info("Shuffle skipped", {
            description: `${skipReason}. No changes were made.`,
          });
          clearInterval(pollInterval);
          setShuffling(false);
          setRunId(null);
          setRunProgress(0);
          setRunPhase('');
          setRunLogs([]);
        }
      } catch (err) {
        console.error("Poll error:", err);
      }
    }, 2000);

    return () => {
      clearInterval(pollInterval);
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
      }
    };
  }, [runId, shuffling, community, profiles]);

  /** Clear any pending run-discovery interval when the page unmounts. */
  useEffect(() => {
    return () => {
      if (pollForRunRef.current) {
        clearInterval(pollForRunRef.current);
        pollForRunRef.current = null;
      }
    };
  }, []);

  /** Persist the current shuffle configuration back to the community document. */
  const handleSaveConfig = async () => {
    if (!community) return;

    setSaving(true);

    try {
      const sanitizedPriorityTags = filterAvailableTags(priorityTags);
      const updated = await databases.updateDocument(
        DATABASE_ID,
        COMMUNITIES_COLLECTION_ID,
        community.$id,
        {
          shuffleEnabled,
          shuffleIntervalDays: parseInt(shuffleIntervalDays),
          minGroupSize: parseInt(minGroupSize),
          maxGroupSize: parseInt(maxGroupSize),
          activeRecipe,
          strictness: parseInt(strictness),
          priorityTags: sanitizedPriorityTags,
          targetGroupSize: parseInt(targetGroupSize),
          customStrictnessEnabled,
        }
      );
      setCommunity(updated);
      setPriorityTags(sanitizedPriorityTags);
      notify.success("Configuration saved.");
    } catch (err) {
      console.error("Save failed:", err);
      notify.error("Failed to save configuration.");
    } finally {
      setSaving(false);
    }
  };

  /** Start a manual shuffle run and wait for its tracking record to appear. */
  const handleShuffleNow = async () => {
    if (!community) return;

    const functionId = SHUFFLE_FUNCTION_ID;
    if (!functionId) {
      notify.error("Configuration error", {
        description: "Shuffle Function ID is missing in .env file.",
      });
      return;
    }

    setShuffling(true);
    setRunProgress(0);
    setRunPhase('');
    setRunLogs([]);

    const clientRequestId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(16).slice(2)}`;

    try {
      const execution = await functions.createExecution(
        functionId,
        JSON.stringify({
          communityId: community.$id,
          type: "manual",
          groupSize: maxGroupSize,
          clientRequestId,
        }),
        true
      );
      const executionId = execution?.$id;

      let attempts = 0;
      const maxAttempts = 60;
      
      if (pollForRunRef.current) {
        clearInterval(pollForRunRef.current);
      }
      
      pollForRunRef.current = setInterval(async () => {
        attempts++;
        try {
          const runs = await databases.listDocuments(
            DATABASE_ID,
            SHUFFLE_RUNS_COLLECTION_ID,
            [
              Query.equal("communityId", community.$id),
              Query.equal("type", "manual"),
              Query.equal("clientRequestId", clientRequestId),
              Query.limit(1),
            ]
          );

          if (runs.documents.length > 0) {
            const run = runs.documents[0];
            clearInterval(pollForRunRef.current);
            pollForRunRef.current = null;
            setRunId(run.$id);
            notify.info("Shuffle started", {
              description: "Tracking progress...",
            });
          }
        } catch (pollErr) {
          console.error("Poll for run error:", pollErr);
        }
        
        if (attempts >= maxAttempts) {
          clearInterval(pollForRunRef.current);
          pollForRunRef.current = null;
          notify.error("Shuffle start timeout", {
            description: `Please refresh and check shuffle history.${executionId ? ` Execution: ${executionId}` : ""}`,
            timing: { displayDuration: 8000 },
          });
          setShuffling(false);
        }
      }, 1000);
      
    } catch (err) {
      console.error("Shuffle failed:", err);
      notify.error("Failed to execute shuffle", {
        description: getErrorMessage(err),
      });
      setShuffling(false);
    }
  };

  /** Remove a member from an existing shuffle group and update local state. */
  const handleRemoveMember = async (groupId, userId, currentMembers) => {
    if (!confirm("Remove this member from the group?")) return;

    try {
      const newMembers = currentMembers.filter((id) => id !== userId);
      await databases.updateDocument(
        DATABASE_ID,
        SHUFFLE_GROUPS_COLLECTION_ID,
        groupId,
        { members: newMembers }
      );

      setGroups((prev) =>
        prev.map((g) =>
          g.$id === groupId ? { ...g, members: newMembers } : g
        )
      );
      notify.success("Member removed from group.");
    } catch (err) {
      console.error("Remove failed:", err);
      notify.error("Failed to remove member.");
    }
  };

  const effectivePriorityTags = filterAvailableTags(priorityTags);
  const sourceTags = availableTags.filter((tag) => !effectivePriorityTags.includes(tag));

  const [draggedTag, setDraggedTag] = useState(null);
  const [dragOverPool, setDragOverPool] = useState(null);

  /** Capture which tag is being dragged between the source and priority pools. */
  const handleDragStart = (e, tag, isActive) => {
    setDraggedTag({ tag, isActive });
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", tag);
  };

  const handleDragEnd = () => {
    setDraggedTag(null);
    setDragOverPool(null);
  };

  const handleDragOver = (e, pool) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragOverPool(pool);
  };

  const handleDragLeave = () => {
    setDragOverPool(null);
  };

  /** Move a dragged source tag into the active priority list. */
  const handleDropOnActive = (e) => {
    e.preventDefault();
    if (draggedTag && !draggedTag.isActive) {
      activateTag(draggedTag.tag);
    }
    setDraggedTag(null);
    setDragOverPool(null);
  };

  /** Move a dragged priority tag back into the available source list. */
  const handleDropOnSource = (e) => {
    e.preventDefault();
    if (draggedTag && draggedTag.isActive) {
      deactivateTag(draggedTag.tag);
    }
    setDraggedTag(null);
    setDragOverPool(null);
  };

  /** Add a tag to the active priority list if it is not already selected. */
  const activateTag = (tag) => {
    if (!effectivePriorityTags.includes(tag)) {
      setPriorityTags([...effectivePriorityTags, tag]);
    }
  };

  /** Remove a tag from the active priority list. */
  const deactivateTag = (tag) => {
    setPriorityTags(effectivePriorityTags.filter((t) => t !== tag));
  };

  const currentRound = groups.length > 0 ? Math.max(...groups.map((g) => g.roundNumber || 0)) : 0;

  /** Format the next-shuffle countdown for the summary card. */
  const formatTimerDisplay = () => {
    if (!shuffleEnabled) return "Disabled";
    if (!timeRemaining) return "Not scheduled";
    if (timeRemaining.overdue) return "Overdue!";
    return `${timeRemaining.days}d ${timeRemaining.hours}h`;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#000814] text-slate-300 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <svg className="w-8 h-8 animate-spin text-[#5eb3f8]" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
          </svg>
          <p className="text-slate-400">Loading shuffle manager...</p>
        </div>
      </div>
    );
  }

  if (error && !community) {
    return (
      <div className="min-h-screen bg-[#000814] text-slate-300 flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <p className="text-red-400">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#000814] text-slate-300 flex flex-col overflow-x-hidden">
      <header className="bg-[#0d2442] border-b border-white/10 px-4 py-4 sm:px-6">
        <div className="flex w-full flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight text-white sm:text-3xl">Shuffle Manager</h1>
            <p className="mt-1 truncate text-sm text-slate-500">
              Command center for {community?.name}
            </p>
          </div>

          <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center xl:w-auto xl:justify-end">
            <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#000814] px-3 py-2 sm:px-4">
              <div className="flex min-w-0 items-center gap-2">
                <svg className="w-5 h-5 shrink-0 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span className="whitespace-nowrap text-sm text-slate-400">Next Shuffle:</span>
              </div>
              <span className={`text-sm font-semibold ${timeRemaining?.overdue ? "text-orange-400" : "text-[#5eb3f8]"}`}>
                {formatTimerDisplay()}
              </span>
            </div>

            <button
              onClick={handleShuffleNow}
              disabled={shuffling}
              className="w-full shrink-0 justify-center rounded-lg bg-[#5eb3f8] px-6 py-2 text-white transition-colors hover:bg-[#4aa3e8] disabled:opacity-50 sm:w-auto flex items-center gap-2"
            >
              {shuffling ? (
                <>
                  <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  Shuffling...
                </>
              ) : (
                <>
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  Shuffle Now
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 space-y-6 p-4 sm:p-6">
        {shuffling && (
          <div className="bg-[#0a1628] border border-[#5eb3f8]/30 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-[#01294D] rounded-lg flex items-center justify-center">
                  <svg className="w-5 h-5 text-[#5eb3f8] animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-white">Shuffling in Progress</h3>
                  <p className="text-sm text-slate-400">
                    Status: <span className="text-[#5eb3f8]">{runStatus || 'starting'}</span>
                    {runPhase && <span className="ml-2 text-slate-500">({runPhase})</span>}
                    {runId && <span className="ml-2 text-xs opacity-60">(ID: {runId.slice(-8)})</span>}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <span className="text-2xl font-bold text-[#5eb3f8]">{runProgress}%</span>
              </div>
            </div>

            <div className="w-full bg-[#000814] rounded-full h-3 mb-4 overflow-hidden">
              <div 
                className="bg-linear-to-r from-[#5eb3f8] to-[#4aa3e8] h-full rounded-full transition-all duration-500 ease-out"
                style={{ width: `${runProgress}%` }}
              />
            </div>

            <div className="grid grid-cols-5 gap-2 text-xs text-center mb-4">
              {['Init', 'Fetch Data', 'Profiles', 'Group', 'Create'].map((step, idx) => (
                <div 
                  key={step}
                  className={`p-2 rounded ${
                    runProgress >= (idx + 1) * 20 
                      ? 'bg-[#5eb3f8]/20 text-[#5eb3f8]' 
                      : 'bg-[#000814] text-slate-600'
                  }`}
                >
                  {step}
                </div>
              ))}
            </div>

            {runLogs.length > 0 && (
              <div className="bg-[#000814] rounded-lg p-3 max-h-40 overflow-y-auto panel-scrollbar font-mono text-xs">
                <p className="text-slate-500 mb-2">{"// Live logs"}</p>
                {runLogs.slice(-10).map((log, idx) => (
                  <div key={idx} className="text-slate-400 truncate">
                    <span className="text-[#5eb3f8]/60">[{idx + 1}]</span> {log}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-[#0a1628] border border-white/10 rounded-xl p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 bg-[#01294D] rounded-lg flex items-center justify-center">
                <svg className="w-5 h-5 text-[#5eb3f8]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <h2 className="text-lg font-semibold text-white">Basic Configuration</h2>
            </div>

            <div className="mb-6 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-white/5 bg-[#000814] p-4">
              <div className="min-w-0 flex-1">
                <span className="text-sm font-medium text-white">Auto Shuffle</span>
                <p className="text-xs text-slate-500 mt-0.5">Automatically shuffle on schedule</p>
              </div>
              <button
                onClick={() => setShuffleEnabled(!shuffleEnabled)}
                className={`relative h-7 w-14 shrink-0 rounded-full transition-colors ${
                  shuffleEnabled ? "bg-[#5eb3f8]" : "bg-slate-600"
                }`}
              >
                <span
                  className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow-md transition-transform ${
                    shuffleEnabled ? "translate-x-7" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-medium text-white mb-3">
                Shuffle Interval (Days)
              </label>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                <input
                  type="range"
                  value={shuffleIntervalDays}
                  onChange={(e) => setShuffleIntervalDays(parseInt(e.target.value))}
                  min={1}
                  max={30}
                  className="h-2 w-full appearance-none rounded-lg bg-[#000814] accent-[#5eb3f8] cursor-pointer sm:flex-1"
                />
                <input
                  type="number"
                  value={shuffleIntervalDays}
                  onChange={(e) => setShuffleIntervalDays(Math.min(30, Math.max(1, parseInt(e.target.value) || 1)))}
                  min={1}
                  max={30}
                  className="w-full rounded-lg border border-white/10 bg-[#000814] px-3 py-2 text-center text-white focus:border-[#5eb3f8] focus:outline-none sm:w-20"
                />
              </div>
              <div className="flex justify-between text-xs text-slate-600 mt-2">
                <span>1 day</span>
                <span>30 days</span>
              </div>
            </div>

            <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-white/5 bg-[#000814] p-4">
              <div className="min-w-0 flex-1">
                <span className="text-sm font-medium text-white">Enable Custom Strictness</span>
                <p className="text-xs text-slate-500 mt-0.5">Control how leftovers are handled in tag-based grouping</p>
              </div>
              <button
                onClick={() => setCustomStrictnessEnabled(!customStrictnessEnabled)}
                className={`relative h-7 w-14 shrink-0 rounded-full transition-colors ${
                  customStrictnessEnabled ? "bg-[#5eb3f8]" : "bg-slate-600"
                }`}
              >
                <span
                  className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow-md transition-transform ${
                    customStrictnessEnabled ? "translate-x-7" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            <input type="hidden" value={minGroupSize} />
            <input type="hidden" value={maxGroupSize} />
          </div>

          <div className="bg-[#0a1628] border border-white/10 rounded-xl p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 bg-[#01294D] rounded-lg flex items-center justify-center">
                <svg className="w-5 h-5 text-[#5eb3f8]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
                </svg>
              </div>
              <h2 className="text-lg font-semibold text-white">Advanced Configuration</h2>
            </div>

            <div className="mb-6">
              <label className="block text-sm font-medium text-white mb-2">
                Shuffle Algorithm
              </label>
              <div className="relative group">
                <div className="absolute inset-y-0 left-0 flex items-center pl-4 pointer-events-none text-[#5eb3f8]">
                  {activeRecipe === "random" && (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
                    </svg>
                  )}
                  {activeRecipe === "mentor" && (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                    </svg>
                  )}
                  {activeRecipe === "study" && (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                    </svg>
                  )}
                  {activeRecipe === "revival" && (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                  )}
                </div>
                <select
                  value={activeRecipe}
                  onChange={(e) => setActiveRecipe(e.target.value)}
                  className="w-full pl-12 pr-10 py-3 bg-[#000814] border border-white/10 rounded-lg text-white focus:outline-none focus:border-[#5eb3f8] focus:ring-2 focus:ring-[#5eb3f8]/20 transition-all appearance-none cursor-pointer hover:border-white/20"
                >
                  {RECIPE_OPTIONS.map((recipe) => (
                    <option key={recipe.value} value={recipe.value}>
                      {recipe.label}
                    </option>
                  ))}
                </select>
                <div className="absolute inset-y-0 right-0 flex items-center px-4 pointer-events-none text-slate-400 group-hover:text-slate-300 transition-colors">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </div>
              <p className="text-xs text-slate-500 mt-2">
                {RECIPE_OPTIONS.find((r) => r.value === activeRecipe)?.description}
              </p>
            </div>

            <div className="mb-6">
              <label className="block text-sm font-medium text-white mb-2">
                Preferred Group Size
              </label>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                <input
                  type="range"
                  value={targetGroupSize}
                  onChange={(e) => setTargetGroupSize(parseInt(e.target.value))}
                  min={2}
                  max={20}
                  className="h-2 w-full appearance-none rounded-lg bg-[#000814] accent-[#5eb3f8] cursor-pointer sm:flex-1"
                />
                <input
                  type="number"
                  value={targetGroupSize}
                  onChange={(e) => setTargetGroupSize(Math.min(20, Math.max(2, parseInt(e.target.value) || 2)))}
                  min={2}
                  max={20}
                  className="w-full rounded-lg border border-white/10 bg-[#000814] px-3 py-2 text-center text-white focus:border-[#5eb3f8] focus:outline-none sm:w-20"
                />
              </div>
              <div className="flex justify-between text-xs text-slate-600 mt-2">
                <span>2 members</span>
                <span>20 members</span>
              </div>
            </div>

            <div className={!customStrictnessEnabled ? "opacity-50" : ""}>
              <label className="block text-sm font-medium text-white mb-2">
                Match Strictness: <span className={customStrictnessEnabled ? "text-[#5eb3f8]" : "text-slate-500"}>{strictness}%</span>
                {!customStrictnessEnabled && <span className="text-xs text-slate-500 ml-2">(Enable in Basic Config)</span>}
              </label>
              <input
                type="range"
                value={strictness}
                onChange={(e) => setStrictness(parseInt(e.target.value))}
                min={0}
                max={100}
                disabled={!customStrictnessEnabled}
                className={`w-full h-2 bg-[#000814] rounded-lg appearance-none ${
                  customStrictnessEnabled 
                    ? "cursor-pointer accent-[#5eb3f8]" 
                    : "cursor-not-allowed accent-slate-600"
                }`}
              />
              <div className="flex justify-between text-xs text-slate-600 mt-2">
                <span>Fill at all cost (0%)</span>
                <span>Exact match (100%)</span>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-[#0a1628] p-4 rounded-xl border border-white/10">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-[#01294D] rounded-lg flex items-center justify-center">
                <svg className="w-5 h-5 text-[#5eb3f8]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
                </svg>
              </div>
              <div>
                <h2 className="text-lg font-semibold text-white">Priority Tags</h2>
                <p className="text-xs text-slate-500">Drag or click tags to activate/deactivate them for grouping</p>
              </div>
            </div>
            <span className="shrink-0 text-sm text-slate-500">
              {effectivePriorityTags.length} active / {availableTags.length} total
            </span>
          </div>

          {availableTags.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 lg:h-64 lg:grid-cols-2">
              <div 
                className={`min-h-48 overflow-y-auto panel-scrollbar rounded-lg border-2 border-dashed bg-blue-900/20 p-4 transition-all lg:min-h-0 ${
                  dragOverPool === 'active' 
                    ? 'border-blue-400 bg-blue-900/40 scale-[1.02]' 
                    : 'border-blue-500/30'
                }`}
                onDragOver={(e) => handleDragOver(e, 'active')}
                onDragLeave={handleDragLeave}
                onDrop={handleDropOnActive}
              >
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-2 h-2 bg-blue-500 rounded-full" />
                  <span className="text-xs font-medium text-blue-400 uppercase tracking-wider">Active Tags</span>
                  {dragOverPool === 'active' && draggedTag && !draggedTag.isActive && (
                    <span className="text-xs text-blue-300 ml-auto">Drop to activate</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {effectivePriorityTags.length > 0 ? (
                    effectivePriorityTags.map((tag) => (
                      <button
                        key={tag}
                        onClick={() => deactivateTag(tag)}
                        draggable
                        onDragStart={(e) => handleDragStart(e, tag, true)}
                        onDragEnd={handleDragEnd}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium bg-[#5eb3f8] text-white hover:bg-[#4aa3e8] transition-all cursor-grab active:cursor-grabbing ${
                          draggedTag?.tag === tag ? 'opacity-50 scale-95' : 'hover:scale-105'
                        }`}
                        title="Click or drag to deactivate"
                      >
                        {tag}
                      </button>
                    ))
                  ) : (
                    <p className="text-xs text-slate-500 italic">Drag tags here or click to activate them</p>
                  )}
                </div>
              </div>

              <div 
                className={`min-h-48 overflow-y-auto panel-scrollbar rounded-lg border-2 border-dashed bg-black/20 p-4 transition-all lg:min-h-0 ${
                  dragOverPool === 'source' 
                    ? 'border-slate-400 bg-slate-800/40 scale-[1.02]' 
                    : 'border-white/10'
                }`}
                onDragOver={(e) => handleDragOver(e, 'source')}
                onDragLeave={handleDragLeave}
                onDrop={handleDropOnSource}
              >
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-2 h-2 bg-slate-500 rounded-full" />
                  <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">Available Tags</span>
                  {dragOverPool === 'source' && draggedTag && draggedTag.isActive && (
                    <span className="text-xs text-slate-300 ml-auto">Drop to deactivate</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {sourceTags.length > 0 ? (
                    sourceTags.map((tag) => (
                      <button
                        key={tag}
                        onClick={() => activateTag(tag)}
                        draggable
                        onDragStart={(e) => handleDragStart(e, tag, false)}
                        onDragEnd={handleDragEnd}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium bg-slate-700 text-slate-300 hover:bg-slate-600 transition-all cursor-grab active:cursor-grabbing ${
                          draggedTag?.tag === tag ? 'opacity-50 scale-95' : 'hover:scale-105'
                        }`}
                        title="Click or drag to activate"
                      >
                        {tag}
                      </button>
                    ))
                  ) : (
                    <p className="text-xs text-slate-500 italic">All tags are active</p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center bg-[#000814] rounded-lg border border-white/5">
              <div className="text-center">
                <svg className="w-12 h-12 text-slate-600 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
                </svg>
                <p className="text-slate-500 text-sm">No tags available</p>
                <p className="text-xs text-slate-600 mt-1">
                  Create questions in the Onboarding Flow Builder to generate tags
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="flex-1 bg-[#0a1628] rounded-xl p-4 border border-white/10">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-[#01294D] rounded-lg flex items-center justify-center">
                <svg className="w-5 h-5 text-[#5eb3f8]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <div>
                <h2 className="text-lg font-semibold text-white">
                  Active Groups {currentRound > 0 && <span className="text-[#5eb3f8]">(Round {currentRound})</span>}
                </h2>
                <p className="text-xs text-slate-500">
                  {groups.length} group{groups.length !== 1 ? "s" : ""} • {Object.keys(profiles).length} members
                </p>
              </div>
            </div>
            {community?.lastShuffleAt && (
              <span className="shrink-0 text-xs text-slate-500">
                Last shuffle:{" "}
                {new Date(community.lastShuffleAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                })}
              </span>
            )}
          </div>

          {groups.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {groups.map((group) => (
                <GroupCard
                  key={group.$id}
                  group={group}
                  profiles={profiles}
                  onRemoveMember={handleRemoveMember}
                />
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-center py-16">
              <div className="text-center">
                <div className="w-16 h-16 bg-[#000814] rounded-full flex items-center justify-center mx-auto mb-4">
                  <svg className="w-8 h-8 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                </div>
                <p className="text-slate-400 font-medium">No active groups</p>
                <p className="text-sm text-slate-600 mt-1">
                  Click &quot;Shuffle Now&quot; to create new groups
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="fixed bottom-6 right-6 z-20">
        <button
          onClick={handleSaveConfig}
          disabled={saving}
          className="flex w-65 items-center justify-center gap-2 rounded-xl bg-[#5eb3f8] px-6 py-3 font-medium text-white shadow-lg shadow-[#5eb3f8]/20 transition-colors hover:bg-[#4aa3e8] disabled:opacity-50 whitespace-nowrap"
        >
          {saving ? (
            <>
              <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              Saving...
            </>
          ) : (
            <>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              Save Config
            </>
          )}
        </button>
      </div>
    </div>
  );
}
