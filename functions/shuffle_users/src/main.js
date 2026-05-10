import { Client, Databases, Query, ID } from "node-appwrite";
import fs from "node:fs";
import {
  PROFILE_BATCH_SIZE,
  WRITE_CONCURRENCY,
  PAGINATION_PAGE_SIZE,
  chunk,
  distributeBalanced,
  groupWithTags,
  groupWithMixing,
  groupWithRevival,
  ensureMinimumGroupSize,
  buildWelcomeMessage,
  buildBlockedPairs,
  buildIncompatibilityMap,
  repairGroupsWithConflicts
} from "./algorithms.js";

// Configuration - these should match your Appwrite setup
const DATABASE_ID = process.env.APPWRITE_DATABASE_ID || "69443cdc0025709cffb9";
const MEMBERSHIPS_COLLECTION_ID = process.env.MEMBERSHIPS_COLLECTION_ID || "memberships";
const SHUFFLE_GROUPS_COLLECTION_ID = process.env.SHUFFLE_GROUPS_COLLECTION_ID || "shuffle_groups";
const COMMUNITIES_COLLECTION_ID = process.env.COMMUNITIES_COLLECTION_ID || "communities";
const PROFILES_COLLECTION_ID = process.env.PROFILES_COLLECTION_ID || "profiles";
const MESSAGES_COLLECTION_ID = process.env.MESSAGES_COLLECTION_ID || "messages";
const API_KEYS_COLLECTION_ID = process.env.API_KEYS_COLLECTION_ID || "community_settings";
const SHUFFLE_RUNS_COLLECTION_ID = process.env.SHUFFLE_RUNS_COLLECTION_ID || "shuffle_runs";
const BLOCKED_USERS_COLLECTION_ID = process.env.BLOCKED_USERS_COLLECTION_ID || "blocked_users";

/**
 * Fetch block relationships for a set of users
 * @param {Databases} databases - Appwrite databases instance
 * @param {Array} userIds - Array of user IDs
 * @returns {Map} - Map of userId -> Set(blockedUserIds)
 */
async function fetchBlockMap(databases, userIds, logFn = () => {}) {
  const blockMap = new Map();
  
  if (!userIds || userIds.length === 0) return blockMap;
  
  // Initialize map for all users
  for (const id of userIds) {
    blockMap.set(id, new Set());
  }

  // Create a Set for lookups
  const userIdSet = new Set(userIds);
  
  try {
    let cursor = null;
    const pageSize = 1000; // Max Appwrite page size
    let totalFetched = 0;
    let hasMore = true;
    let pageCount = 0;

    while (hasMore) {
      pageCount++;
      const queries = [
        Query.equal('userId', userIds), // Filter by relevant users only
        Query.limit(pageSize),
      ];
      
      if (cursor) {
        queries.push(Query.cursorAfter(cursor));
      }

      const blocks = await databases.listDocuments(
        DATABASE_ID,
        BLOCKED_USERS_COLLECTION_ID,
        queries
      );

      const docs = Array.isArray(blocks?.documents) ? blocks.documents : [];
      totalFetched += docs.length;
      
      logFn(`Fetched page ${pageCount}: ${docs.length} block records (total: ${totalFetched})`);

      // Process this page (O(m) where m is page size)
      for (const block of docs) {
        const blockerId = block.userId;
        const blockedId = block.blockedUserId;

        // Only store if both users are in our current set
        if (userIdSet.has(blockerId) && userIdSet.has(blockedId)) {
          blockMap.get(blockerId).add(blockedId);
        }
      }

      // Check if we need to fetch more
      if (docs.length < pageSize) {
        hasMore = false;
      } else {
        // Get the last document ID for cursor
        cursor = docs[docs.length - 1]?.$id;
        if (!cursor) {
          hasMore = false;
        }
      }
    }

    logFn(`Total block records fetched: ${totalFetched} across ${pageCount} pages`);
    return blockMap;
  } catch (err) {
    logFn(`Warning: Could not fetch block map: ${err.message}`);
    return blockMap;
  }
}
const RESERVED_MEMBER_TYPE_TAGS = new Set(["student", "alumni"]);

const normalizeTagValue = (value) => String(value ?? "").trim();
const normalizeMemberTypeValue = (value) => {
  const normalized = normalizeTagValue(value).toLowerCase();
  return RESERVED_MEMBER_TYPE_TAGS.has(normalized) ? normalized : null;
};

function normalizeConfiguredPriorityTags(priorityTags, { includeReserved = false } = {}) {
  const normalizedTags = [];
  const seen = new Set();

  for (const value of Array.isArray(priorityTags) ? priorityTags : []) {
    const tag = normalizeTagValue(value);
    if (!tag) continue;

    const reservedMemberTypeTag = normalizeMemberTypeValue(tag);
    if (reservedMemberTypeTag && !includeReserved) continue;

    const normalizedTag = reservedMemberTypeTag || tag;
    const dedupeKey = normalizedTag.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    normalizedTags.push(normalizedTag);
  }

  return normalizedTags;
}

export function filterReservedPriorityTags(priorityTags) {
  return normalizeConfiguredPriorityTags(priorityTags);
}

export function buildEffectiveShuffleTags(tags, memberType) {
  const effectiveTags = [];
  const seen = new Set();

  for (const value of Array.isArray(tags) ? tags : []) {
    const tag = normalizeTagValue(value);
    if (!tag) continue;

    const dedupeKey = tag.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    effectiveTags.push(tag);
  }

  const normalizedMemberType = normalizeMemberTypeValue(memberType);
  if (normalizedMemberType && !seen.has(normalizedMemberType)) {
    effectiveTags.push(normalizedMemberType);
  }

  return effectiveTags;
}

export function buildMentorPriorityTags(priorityTags, users) {
  const normalizedPriorityTags = normalizeConfiguredPriorityTags(priorityTags, {
    includeReserved: true,
  });
  const seen = new Set(normalizedPriorityTags.map((tag) => tag.toLowerCase()));

  for (const user of Array.isArray(users) ? users : []) {
    const normalizedMemberType = normalizeMemberTypeValue(user?.memberType);
    if (!normalizedMemberType || seen.has(normalizedMemberType)) continue;
    seen.add(normalizedMemberType);
    normalizedPriorityTags.push(normalizedMemberType);
  }

  return normalizedPriorityTags;
}

function safeJsonStringify(value, maxLength = 60000) {
  try {
    const json = JSON.stringify(value);
    if (typeof json !== "string") return null;
    if (json.length <= maxLength) return json;
    return JSON.stringify({
      truncated: true,
      originalLength: json.length,
      preview: json.slice(0, Math.max(0, maxLength - 200)),
    });
  } catch {
    return null;
  }
}

function isRunningInDocker() {
  // Appwrite/OpenRuntimes typically injects these. Also fall back to common Docker markers.
  if (process.env.APPWRITE_FUNCTION_RUNTIME_NAME || process.env.APPWRITE_FUNCTION_RUNTIME_VERSION) return true;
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
}

function hexLittleEndianToIpv4(hex) {
  if (typeof hex !== "string" || !/^[0-9A-Fa-f]{8}$/.test(hex)) return null;
  const b1 = parseInt(hex.slice(6, 8), 16);
  const b2 = parseInt(hex.slice(4, 6), 16);
  const b3 = parseInt(hex.slice(2, 4), 16);
  const b4 = parseInt(hex.slice(0, 2), 16);
  return [b1, b2, b3, b4].join(".");
}

