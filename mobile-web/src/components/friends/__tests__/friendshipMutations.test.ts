import {
  acceptFriendshipRequest,
  declineFriendshipRequest,
  requestFriendship,
} from "@/components/friends/friendshipMutations";

jest.mock("@/lib/appwrite", () => ({
  databases: {
    listDocuments: jest.fn(),
    createDocument: jest.fn(),
    updateDocument: jest.fn(),
    deleteDocument: jest.fn(),
    getDocument: jest.fn(),
  },
  Query: {
    equal: jest.fn((field: string, value: string) => ({ field, value })),
    limit: jest.fn((value: number) => ({ limit: value })),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  FRIENDSHIPS_COLLECTION_ID: "friendships",
}));

const { databases } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    listDocuments: jest.Mock;
    createDocument: jest.Mock;
    updateDocument: jest.Mock;
    deleteDocument: jest.Mock;
    getDocument: jest.Mock;
  };
};

describe("friendshipMutations", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    databases.createDocument.mockResolvedValue({});
    databases.updateDocument.mockResolvedValue({});
    databases.deleteDocument.mockResolvedValue({});
    databases.getDocument.mockResolvedValue(null);
  });

  it("auto-accepts an inbound pending request instead of creating a reverse duplicate", async () => {
    databases.listDocuments
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({
        documents: [{ $id: "fr-inbound", userA: "u2", userB: "u1", status: "pending" }],
      });

    await expect(
      requestFriendship({ currentUserId: "u1", targetUserId: "u2" })
    ).resolves.toBe("accepted");

    expect(databases.updateDocument).toHaveBeenCalledWith(
      "db",
      "friendships",
      "fr-inbound",
      expect.objectContaining({ status: "accepted" })
    );
    expect(databases.createDocument).not.toHaveBeenCalled();
  });

  it("keeps one accepted friendship and removes reverse pending duplicates on accept", async () => {
    databases.getDocument.mockResolvedValueOnce({
      $id: "fr-pending",
      userA: "u2",
      userB: "u1",
      status: "pending",
    });
    databases.listDocuments
      .mockResolvedValueOnce({
        documents: [{ $id: "fr-pending", userA: "u2", userB: "u1", status: "pending" }],
      })
      .mockResolvedValueOnce({
        documents: [{ $id: "fr-other", userA: "u1", userB: "u2", status: "pending" }],
      });

    await acceptFriendshipRequest("fr-pending");

    expect(databases.updateDocument).toHaveBeenCalledWith(
      "db",
      "friendships",
      "fr-pending",
      expect.objectContaining({ status: "accepted" })
    );
    expect(databases.deleteDocument).toHaveBeenCalledWith("db", "friendships", "fr-other");
  });

  it("removes both pending directions when one side declines a crossed request", async () => {
    databases.getDocument.mockResolvedValueOnce({
      $id: "fr-inbound",
      userA: "u2",
      userB: "u1",
      status: "pending",
    });
    databases.listDocuments
      .mockResolvedValueOnce({
        documents: [{ $id: "fr-outbound", userA: "u1", userB: "u2", status: "pending" }],
      })
      .mockResolvedValueOnce({
        documents: [{ $id: "fr-inbound", userA: "u2", userB: "u1", status: "pending" }],
      });

    await declineFriendshipRequest("fr-inbound");

    expect(databases.deleteDocument).toHaveBeenCalledWith("db", "friendships", "fr-inbound");
    expect(databases.deleteDocument).toHaveBeenCalledWith("db", "friendships", "fr-outbound");
  });
});
