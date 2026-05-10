import {
  databases,
  DATABASE_ID,
  FRIENDSHIPS_COLLECTION_ID,
} from "../../lib/appwrite";
import { Query } from "react-native-appwrite";
import {
  buildFriendshipDocumentId,
  choosePreferredFriendship,
  FriendshipDoc,
} from "./friendshipState";
import { manageFriendship } from "../../services/friendship";
import { events } from "../../lib/events";

/**
 * Build the friend-request error message for block-related failures.
 */
const buildSendFriendRequestBlockMessage = (blockDetails?: {
  user1BlockedUser2?: boolean;
  user2BlockedUser1?: boolean;
  anyBlock?: boolean;
}) => {
  if (blockDetails?.user1BlockedUser2) {
    return "You cannot send a friend request to a user you have blocked.";
  }

  if (blockDetails?.user2BlockedUser1) {
    return "You cannot send a friend request to a user who has blocked you.";
  }

  return "You cannot send a friend request because one of you has blocked the other.";
};

/**
 * Detect duplicate-document errors returned by Appwrite.
 */
const isAlreadyExistsError = (error: unknown): boolean => {
  const err = error as { code?: number; message?: string };
  if (err?.code === 409) return true;

  return String(err?.message || "")
    .toLowerCase()
    .includes("already exists");
};

/**
 * Detect document-not-found errors returned by Appwrite.
 */
const isNotFoundError = (error: unknown): boolean => {
  const err = error as { code?: number; message?: string };
  if (err?.code === 404) return true;

  return String(err?.message || "")
    .toLowerCase()
    .includes("not found");
};

/**
 * List every friendship record between two users in either direction.
 */
const listPairFriendships = async (
  leftUserId: string,
  rightUserId: string
): Promise<FriendshipDoc[]> => {
  const [outbound, inbound] = await Promise.all([
    databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
      Query.equal("userA", leftUserId),
      Query.equal("userB", rightUserId),
      Query.limit(100),
    ]),
    databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
      Query.equal("userA", rightUserId),
      Query.equal("userB", leftUserId),
      Query.limit(100),
    ]),
  ]);

  return [
    ...(outbound.documents as unknown as FriendshipDoc[]),
    ...(inbound.documents as unknown as FriendshipDoc[]),
  ];
};

/**
 * Fetch a friendship document, returning null when it no longer exists.
 */
const getDocumentOrNull = async (friendshipId: string): Promise<FriendshipDoc | null> => {
  try {
    return (await databases.getDocument(
      DATABASE_ID,
      FRIENDSHIPS_COLLECTION_ID,
      friendshipId
    )) as unknown as FriendshipDoc;
  } catch (error) {
    if (isNotFoundError(error)) {
      return null;
    }
    throw error;
  }
};

/**
 * Delete duplicate friendship records while preserving the chosen record.
 */
const cleanupFriendshipDuplicates = async (
  friendships: FriendshipDoc[],
  keepFriendshipId: string | null
): Promise<void> => {
  const duplicates = friendships.filter((friendship) => friendship.$id !== keepFriendshipId);
  await Promise.all(
    duplicates.map(async (friendship) => {
      try {
        await databases.deleteDocument(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, friendship.$id);
      } catch (error) {
        if (!isNotFoundError(error)) {
          console.warn("[friendships] duplicate cleanup failed:", error);
        }
      }
    })
  );
};

/**
 * Find the preferred inbound pending friendship for a pair of users.
 */
const findPendingInbound = (
  friendships: FriendshipDoc[],
  currentUserId: string,
  targetUserId: string
): FriendshipDoc | null => {
  return (
    choosePreferredFriendship(
      friendships.filter(
        (friendship) =>
          String(friendship.status || "").toLowerCase() === "pending" &&
          friendship.userA === targetUserId &&
          friendship.userB === currentUserId
      )
    ) || null
  );
};

/**
 * Find the preferred outbound pending friendship for a pair of users.
 */
const findPendingOutbound = (
  friendships: FriendshipDoc[],
  currentUserId: string,
  targetUserId: string
): FriendshipDoc | null => {
  return (
    choosePreferredFriendship(
      friendships.filter(
        (friendship) =>
          String(friendship.status || "").toLowerCase() === "pending" &&
          friendship.userA === currentUserId &&
          friendship.userB === targetUserId
      )
    ) || null
  );
};

/**
 * Find the preferred accepted friendship for a pair of users.
 */
const findAccepted = (friendships: FriendshipDoc[]): FriendshipDoc | null => {
  return (
    choosePreferredFriendship(
      friendships.filter(
        (friendship) => String(friendship.status || "").toLowerCase() === "accepted"
      )
    ) || null
  );
};

export type FriendshipRelationshipStatus =
  | "accepted"
  | "pending_outbound"
  | "pending_inbound"
  | "none";

/**
 * Resolve the current friendship relationship state for a user pair.
 */
