import {
  buildDmConversationId,
  mapAcceptedFriendships,
  mapPendingInboundRequests,
  type FriendshipDoc,
} from "@/components/friends/friendListMapping";

describe("friendListMapping", () => {
  it("builds deterministic DM conversation ids", () => {
    expect(buildDmConversationId("user-b", "user-a")).toBe("dm_user-a_user-b");
    expect(buildDmConversationId("user-a", "user-b")).toBe("dm_user-a_user-b");
  });

  it("maps accepted friendships and sorts pinned first then by display name", () => {
    const friendships: FriendshipDoc[] = [
      { $id: "f1", userA: "me", userB: "u2", status: "accepted" },
      { $id: "f2", userA: "u3", userB: "me", status: "accepted" },
    ];
    const profilesById = {
      u2: { $id: "u2", displayName: "Bella" },
      u3: { $id: "u3", displayName: "Aaron" },
    };
    const pinned = new Set([buildDmConversationId("me", "u2")]);

    const result = mapAcceptedFriendships({
      currentUserId: "me",
      friendships,
      profilesById,
      pinnedConversationIds: pinned,
    });

    expect(result).toHaveLength(2);
    expect(result[0].friendId).toBe("u2");
    expect(result[0].pinned).toBe(true);
    expect(result[1].friendId).toBe("u3");
  });

  it("maps pending inbound requests only", () => {
    const friendships: FriendshipDoc[] = [
      { $id: "p1", userA: "u2", userB: "me", status: "pending" },
      { $id: "p2", userA: "me", userB: "u3", status: "pending" },
    ];
    const profilesById = {
      u2: { $id: "u2", displayName: "Requester" },
    };

    const result = mapPendingInboundRequests({
      currentUserId: "me",
      friendships,
      profilesById,
    });

    expect(result).toEqual([
      {
        friendshipId: "p1",
        requesterId: "u2",
        displayName: "Requester",
        avatarUrl: null,
        status: null,
      },
    ]);
  });

  it("hides duplicate pending requests when the pair is already accepted", () => {
    const result = mapPendingInboundRequests({
      currentUserId: "me",
      friendships: [
        { $id: "p1", userA: "u2", userB: "me", status: "pending" },
        { $id: "a1", userA: "me", userB: "u2", status: "accepted" },
      ],
      profilesById: {
        u2: { $id: "u2", displayName: "Requester" },
      },
    });

    expect(result).toEqual([]);
  });

  it("does not infer interaction timestamp from friendship creation time", () => {
    const friendships: FriendshipDoc[] = [
      {
        $id: "f1",
        userA: "me",
        userB: "u2",
        status: "accepted",
        $createdAt: "2026-02-10T10:00:00.000Z",
        lastInteractionAt: null,
      },
    ];

    const result = mapAcceptedFriendships({
      currentUserId: "me",
      friendships,
      profilesById: { u2: { $id: "u2", displayName: "Bella" } },
    });

    expect(result[0]?.lastInteractionAt).toBeNull();
  });
});
