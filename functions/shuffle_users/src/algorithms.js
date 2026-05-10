/**
 * Pure algorithmic functions for shuffle_users
 * These functions have no side effects and can be unit tested
 */

// Tunable constants for batch sizes and concurrency
export const PROFILE_BATCH_SIZE = 100;
export const WRITE_CONCURRENCY = 10;
export const PAGINATION_PAGE_SIZE = 1000;
export const ACTIVITY_THRESHOLD_DAYS = 7;

/**
 * Fisher-Yates shuffle algorithm
 * @param {Array} array - Array to shuffle
 * @returns {Array} - Shuffled array
 */
export function shuffleArray(array) {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

/**
 * Build a normalized set of blocked user pairs for O(1) conflict checks
 * @param {Map} blockMap - Map of userId -> Set(blockedUserIds)
 * @returns {Set} - Set of normalized blocked pair keys
 */
export function buildBlockedPairs(blockMap) {
  const blockedPairs = new Set();
  
  for (const [userId, blockedSet] of blockMap.entries()) {
    // Build normalized pairs for quick conflict detection
    for (const blockedId of blockedSet) {
      const pair = [userId, blockedId].sort().join(':');
      blockedPairs.add(pair);
    }
  }
  
  return blockedPairs;
}

/**
 * Check if two users can be in the same group (O(1))
 */
export function canPair(userId1, userId2, blockedPairs) {
  if (!blockedPairs || blockedPairs.size === 0) return true;
  const pair = [userId1, userId2].sort().join(':');
  return !blockedPairs.has(pair);
}

/**
 * Check if a user can join a group (O(k) where k = group size)
 */
export function canJoinGroup(group, userId, blockedPairs) {
  if (!blockedPairs || blockedPairs.size === 0) return true;
  
  // Early exit - check most restrictive first
  for (let i = 0; i < group.length; i++) {
    const pair = [userId, group[i]].sort().join(':');
    if (blockedPairs.has(pair)) {
      return false;
    }
  }
  return true;
}

/**
 * Find all conflicts in groups without O(n²) scan
 * @param {Array} groups - Array of groups (arrays of user IDs)
 * @param {Set} blockedPairs - Set of blocked pairs
 * @returns {Map} - Map of groupIndex -> Array of conflicts
 */
export function findGroupConflicts(groups, blockedPairs) {
  if (!blockedPairs || blockedPairs.size === 0) return new Map();
  
  const conflictsByGroup = new Map();
  
  // For each group, check pairs efficiently
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g];
    const conflicts = [];
    
    // Only check pairs within the group (not all users)
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const pair = [group[i], group[j]].sort().join(':');
        if (blockedPairs.has(pair)) {
          conflicts.push({ user1: group[i], user2: group[j], index1: i, index2: j });
        }
      }
    }
    
    if (conflicts.length > 0) {
      conflictsByGroup.set(g, conflicts);
    }
  }
  
  return conflictsByGroup;
}

/**
 * Build a compatibility matrix for efficient conflict resolution
 * @param {Array} userIds - All user IDs
 * @param {Set} blockedPairs - Set of blocked pairs
 * @returns {Map} - Map of userId -> Set of incompatible users
 */
export function buildIncompatibilityMap(userIds, blockedPairs) {
  const incompatibilityMap = new Map();
  
  if (!blockedPairs || blockedPairs.size === 0) {
    return incompatibilityMap;
  }
  
  // Initialize for all users
  for (const userId of userIds) {
    incompatibilityMap.set(userId, new Set());
  }
  
  // Populate from blocked pairs (O(b) where b = number of blocked pairs)
  for (const pair of blockedPairs) {
    const [user1, user2] = pair.split(':');
    incompatibilityMap.get(user1).add(user2);
    incompatibilityMap.get(user2).add(user1);
  }
  
  return incompatibilityMap;
}

/**
 * Efficient group repair using incompatibility map
 * @param {Array} groups - Array of groups
 * @param {Map} incompatibilityMap - Map of userId -> Set of incompatible users
 * @param {number} maxGroupSize - Maximum group size
 * @param {number} maxIterations - Max repair attempts
 * @returns {Object} - { success: boolean, groups: Array, remainingConflicts: number }
 */