function getDefaultGatewayIpv4() {
  // Linux-only: parse the default route from /proc/net/route.
  // This is the most reliable way to reach published host ports from inside Docker networks
  // in local Appwrite/OpenRuntimes setups.
  try {
    const content = fs.readFileSync("/proc/net/route", "utf8");
    const lines = content.split("\n").slice(1); // skip header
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
}

function generateClientRequestId() {
  return `${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function formatAppwriteException(err) {
  if (!err || typeof err !== "object") return String(err);
  return safeJsonStringify({
    name: err.name,
    message: err.message,
    code: err.code,
    type: err.type,
    response: err.response,
  }, 10000) || err.message || String(err);
}

/**
 * Fetch all documents with pagination (cursor-based)
 * Appwrite listDocuments is paginated - this helper fetches all pages
 * @param {Databases} databases - Appwrite databases instance
 * @param {string} dbId - Database ID
 * @param {string} colId - Collection ID
 * @param {Array} baseQueries - Base queries to apply
 * @param {number} pageSize - Number of documents per page (max 1000)
 * @returns {Array} - All documents
 */
async function listAllDocuments(databases, dbId, colId, baseQueries = [], pageSize = PAGINATION_PAGE_SIZE) {
  const all = [];
  let cursor = null;
  let hasMore = true;

  while (hasMore) {
    const queries = [
      ...baseQueries,
      Query.orderAsc("$id"),
      Query.limit(pageSize),
      ...(cursor ? [Query.cursorAfter(cursor)] : []),
    ];

    const page = await databases.listDocuments(dbId, colId, queries);
    all.push(...page.documents);

    if (page.documents.length < pageSize) {
      hasMore = false;
    } else {
      cursor = page.documents[page.documents.length - 1].$id;
    }
  }

  return all;
}

/**
 * Process items in batches with limited concurrency
 * Prevents overwhelming the database with too many parallel operations
 * @param {Array} items - Items to process
 * @param {Function} processor - Async function to process each item
 * @param {number} concurrency - Number of concurrent operations (default: 10)
 * @returns {Array} - Results with explicit success/failure status
 */
async function batchProcess(items, processor, concurrency = WRITE_CONCURRENCY) {
  const results = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const batch = items.slice(i, i + concurrency);
    const batchResults = await Promise.all(
      batch.map(async (item) => {
        try {
          const result = await processor(item);
          return { success: true, result, item };
        } catch (err) {
          return { success: false, error: err.message, item };
        }
      })
    );
    results.push(...batchResults);
  }
  return results;
}

/**
 * ShuffleRunProgress - Helper class to track and report shuffle progress to DB
 * Creates and updates a shuffle_runs document that the UI can poll/subscribe to
 * 
 * Throttling strategy:
 * - Writes only when: (phase changes) OR (progress increases by ≥ 5%) OR (≥ 1s since last write)
 * This reduces database load while keeping the UI responsive.
 */
class ShuffleRunProgress {
  constructor(databases, communityId, type = "manual", clientRequestId = null, logger = null) {
    this.databases = databases;
    this.communityId = communityId;
    this.type = type;
    this.clientRequestId =
      typeof clientRequestId === "string" && clientRequestId.trim()
        ? clientRequestId.trim()
        : generateClientRequestId();
    this.runId = null;
    this.startedAt = new Date().toISOString();
    this.progress = 0;
    this.phase = 'starting';
    this.logs = []; // Keep logs in memory to avoid read-before-write
    this.lastWriteAt = 0;
    this.lastWrittenProgress = 0;
    this.pendingUpdate = null; // For debouncing final updates

    this._log = typeof logger?.log === "function" ? logger.log : console.log;
    this._error = typeof logger?.error === "function" ? logger.error : console.error;
  }

  async create() {
    try {
      const doc = await this.databases.createDocument(
        DATABASE_ID,
        SHUFFLE_RUNS_COLLECTION_ID,
        ID.unique(),
        {
          communityId: this.communityId,
          type: this.type,
          clientRequestId: this.clientRequestId,
          status: 'running',
          progress: 0,
          phase: 'starting',
          logs: [],
          startedAt: this.startedAt,
        }
      );
      this.runId = doc.$id;
      return doc.$id;
    } catch (err) {
      this._error(
        `Failed to create shuffle run (db=${DATABASE_ID} collection=${SHUFFLE_RUNS_COLLECTION_ID}): ${formatAppwriteException(err)}`
      );
      throw err;
    }
  }

  async update(progress, phase, logMessage = null, resultData = null) {
    if (!this.runId) return;
    
    const now = Date.now();
    const clampedProgress = Math.min(100, Math.max(0, progress));
    const newPhase = phase || this.phase;
    
    // Throttling logic: write only when:
    // 1. Phase changes, OR
    // 2. Progress increases by >= 5%, OR  
    // 3. >= 1s since last write
    const progressDelta = clampedProgress - this.lastWrittenProgress;
    const timeSinceLastWrite = now - this.lastWriteAt;
    const phaseChanged = newPhase !== this.phase || !this.lastWriteAt; // Always write on first call
    const significantProgressChange = progressDelta >= 5;
    const timeThresholdMet = timeSinceLastWrite >= 1000;
    
    const shouldWrite = phaseChanged || significantProgressChange || timeThresholdMet;
    
    // Store latest values on instance (always update local state)
    this.progress = clampedProgress;
    this.phase = newPhase;
    
    // Keep logs in memory (always update local logs)
    if (logMessage) {
      const message = String(logMessage).slice(0, 500);
      this.logs.push(`[${new Date().toISOString()}] ${message}`);
      this.logs = this.logs.slice(-50); // Keep only last 50 in memory
    }
    
    if (!shouldWrite) {
      // Store pending update for potential flush later
      this.pendingUpdate = { progress: clampedProgress, phase: newPhase, resultData };
      return;
    }
    
    // Clear any pending update since we're writing now
    this.pendingUpdate = null;
    
    try {
      const updateData = {
        progress: clampedProgress,
        phase: newPhase,
        updatedAt: new Date().toISOString(),
        logs: this.logs,
      };
      
      if (resultData) {
        const json = safeJsonStringify(resultData);
        if (json) updateData.result = json;
      }
      
      await this.databases.updateDocument(
        DATABASE_ID,
        SHUFFLE_RUNS_COLLECTION_ID,
        this.runId,
        updateData
      );
      
      // Track what we successfully wrote
      this.lastWrittenProgress = clampedProgress;
      this.lastWriteAt = now;
    } catch (err) {
      this._error(`Failed to update shuffle run: ${formatAppwriteException(err)}`);
    }
  }

  /**
   * Flush any pending progress update immediately.
   * Call this before terminal states (complete/fail) to ensure no updates are lost.
   */
  async flush() {
    if (this.pendingUpdate && this.runId) {
      const { progress, phase, resultData } = this.pendingUpdate;
      this.pendingUpdate = null;
      await this.update(progress, phase, null, resultData);
    }
  }

  async complete(resultData, phase = 'completed', logMessage = 'Shuffle completed') {
    await this.flush(); // Ensure any pending updates are written first
    await this.update(100, phase, logMessage, resultData);
    try {
      const json = safeJsonStringify(resultData);
      // Use phase as status if it's a terminal state, otherwise default to 'completed'
      const terminalStatus = ['completed', 'skipped', 'failed'].includes(phase) ? phase : 'completed';
      await this.databases.updateDocument(
        DATABASE_ID,
        SHUFFLE_RUNS_COLLECTION_ID,
        this.runId,
        {
          status: terminalStatus,
          completedAt: new Date().toISOString(),
          ...(json ? { result: json } : {}),
        }
      );
    } catch (err) {
      this._error(`Failed to mark shuffle run as completed: ${formatAppwriteException(err)}`);
    }
  }

  async fail(errorMessage) {
    await this.flush(); // Ensure any pending updates are written first
    await this.update(this.progress || 0, 'failed', errorMessage);
    try {
      await this.databases.updateDocument(
        DATABASE_ID,
        SHUFFLE_RUNS_COLLECTION_ID,
        this.runId,
        {
          status: 'failed',
          completedAt: new Date().toISOString(),
          error: String(errorMessage || "Unknown error").slice(0, 2000),
        }
      );
    } catch (err) {
      this._error(`Failed to mark shuffle run as failed: ${formatAppwriteException(err)}`);
    }
  }
}

/**
 * Fetch profiles by IDs in batches using listDocuments
 * More efficient than Promise.all(getDocument) for large user counts
 * @param {Databases} databases - Appwrite databases instance
 * @param {Array} userIds - Array of user IDs to fetch
 * @param {number} chunkSize - Number of IDs per batch (max 100)
 * @returns {Map} - Map of userId to profile document
 */
async function fetchProfilesByIds(databases, userIds, chunkSize = 100) {
  const map = new Map();

  for (const ids of chunk(userIds, chunkSize)) {
    try {
      const resp = await databases.listDocuments(
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        [Query.equal("$id", ids), Query.limit(ids.length)]
      );
      for (const doc of resp.documents) {
        map.set(doc.$id, doc);
      }
    } catch (err) {
      // Log error but continue - missing profiles will be handled downstream
      console.error(`Failed to fetch profile batch: ${err.message}`);
    }
  }

  return map;
}

// Legacy inline algorithm implementations (deprecated). Actual implementations are imported from ./algorithms.js.
if (false) {
/**
 * Calculate tag purity ratio for a group
 * @param {Array} group - Array of user IDs
 * @param {string} primaryTag - The tag this group is formed around
 * @param {Map} userTagMap - Map of userId to their tags
 * @returns {number} - Purity ratio 0-1
 */
function calculateTagPurity(group, primaryTag, userTagMap) {
  if (group.length === 0) return 0;
  const matchingUsers = group.filter(userId => {
    const tags = userTagMap.get(userId) || [];
    return tags.includes(primaryTag);
  }).length;
  return matchingUsers / group.length;
}

/**
 * Calculate size balance score (closer to target = higher score)
 * @param {Array} group - Array of user IDs
 * @param {number} targetSize - Target group size
 * @returns {number} - Balance score 0-1
 */
function calculateSizeBalance(group, targetSize) {
  if (group.length === 0) return 0;
  const deviation = Math.abs(group.length - targetSize);
  // Score decreases as deviation increases
  return Math.max(0, 1 - (deviation / targetSize));
}

/**
 * Group users based on priority tags using multi-factor scoring (Approach 6)
 * @param {Array} users - Array of user objects with tags
 * @param {Array} priorityTags - Array of priority tag strings
 * @param {number} targetSize - Target size for each group
 * @param {number} strictness - Strictness level (0-100). Controls weight of purity vs balance
 * @returns {Array} - Array of groups (each group is an array of user IDs)
 */
function groupWithTags(users, priorityTags, targetSize, strictness = 50, communityMin = 2, communityMax = 20) {
  if (users.length === 0) return [];
  if (!priorityTags || priorityTags.length === 0) {
    // No priority tags, fall back to balanced distribution
    return distributeBalanced(users.map(u => u.userId), targetSize, strictness, communityMin, communityMax);
  }

  // Build user tag lookup map
  const userTagMap = new Map();
  users.forEach(user => {
    userTagMap.set(user.userId, user.tags || []);
  });

  // Create buckets for each priority tag
  const buckets = {};
  priorityTags.forEach(tag => {
    buckets[tag] = [];
  });
  const leftovers = [];

  // Distribute users into buckets based on their tags
  users.forEach(user => {
    const userTags = user.tags || [];
    let assigned = false;

    // Find first matching priority tag
    for (const priorityTag of priorityTags) {
      if (userTags.includes(priorityTag)) {
        buckets[priorityTag].push(user.userId);
        assigned = true;
        break;
      }
    }

    // If user doesn't match any priority tag, add to leftovers
    if (!assigned) {
      leftovers.push(user.userId);
    }
  });

  // Calculate weights based on strictness
  // strictness 0: max diversity (purity weight 0, balance weight 1)
  // strictness 50: balanced (purity weight 0.5, balance weight 0.5)
  // strictness 100: max purity (purity weight 1, balance weight 0)
  const purityWeight = strictness / 100;
  const balanceWeight = 1 - purityWeight;

  // Get effective size bounds based on strictness, clamped by community config
  const { min: effectiveMin, max: effectiveMax } = getEffectiveBounds(strictness, communityMin, communityMax);

  // Process each bucket and generate groups with multi-factor consideration
  let allGroups = [];
  const groupMetadata = []; // Track primary tag for each group

  // Process tag buckets
  for (const tag of priorityTags) {
    const bucketUsers = buckets[tag];
    if (bucketUsers.length === 0) continue;

    // Calculate number of groups for this bucket
    const idealNumGroups = Math.max(1, Math.round(bucketUsers.length / targetSize));
    const minGroupsNeeded = Math.ceil(bucketUsers.length / effectiveMax);
    const maxGroupsAllowed = Math.floor(bucketUsers.length / effectiveMin) || 1;
    const numGroups = Math.max(minGroupsNeeded, Math.min(maxGroupsAllowed, idealNumGroups));

    // Create initial groups by shuffling and round-robin distribution
    const shuffledUsers = shuffleArray([...bucketUsers]);
    const groups = Array.from({ length: numGroups }, () => []);
    
    shuffledUsers.forEach((userId, index) => {
      const groupIndex = index % numGroups;
      groups[groupIndex].push(userId);
    });

    groups.forEach(group => {
      allGroups.push(group);
      groupMetadata.push({ primaryTag: tag });
    });
  }

  // Handle leftovers with multi-factor scoring
  if (leftovers.length > 0) {
    const shuffledLeftovers = shuffleArray([...leftovers]);
    
    for (const userId of shuffledLeftovers) {
      let bestGroupIndex = -1;
      let bestScore = -Infinity;
      let bestSize = Infinity; // Tie-breaker: prefer smaller groups
      let bestSizeDiff = Infinity; // Tie-breaker: prefer closer to target

      // Evaluate each existing group for this user
      for (let i = 0; i < allGroups.length; i++) {
        const group = allGroups[i];
        const meta = groupMetadata[i];
        
        // Check size constraint: can't exceed effectiveMax
        if (group.length >= effectiveMax) continue;

        // Calculate scores
        const userTags = userTagMap.get(userId) || [];
        const tagMatches = userTags.includes(meta.primaryTag) ? 1 : 0;
        
        // Purity score: does this user match the group's primary tag?
        const purityScore = tagMatches;
        
        // Balance score: how close to target after adding this user?
        const newSize = group.length + 1;
        const balanceScore = 1 - (Math.abs(newSize - targetSize) / targetSize);
        
        // Combined score with strictness-based weighting
        const score = (purityScore * purityWeight) + (balanceScore * balanceWeight);
        
        // Tie-breaking determinants (when scores are equal)
        const sizeDiff = Math.abs(newSize - targetSize);

        if (score > bestScore || 
            (score === bestScore && (group.length < bestSize || 
             (group.length === bestSize && sizeDiff < bestSizeDiff)))) {
          bestScore = score;
          bestGroupIndex = i;
          bestSize = group.length;
          bestSizeDiff = sizeDiff;
        }
      }

      if (bestGroupIndex >= 0) {
        // Add to best matching group
        allGroups[bestGroupIndex].push(userId);
      } else {
        // No suitable group found (all at max size), create new group
        allGroups.push([userId]);
        groupMetadata.push({ primaryTag: null }); // Mixed/leftover group
      }
    }
  }

  // Final optimization: merge very small groups if strictness allows
  // strictness < 100 allows some flexibility in group purity for better sizes
  // Threshold is based on effectiveMin (community-enforced minimum) but relaxed at low strictness
  const calculatedThreshold = Math.max(2, Math.round(5 - (100 - strictness) * 0.03));
  const minSizeThreshold = Math.min(effectiveMin, calculatedThreshold);
  const smallGroups = allGroups.map((g, i) => ({ index: i, size: g.length, meta: groupMetadata[i] }))
                                .filter(item => item.size < minSizeThreshold && item.size > 0);
  
  // Try to merge small groups into larger ones
  for (const smallGroup of smallGroups) {
    const groupIdx = smallGroup.index;
    const group = allGroups[groupIdx];
    
    // Find best group to merge into
    let bestMergeTarget = -1;
    let bestMergeScore = -Infinity;
    
    for (let i = 0; i < allGroups.length; i++) {
      if (i === groupIdx) continue;
      const targetGroup = allGroups[i];
      
      // Skip empty groups (already merged)
      if (targetGroup.length === 0) continue;
      
      const targetMeta = groupMetadata[i];
      
      // Check merge wouldn't exceed max
      if (targetGroup.length + group.length > effectiveMax) continue;
      
      // Score based on tag compatibility and balance
      const targetPurity = calculateTagPurity(targetGroup, targetMeta.primaryTag, userTagMap);
      const mergePurity = calculateTagPurity([...targetGroup, ...group], targetMeta.primaryTag, userTagMap);
      const purityImpact = mergePurity - targetPurity; // Positive = purity increase (good)
      
      const currentBalance = calculateSizeBalance(targetGroup, targetSize);
      const mergedBalance = calculateSizeBalance([...targetGroup, ...group], targetSize);
      const balanceImprovement = mergedBalance - currentBalance;
      
      const mergeScore = (purityImpact * purityWeight) + (balanceImprovement * balanceWeight);
      
      if (mergeScore > bestMergeScore) {
        bestMergeScore = mergeScore;
        bestMergeTarget = i;
      }
    }
    
    // Only merge if it improves overall score or strictness is low
    if (bestMergeTarget >= 0 && (bestMergeScore > 0 || strictness < 50)) {
      allGroups[bestMergeTarget].push(...group);
      allGroups[groupIdx] = []; // Mark for removal
    }
  }

  // Remove empty groups
  return allGroups.filter(g => g.length > 0);
}

/**
 * Group users with vertical mixing (e.g., mixing Year 1 and Year 4 users)
 * @param {Array} users - Array of user objects with tags
 * @param {Array} priorityTags - Array of priority tag strings to mix
 * @param {number} targetSize - Target size for each group
 * @param {number} strictness - Strictness level (0-100). Controls variance tolerance from perfect mixing
 * @returns {Array} - Array of groups (each group is an array of user IDs)
 */
function groupWithMixing(users, priorityTags, targetSize, strictness = 50, communityMin = 2, communityMax = 20) {
  if (users.length === 0) return [];

  // 1. Bucketing - Create a bucket for each priority tag + leftovers
  // Also build lookup maps for O(1) access during rebalancing
  const buckets = {};
  priorityTags.forEach(tag => buckets[tag] = []);
  const leftovers = [];
  
  // Maps for O(1) lookups during rebalancing
  const userById = new Map(users.map(u => [u.userId, u]));
  const userPrimaryTag = new Map();

  users.forEach(user => {
    const userTags = user.tags || [];
    const match = priorityTags.find(pt => userTags.includes(pt));
    if (match) {
      buckets[match].push(user.userId);
      userPrimaryTag.set(user.userId, match);
    } else {
      leftovers.push(user.userId);
      userPrimaryTag.set(user.userId, null);
    }
  });

  // 2. Calculate number of groups based on strictness-controlled size bounds
  const strictnessFactor = strictness / 100;
  const { min: effectiveMin, max: effectiveMax } = getEffectiveBounds(strictness, communityMin, communityMax);

  const idealNumGroups = Math.max(1, Math.round(users.length / targetSize));
  const minGroupsNeeded = Math.ceil(users.length / effectiveMax);
  const maxGroupsAllowed = Math.floor(users.length / effectiveMin) || 1;
  const numGroups = Math.max(minGroupsNeeded, Math.min(maxGroupsAllowed, idealNumGroups));
  
  const groups = Array.from({ length: numGroups }, () => []);

  // 3. Calculate expected ratio for perfect mixing
  const totalBucketUsers = priorityTags.reduce((sum, tag) => sum + buckets[tag].length, 0);
  const expectedRatios = {};
  priorityTags.forEach(tag => {
    expectedRatios[tag] = totalBucketUsers > 0 ? buckets[tag].length / totalBucketUsers : 0;
  });

  // 4. Variance tolerance based on strictness
  // strictness 100: 0% variance allowed (perfect distribution required)
  // strictness 50: 50% variance allowed
  // strictness 0: 100% variance allowed (no constraint, pure random)
  const maxVariance = (100 - strictness) / 100; // 0.0 to 1.0

  // 5. Distribute with variance control
  // For high strictness, we enforce variance as a hard constraint
  // For low strictness, variance is just a soft preference
  const groupTagCounts = groups.map(() => {
    const counts = {};
    priorityTags.forEach(tag => counts[tag] = 0);
    return counts;
  });

  // Distribute each tag bucket
  priorityTags.forEach(tag => {
    const bucketUsers = shuffleArray(buckets[tag]);
    const expectedRatio = expectedRatios[tag];
    
    bucketUsers.forEach(userId => {
      // Find the best group for this user
      let bestVarianceGroup = -1;
      let bestVarianceScore = -Infinity;
      let fallbackGroup = -1;
      let fallbackScore = -Infinity;

      // Iterate over all groups including overflow groups created earlier
      for (let i = 0; i < groups.length; i++) {
        const group = groups[i];
        
        // Check size constraint
        if (group.length >= effectiveMax) continue;

        const currentTagCount = groupTagCounts[i]?.[tag] || 0;
        
        // Calculate how much this assignment deviates from expected ratio
        const newRatio = (currentTagCount + 1) / (group.length + 1);
        const deviation = Math.abs(newRatio - expectedRatio);
        
        // Score based on size balance and ratio match
        const sizeScore = 1 - (Math.abs(group.length + 1 - targetSize) / targetSize);
        
        // Handle edge cases in ratio scoring
        // If expectedRatio is 0 or very small, don't penalize deviation heavily
        // Use a minimum threshold to avoid extreme scores from tiny expected ratios
        const minExpectedRatio = 0.05; // 5% minimum for scoring purposes
        const effectiveExpectedRatio = expectedRatio > 0 ? Math.max(expectedRatio, minExpectedRatio) : minExpectedRatio;
        
        // For expectedRatio === 0, any addition is "unexpected" but we don't want to block it
        // So we use a flat score that doesn't penalize based on ratio deviation
        let ratioScore;
        if (expectedRatio === 0) {
          // If no users of this tag are expected, adding one is neutral-to-slightly-positive
          // This allows unexpected tags without blocking or strongly penalizing
          ratioScore = 0.5;
        } else {
          ratioScore = 1 - Math.min(1, deviation / effectiveExpectedRatio);
        }
        
        // Weight based on strictness: high strictness prioritizes ratio, low prioritizes size
        const score = (ratioScore * strictnessFactor) + (sizeScore * (1 - strictnessFactor));

        // Track fallback (best score regardless of variance)
        if (score > fallbackScore) {
          fallbackScore = score;
          fallbackGroup = i;
        }

        // Check variance constraint
        // At strictness 100: deviation must be 0 (perfect ratio match)
        // At strictness 50: deviation can be up to 50% of expected ratio
        // At strictness 0: any deviation allowed
        // For expectedRatio === 0, allow any (normalizedDeviation = 0)
        const normalizedDeviation = expectedRatio > 0 ? deviation / expectedRatio : 0;
        if (normalizedDeviation > maxVariance) {
          continue; // Skip this group - would exceed variance tolerance
        }

        // This group passes variance check
        if (score > bestVarianceScore) {
          bestVarianceScore = score;
          bestVarianceGroup = i;
        }
      }

      // Use best group that passes variance, or fallback if none do
      const targetIndex = bestVarianceGroup >= 0 ? bestVarianceGroup : fallbackGroup;
      if (targetIndex >= 0) {
        groups[targetIndex].push(userId);
        groupTagCounts[targetIndex][tag]++;
      } else {
        // Shouldn't happen, but create overflow group
        groups.push([userId]);
        const newCounts = {};
        priorityTags.forEach(t => newCounts[t] = t === tag ? 1 : 0);
        groupTagCounts.push(newCounts);
      }
    });
  });

  // 6. Distribute leftovers
  // Iterate over all groups including any overflow groups created earlier
  const shuffledLeftovers = shuffleArray(leftovers);
  shuffledLeftovers.forEach(userId => {
    // Find group with fewest members that hasn't reached max
    let bestGroupIndex = -1;
    let bestSize = Infinity;
    
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].length < effectiveMax && groups[i].length < bestSize) {
        bestSize = groups[i].length;
        bestGroupIndex = i;
      }
    }
    
    if (bestGroupIndex >= 0) {
      groups[bestGroupIndex].push(userId);
    } else {
      // All groups at max, create overflow
      groups.push([userId]);
    }
  });

  // 7. If strictness is high, verify and rebalance if needed
  if (strictness > 80) {
    // Check for groups with poor mixing and try to swap members
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      if (group.length === 0) continue;
      
      // Calculate actual tag distribution using pre-built map (O(n) instead of O(n²))
      const tagCounts = {};
      priorityTags.forEach(tag => tagCounts[tag] = 0);
      group.forEach(userId => {
        const tag = userPrimaryTag.get(userId);
        if (tag) tagCounts[tag]++;
      });
      
      // Check if any tag dominates too much (>80% when it shouldn't)
      const dominantTag = Object.entries(tagCounts).sort((a, b) => b[1] - a[1])[0];
      if (dominantTag && dominantTag[1] / group.length > 0.8) {
        // Try to find a swap partner from another group
        for (let j = i + 1; j < groups.length; j++) {
          const otherGroup = groups[j];
          // Use pre-built map for O(1) lookup instead of users.find()
          const swapCandidate = otherGroup.find(uid => userPrimaryTag.get(uid) !== dominantTag[0]);
          
          if (swapCandidate) {
            const toSwap = group.find(uid => userPrimaryTag.get(uid) === dominantTag[0]);
            
            if (toSwap) {
              // Perform swap
              groups[i] = group.map(uid => uid === toSwap ? swapCandidate : uid);
              groups[j] = otherGroup.map(uid => uid === swapCandidate ? toSwap : uid);
              break;
            }
          }
        }
      }
    }
  }

  return groups.filter(g => g.length > 0);
}

/**
 * Group users with revival mixing (Active + Inactive users distributed evenly)
 * Active users serve as 'catalysts' to revive inactive users
 * @param {Array} users - Array of user objects with lastActivityAt
 * @param {number} targetSize - Target size for each group
 * @param {number} strictness - Strictness level (0-100). Controls concentration vs reach of active users
 * @returns {Array} - Array of groups (each group is an array of user IDs)
 */
function groupWithRevival(users, targetSize, strictness = 50, communityMin = 2, communityMax = 20) {
  if (users.length === 0) return [];

  // Threshold: Define 'Active' as lastActivityAt within the last N days
  const thresholdDate = new Date();
  thresholdDate.setDate(thresholdDate.getDate() - ACTIVITY_THRESHOLD_DAYS);

  // Bucketing: Split users into active and inactive arrays
  const activeUsers = [];
  const inactiveUsers = [];

  users.forEach(user => {
    if (user.lastActivityAt) {
      const activityDate = new Date(user.lastActivityAt);
      if (activityDate >= thresholdDate) {
        activeUsers.push(user.userId);
      } else {
        inactiveUsers.push(user.userId);
      }
    } else {
      // No activity recorded, treat as inactive
      inactiveUsers.push(user.userId);
    }
  });

  // Calculate min active per group based on strictness
  // strictness < 20: 0 min (max reach, some groups may have no active users)
  // strictness 20-39: 0 min
  // strictness 40-59: 1 min  
  // strictness 60-79: 2 min
  // strictness 80-99: 3 min
  // strictness 100: 5 min (high concentration)
  let minActivePerGroup = 0;
  if (strictness >= 100) {
    minActivePerGroup = 5;
  } else if (strictness >= 80) {
    minActivePerGroup = 3;
  } else if (strictness >= 60) {
    minActivePerGroup = 2;
  } else if (strictness >= 40) {
    minActivePerGroup = 1;
  }

  // Calculate max active ratio based on strictness (linear from 20% to 100%)
  // strictness 0: 20% max active ratio (spread thin)
  // strictness 50: 60% max active ratio
  // strictness 100: 100% max active ratio (all-active groups possible)
  const maxActiveRatio = 0.2 + (strictness / 100) * 0.8;

  // Get effective size bounds based on strictness, clamped by community config
  const strictnessFactor = strictness / 100;
  const { min: effectiveMin, max: effectiveMax } = getEffectiveBounds(strictness, communityMin, communityMax);

  // Group Calculation: Calculate optimal number of groups
  const totalUsers = users.length;
  const idealNumGroups = Math.max(1, Math.round(totalUsers / targetSize));
  const minGroupsNeeded = Math.ceil(totalUsers / effectiveMax);
  const maxGroupsAllowed = Math.floor(totalUsers / effectiveMin) || 1;
  let numGroups = Math.max(minGroupsNeeded, Math.min(maxGroupsAllowed, idealNumGroups));

  // Adjust numGroups based on minActivePerGroup constraint
  // We need enough groups that each can get at least minActivePerGroup active users
  const maxGroupsFromActive = minActivePerGroup > 0 ? Math.floor(activeUsers.length / minActivePerGroup) : numGroups;
  if (minActivePerGroup > 0 && maxGroupsFromActive < numGroups) {
    numGroups = Math.max(1, maxGroupsFromActive);
  }

  // Create empty groups
  const groups = Array.from({ length: numGroups }, () => []);
  const groupActiveCounts = Array(numGroups).fill(0);

  // Convert to Set for O(1) lookups during Phase 2
  const activeUserSet = new Set(activeUsers);
  
  // Shuffle both arrays for randomness
  const shuffledActive = shuffleArray([...activeUsers]);
  const shuffledInactive = shuffleArray([...inactiveUsers]);

  // Phase 1: Distribute active users to meet minActivePerGroup requirement
  let groupIndex = 0;
  for (const userId of shuffledActive) {
    // Find a group that needs more active users and hasn't reached max size
    let placed = false;
    let attempts = 0;
    
    while (!placed && attempts < numGroups) {
      const currentIdx = (groupIndex + attempts) % numGroups;
      // Calculate projected ratio AFTER adding this active user
      const projectedActiveRatio = (groupActiveCounts[currentIdx] + 1) / (groups[currentIdx].length + 1);
      
      // Check if we can add to this group (size and ratio constraints)
      // Reject if adding would exceed maxActiveRatio
      if (groups[currentIdx].length < effectiveMax && projectedActiveRatio <= maxActiveRatio) {
        groups[currentIdx].push(userId);
        groupActiveCounts[currentIdx]++;
        placed = true;
      }
      attempts++;
    }
    
    if (!placed) {
      // All groups full or at max ratio, create overflow
      groups.push([userId]);
      groupActiveCounts.push(1);
    }
    
    groupIndex = (groupIndex + 1) % numGroups;
  }

  // Phase 2: Ensure minActivePerGroup is met by redistributing if needed
  if (minActivePerGroup > 0) {
    for (let i = 0; i < numGroups; i++) {
      // Track attempts to prevent infinite loops when ratio constraints block all moves
      let attempts = 0;
      const maxAttempts = numGroups * 2;
      
      while (groupActiveCounts[i] < minActivePerGroup && attempts < maxAttempts) {
        attempts++;
        
        // Find the best donor group that can donate without violating constraints
        // A good donor:
        // 1. Has surplus active users (> minActivePerGroup)
        // 2. Won't go below minActivePerGroup after donating
        // 3. Won't violate maxActiveRatio after donating (optional check)
        let bestDonorIdx = -1;
        let bestDonorSurplus = -1;
        
        for (let j = 0; j < numGroups; j++) {
          if (j === i) continue; // Can't donate to self
          
          const donorActiveCount = groupActiveCounts[j];
          // Must have enough to give: after donating, still >= min or at least 1 left
          const canDonate = donorActiveCount > minActivePerGroup && donorActiveCount > 0;
          
          if (canDonate) {
            const surplus = donorActiveCount - minActivePerGroup;
            // Prefer donors with more surplus (greedy approach)
            if (surplus > bestDonorSurplus) {
              bestDonorSurplus = surplus;
              bestDonorIdx = j;
            }
          }
        }
        
        if (bestDonorIdx === -1) break; // No suitable donor available
        
        // Check if recipient has room for another member
        if (groups[i].length >= effectiveMax) {
          // Group is at max size, cannot accept more members
          break;
        }
        
        // Check if recipient can accept an active user without exceeding maxActiveRatio
        const projectedRecipientRatio = (groupActiveCounts[i] + 1) / (groups[i].length + 1);
        if (projectedRecipientRatio > maxActiveRatio) {
          // Cannot add more active users to this group due to ratio constraint
          break;
        }
        
        // Move an active user from donor to this group
        const donorGroup = groups[bestDonorIdx];
        // Use Set for O(1) lookup instead of array.includes()
        const activeUserInDonor = donorGroup.find(uid => activeUserSet.has(uid));
        
        if (activeUserInDonor) {
          groups[bestDonorIdx] = donorGroup.filter(uid => uid !== activeUserInDonor);
          groups[i].push(activeUserInDonor);
          groupActiveCounts[bestDonorIdx]--;
          groupActiveCounts[i]++;
        }
      }
    }
  }

  // Phase 3: Distribute inactive users round-robin with preference for groups above max ratio
  // When adding inactive, ratio decreases. We want to dilute groups that are too active-heavy.
  groupIndex = 0;
  for (const userId of shuffledInactive) {
    let placed = false;
    let attempts = 0;
    let bestIdx = -1;
    let bestPriority = -Infinity;
    
    while (attempts < groups.length) {
      const currentIdx = (groupIndex + attempts) % groups.length;
      
      // Check size constraint
      if (groups[currentIdx].length < effectiveMax) {
        const currentRatio = groupActiveCounts[currentIdx] / (groups[currentIdx].length || 1);
        
        // Priority: groups above max ratio get highest priority (need dilution)
        // Then groups closer to target size
        const needsDilution = currentRatio > maxActiveRatio ? 2 : 0;
        const sizeScore = groups[currentIdx].length / effectiveMax;
        const priority = needsDilution + sizeScore;
        
        if (priority > bestPriority) {
          bestPriority = priority;
          bestIdx = currentIdx;
        }
      }
      attempts++;
    }
    
    if (bestIdx >= 0) {
      groups[bestIdx].push(userId);
      placed = true;
    }
    
    if (!placed) {
      // All groups full, create overflow
      groups.push([userId]);
      groupActiveCounts.push(0);
    }
    
    groupIndex = (groupIndex + 1) % groups.length;
  }

  return groups.filter(g => g.length > 0);
}

/**
 * Legacy chunk array function (kept for reference)
 * @param {Array} array - Array to chunk
 * @param {number} size - Size of each chunk
 * @returns {Array} - Array of chunks
 */
function chunkArray(array, size) {
  const chunks = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

/**
 * Get first name from display name
 * @param {string} name - Full display name
 * @returns {string} - First name or fallback
 */
function firstName(name) {
  return (name || "").trim().split(/\s+/)[0] || "Someone";
}

/**
 * Build tag clusters from member profiles
 * Groups members by shared tags and returns top clusters
 * @param {Array} memberProfiles - Array of member objects with tags and displayName
 * @param {Object} options - Configuration options
 * @returns {Array} - Array of cluster objects { tag, names, extraCount }
 */
function buildTagClusters(memberProfiles, { maxTags = 2, maxNamesPerTag = 3 } = {}) {
  const tagToMembers = new Map();

  for (const m of memberProfiles) {
    const n = firstName(m.displayName);
    for (const t of (m.tags || [])) {
      if (!tagToMembers.has(t)) tagToMembers.set(t, []);
      tagToMembers.get(t).push(n);
    }
  }

  const sorted = [...tagToMembers.entries()]
    .map(([tag, names]) => [tag, [...new Set(names)]])
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, maxTags);

  return sorted.map(([tag, names]) => ({
    tag,
    names: names.slice(0, maxNamesPerTag),
    extraCount: Math.max(0, names.length - maxNamesPerTag),
  }));
}

/**
 * Templated welcome message templates
 * Rotated for variety
 */
const ICEBREAKER_TEMPLATES = [
  ({ clusters }) => {
    const lines = clusters.map(c =>
      `${c.names.join(", ")}${c.extraCount ? ` +${c.extraCount}` : ""} are into **${c.tag}**`
    );
    return `Hey everyone! ${lines.join("; ")}. What's one thing you're currently exploring in those areas?`;
  },
  ({ clusters }) => {
    const topic = clusters[0]?.tag;
    return topic
      ? `Welcome! Looks like **${topic}** brought a few of you together—share a quick win or question you have about it.`
      : `Welcome! Quick intro: name + what you'd love to chat about this week.`;
  },
  ({ clusters }) => {
    const parts = clusters.map(c => `**${c.tag}** (${c.names.join(", ")}${c.extraCount ? ` +${c.extraCount}` : ""})`);
    return `New shuffle group 🎉 Common interests spotted: ${parts.join(" · ")}. Pick one and drop a hot take!`;
  },
];