export const getFriendshipRelationshipState = async (input: {
  currentUserId: string;
  targetUserId: string;
}): Promise<{
  status: FriendshipRelationshipStatus;
  friendshipId: string | null;
}> => {
  const { currentUserId, targetUserId } = input;
  const friendships = await listPairFriendships(currentUserId, targetUserId);

  const accepted = findAccepted(friendships);
  if (accepted) {
    await cleanupFriendshipDuplicates(friendships, accepted.$id);
    return { status: "accepted", friendshipId: accepted.$id };
  }

  const outboundPending = findPendingOutbound(friendships, currentUserId, targetUserId);
  if (outboundPending) {
    await cleanupFriendshipDuplicates(friendships, outboundPending.$id);
    return { status: "pending_outbound", friendshipId: outboundPending.$id };
  }

  const inboundPending = findPendingInbound(friendships, currentUserId, targetUserId);
  if (inboundPending) {
    await cleanupFriendshipDuplicates(friendships, inboundPending.$id);
    return { status: "pending_inbound", friendshipId: inboundPending.$id };
  }

  return { status: "none", friendshipId: null };
};

/**
 * Send a friend request or auto-accept an existing inbound request.
 */
export const requestFriendship = async (input: {
  currentUserId: string;
  targetUserId: string;
}): Promise<"accepted" | "pending"> => {
  const { currentUserId, targetUserId } = input;

  const existing = await listPairFriendships(currentUserId, targetUserId);

  const accepted = findAccepted(existing);
  if (accepted) {
    await cleanupFriendshipDuplicates(existing, accepted.$id);
    return "accepted";
  }

  const inboundPending = findPendingInbound(existing, currentUserId, targetUserId);
  if (inboundPending) {
    try {
      const result = await manageFriendship('accept', { 
        friendshipId: inboundPending.$id 
      });
      
      if (result.success) {
        const updated = await listPairFriendships(currentUserId, targetUserId);
        await cleanupFriendshipDuplicates(updated, inboundPending.$id);
        events.emitFriendshipsChanged();
        return "accepted";
      } else {
        throw new Error(result.error || 'Failed to accept request');
      }
    } catch (error) {
      console.error("Failed to auto-accept inbound request:", error);
      throw error;
    }
  }

  const outboundPending = findPendingOutbound(existing, currentUserId, targetUserId);
  if (outboundPending) {
    await cleanupFriendshipDuplicates(existing, outboundPending.$id);
    return "pending";
  }

  try {
    const result = await manageFriendship('send', {
      userId: currentUserId,
      targetUserId
    });

    if (!result.success) {
      if (result.blockDetails?.anyBlock) {
        throw new Error(buildSendFriendRequestBlockMessage(result.blockDetails));
      }
      throw new Error(result.error || 'Failed to send friend request');
    }

    events.emitFriendshipsChanged();
    return result.data?.status as "accepted" | "pending" || "pending";
  } catch (error) {
    console.error("Failed to send friend request:", error);
    throw error;
  }
};

/**
 * Accept a friendship request and clean up any duplicate local records.
 */
export const acceptFriendshipRequest = async (friendshipId: string): Promise<void> => {
  try {
    const result = await manageFriendship('accept', { friendshipId });
    
    if (!result.success) {
      throw new Error(result.error || 'Failed to accept friend request');
    }

    const current = await getDocumentOrNull(friendshipId);
    if (current) {
      const pairFriendships = await listPairFriendships(current.userA, current.userB);
      await cleanupFriendshipDuplicates(pairFriendships, friendshipId);
    }
    events.emitFriendshipsChanged();
  } catch (error) {
    console.error("Failed to accept friend request:", error);
    throw error;
  }
};

/**
 * Decline a friendship request and remove any remaining duplicate records.
 */
export const declineFriendshipRequest = async (friendshipId: string): Promise<void> => {
  try {
    const current = await getDocumentOrNull(friendshipId);
    const result = await manageFriendship('decline', { friendshipId });
    
    if (!result.success) {
      throw new Error(result.error || 'Failed to decline friend request');
    }

    if (current) {
      const pairFriendships = await listPairFriendships(current.userA, current.userB);
      await cleanupFriendshipDuplicates([...pairFriendships, current], null);
    }
    events.emitFriendshipsChanged();
  } catch (error) {
    console.error("Failed to decline friend request:", error);
    throw error;
  }
};

/**
 * Cancel an outbound friendship request and remove any remaining duplicate records.
 */
export const cancelFriendshipRequest = async (friendshipId: string): Promise<void> => {
  try {
    const current = await getDocumentOrNull(friendshipId);
    const result = await manageFriendship('cancel', { friendshipId });
    
    if (!result.success) {
      throw new Error(result.error || 'Failed to cancel friend request');
    }

    if (current) {
      const pairFriendships = await listPairFriendships(current.userA, current.userB);
      await cleanupFriendshipDuplicates([...pairFriendships, current], null);
    }
    events.emitFriendshipsChanged();
  } catch (error) {
    console.error("Failed to cancel friend request:", error);
    throw error;
  }
};

/**
 * Cancel the current outbound pending request for a given user pair.
 */
export const cancelPendingFriendshipForPair = async (input: {
  currentUserId: string;
  targetUserId: string;
}): Promise<void> => {
  const { currentUserId, targetUserId } = input;
  const relationship = await getFriendshipRelationshipState({
    currentUserId,
    targetUserId,
  });

  if (relationship.status !== "pending_outbound" || !relationship.friendshipId) {
    return;
  }

  await cancelFriendshipRequest(relationship.friendshipId);
};
