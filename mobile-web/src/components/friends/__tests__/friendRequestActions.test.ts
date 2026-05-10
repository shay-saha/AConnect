import {
  canSendFriendRequest,
  createAcceptFriendRequestPayload,
  createFriendRequestPayload,
} from "@/components/friends/friendRequestActions";

describe("friendRequestActions", () => {
  it("allows request only when target is different and no existing relation", () => {
    expect(
      canSendFriendRequest({
        currentUserId: "me",
        targetUserId: "u2",
        existingStatus: "none",
      })
    ).toBe(true);

    expect(
      canSendFriendRequest({
        currentUserId: "me",
        targetUserId: "me",
        existingStatus: "none",
      })
    ).toBe(false);

    expect(
      canSendFriendRequest({
        currentUserId: "me",
        targetUserId: "u2",
        existingStatus: "pending",
      })
    ).toBe(false);
  });

  it("builds pending friend request payload", () => {
    expect(createFriendRequestPayload("me", "u2")).toEqual({
      userA: "me",
      userB: "u2",
      status: "pending",
    });
  });

  it("rejects self-request payload creation", () => {
    expect(() => createFriendRequestPayload("me", "me")).toThrow(
      "Cannot create a friend request to self."
    );
  });

  it("builds accepted update payload", () => {
    expect(createAcceptFriendRequestPayload()).toEqual({ status: "accepted" });
  });
});
