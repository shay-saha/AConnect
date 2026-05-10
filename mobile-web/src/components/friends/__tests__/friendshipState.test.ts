import {
  buildFriendshipDocumentId,
  dedupeFriendshipsByPair,
  getFriendshipPairKey,
  getFriendshipStatusForPair,
} from "@/components/friends/friendshipState";

describe("friendshipState", () => {
  it("builds a stable pair key regardless of direction", () => {
    expect(getFriendshipPairKey("u2", "u1")).toBe("u1_u2");
    expect(getFriendshipPairKey("u1", "u2")).toBe("u1_u2");
  });

  it("builds a stable document id regardless of direction", () => {
    expect(buildFriendshipDocumentId("u2", "u1")).toBe(
      buildFriendshipDocumentId("u1", "u2")
    );
  });

  it("prefers accepted friendships over pending duplicates for the same pair", () => {
    const deduped = dedupeFriendshipsByPair([
      {
        $id: "pending-1",
        userA: "u1",
        userB: "u2",
        status: "pending",
        $createdAt: "2026-03-01T10:00:00.000Z",
      },
      {
        $id: "accepted-1",
        userA: "u2",
        userB: "u1",
        status: "accepted",
        $createdAt: "2026-03-01T11:00:00.000Z",
      },
    ]);

    expect(deduped).toEqual([
      expect.objectContaining({
        $id: "accepted-1",
        status: "accepted",
      }),
    ]);
  });

  it("resolves pair status using accepted over pending", () => {
    expect(
      getFriendshipStatusForPair([
        { $id: "pending-1", userA: "u1", userB: "u2", status: "pending" },
        { $id: "accepted-1", userA: "u2", userB: "u1", status: "accepted" },
      ])
    ).toBe("accepted");
  });
});
