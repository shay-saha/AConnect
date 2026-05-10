export const canSendFriendRequest = (input: {
  currentUserId: string;
  targetUserId: string;
  existingStatus?: "accepted" | "pending" | "none" | null;
}): boolean => {
  if (!input.currentUserId || !input.targetUserId) return false;
  if (input.currentUserId === input.targetUserId) return false;
  if (input.existingStatus === "accepted") return false;
  if (input.existingStatus === "pending") return false;
  return true;
};

export const createFriendRequestPayload = (
  currentUserId: string,
  targetUserId: string
): { userA: string; userB: string; status: "pending" } => {
  if (!currentUserId || !targetUserId) {
    throw new Error("Both user IDs are required.");
  }
  if (currentUserId === targetUserId) {
    throw new Error("Cannot create a friend request to self.");
  }
  return {
    userA: currentUserId,
    userB: targetUserId,
    status: "pending",
  };
};

export const createAcceptFriendRequestPayload = (): { status: "accepted" } => ({
  status: "accepted",
});
