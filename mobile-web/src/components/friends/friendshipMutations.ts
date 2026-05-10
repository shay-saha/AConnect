import { Query, databases } from "@/lib/appwrite";
import { DATABASE_ID, FRIENDSHIPS_COLLECTION_ID } from "@/lib/collections";
import {
  buildFriendshipDocumentId,
  choosePreferredFriendship,
  FriendshipDoc,
} from "@/components/friends/friendshipState";

const isAlreadyExistsError = (error: unknown): boolean => {
  const err = error as { code?: number; message?: string };
  if (err?.code === 409) return true;

  return String(err?.message || "")
    .toLowerCase()
    .includes("already exists");
};

const isNotFoundError = (error: unknown): boolean => {
  const err = error as { code?: number; message?: string };
  if (err?.code === 404) return true;

  return String(err?.message || "")
    .toLowerCase()
    .includes("not found");
};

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

const findAccepted = (friendships: FriendshipDoc[]): FriendshipDoc | null => {
  return (
    choosePreferredFriendship(
      friendships.filter(
        (friendship) => String(friendship.status || "").toLowerCase() === "accepted"
      )
    ) || null
  );
};

export const requestFriendship = async (input: {
  currentUserId: string;
  targetUserId: string;
}): Promise<"accepted" | "pending"> => {
  const { currentUserId, targetUserId } = input;
  const now = new Date().toISOString();

  const resolveExistingState = async (
    friendships: FriendshipDoc[]
  ): Promise<"accepted" | "pending" | null> => {
    const accepted = findAccepted(friendships);
    if (accepted) {
      await cleanupFriendshipDuplicates(friendships, accepted.$id);
      return "accepted";
    }

    const inboundPending = findPendingInbound(friendships, currentUserId, targetUserId);
    if (inboundPending) {
      await databases.updateDocument(
        DATABASE_ID,
        FRIENDSHIPS_COLLECTION_ID,
        inboundPending.$id,
        {
          status: "accepted",
          lastInteractionAt: now,
        }
      );
      await cleanupFriendshipDuplicates(friendships, inboundPending.$id);
      return "accepted";
    }

    const outboundPending = findPendingOutbound(friendships, currentUserId, targetUserId);
    if (outboundPending) {
      await cleanupFriendshipDuplicates(friendships, outboundPending.$id);
      return "pending";
    }

    return null;
  };

  const existing = await listPairFriendships(currentUserId, targetUserId);
  const resolvedExisting = await resolveExistingState(existing);
  if (resolvedExisting) {
    return resolvedExisting;
  }

  try {
    await databases.createDocument(
      DATABASE_ID,
      FRIENDSHIPS_COLLECTION_ID,
      buildFriendshipDocumentId(currentUserId, targetUserId),
      {
        userA: currentUserId,
        userB: targetUserId,
        status: "pending",
        lastInteractionAt: now,
      }
    );
    return "pending";
  } catch (error) {
    if (!isAlreadyExistsError(error)) {
      throw error;
    }

    const refreshed = await listPairFriendships(currentUserId, targetUserId);
    const resolvedAfterConflict = await resolveExistingState(refreshed);
    if (resolvedAfterConflict) {
      return resolvedAfterConflict;
    }

    throw error;
  }
};

export const acceptFriendshipRequest = async (friendshipId: string): Promise<void> => {
  const current = await getDocumentOrNull(friendshipId);
  if (!current) return;

  const pairFriendships = await listPairFriendships(current.userA, current.userB);
  const allFriendships = pairFriendships.some((friendship) => friendship.$id === current.$id)
    ? pairFriendships
    : [...pairFriendships, current];

  const accepted = findAccepted(allFriendships);
  if (accepted) {
    if (accepted.$id === current.$id) {
      await databases.updateDocument(
        DATABASE_ID,
        FRIENDSHIPS_COLLECTION_ID,
        current.$id,
        {
          status: "accepted",
          lastInteractionAt: new Date().toISOString(),
        }
      );
    }
    await cleanupFriendshipDuplicates(allFriendships, accepted.$id);
    return;
  }

  await databases.updateDocument(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, current.$id, {
    status: "accepted",
    lastInteractionAt: new Date().toISOString(),
  });
  await cleanupFriendshipDuplicates(allFriendships, current.$id);
};

export const declineFriendshipRequest = async (friendshipId: string): Promise<void> => {
  const current = await getDocumentOrNull(friendshipId);
  if (!current) return;

  const pairFriendships = await listPairFriendships(current.userA, current.userB);
  const allFriendships = pairFriendships.some((friendship) => friendship.$id === current.$id)
    ? pairFriendships
    : [...pairFriendships, current];

  const accepted = findAccepted(allFriendships);
  if (accepted) {
    await cleanupFriendshipDuplicates(allFriendships, accepted.$id);
    return;
  }

  await cleanupFriendshipDuplicates(allFriendships, null);
};
