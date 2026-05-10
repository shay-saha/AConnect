describe("appwrite module", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("maps configured env values into exported ids", () => {
    process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT = "https://cloud.appwrite.io/v1";
    process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID = "project-id";
    process.env.NEXT_PUBLIC_DATABASE_ID = "database-id";
    process.env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID = "communities";
    process.env.NEXT_PUBLIC_PROFILES_COLLECTION_ID = "profiles";
    process.env.NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID = "memberships";
    process.env.NEXT_PUBLIC_POSTS_COLLECTION_ID = "posts";
    process.env.NEXT_PUBLIC_POST_EXTERNAL_SHARES_COLLECTION_ID = "post_external_shares";
    process.env.NEXT_PUBLIC_MESSAGES_COLLECTION_ID = "messages";
    process.env.NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID = "shuffle_groups";
    process.env.NEXT_PUBLIC_FRIENDSHIPS_COLLECTION_ID = "friendships";
    process.env.NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID = "onboarding";
    process.env.NEXT_PUBLIC_REPORTS_COLLECTION_ID = "reports";
    process.env.NEXT_PUBLIC_MUSIC_METADATA_COLLECTION_ID = "music_metadata";
    process.env.NEXT_PUBLIC_FEED_STORAGE_BUCKET_ID = "feed";
    process.env.NEXT_PUBLIC_CHAT_STORAGE_BUCKET_ID = "chat";
    process.env.NEXT_PUBLIC_THUMBNAILS_BUCKET_ID = "thumbnails";

    const appwrite = require("@/lib/appwrite") as typeof import("@/lib/appwrite");

    expect(appwrite.DATABASE_ID).toBe("database-id");
    expect(appwrite.COMMUNITIES_COLLECTION_ID).toBe("communities");
    expect(appwrite.POST_EXTERNAL_SHARES_COLLECTION_ID).toBe("post_external_shares");
    expect(appwrite.FEED_BUCKET_ID).toBe("feed");
    expect(appwrite.MISSING_REQUIRED_PUBLIC_ENV_KEYS).toEqual([]);
  });

  it("flags missing required keys", () => {
    delete process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
    delete process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;

    const appwrite = require("@/lib/appwrite") as typeof import("@/lib/appwrite");

    expect(appwrite.MISSING_REQUIRED_PUBLIC_ENV_KEYS).toEqual(
      expect.arrayContaining([
        "NEXT_PUBLIC_APPWRITE_ENDPOINT",
        "NEXT_PUBLIC_APPWRITE_PROJECT_ID",
      ])
    );
  });
});