export function repairGroupsWithConflicts(groups, incompatibilityMap, maxGroupSize, maxIterations = 50) {
  if (incompatibilityMap.size === 0) {
    return { success: true, groups, remainingConflicts: 0 };
  }
  
  const groupsCopy = groups.map(g => [...g]);
  let iterations = 0;
  let improved = true;
  
  while (improved && iterations < maxIterations) {
    improved = false;
    iterations++;
    
    // Find all conflicts
    const conflictsByGroup = new Map();
    
    for (let g = 0; g < groupsCopy.length; g++) {
      const group = groupsCopy[g];
      const groupConflicts = [];
      
      // Check each user against others in the group
      for (let i = 0; i < group.length; i++) {
        const user1 = group[i];
        const incompatibles = incompatibilityMap.get(user1) || new Set();
        
        for (let j = i + 1; j < group.length; j++) {
          const user2 = group[j];
          if (incompatibles.has(user2)) {
            groupConflicts.push({ user1, user2, index1: i, index2: j });
          }
        }
      }
      
      if (groupConflicts.length > 0) {
        conflictsByGroup.set(g, groupConflicts);
      }
    }
    
    if (conflictsByGroup.size === 0) {
      break; // No conflicts
    }
    
    // Try to resolve conflicts by swapping
    for (const [groupIdx, conflicts] of conflictsByGroup.entries()) {
      const group = groupsCopy[groupIdx];
      
      for (const conflict of conflicts) {
        // Try to move one of the conflicting users to another group
        for (const userToMove of [conflict.user1, conflict.user2]) {
          const userIncompatible = incompatibilityMap.get(userToMove) || new Set();
          
          // Find a compatible group
          for (let targetIdx = 0; targetIdx < groupsCopy.length; targetIdx++) {
            if (targetIdx === groupIdx) continue;
            
            const targetGroup = groupsCopy[targetIdx];
            
            // Check size constraint
            if (targetGroup.length >= maxGroupSize) continue;
            
            // Check compatibility with target group
            let compatible = true;
            for (const member of targetGroup) {
              if (userIncompatible.has(member)) {
                compatible = false;
                break;
              }
            }
            
            if (compatible) {
              // Move the user
              const userIndex = group.indexOf(userToMove);
              group.splice(userIndex, 1);
              targetGroup.push(userToMove);
              improved = true;
              break;
            }
          }
          
          if (improved) break;
        }
        
        if (improved) break;
      }
      
      if (improved) break;
    }
  }
  
  // Count remaining conflicts
  let remainingConflicts = 0;
  for (let g = 0; g < groupsCopy.length; g++) {
    const group = groupsCopy[g];
    for (let i = 0; i < group.length; i++) {
      const user1 = group[i];
      const incompatibles = incompatibilityMap.get(user1) || new Set();
      for (let j = i + 1; j < group.length; j++) {
        if (incompatibles.has(group[j])) {
          remainingConflicts++;
        }
      }
    }
  }
  
  return {
    success: remainingConflicts === 0,
    groups: groupsCopy,
    remainingConflicts
  };
}

/**
 * Calculate effective min/max group sizes based on strictness
 * Community min/max act as hard clamps over strictness-based bounds
 * @param {number} strictness - Strictness level (0-100)
 * @param {number} communityMin - Community's minimum group size (hard lower bound)
 * @param {number} communityMax - Community's maximum group size (hard upper bound)
 * @returns {Object} - { min, max } effective bounds
 */
export function getEffectiveBounds(strictness, communityMin = 2, communityMax = 20) {
  const hardMin = 2;
  const hardMax = 20;
  const minPreferred = 5;
  const maxPreferred = 10;

  const strictnessFactor = strictness / 100;

  // Calculate strictness-based bounds
  let min = Math.max(hardMin, Math.round(minPreferred - (minPreferred - hardMin) * (1 - strictnessFactor)));
  let max = Math.min(hardMax, Math.round(maxPreferred + (hardMax - maxPreferred) * (1 - strictnessFactor)));

  // Apply community min/max as hard clamps
  // Community settings override strictness bounds
  min = Math.max(min, communityMin);
  max = Math.min(max, communityMax);

  // Ensure min <= max (in case of bad config)
  if (min > max) {
    min = max;
  }

  return { min, max };
}