/**
 * Build a templated welcome message without AI
 * Uses tag clustering and rotates templates for variety
 * @param {Array} memberProfiles - Array of member profile objects
 * @param {string} recipe - The shuffle recipe used
 * @returns {string} - The generated welcome message
 */
function buildWelcomeMessage(memberProfiles, recipe) {
  const clusters = buildTagClusters(memberProfiles, { maxTags: 2, maxNamesPerTag: 3 });

  // If no tags at all, fall back to a generic prompt
  if (!clusters.length) {
    return `Welcome everyone! Drop a quick intro: where you're based + one thing you're excited about lately.`;
  }

  // Pick a random template for variety
  const template = ICEBREAKER_TEMPLATES[Math.floor(Math.random() * ICEBREAKER_TEMPLATES.length)];
  return template({ clusters, recipe });
}
}

/**
 * Generate an AI-powered welcome message for a shuffle group
 * NOTE: AI is currently disabled. Use templated messages instead.
 * @param {string} apiKey - The AI provider API key (ignored)
 * @param {string} provider - The AI provider ('deepseek' or 'openai') (ignored)
 * @param {Array} members - Array of member profile objects
 * @param {string} recipe - The shuffle recipe used
 * @returns {string|null} - Always returns null (AI disabled)
 */
async function generateAiWelcome(apiKey, provider, members, recipe) {
  // AI DISABLED - Using templated messages instead for reliability and speed
  // To re-enable AI, uncomment the code below and update the welcome message logic
  return null;

  /*
  if (!apiKey) return null;

  const names = members.map(m => m.displayName || 'Member').join(', ');
  const allTags = members.flatMap(m => m.tags || []);
  const uniqueTags = [...new Set(allTags)].join(', ');

  const systemPrompt = "You are a friendly, concise community bot named AlumniConnect AI. Your goal is to break the ice.";
  const userPrompt = `I have formed a new group of ${members.length} people based on the '${recipe}' algorithm.
The members are: ${names}.
Their collective interests/tags are: ${uniqueTags || 'not specified'}.
Write a single, short (max 2 sentences), engaging welcome message to start the conversation. Mention a common interest if one exists.`;

  try {
    const url = provider === 'openai'
      ? 'https://api.openai.com/v1/chat/completions'
      : 'https://api.deepseek.com/chat/completions';
    const model = provider === 'openai' ? 'gpt-3.5-turbo' : 'deepseek-chat';

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        max_tokens: 150
      })
    });

    const data = await response.json();
    return data.choices?.[0]?.message?.content || null;
  } catch (err) {
    console.error("AI Generation failed:", err.message);
    return null;
  }
  */
}

