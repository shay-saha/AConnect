import {
  dedupeFriendshipsByPair,
  type FriendshipDoc,
} from "@/components/friends/friendshipState";

export type { FriendshipDoc } from "@/components/friends/friendshipState";

export type ProfileSummary = {
  $id: string;
  displayName?: string;
  avatarUrl?: string | null;
  status?: string | null;
};

export type FriendListItem = {
  friendshipId: string;
  friendId: string;
  displayName: string;
  avatarUrl: string | null;
  status: string | null;
  conversationId: string;
  pinned: boolean;
  lastInteractionAt: string | null;
};

export type PendingRequestItem = {
  friendshipId: string;
  requesterId: string;
  displayName: string;
  avatarUrl: string | null;
  status: string | null;
};

export const buildDmConversationId = (leftUserId: string, rightUserId: string): string => {
  const sorted = [leftUserId, rightUserId].sort();
  return `dm_${sorted[0]}_${sorted[1]}`;
};

export const getFriendId = (
  friendship: FriendshipDoc,
  currentUserId: string
): string => {
  return friendship.userA === currentUserId ? friendship.userB : friendship.userA;
};

const byDisplayName = (left: FriendListItem, right: FriendListItem): number => {
  return left.displayName.toLowerCase().localeCompare(right.displayName.toLowerCase());
};

export const mapAcceptedFriendships = (input: {
  currentUserId: string;
  friendships: FriendshipDoc[];
  profilesById: Record<string, ProfileSummary>;
  pinnedConversationIds?: Set<string>;
}): FriendListItem[] => {
  const pinnedSet = input.pinnedConversationIds || new Set<string>();

  const mapped = dedupeFriendshipsByPair(input.friendships)
    .filter((friendship) => friendship.status === "accepted")
    .map((friendship) => {
      const friendId = getFriendId(friendship, input.currentUserId);
      const profile = input.profilesById[friendId];
      const conversationId = buildDmConversationId(input.currentUserId, friendId);
      return {
        friendshipId: friendship.$id,
        friendId,
        displayName: profile?.displayName || "Unknown User",
        avatarUrl: profile?.avatarUrl || null,
        status: profile?.status || null,
        conversationId,
        pinned: pinnedSet.has(conversationId),
        lastInteractionAt: friendship.lastInteractionAt || null,
      } satisfies FriendListItem;
    });

  mapped.sort((left, right) => {
    if (left.pinned !== right.pinned) {
      return left.pinned ? -1 : 1;
    }
    return byDisplayName(left, right);
  });

  return mapped;
};

export const mapPendingInboundRequests = (input: {
  currentUserId: string;
  friendships: FriendshipDoc[];
  profilesById: Record<string, ProfileSummary>;
}): PendingRequestItem[] => {
  return dedupeFriendshipsByPair(input.friendships)
    .filter(
      (friendship) =>
        friendship.status === "pending" && friendship.userB === input.currentUserId
    )
    .map((friendship) => {
      const requesterId = friendship.userA;
      const profile = input.profilesById[requesterId];
      return {
        friendshipId: friendship.$id,
        requesterId,
        displayName: profile?.displayName || "Unknown User",
        avatarUrl: profile?.avatarUrl || null,
        status: profile?.status || null,
      } satisfies PendingRequestItem;
    });
};