function canAbsorbGroup(sourceGroup, targetGroup, canAddToGroup) {
  const candidateGroup = [...targetGroup];

  for (const userId of sourceGroup) {
    if (!canAddToGroup(candidateGroup, userId)) {
      return false;
    }
    candidateGroup.push(userId);
  }

  return true;
}

/**
 * Rebalance groups so no group falls below the minimum size when feasible.
 * Prefers borrowing from larger groups before merging undersized groups.
 * @param {Array<Array<string>>} groups - Groups of user IDs
 * @param {Object} options - Rebalancing options
 * @param {number} options.minSize - Hard minimum group size
 * @param {number} options.maxGroupSize - Hard maximum group size
 * @param {Function} options.canAddToGroup - Optional compatibility predicate
 * @returns {Object} - { success, groups, unresolvedGroups }
 */
export function ensureMinimumGroupSize(
  groups,
  { minSize = 2, maxGroupSize = 20, canAddToGroup = () => true } = {}
) {
  const normalizedMinSize = Math.max(2, Math.floor(minSize));
  const normalizedMaxGroupSize = Math.max(normalizedMinSize, Math.floor(maxGroupSize));
  const normalizedGroups = (Array.isArray(groups) ? groups : [])
    .filter(group => Array.isArray(group) && group.length > 0)
    .map(group => [...group]);

  let madeProgress = true;

  while (madeProgress) {
    madeProgress = false;

    for (let groupIndex = 0; groupIndex < normalizedGroups.length; groupIndex++) {
      const group = normalizedGroups[groupIndex];
      if (group.length === 0 || group.length >= normalizedMinSize) continue;

      while (group.length < normalizedMinSize) {
        let borrowed = false;

        const donorCandidates = normalizedGroups
          .map((candidateGroup, candidateIndex) => ({
            candidateGroup,
            candidateIndex,
          }))
          .filter(({ candidateGroup, candidateIndex }) =>
            candidateIndex !== groupIndex && candidateGroup.length > normalizedMinSize
          )
          .sort((a, b) => b.candidateGroup.length - a.candidateGroup.length);

        for (const { candidateGroup, candidateIndex } of donorCandidates) {
          for (let memberIndex = 0; memberIndex < candidateGroup.length; memberIndex++) {
            const candidateUserId = candidateGroup[memberIndex];
            if (!canAddToGroup(group, candidateUserId)) continue;

            candidateGroup.splice(memberIndex, 1);
            group.push(candidateUserId);
            madeProgress = true;
            borrowed = true;
            break;
          }

          if (borrowed) break;
        }

        if (!borrowed) break;
      }

      if (group.length >= normalizedMinSize) continue;

      const mergeCandidates = normalizedGroups
        .map((candidateGroup, candidateIndex) => ({
          candidateGroup,
          candidateIndex,
        }))
        .filter(({ candidateGroup, candidateIndex }) =>
          candidateIndex !== groupIndex &&
          candidateGroup.length > 0 &&
          candidateGroup.length + group.length <= normalizedMaxGroupSize
        )
        .sort((a, b) => a.candidateGroup.length - b.candidateGroup.length);

      for (const { candidateGroup } of mergeCandidates) {
        if (!canAbsorbGroup(group, candidateGroup, canAddToGroup)) continue;

        candidateGroup.push(...group);
        normalizedGroups[groupIndex] = [];
        madeProgress = true;
        break;
      }
    }
  }

  const finalGroups = normalizedGroups.filter(group => group.length > 0);
  const unresolvedGroups = finalGroups.filter(group => group.length < normalizedMinSize);

  return {
    success: unresolvedGroups.length === 0,
    groups: finalGroups,
    unresolvedGroups,
  };
}

/**
 * Chunk array into smaller arrays
 * @param {Array} arr - Array to chunk
 * @param {number} size - Chunk size
 * @returns {Array} - Array of chunks
 */
