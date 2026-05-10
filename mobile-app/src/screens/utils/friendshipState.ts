export interface FriendshipDoc {
  $id: string;
  $createdAt?: string;
  userA: string;
  userB: string;
  status: string;
  lastInteractionAt?: string | null;
}

/**
 * Rank friendship statuses so accepted records win over pending duplicates.
 */
const getStatusPriority = (status: string | null | undefined): number => {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "accepted") return 2;
  if (normalized === "pending") return 1;
  return 0;
};

/**
 * Parse a sortable timestamp, falling back to zero for invalid values.
 */
const toTimestamp = (value: string | null | undefined): number => {
  if (!value) return 0;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
};

/**
 * Compare friendship records to choose the preferred one for a pair.
 */
const compareFriendships = (left: FriendshipDoc, right: FriendshipDoc): number => {
  const statusDiff = getStatusPriority(right.status) - getStatusPriority(left.status);
  if (statusDiff !== 0) return statusDiff;

  const interactionDiff =
    toTimestamp(right.lastInteractionAt || right.$createdAt) -
    toTimestamp(left.lastInteractionAt || left.$createdAt);
  if (interactionDiff !== 0) return interactionDiff;

  return right.$id.localeCompare(left.$id);
};

/**
 * Build a short deterministic hash for friendship document ids.
 */
const hashString = (value: string): string => {
  let hashA = 0x811c9dc5;
  let hashB = 0x9e3779b9;

  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    hashA ^= code;
    hashA = Math.imul(hashA, 0x01000193);
    hashB ^= code;
    hashB = Math.imul(hashB, 0x85ebca6b);
  }

  return `${(hashA >>> 0).toString(36)}${(hashB >>> 0).toString(36)}`;
};

/**
 * Build a stable pair key regardless of user order.
 */
export const getFriendshipPairKey = (leftUserId: string, rightUserId: string): string => {
  return [leftUserId, rightUserId].sort().join("_");
};

/**
 * Build the canonical friendship document id for a user pair.
 */
export const buildFriendshipDocumentId = (
  leftUserId: string,
  rightUserId: string
): string => {
  return `fr_${hashString(getFriendshipPairKey(leftUserId, rightUserId))}`;
};

/**
 * Pick the single preferred friendship record from a duplicate set.
 */
export const choosePreferredFriendship = (
  friendships: FriendshipDoc[]
): FriendshipDoc | null => {
  if (friendships.length === 0) return null;
  return [...friendships].sort(compareFriendships)[0] || null;
};

/**
 * Deduplicate friendship records so only the preferred record remains per pair.
 */
export const dedupeFriendshipsByPair = (
  friendships: FriendshipDoc[]
): FriendshipDoc[] => {
  const byPair = new Map<string, FriendshipDoc>();

  friendships.forEach((friendship) => {
    const key = getFriendshipPairKey(friendship.userA, friendship.userB);
    const current = byPair.get(key);
    if (!current || compareFriendships(friendship, current) < 0) {
      byPair.set(key, friendship);
    }
  });

  return Array.from(byPair.values());
};

/**
 * Resolve the aggregate friendship status for a pair of users.
 */
export const getFriendshipStatusForPair = (
  friendships: FriendshipDoc[]
): "accepted" | "pending" | "none" => {
  const preferred = choosePreferredFriendship(friendships);
  if (!preferred) return "none";

  if (getStatusPriority(preferred.status) === 2) return "accepted";
  if (getStatusPriority(preferred.status) === 1) return "pending";
  return "none";
};