/**
 * Main function to handle shuffle logic
 * Supports both 'manual' and 'scheduled' execution types
 * @param {Object} context - Appwrite function context
 */
export default async function main({ req, res, log, error }) {
  log(`DEBUG: Function Started.`);
  log(`DEBUG: Env Endpoint: ${process.env.APPWRITE_FUNCTION_API_ENDPOINT}`);
  log(`DEBUG: Env Project: ${process.env.APPWRITE_FUNCTION_PROJECT_ID}`);
  log(`DEBUG: DB: ${DATABASE_ID}`);
  log(`DEBUG: shuffle_runs collection: ${SHUFFLE_RUNS_COLLECTION_ID}`);

  // When running functions locally via Appwrite CLI, the endpoint often points to localhost on the host machine.
  // Inside the function Docker container, `localhost` points to the container itself, so swap to the Docker host.
  let endpoint = (process.env.APPWRITE_FUNCTION_API_ENDPOINT || process.env.APPWRITE_ENDPOINT || "").trim();
  if (!endpoint) {
    error("Missing APPWRITE_FUNCTION_API_ENDPOINT in function environment");
    return res.json({ success: false, error: "Server misconfiguration: APPWRITE_FUNCTION_API_ENDPOINT is missing." }, 500);
  }

  const dockerHostOverride = (
    process.env.APPWRITE_FUNCTION_DOCKER_HOST ||
    process.env.APPWRITE_DOCKER_HOST ||
    ""
  ).trim();
  const dockerGateway = isRunningInDocker() ? getDefaultGatewayIpv4() : null;
  const dockerHost = dockerHostOverride || dockerGateway || "host.docker.internal";

  const shouldRewriteLocalhost = isRunningInDocker();
  if (shouldRewriteLocalhost) {
    try {
      const url = new URL(endpoint);
      if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
        log(
          `DEBUG: Docker host selection: ${dockerHost} (override=${dockerHostOverride ? "set" : "none"}, gateway=${dockerGateway || "unknown"})`
        );
        const originalEndpoint = endpoint;
        url.hostname = dockerHost;
        endpoint = url.toString();
        log(`DEBUG: Localhost detected. Swapped endpoint from ${originalEndpoint} to ${endpoint}.`);
      }
    } catch {
      if (endpoint.includes("localhost") || endpoint.includes("127.0.0.1")) {
        log(
          `DEBUG: Docker host selection: ${dockerHost} (override=${dockerHostOverride ? "set" : "none"}, gateway=${dockerGateway || "unknown"})`
        );
        const originalEndpoint = endpoint;
        endpoint = endpoint
          .replace("://localhost", `://${dockerHost}`)
          .replace("://127.0.0.1", `://${dockerHost}`)
          .replace(/^localhost/, dockerHost)
          .replace(/^127\\.0\\.0\\.1/, dockerHost);
        log(`DEBUG: Localhost detected. Swapped endpoint from ${originalEndpoint} to ${endpoint}.`);
      }
    }
  }

  // Initialize Appwrite client
  const projectId = (process.env.APPWRITE_FUNCTION_PROJECT_ID || process.env.APPWRITE_PROJECT_ID || "").trim();
  if (!projectId) {
    error("Missing APPWRITE_FUNCTION_PROJECT_ID in function environment");
    return res.json({ success: false, error: "Server misconfiguration: APPWRITE_FUNCTION_PROJECT_ID is missing." }, 500);
  }

  const client = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId);

  // Allow self-signed certificates when running against local/self-hosted Appwrite
  // (Appwrite sets APPWRITE_FUNCTION_API_ENDPOINT to the internal service URL)
  client.setSelfSigned(true);

  const jwt = (process.env.APPWRITE_FUNCTION_JWT || "").trim();
  const apiKey = (process.env.APPWRITE_API_KEY || process.env.APPWRITE_FUNCTION_API_KEY || "").trim();

  if (apiKey) {
    client.setKey(apiKey);
    log("DEBUG: Auth: API key");
  } else if (jwt) {
    client.setJWT(jwt);
    log("DEBUG: Auth: APPWRITE_FUNCTION_JWT");
  } else {
    error("Missing APPWRITE_FUNCTION_JWT and APPWRITE_API_KEY in function environment");
    return res.json({ success: false, error: "Server misconfiguration: missing Appwrite auth (JWT/API key)." }, 500);
  }

  const databases = new Databases(client);

  // Parse payload outside try block to return 400 for malformed JSON
  let payload;
  try {
    payload = JSON.parse(req.body || "{}");
  } catch (parseErr) {
    return res.json({
      success: false,
      error: "Invalid JSON in request body",
    }, 400);
  }

  const { communityId, type = "manual", groupSize, clientRequestId } = payload;
  const effectiveClientRequestId =
    typeof clientRequestId === "string" && clientRequestId.trim()
      ? clientRequestId.trim()
      : generateClientRequestId();

  if (!communityId) {
    return res.json({
      success: false,
      error: "Missing required parameter: communityId",
    }, 400);
  }

  // Initialize DB-backed progress tracker (outside try so catch can access it)
  const progress = new ShuffleRunProgress(databases, communityId, type, effectiveClientRequestId, { log, error });
  
  try {

    log(`Shuffle request - Community: ${communityId}, Type: ${type}, ClientRequestId: ${effectiveClientRequestId}`);

    await progress.create();
    if (!progress.runId) {
      throw new Error(`Failed to create shuffle run record in '${SHUFFLE_RUNS_COLLECTION_ID}'.`);
    }
    log(`Created shuffle run document: ${progress.runId}`);

    // Best-effort concurrency guard: avoid overlapping shuffles for the same community.
    // Only blocks on recent runs to avoid permanent lock if a previous run crashed.
    try {
      await progress.update(2, "validating", "Checking for other running shuffle runs");
      const running = await databases.listDocuments(
        DATABASE_ID,
        SHUFFLE_RUNS_COLLECTION_ID,
        [
          Query.equal("communityId", communityId),
          Query.equal("status", "running"),
          Query.orderAsc("$createdAt"),
          Query.limit(10),
        ]
      );
      const now = Date.now();
      const otherRecentRun = (running.documents || [])
        .filter((d) => d.$id !== progress.runId)
        .find((d) => {
          const createdAt = new Date(d.$createdAt).getTime();
          return Number.isFinite(createdAt) && now - createdAt < 10 * 60 * 1000;
        });

      if (otherRecentRun) {
        const msg = `Another shuffle is already running (runId: ${otherRecentRun.$id}).`;
        await progress.fail(msg);
        return res.json(
          {
            success: false,
            error: msg,
            runId: progress.runId,
            existingRunId: otherRecentRun.$id,
          },
          409
        );
      }
    } catch (guardErr) {
      log(`Warning: shuffle concurrency guard failed: ${guardErr.message}`);
    }

    // Timing helper
    const t = () => Date.now();
    let t0 = t();

    // Step 1: Fetch the community document to get configuration
    await progress.update(5, 'fetching_config', 'Fetching community configuration');
    log(`DEBUG: Fetching community doc ${communityId} from ${COMMUNITIES_COLLECTION_ID}...`);
    const community = await databases.getDocument(
      DATABASE_ID,
      COMMUNITIES_COLLECTION_ID,
      communityId
    );
    log(`TIMING community fetch: ${t() - t0}ms`); t0 = t();
    log(`DEBUG: Community fetched. ShuffleEnabled: ${community.shuffleEnabled}`);

    // Extract configuration from community (with defaults)
    const shuffleEnabled = community.shuffleEnabled || false;
    const shuffleIntervalDays = Number(community.shuffleIntervalDays || 7);
    const minGroupSize = Math.max(2, Number(community.minGroupSize || 3));
    const parsedMaxOverride = Number.parseInt(groupSize, 10);
    const maxGroupSizeOverride = Number.isFinite(parsedMaxOverride) ? parsedMaxOverride : null;
    const maxGroupSize = Math.max(2, Number(maxGroupSizeOverride ?? community.maxGroupSize ?? 5));
    const lastShuffleAt = community.lastShuffleAt;

    // Extract advanced configuration
    const activeRecipe = community.activeRecipe || "random";
    const rawPriorityTags = Array.isArray(community.priorityTags)
      ? community.priorityTags
      : [];
    const priorityTags = filterReservedPriorityTags(rawPriorityTags);
    // Validate targetGroupSize to prevent division by zero or negative values
    const targetGroupSize = Math.max(2, Number(community.targetGroupSize || 5));
    const customStrictnessEnabled = community.customStrictnessEnabled || false;
    
    // Clamp/normalize strictness to 0-100 range
    let rawStrictness = customStrictnessEnabled ? (community.strictness ?? 50) : 50;
    // Handle string/number conversion and clamp
    const parsedStrictness = parseInt(rawStrictness, 10);
    const strictness = isNaN(parsedStrictness) ? 50 : Math.max(0, Math.min(100, parsedStrictness));

    log(`Advanced Config: recipe=${activeRecipe}, targetSize=${targetGroupSize}, priorityTags=[${priorityTags.join(', ')}], customStrictness=${customStrictnessEnabled}, strictness=${strictness}`);

    // Step 2: Auto-Shuffle Check (for scheduled executions)
    if (type === "scheduled") {
      log("Checking auto-shuffle conditions...");

      // Check if shuffle is enabled
      if (!shuffleEnabled) {
        log("Auto-shuffle is disabled for this community");
        await progress.complete(
          { skipped: true, reason: "Auto-shuffle is disabled" },
          "skipped",
          "Auto-shuffle is disabled"
        );
        return res.json({
          success: false,
          skipped: true,
          reason: "Auto-shuffle is disabled",
          runId: progress.runId,
        });
      }

      // Check if enough time has passed since last shuffle
      if (lastShuffleAt) {
        const lastShuffleTime = new Date(lastShuffleAt).getTime();
        const intervalMs = shuffleIntervalDays * 24 * 60 * 60 * 1000; // days to ms
        const nextShuffleTime = lastShuffleTime + intervalMs;

        if (Date.now() < nextShuffleTime) {
          const remainingMs = nextShuffleTime - Date.now();
          const remainingHours = Math.round(remainingMs / (60 * 60 * 1000));
          log(`Not yet time for shuffle. ${remainingHours} hours remaining.`);
          await progress.complete(
            { skipped: true, reason: "Not yet time for shuffle", remainingHours },
            "skipped",
            `Not yet time. ${remainingHours} hours remaining`
          );
          return res.json({
            success: false,
            skipped: true,
            reason: `Not yet time for shuffle. ${remainingHours} hours remaining.`,
            nextShuffleAt: new Date(nextShuffleTime).toISOString(),
            runId: progress.runId,
          });
        }
      }

      log("Auto-shuffle conditions met, proceeding...");
    }

    log(`Starting shuffle for community: ${communityId}`);
    log(`Config: minGroupSize=${minGroupSize}, maxGroupSize=${maxGroupSize}`);
    await progress.update(10, 'loading_previous_groups', 'Loading existing active groups');

    // Step 3: Get max round number efficiently (single query with sort)
    log(`DEBUG: Getting max round number for community ${communityId}...`);
    let maxRoundNumber = 0;
    try {
      const latestGroup = await databases.listDocuments(
        DATABASE_ID,
        SHUFFLE_GROUPS_COLLECTION_ID,
        [
          Query.equal("communityId", communityId),
          Query.orderDesc("roundNumber"),
          Query.limit(1),
        ]
      );
      if (latestGroup.documents.length > 0) {
        maxRoundNumber = latestGroup.documents[0].roundNumber;
      }
    } catch (err) {
      log(`Warning: Could not fetch max round number: ${err.message}`);
    }
    const newRoundNumber = maxRoundNumber + 1;
    log(`Creating round ${newRoundNumber}`);

    // Step 3b: Capture ACTIVE groups to deactivate later (after new groups are created)
    log(`DEBUG: Fetching active groups for later deactivation...`);
    const activeGroupsToDeactivate = await listAllDocuments(
      databases,
      DATABASE_ID,
      SHUFFLE_GROUPS_COLLECTION_ID,
      [
        Query.equal("communityId", communityId),
        Query.equal("active", true),
      ],
      1000
    );

    log(`Found ${activeGroupsToDeactivate.length} active group(s) to deactivate after creating the new round.`);
    log(`TIMING loadActiveGroups: ${t() - t0}ms`); t0 = t();
    await progress.update(20, 'fetching_memberships', 'Fetching community memberships');

    // Step 4: Query all memberships for this community (paginated)
    log(`DEBUG: Fetching memberships from ${MEMBERSHIPS_COLLECTION_ID}...`);
    const memberships = await listAllDocuments(
      databases,
      DATABASE_ID,
      MEMBERSHIPS_COLLECTION_ID,
      [Query.equal("communityId", communityId)],
      1000
    );
    log(`DEBUG: Found ${memberships.length} memberships.`);
    log(`Found ${memberships.length} members`);
    log(`TIMING memberships: ${t() - t0}ms`); t0 = t();
    await progress.update(30, 'fetching_profiles', `Found ${memberships.length} members, fetching profiles`);

    if (memberships.length < minGroupSize) {
      const errorMsg = `Not enough members to create shuffle groups (minimum ${minGroupSize} required, found ${memberships.length})`;
      await progress.fail(errorMsg);
      return res.json({
        success: false,
        error: errorMsg,
        runId: progress.runId,
      }, 400);
    }

    // Fetch community settings for icebreaker toggle (AI disabled - using templates only)
    let settingsDoc = null;
    try {
      const settings = await databases.listDocuments(
        DATABASE_ID,
        API_KEYS_COLLECTION_ID,
        [Query.equal('communityId', communityId), Query.limit(1)]
      );
      if (settings.documents.length > 0) {
        settingsDoc = settings.documents[0];
      }
    } catch (e) {
      log('No community settings found, using defaults.');
    }

    // Determine configuration
    // Templated icebreakers are ON by default (no API key needed)
    // icebreakerEnabled can be explicitly disabled in settings
    // Templated icebreakers are ON by default (AI disabled - templates only)
    // Can be explicitly disabled via community settings
    const sendIcebreaker = settingsDoc ? (settingsDoc.icebreakerEnabled !== false) : true;
    
    // Determine if profiles are needed based on recipe and icebreaker
    // random: only needs userIds
    // mentor/study/match: needs tags  
    // revival: needs lastActivityAt
    // templated welcome message: needs displayName + tags
    const needsProfiles = activeRecipe !== 'random' || sendIcebreaker;
    
    const userIds = memberships.map((m) => m.userId);
    let usersWithTags;

    // Step 4.5: Fetch block relationships
    await progress.update(35, 'fetching_blocks', 'Checking block relationships');
    const blockMap = await fetchBlockMap(databases, userIds, log);

    const blockedPairs = buildBlockedPairs(blockMap);
    const incompatibilityMap = buildIncompatibilityMap(userIds, blockedPairs);

    log(`Found ${blockedPairs.size} unique block relationships`);
    log(`Built incompatibility map for ${incompatibilityMap.size} users`);

    // KEEP ALL USERS - NO FILTERING
    log(`All ${userIds.length} users will participate in shuffle`);

    if (needsProfiles) {
      // Step 5: Fetch profiles for all users using batch fetch
      log(`DEBUG: Fetching profiles for ${memberships.length} users (recipe=${activeRecipe}, icebreaker=${sendIcebreaker})...`);
      
      // Use batch fetching (100 at a time) instead of Promise.all(getDocument)
      // This avoids rate limiting and reduces API overhead
      const profileMap = await fetchProfilesByIds(databases, userIds, PROFILE_BATCH_SIZE);
      
      let missingProfiles = 0;
      usersWithTags = userIds.map(userId => {
        const profile = profileMap.get(userId);
        if (profile) {
          return {
            userId,
            tags: profile.tags || [],
            memberType: profile.memberType || null,
            displayName: profile.displayName || '',
            lastActivityAt: profile.lastActivityAt || null,
          };
        } else {
          // Profile not found - use defaults
          missingProfiles++;
          return {
            userId,
            tags: [],
            memberType: null,
            displayName: '',
            lastActivityAt: null,
          };
        }
      });
      
      log(`DEBUG: Fetched profiles: ${profileMap.size} found, ${missingProfiles} missing (batch fetch)`);
    } else {
      // Random recipe without icebreaker - skip profiles
      log(`DEBUG: Skipping profile fetch (random recipe, no icebreaker)`);
      usersWithTags = userIds.map(userId => ({
        userId,
        tags: [],
        memberType: null,
        displayName: '',
        lastActivityAt: null,
      }));
    }
    log(`TIMING profiles: ${t() - t0}ms`); t0 = t();
    await progress.update(50, 'grouping', `Creating groups using ${activeRecipe} recipe`);

    // Step 6: Generate groups based on recipe
    let groups;

    if (activeRecipe === 'study' || activeRecipe === 'match') {
      // Tag-based grouping (horizontal matching) with multi-factor scoring
      log(`Using tag-based grouping with recipe: ${activeRecipe}, strictness: ${strictness}`);
      groups = groupWithTags(usersWithTags, priorityTags, targetGroupSize, strictness, minGroupSize, maxGroupSize);
    } else if (activeRecipe === 'mentor') {
      // Tag-based MIXING (vertical mixing - e.g., Year 1 + Year 4 in same group)
      log(`Using tag-based MIXING with recipe: ${activeRecipe}, strictness: ${strictness}`);
      const mentorPriorityTags = buildMentorPriorityTags(rawPriorityTags, usersWithTags);
      const mentorUsersWithSignals = usersWithTags.map((user) => ({
        ...user,
        tags: buildEffectiveShuffleTags(user.tags, user.memberType),
      }));
      // Ensure priorityTags exist, otherwise fallback to random
      if (mentorPriorityTags && mentorPriorityTags.length > 0) {
        groups = groupWithMixing(mentorUsersWithSignals, mentorPriorityTags, targetGroupSize, strictness, minGroupSize, maxGroupSize);
      } else {
        log('No priority tags for mentor mix, falling back to random.');
        groups = distributeBalanced(userIds, targetGroupSize, strictness, minGroupSize, maxGroupSize);
      }
    } else if (activeRecipe === 'revival') {
      // Activity-based grouping (mix active + inactive users to prevent dead groups)
      log(`Using revival grouping with recipe: ${activeRecipe}, strictness: ${strictness}`);
      groups = groupWithRevival(usersWithTags, targetGroupSize, strictness, minGroupSize, maxGroupSize);
    } else {
      // Random/default: balanced distribution without tag consideration
      log(`Using balanced random distribution with strictness: ${strictness}`);
      groups = distributeBalanced(userIds, targetGroupSize, strictness, minGroupSize, maxGroupSize);
    }

    // Ensure groups contain user IDs (not objects) for storage
    let finalGroups = groups.map(group =>
      group.map(member => typeof member === 'object' ? member.userId : member)
    ).filter(group => group.length > 0);

    const minimumAllowedGroupSize = Math.max(2, minGroupSize);
    const rebalanceMinimumGroupSize = (groupsToNormalize) => ensureMinimumGroupSize(groupsToNormalize, {
      minSize: minimumAllowedGroupSize,
      maxGroupSize,
      canAddToGroup: (group, userId) => {
        const incompatibleUsers = incompatibilityMap.get(userId);
        if (!incompatibleUsers || incompatibleUsers.size === 0) return true;

        for (const memberId of group) {
          if (incompatibleUsers.has(memberId)) {
            return false;
          }
        }

        return true;
      },
    });

    log(`Created ${finalGroups.length} groups using ${activeRecipe} recipe`);
    log(`TIMING grouping(${activeRecipe}): ${t() - t0}ms`); t0 = t();

    // Step 6.5: Enforce block constraints using efficient repair
    if (blockedPairs.size > 0) {
      await progress.update(65, 'enforcing_blocks', 'Separating blocked users');
      log('Enforcing block constraints on groups...');
      
      const startTime = Date.now();
      const repairResult = repairGroupsWithConflicts(
        finalGroups,
        incompatibilityMap,
        maxGroupSize,
        30 // Max repair iterations
      );
      
      const elapsed = Date.now() - startTime;
      log(`Block enforcement completed in ${elapsed}ms`);
      
      if (!repairResult.success) {
        log(`⚠️ ${repairResult.remainingConflicts} block pairs could not be separated after repair`);
        
        // Count users affected
        const affectedUsers = new Set();
        for (let g = 0; g < repairResult.groups.length; g++) {
          const group = repairResult.groups[g];
          for (let i = 0; i < group.length; i++) {
            const user1 = group[i];
            const incompatibles = incompatibilityMap.get(user1) || new Set();
            for (let j = i + 1; j < group.length; j++) {
              if (incompatibles.has(group[j])) {
                affectedUsers.add(user1);
                affectedUsers.add(group[j]);
              }
            }
          }
        }
        
        log(`Affected ${affectedUsers.size} users across ${repairResult.remainingConflicts} conflicts`);
        
        if (repairResult.remainingConflicts > 0) {
          await progress.fail(`Cannot create groups without placing blocked users together (${repairResult.remainingConflicts} conflicts remain)`);
          return res.json({ 
            success: false, 
            error: 'Block constraints make valid grouping impossible' 
          }, 400);
        }
      } else {
        log('All block constraints satisfied');
      }

      finalGroups = repairResult.groups.filter(group => group.length > 0);
    }

    const minimumSizeResult = rebalanceMinimumGroupSize(finalGroups);
    finalGroups = minimumSizeResult.groups;

    if (!minimumSizeResult.success) {
      const unresolvedCount = minimumSizeResult.unresolvedGroups.length;
      const errorMsg = `Could not eliminate ${unresolvedCount} undersized group${unresolvedCount === 1 ? '' : 's'} while preserving constraints`;
      log(errorMsg);
      await progress.fail(errorMsg);
      return res.json({
        success: false,
        error: errorMsg,
      }, 400);
    }

    // Step 7: Create shuffle_groups documents (with concurrency limit)
    log(`DEBUG: Creating ${finalGroups.length} shuffle group docs in ${SHUFFLE_GROUPS_COLLECTION_ID}...`);
    await progress.update(75, 'creating_groups', `Writing ${finalGroups.length} groups to database`);
    
    // Pre-build userMap once for icebreaker messages
    const userMap = sendIcebreaker ? new Map(usersWithTags.map(u => [u.userId, u])) : null;
    
    // Create groups with limited concurrency (10 at a time)
    const groupResults = await batchProcess(finalGroups, async (group) => {
      const newGroup = await databases.createDocument(
        DATABASE_ID,
        SHUFFLE_GROUPS_COLLECTION_ID,
        ID.unique(),
        {
          communityId: communityId,
          active: true,
          members: group,
          roundNumber: newRoundNumber,
        }
      );
      return { groupId: newGroup.$id, members: group };
    }, WRITE_CONCURRENCY);
    
    // Filter for successful group creations only
    const successfulGroupResults = groupResults.filter(r => r.success);
    const createdGroups = successfulGroupResults.map(r => r.result.groupId);
    
    // If no groups were created, don't update lastShuffleAt and return error
    if (createdGroups.length === 0) {
      log("CRITICAL: No groups were created successfully. Aborting shuffle.");
      const errorMsg = "Failed to create any shuffle groups. Please try again.";
      await progress.fail(errorMsg);
      return res.json({
        success: false,
        error: errorMsg,
        runId: progress.runId,
      }, 500);
    }
    
    // Step 7.5: Send welcome messages (with concurrency limit) if enabled
    let welcomeMsgCount = 0;
    if (sendIcebreaker && userMap) {
      log(`DEBUG: Sending ${createdGroups.length} welcome messages...`);
      
      const messageResults = await batchProcess(successfulGroupResults, async ({ result }) => {
        const { groupId, members } = result;
        const groupProfiles = members.map(id => userMap.get(id)).filter(Boolean);
        const body = buildWelcomeMessage(groupProfiles, activeRecipe);
        
        await databases.createDocument(
          DATABASE_ID,
          MESSAGES_COLLECTION_ID,
          ID.unique(),
          {
            conversationId: groupId,
            communityId: communityId,
            senderId: 'icebreaker-bot',
            body: body,
            attachments: [],
            type: 'text'
          }
        );
        return { sent: true, groupId };
      }, WRITE_CONCURRENCY);
      
      // batchProcess returns { success, result, item } - count successful sends
      welcomeMsgCount = messageResults.filter(r => r.success).length;
      
      // Log failures
      messageResults.filter(r => !r.success).forEach(r => {
        log(`Failed to send welcome message: ${r.error}`);
      });
    }
    
    log(`Created ${createdGroups.length} groups, sent ${welcomeMsgCount} welcome messages`);
    log(`TIMING createGroups+icebreakers: ${t() - t0}ms`); t0 = t();
    
    // Step 8: Deactivate previously active groups (best-effort)
    await progress.update(85, 'deactivating_previous_groups', `Deactivating ${activeGroupsToDeactivate.length} previous group(s)`);
    log(`DEBUG: Deactivating ${activeGroupsToDeactivate.length} active groups from previous round(s)...`);

    let deactivationFailures = 0;
    if (activeGroupsToDeactivate.length > 0) {
      for (let i = 0; i < activeGroupsToDeactivate.length; i += WRITE_CONCURRENCY) {
        const batch = activeGroupsToDeactivate.slice(i, i + WRITE_CONCURRENCY);
        await Promise.all(
          batch.map((group) =>
            databases
              .updateDocument(
                DATABASE_ID,
                SHUFFLE_GROUPS_COLLECTION_ID,
                group.$id,
                { active: false }
              )
              .catch((err) => {
                deactivationFailures++;
                log(`Failed to deactivate group ${group.$id}: ${err.message}`);
              })
          )
        );
      }
    }
    log(`Deactivation complete. Failures: ${deactivationFailures}`);
    log(`TIMING deactivation: ${t() - t0}ms`); t0 = t();

    // Step 9: Update community with lastShuffleAt only if groups were created successfully
    await progress.update(90, 'finalizing', 'Updating community metadata');
    await databases.updateDocument(
      DATABASE_ID,
      COMMUNITIES_COLLECTION_ID,
      communityId,
      {
        lastShuffleAt: new Date().toISOString(),
      }
    );
    log("Updated community lastShuffleAt");
    
    // Mark shuffle run as completed with result
    const resultData = {
      roundNumber: newRoundNumber,
      groupsCreated: createdGroups.length,
      totalMembers: userIds.length,
      recipe: activeRecipe,
      groupSizes: finalGroups.map(g => g.length),
      deactivationFailures,
    };
    await progress.complete(resultData);
    log(`Shuffle run completed: ${progress.runId}`);

    return res.json({
      success: true,
      message: `Successfully created ${finalGroups.length} shuffle groups for round ${newRoundNumber}`,
      runId: progress.runId,
      roundNumber: newRoundNumber,
      groupsCreated: finalGroups.length,
      groupIds: createdGroups,
      totalMembers: userIds.length,
      type: type,
      recipe: activeRecipe,
      targetGroupSize: targetGroupSize,
      groupSizes: finalGroups.map(g => g.length),
    });
  } catch (err) {
    error(`CRITICAL FAILURE: ${err.message}`);
    if (err.stack) error(`Stack: ${err.stack}`);
    
    // Mark shuffle run as failed if we have a runId
    try {
      if (progress && progress.runId) {
        await progress.fail(err.message);
      }
    } catch (progressErr) {
      error(`Failed to mark shuffle run as failed: ${progressErr.message}`);
    }
    
    return res.json({
      success: false,
      error: err.message,
    }, 500);
  }
}