export function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Distribute users into balanced groups using round-robin
 * @param {Array} users - Array of user IDs or user objects
 * @param {number} targetSize - Target size for each group
 * @param {number} strictness - Strictness level (0-100) controlling size tolerance
 * @returns {Array} - Array of groups (each group is an array of users)
 */
export function distributeBalanced(users, targetSize, strictness = 50, communityMin = 2, communityMax = 20, blockedPairs) {
  if (users.length === 0) return [];

  // Get effective size bounds based on strictness, clamped by community config
  const { min: effectiveMin, max: effectiveMax } = getEffectiveBounds(strictness, communityMin, communityMax);

  // Calculate number of groups to keep sizes within effective bounds
  const idealNumGroups = Math.max(1, Math.round(users.length / targetSize));
  const minGroupsNeeded = Math.ceil(users.length / effectiveMax);
  const maxGroupsAllowed = Math.floor(users.length / effectiveMin) || 1;

  // Clamp to valid range
  const numGroups = Math.max(minGroupsNeeded, Math.min(maxGroupsAllowed, idealNumGroups));

  // Shuffle users first for randomness
  const shuffledUsers = shuffleArray(users);

  // Initialize empty groups
  const groups = Array.from({ length: numGroups }, () => []);
  let nextGroupIndex = 0;

  // Distribute users, optionally avoiding known blocked pairs up front.
  for (const userId of shuffledUsers) {
    let placed = false;
    
    // Try each group in round-robin fashion
    for (let attempt = 0; attempt < groups.length; attempt++) {
      const groupIndex = (nextGroupIndex + attempt) % groups.length;
      const group = groups[groupIndex];
      
      if (group.length < effectiveMax && canJoinGroup(group, userId, blockedPairs)) {
        group.push(userId);
        nextGroupIndex = (groupIndex + 1) % groups.length;
        placed = true;
        break;
      }
    }
    
    // If couldn't place in any existing group, create a new one
    if (!placed) {
      groups.push([userId]);
      nextGroupIndex = groups.length - 1;
    }
  }
  
  return groups.filter(g => g.length > 0);
}

/**
 * Calculate tag purity ratio for a group
 * @param {Array} group - Array of user IDs
 * @param {string} primaryTag - The tag this group is formed around
 * @param {Map} userTagMap - Map of userId to their tags
 * @returns {number} - Purity ratio 0-1
 */
export function calculateTagPurity(group, primaryTag, userTagMap) {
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
export function calculateSizeBalance(group, targetSize) {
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
export function groupWithTags(users, priorityTags, targetSize, strictness = 50, communityMin = 2, communityMax = 20) {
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
export function groupWithMixing(users, priorityTags, targetSize, strictness = 50, communityMin = 2, communityMax = 20) {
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
export function groupWithRevival(users, targetSize, strictness = 50, communityMin = 2, communityMax = 20) {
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
 * Get first name from display name
 * @param {string} name - Full display name
 * @returns {string} - First name or fallback
 */
export function firstName(name) {
  return (name || "").trim().split(/\s+/)[0] || "Someone";
}

/**
 * Build tag clusters from member profiles
 * Groups members by shared tags and returns top clusters
 * @param {Array} memberProfiles - Array of member objects with tags and displayName
 * @param {Object} options - Configuration options
 * @returns {Array} - Array of cluster objects { tag, names, extraCount }
 */
export function buildTagClusters(memberProfiles, { maxTags = 2, maxNamesPerTag = 3 } = {}) {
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
export const ICEBREAKER_TEMPLATES = [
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
export function buildWelcomeMessage(memberProfiles, recipe) {
  const clusters = buildTagClusters(memberProfiles, { maxTags: 2, maxNamesPerTag: 3 });

  // If no tags at all, fall back to a generic prompt
  if (!clusters.length) {
    return `Welcome everyone! Drop a quick intro: where you're based + one thing you're excited about lately.`;
  }

  // Pick a random template for variety
  const template = ICEBREAKER_TEMPLATES[Math.floor(Math.random() * ICEBREAKER_TEMPLATES.length)];
  return template({ clusters, recipe });
}
